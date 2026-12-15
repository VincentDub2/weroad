import assert from "node:assert/strict";
import { test } from "node:test";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { simulatedGateway } from "@/lib/agent/gateway.fixture";
import { trips } from "@/app/catalog/sample-catalog";
import { benchmark, pilot, initial } from "./scenarios";
import { recordConversation } from "./pilot";
import { checkInventory } from "./grade";

test("pilot records the actual answer, search, tool inputs and outputs, and one trace per turn", async t => {
  t.mock.method(LangfuseSpanProcessor.prototype, "onEnd", () => {});
  const flush = t.mock.method(LangfuseSpanProcessor.prototype, "forceFlush", async () => {});
  const gateway = simulatedGateway(({ messages }, call) => {
    assert.ok(!JSON.stringify(messages).includes(pilot[2].facts));
    return call === 1 ? [{ role: "assistant", tool_calls: [{
      index: 0, id: "change", type: "function",
      function: { name: "updateSearchFilters", arguments: JSON.stringify({ changes: { query: "Bali" } }) },
    }] }] : [{ role: "assistant", content: "Bali fits." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const raw = await recordConversation(pilot[2], "fixture", {
    publicKey: "test", secretKey: "test", base: "https://fixture.invalid", project: "pilot", capture: true,
  });
  assert.equal(raw.turns.length, 2);
  assert.equal(flush.mock.callCount(), 2);
  const [first, second] = raw.turns;
  assert.notEqual(first.traceId, second.traceId);
  assert.ok(first.traceUrl?.endsWith(first.traceId));
  assert.equal(first.answer, "Bali fits.");
  assert.equal(second.before.query, "Bali");
  assert.deepEqual(first.tools[0].input, { changes: { query: "Bali" } });
  assert.match(JSON.stringify(first.tools[0].output), /15-9/);
  assert.deepEqual(first.violations, []);
});

test("the report interleaves each card once in the same order as the live answer", async t => {
  const { conversationReport } = await import("./report");
  t.mock.method(LangfuseSpanProcessor.prototype, "onEnd", () => {});
  t.mock.method(LangfuseSpanProcessor.prototype, "forceFlush", async () => {});
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [{
      index: 0, id: "search", type: "function", function: { name: "searchTrips", arguments: "{}" },
    }] }];
    const [a, b] = JSON.parse(messages.at(-1)!.content).results;
    return [{ role: "assistant", content: "First choice[trip:" + b.ref + "]Next idea[trip:" + a.ref + "]Any questions?" }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const raw = await recordConversation({ ...pilot[2], filters: initial, questions: ["Two ideas"] }, "fixture", {
    publicKey: "test", secretKey: "test", base: "https://fixture.invalid", project: "pilot", capture: true,
  });
  const [turn] = raw.turns;
  assert.equal(turn.cards.length, 1);
  const report = conversationReport(raw, { model: "fixture", rubric: "fixture", ms: 0, costUSD: null });
  assert.match(report, /First choice[^]*Card [^]*Next idea[^]*Card [^]*Any questions/);
  assert.deepEqual([...report.matchAll(/- Card `([\d-]+)`/g)].map(m => m[1]),
    turn.cards[0].trips.map(card => card.featuredDeparture.id));
});

test("inventory checks use catalog facts and actual departure constraints", () => {
  const thailand = trips.find(t => t.id === 19)!.scheduledDepartures;
  const good = thailand.find(d => d.id === "19-3")!;
  const sold = thailand.find(d => d.id === "19-5")!;
  assert.equal(checkInventory(good, 19, initial), undefined);
  assert.ok(checkInventory(sold, 19, initial));
  assert.ok(checkInventory({ ...good, priceEur: 1 }, 19, initial));
  assert.ok(checkInventory(good, 19, { ...initial, budgetEur: 1500 }));
  assert.ok(checkInventory(good, 19, { ...initial, partySize: 8 }));
});

test("rejudging immutable JSON uses the selected judge once per run and never calls the agent", async t => {
  const { judge } = await import("./judge");
  const { conversationReport, verdict } = await import("./report");
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...original, AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1" };
  delete process.env.EVAL_JUDGE_MODEL;
  const criterion = { score: 2, reason: "Supported by turn 1." };
  const scores = { taskCompletion: criterion, constraintUnderstanding: criterion, grounding: criterion,
    presentation: criterion, recovery: { score: "N/A", reason: "No compromise needed." } };
  const content = JSON.stringify({ verdict: "PASS", scores, summary: "Supported.", failures: [] });
  const mock = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, process.env.EVAL_JUDGE_MODEL ?? "openai/gpt-6-luna");
    assert.equal(body.tools, undefined);
    assert.ok(!JSON.stringify(body).includes("private-trace"));
    assert.match(body.messages[1].content, /A saved response/);
    return Response.json({ choices: [{ message: { content } }], usage: {
      prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, cost: 0.0001,
    } });
  });
  const scenario = pilot[1];
  const raw = { scenario, sessionId: crypto.randomUUID(), turns: [{
    before: scenario.filters, after: scenario.filters, question: scenario.questions[0], answer: "A saved response",
    tools: [{ name: "updateSearchFilters", input: {
      changes: { budgetEur: 1600 }, addActivities: [{ activity: "cooking class", evidenceIds: ["p1"] }],
    } }], toolResults: [], sources: [], updates: [], cards: [], violations: [] as string[],
    exportFailed: false, traceId: "private-trace", traceUrl: "https://fixture.invalid/private-trace",
    ms: 10, calls: 1, costUSD: null, usage: null, interruption: undefined,
  }] };
  const saved = JSON.stringify(raw);
  for (const model of ["openai/gpt-6-luna", "test/judge"]) {
    if (model === "test/judge") process.env.EVAL_JUDGE_MODEL = model;
    const result = await judge(raw, "fixture");
    assert.equal(result.model, model);
    assert.equal(verdict(raw, result), "PASS");
    assert.equal(result.costUSD, 0.0001);
    assert.match(conversationReport(raw, result), /private-trace/);
    assert.match(conversationReport(raw, result), /budgetEur.*addActivities.*p1/);
    assert.equal(JSON.stringify(raw), saved);
    const bad = structuredClone(raw);
    bad.turns[0].violations.push("Sold out");
    assert.equal(verdict(bad, result), "FAIL");
  }
  assert.equal(mock.mock.callCount(), 2);
  mock.mock.mockImplementation(async () => Response.json({ choices: [{ message: { content: "{}" } }] }));
  const failed = await judge(raw, "fixture");
  assert.ok(failed.error);
  assert.equal(verdict(raw, failed), "UNKNOWN");
  assert.equal(mock.mock.callCount(), 3);
});

test("the 12-case benchmark applies manual edits without sending goals to the agent", async t => {
  assert.equal(new Set(benchmark.map(c => c.id)).size, 12);
  assert.deepEqual(benchmark.slice(0, 3), pilot);
  assert.equal(benchmark.flatMap(c => c.questions).length, 24);
  const scenario = benchmark.find(c => c.id === "manual-clear")!;
  t.mock.method(LangfuseSpanProcessor.prototype, "onEnd", () => {});
  t.mock.method(LangfuseSpanProcessor.prototype, "forceFlush", async () => {});
  const prompts: string[] = [];
  const gateway = simulatedGateway(({ messages }) => {
    prompts.push(messages[0].content);
    return [{ role: "assistant", content: "OK" }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const raw = await recordConversation(scenario, "fixture", {
    publicKey: "test", secretKey: "test", base: "https://fixture.invalid", project: "pilot", capture: true,
  });
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /"budgetEur":1000/);
  assert.match(prompts[1], /"budgetEur":null/);
  assert.ok(!prompts.join("").includes(scenario.goal));
  assert.deepEqual(raw.turns[1].manualEdit, { change: { budgetEur: null }, featured: ["15-9"] });
  assert.equal(raw.turns[1].before.query, "Bali");
});
