import { MemorySaver } from "@langchain/langgraph";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { applySearchUpdate, editSearch, freshSession } from "@/app/catalog/search-session";
import { trips } from "@/app/catalog/sample-catalog";
import { gatewayKey, gatewayOptions } from "@/lib/agent/gateway";
import { langfuseConfig, startTrace } from "@/lib/agent/langfuse";
import { systemPrompt } from "@/lib/agent/prompt";
import { searchWithActivityChecks } from "@/app/catalog/activity-checks";
import { createTripSearch } from "@/app/catalog/current-search";
import type { LiveCase } from "./scenarios";
import { checkInventory } from "./grade";
import { play } from "./turn";

const search = createTripSearch(trips);
export type Recording = Awaited<ReturnType<typeof recordConversation>>;

export async function recordConversation(scenario: LiveCase, apiKey: string, config: NonNullable<ReturnType<typeof langfuseConfig>>) {
  const thread = { id: crypto.randomUUID(), saver: new MemorySaver() };
  let session = freshSession(scenario.filters);
  const turns = [];
  for (const [index, question] of scenario.questions.entries()) {
    const change = scenario.manualEdits?.[index + 1];
    let manualEdit: { change: NonNullable<typeof change>; featured: string[] } | undefined;
    if (change) {
      session = editSearch(session, "budgetEur" in change ? { budgetEur: change.budgetEur ?? undefined } : change);
      const results = searchWithActivityChecks(search, session.filters, session.activityChecks);
      manualEdit = { change, featured: results.map(t => t.featuredDeparture.id) };
    }
    const before = session.filters;
    const trace = startTrace(config, thread.id, { question, currentSearch: before });
    const start = performance.now();
    const { events, tools, usage, calls, costUSD } = await play({ question },
      { filters: before, checks: session.activityChecks, thread }, { apiKey, trace });
    const ms = Math.round(performance.now() - start);
    const exportFailed = await trace.send().then(() => false, () => true);
    const violations = new Set<string>();
    const updates = [];
    for (const event of events) {
      if (event.type === "search_updated") {
        session = applySearchUpdate(session, event);
        updates.push({ filters: event.filters, count: event.results.length, checks: event.activityChecks });
        for (const trip of event.results) {
          for (const d of [trip.featuredDeparture, ...trip.departures]) {
            const issue = checkInventory(d, trip.id, event.filters);
            if (issue) violations.add(issue);
          }
        }
      }
      if (event.type === "trips_shown") {
        const { filters, trips } = event.recommendations;
        for (const card of trips) {
          const issue = checkInventory(card.featuredDeparture, card.id,
            { ...filters, partySize: Math.max(filters.partySize, before.partySize) });
          if (issue) violations.add(issue);
        }
      }
    }
    const interruption = events.find(e => e.type === "interrupted");
    turns.push({
      question, before, ...(manualEdit && { manualEdit }), updates, after: session.filters,
      answer: events.filter(e => e.type === "text_delta").map(e => e.text).join(""),
      cards: events.filter(e => e.type === "trips_shown").slice(-1).map(e => e.recommendations),
      sources: events.filter(e => e.type === "source"), tools,
      toolResults: events.filter(e => e.type === "tool_result"),
      violations: [...violations], interruption, traceId: trace.traceId, traceUrl: trace.url,
      exportFailed, ms, calls, usage, costUSD,
    });
    if (interruption) break;
  }
  return { scenario, sessionId: thread.id, turns };
}

export function revision(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 12);
}

export async function save(file: string, value: unknown) {
  await writeFile(file, typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n",
    { flag: "wx", mode: 0o600 });
}

export async function runBenchmark(dir: string, cases: LiveCase[]) {
  const apiKey = gatewayKey();
  const config = langfuseConfig();
  if (!apiKey || !config?.capture || !config.project) {
    throw new Error("Benchmark requires a gateway key, Langfuse project and synthetic content capture.");
  }
  const { model, limits, summaryTokens } = gatewayOptions(apiKey);
  await mkdir("eval-results", { recursive: true, mode: 0o700 });
  await mkdir(dir, { mode: 0o700 });
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  await save(join(dir, "run.json"), {
    started: new Date().toISOString(), commit: git("rev-parse", "HEAD"),
    dirty: !!git("status", "--porcelain", "--", "src"), dataset: revision(cases), catalog: revision(trips),
    prompt: revision(systemPrompt), model: model.model, limits, summaryTokens,
    cases: cases.map(s => s.id),
  });
  for (const scenario of cases) {
    const raw = await recordConversation(scenario, apiKey, config);
    await save(join(dir, scenario.id + ".json"), raw);
    console.log("Saved", scenario.id, raw.turns.length, "turns");
    if (raw.turns.some(t => t.interruption || t.exportFailed)) process.exitCode = 1;
  }
}
