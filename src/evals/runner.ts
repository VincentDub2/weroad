import { createHash } from "node:crypto";
import { searchWithActivityChecks } from "@/app/catalog/activity-checks";
import { searchWithAlternatives } from "@/app/catalog/alternatives";
import { createTripSearch, type CurrentSearch } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import { applySearchUpdate, chatHistory, editSearch, freshSession } from "@/app/catalog/search-session";
import { findActivityCandidates } from "@/lib/faq/activity-evidence";
import { defaultLimits } from "@/lib/faq/agent";
import { gatewayKey, gatewayOptions } from "@/lib/faq/gateway";
import { faqSystemPrompt, tripSystemPrompt } from "@/lib/faq/prompt";
import { grade, key, offerLabel, recall, sameSearch, violations, type Issue } from "./grade";
import { initial, probes, scenarios } from "./scenarios";
import { play, type TrialOptions, type Usage } from "./turn";

const catalog = createTripSearch(trips);
const elapsed = (start: number) => Math.round((performance.now() - start) * 100) / 100;
type Turn = {
  action: string;
  ms: number;
  calls: number;
  usage: Usage | null;
  recall: ReturnType<typeof recall>[];
  issues: Issue[];
  featured: string[];
  shown?: string[];
  expectedCards?: string[];
  recoveredCards?: boolean;
  offers: string[];
  limits?: typeof defaultLimits;
  interruption?: string;
  updates?: number;
  filters?: CurrentSearch;
};
type Trial = { id: string; turns: Turn[]; skippedSteps: number };

function misses(scores: Turn["recall"]): Issue[] {
  return scores.filter(s => s.missing.length).map(s => ({
    stage: "retrieval", detail: s.activity + " missing trips " + s.missing.join(", "),
  }));
}

function probe([id, activity, queries]: typeof probes[number]): Trial {
  const start = performance.now();
  const scores = [recall(activity, queries.map(findActivityCandidates))];
  return { id, skippedSteps: 0, turns: [{
    action: queries.join(" → "), ms: elapsed(start), calls: 0, usage: null, featured: [], offers: [],
    recall: scores, issues: misses(scores),
  }] };
}

export async function replay({ id, steps }: typeof scenarios[number], options: TrialOptions = {}): Promise<Trial> {
  let session = freshSession({ ...initial });
  const turns: Turn[] = [];
  for (const step of steps) {
    const start = performance.now();
    const previous = session.filters;
    if (step.reset) session = freshSession({ ...initial });
    if (step.edit) session = editSearch(session, step.edit);
    if (step.seed) session.activityChecks = structuredClone(step.seed);
    const { events, searches, explored, calls, usage, limits, providerError } = await play(step, {
      filters: session.filters, checks: session.activityChecks, history: chatHistory(session.turns),
    }, options);
    const interruption = events.find(e => e.type === "interrupted")?.reason;
    const issues: Issue[] = [];
    const failed = interruption !== step.interruption || (interruption === "provider" && !providerError);
    if (failed) {
      issues.push({ stage: providerError && interruption === "provider" ? "provider" : "application",
        detail: interruption ?? "Expected interruption missing" });
    }
    const scores = failed ? [] : (step.evidence ?? []).map(activity => recall(activity, searches.get(key(activity)) ?? []));
    issues.push(...misses(scores));
    const sources = events.filter(e => e.type === "source");
    const answer = events.filter(e => e.type === "text_delta").map(e => e.text).join("");
    const updates = events.filter(e => e.type === "search_updated");
    if (updates.length && sameSearch(previous, step.expected)) {
      issues.push({ stage: "state", detail: "Read-only turn wrote to the search" });
    }
    for (const event of updates) {
      session = applySearchUpdate(session, event);
      if (event !== updates.at(-1)) {
        issues.push(...violations({ filters: event.filters, checks: session.activityChecks,
          exactMatches: event.results, alternatives: [], calls, sources: [], answer: "" }, step.expected));
      }
    }
    const shown = events.filter(e => e.type === "trips_shown").map(e => e.recommendations);
    if (step.question) session.turns.push({ recommendations: shown[0], question: step.question, answer: answer.slice(0, 4000), sources });
    const search = (filters: CurrentSearch) => searchWithActivityChecks(catalog, filters, session.activityChecks);
    const display = searchWithAlternatives(search, session.filters);
    const result = {
      filters: session.filters, checks: session.activityChecks, explored, shown, calls, answer, sources: sources.map(e => e.url),
      exactMatches: session.results ?? display.exactMatches, alternatives: display.alternatives,
    };
    if (failed) {
      // A provider outage cannot establish a semantic miss. Still audit anything already displayed.
      issues.push(...violations(result, updates.length ? step.expected : session.filters, step.hypothetical));
    } else issues.push(...grade(step, result));
    turns.push({
      action: step.question ?? (step.reset ? "Reset" : "Manual edit"), ms: elapsed(start),
      filters: session.filters, updates: updates.length, calls, usage, limits: step.question ? limits : undefined, interruption, recall: scores, issues,
      recoveredCards: events.some(e => e.type === "tool_result" && e.tool === "showTrips" && e.recovered),
      shown: shown.flatMap(group => group.trips.map(t => t.featuredDeparture.id)), expectedCards: step.shown,
      featured: result.exactMatches.map(t => t.featuredDeparture.id).sort(), offers: result.alternatives.map(offerLabel),
    });
    if (failed) break;
  }
  return { id, turns, skippedSteps: steps.length - turns.length };
}

