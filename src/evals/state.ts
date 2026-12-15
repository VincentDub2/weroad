import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { CurrentSearch } from "@/app/catalog/current-search";
import { editSearch, freshSession } from "@/app/catalog/search-session";
import { applySearchChanges, searchChangesSchema } from "@/lib/agent/search-context";
import { defaultLimits } from "@/lib/agent/agent";
import { gatewayKey, gatewayOptions } from "@/lib/agent/gateway";
import { normalized, sameSearch } from "./grade";
import { estimate, replay } from "./runner";
import { initial, scenarios, type Step } from "./scenarios";
import type { Usage } from "./turn";

const cases = ["manual-clear", "bali-recovery", "budget-snorkeling", "budget-snorkelling", "hypothetical"];
type Strategy = "A" | "C";
type Message = { question: string; answer: string };
type Entry = Message | { edit: Partial<CurrentSearch> };
type Turn = {
  action: string;
  filters: CurrentSearch;
  calls: number;
  ms: number;
  usage: Usage | null;
  exact: boolean;
  forgotten: string[];
  restored: string[];
  failure?: "provider" | "invalid";
  status?: number;
};
type Trial = { id: string; strategy: Strategy; turns: Turn[] };

// Use the scripted tool proposals as a perfect parser, independent of the grading labels.
function scriptedChanges(steps: Step[], question: string, activities: string[]) {
  const script = steps.find(step => step.question === question)?.script;
  const update = script?.find(call => typeof call !== "string" && call.name === "updateSearchFilters");
  if (!update || typeof update === "string") return {};
  const { changes, removeActivities } = update.args as { changes?: unknown; removeActivities?: string[] };
  const result = searchChangesSchema.parse(changes ?? {});
  if (update.reviews || removeActivities) {
    const active = new Set(activities);
    for (const name of removeActivities ?? []) active.delete(name);
    for (const { activity } of update.reviews ?? []) active.add(activity);
    result.requiredActivities = active.size ? [...active] : null;
  }
  return result;
}

function simulate(steps: Step[], history: Entry[], question: string, strategy: Strategy, current: CurrentSearch) {
  if (strategy === "C") return scriptedChanges(steps, question, current.requiredActivities ?? []);
  const changes: Partial<CurrentSearch> = {};
  for (const entry of history) {
    Object.assign(changes, "edit" in entry ? entry.edit : scriptedChanges(steps, entry.question, changes.requiredActivities ?? []));
  }
  return { ...changes, ...scriptedChanges(steps, question, changes.requiredActivities ?? []) };
}

const instructions = `Track trip search filters as of ${initial.referenceDate}. Return only a JSON object.
Allowed fields: query (destination), from and to (inclusive YYYY-MM-DD, full month if specified), budgetEur (number), partySize (default 1), requiredActivities (array of mandatory experiences, use the traveler's words).
Apply accepted changes only. A hypothetical question does not change the search.
A supplied requiredActivities list replaces the whole list. Preserve unrelated constraints.`;
const prompts = {
  A: instructions + `
Reconstruct the complete search from the chronological history and new question. Each manual edit replaces the named fields and null removes a field. Omit cleared or unset fields. Include all active filters.`,
  C: instructions + `
The currentSearch is authoritative, including absent filters. Earlier conversation is context only. Return only changes requested in the new question, null for explicit removals, or {} for no change.`,
};

type Gateway = ReturnType<typeof gatewayOptions>;
async function requestState(gateway: Gateway, strategy: Strategy, history: Entry[], filters: CurrentSearch, question: string) {
  const input = strategy === "A"
    ? JSON.stringify({ history, question }, (_, value) => value === undefined ? null : value)
    : JSON.stringify({ currentSearch: filters, history: history.filter(entry => "question" in entry), question });
  let text = "";
  let usage: Usage | null = null;
  try {
    const stream = await gateway.model.stream([
      { role: "system", content: prompts[strategy] },
      { role: "user", content: input },
    ], {
      maxRetries: 0, // Each strategy gets one attempt per decision in this experiment.
      signal: AbortSignal.timeout(gateway.limits.elapsedMs),
      response_format: { type: "json_object" },
    });
    for await (const chunk of stream) {
      text += chunk.text;
      const tokens = chunk.usage_metadata;
      if (tokens?.total_tokens) usage = { input: tokens.input_tokens, output: tokens.output_tokens };
    }
  } catch (error) {
    const status = error instanceof Error && "status" in error ? error.status : undefined;
    return {
      failure: "provider" as const, usage,
      status: typeof status === "number" && status >= 400 && status <= 599 ? status : undefined,
    };
  }
  try {
    return { proposed: JSON.parse(text), usage };
  } catch {
    return { failure: "invalid" as const, usage };
  }
}

// Track activities individually so removing one cannot hide the loss of another.
function constraints(search: CurrentSearch) {
  const { requiredActivities, ...fields } = normalized(search);
  const values = new Map<string, unknown>(Object.entries(fields));
  values.delete("referenceDate");
  for (const activity of requiredActivities ?? []) values.set("activity:" + activity, true);
  return values;
}