export function estimate(usage: Usage | null, env = process.env) {
  const input = env.EVAL_INPUT_USD_PER_MILLION?.trim();
  const output = env.EVAL_OUTPUT_USD_PER_MILLION?.trim();
  if (!usage || !input || !output || ![input, output].every(v => Number.isFinite(+v) && +v >= 0)) return null;
  return (usage.input * +input + usage.output * +output) / 1_000_000;
}

export function summarize(trials: Trial[]) {
  const turns = trials.flatMap(t => t.turns);
  const issues = turns.flatMap(t => t.issues);
  const scores = turns.flatMap(t => t.recall);
  const modelTurns = turns.filter(t => t.calls);
  const usage = modelTurns.length && modelTurns.every(t => t.usage)
    ? modelTurns.reduce((u, t) => ({ input: u.input + t.usage!.input, output: u.output + t.usage!.output }), { input: 0, output: 0 })
    : null;
  const stages: Issue["stage"][] = ["retrieval", "evidence", "state", "presentation", "filtering", "provider", "application"];
  const scored = turns.filter(t => !t.issues.some(i => i.stage === "provider" || i.stage === "application"));
  function score(steps: Turn[], ...stages: Issue["stage"][]) {
    return { passed: steps.filter(t => !t.issues.some(i => stages.includes(i.stage))).length, total: steps.length };
  }
  return {
    checks: {
      searchAndRetrieval: score(scored, "retrieval", "evidence", "filtering"),
      searchState: score(scored.filter(t => t.filters), "state"),
      presentation: score(scored.filter(t => t.expectedCards !== undefined), "presentation"),
    },
    recoveredDisplays: turns.filter(t => t.recoveredCards).length,
    trials: trials.length, passed: trials.filter(t => !t.skippedSteps && t.turns.every(s => !s.issues.length)).length,
    turns: turns.length, passedTurns: turns.filter(t => !t.issues.length).length,
    skippedSteps: trials.reduce((n, t) => n + t.skippedSteps, 0),
    failuresByStage: Object.fromEntries(stages.map(stage => [stage, turns.filter(t => t.issues.some(i => i.stage === stage)).length])),
    blockers: issues.filter(i => i.blocker).length, releaseBlocked: issues.some(i => i.blocker),
    recall: scores.reduce((s, r) => ({ first: s.first + r.first, cumulative: s.cumulative + r.cumulative, total: s.total + r.total }),
      { first: 0, cumulative: 0, total: 0 }),
    modelCalls: turns.reduce((n, t) => n + t.calls, 0), usage, estimatedUSD: estimate(usage),
    latencyMs: Math.round(turns.reduce((n, t) => n + t.ms, 0)),
  };
}

const liveScenarios = scenarios.filter(s => !s.fixtureOnly && s.steps.some(step => step.question));
export async function runSuite(live?: string) {
  const selected = liveScenarios.filter(s => live === "all" || live === s.id);
  if (live !== undefined && !selected.length) throw new Error("Choose all or one of " + liveScenarios.map(s => s.id).join(", "));
  const apiKey = live ? gatewayKey() : undefined;
  const config = apiKey ? gatewayOptions(apiKey) : undefined;
  const trials: Trial[] = live ? [] : probes.map(probe);
  for (const scenario of live ? (apiKey ? selected : []) : scenarios) trials.push(await replay(scenario, { apiKey }));
  return {
    mode: live ? "live" : "offline", referenceDate: initial.referenceDate,
    model: config?.model.model ?? (live ? process.env.AI_GATEWAY_MODEL || "default" : "scripted"),
    promptRevision: createHash("sha256").update(faqSystemPrompt + "\n" + tripSystemPrompt).digest("hex").slice(0, 12),
    limits: config?.limits ?? defaultLimits, summary: summarize(trials),
    unrun: {
      live: liveScenarios.filter(s => !apiKey || !selected.includes(s)).map(s => s.id),
      reason: !live ? "Live model disabled" : !apiKey ? "Missing AI_GATEWAY_API_KEY" : "Outside selection",
      checks: ["Browser rendering", "Langfuse integration", "Free-form answer review"],
    },
    trials,
  };
}