async function replayState({ id, steps }: typeof scenarios[number], strategy: Strategy, gateway?: Gateway): Promise<Trial> {
  const history: Entry[] = [];
  const turns: Turn[] = [];
  let session = freshSession({ ...initial });
  let previous = constraints(initial);
  const seen = new Set(previous.keys());
  for (const step of steps) {
    const before = constraints(session.filters);
    const start = performance.now();
    let usage: Usage | null = null;
    let failure: Turn["failure"];
    let status: number | undefined;
    if (step.edit) {
      session = editSearch(session, step.edit);
      history.push({ edit: step.edit });
    }
    if (step.question) {
      const result = gateway
        ? await requestState(gateway, strategy, history, session.filters, step.question)
        : { proposed: simulate(steps, history, step.question, strategy, session.filters), usage: null };
      usage = result.usage;
      status = result.status;
      const changes = searchChangesSchema.safeParse(result.proposed);
      const next = changes.success && applySearchChanges(strategy === "A" ? initial : session.filters, changes.data);
      if (next) session = freshSession(next);
      else failure = result.failure ?? "invalid";
      // Both strategies see the same past replies, even if their states diverge.
      const answer = step.script?.at(-1);
      if (typeof answer !== "string") throw new Error("Missing scripted reply");
      history.push({ question: step.question, answer });
    }
    const ms = performance.now() - start;
    const expected = constraints(step.expected);
    const actual = constraints(session.filters);
    const forgotten = [...expected.keys()].filter(k =>
      previous.get(k) === expected.get(k) && before.get(k) === expected.get(k) && actual.get(k) !== expected.get(k));
    const restored = [...actual.keys()].filter(k =>
      seen.has(k) && !before.has(k) && !previous.has(k) && !expected.has(k));
    turns.push({
      action: step.question ?? "Manual edit", filters: session.filters,
      calls: Number(Boolean(step.question)), ms, usage, failure, status,
      exact: !failure && sameSearch(session.filters, step.expected),
      forgotten: failure ? [] : forgotten, restored: failure ? [] : restored,
    });
    previous = expected;
    for (const k of expected.keys()) if (actual.has(k)) seen.add(k);
  }
  return { id, strategy, turns };
}

function summarize(trials: Trial[], strategy: Strategy) {
  const turns = trials.filter(t => t.strategy === strategy).flatMap(t => t.turns).filter(t => t.calls);
  const usage = turns.length && turns.every(t => t.usage)
    ? turns.reduce((u, t) => ({ input: u.input + t.usage!.input, output: u.output + t.usage!.output }), { input: 0, output: 0 })
    : null;
  return {
    exact: turns.filter(t => t.exact).length, calls: turns.length,
    provider: turns.filter(t => t.failure === "provider").length,
    invalid: turns.filter(t => t.failure === "invalid").length,
    forgotten: turns.filter(t => t.forgotten.length).length,
    restored: turns.filter(t => t.restored.length).length,
    usage, estimatedUSD: estimate(usage), latencyMs: Math.round(turns.reduce((sum, t) => sum + t.ms, 0) * 100) / 100,
  };
}

export function summarizeState(trials: Trial[]) {
  // After a failed request, later turns may inherit an incomplete search. Keep
  // every attempt in the full report but compare only the shared valid prefix.
  const paired = trials.map(trial => {
    const other = trials.find(t => t.id === trial.id && t.strategy !== trial.strategy)!;
    const failure = trial.turns.findIndex((turn, i) => turn.failure || other.turns[i].failure);
    return { ...trial, turns: failure < 0 ? trial.turns : trial.turns.slice(0, failure) };
  });
  return {
    summary: { A: summarize(trials, "A"), C: summarize(trials, "C") },
    paired: { A: summarize(paired, "A"), C: summarize(paired, "C") },
  };
}

export async function compareState(selection = "all", live = false) {
  const selected = scenarios.filter(s => cases.includes(s.id) && (selection === "all" || selection === s.id));
  if (!selected.length) throw new Error("Choose all or one of " + cases.join(", "));
  const apiKey = live ? gatewayKey() : undefined;
  if (live && !apiKey) throw new Error("Missing AI_GATEWAY_API_KEY");
  const gateway = apiKey ? gatewayOptions(apiKey, { streamUsage: true }) : undefined;
  // This labeled control has only manual edits and reset. Neither strategy runs a model.
  const control = selection === "all" ? await replay(scenarios.find(s => s.id === "partial")!) : undefined;
  const trials: Trial[] = [];
  for (const [index, scenario] of selected.entries()) {
    // Alternate which strategy runs first to spread warm-up effects.
    const order: Strategy[] = index % 2 ? ["C", "A"] : ["A", "C"];
    for (const strategy of order) trials.push(await replayState(scenario, strategy, gateway));
  }
  return {
    mode: live ? "live" : "scripted", model: gateway?.model.model ?? "scripted",
    referenceDate: initial.referenceDate, limits: { calls: 1, retries: 0, elapsedMs: gateway?.limits.elapsedMs ?? defaultLimits.elapsedMs },
    promptRevision: createHash("sha256").update(JSON.stringify(prompts)).digest("hex").slice(0, 12),
    revisions: Object.fromEntries(["state.ts", "runner.ts", "grade.ts", "scenarios.ts"].map(file => [
      file, createHash("sha256").update(readFileSync(new URL(file, import.meta.url))).digest("hex").slice(0, 12),
    ])),
    control, trials, ...summarizeState(trials),
  };
}
