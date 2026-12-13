import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { compareState } from "./state";

function configureGateway(t: TestContext, key = "fixture") {
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = {
    ...env, AI_GATEWAY_API_KEY: key, AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1",
    EVAL_INPUT_USD_PER_MILLION: "1", EVAL_OUTPUT_USD_PER_MILLION: "3",
  };
}

function reply(proposal: object) {
  const delta = { role: "assistant", content: JSON.stringify(proposal) };
  const chunks = [
    { choices: [{ index: 0, delta, finish_reason: "stop" }] },
    { choices: [], usage: { prompt_tokens: 70, completion_tokens: 12, total_tokens: 82 } },
  ];
  return new Response(chunks.map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } });
}

test("both strategies keep a manually removed budget cleared when the traveler changes month", async () => {
  const report = await compareState("manual-clear");
  for (const strategy of ["A", "C"] as const) {
    const turns = report.trials.find(t => t.strategy === strategy)!.turns;
    assert.deepEqual(turns.map(t => t.calls), [0, 1, 0, 1]);
    assert.equal(turns[1].filters.budgetEur, 900);
    assert.equal(turns[3].filters.budgetEur, undefined);
    assert.deepEqual(JSON.parse(JSON.stringify(turns[3].filters)), {
      partySize: 1, referenceDate: "2026-10-16", query: "Bali", from: "2027-02-01", to: "2027-02-28",
    });
    assert.equal(report.summary[strategy].exact, 2);
    assert.equal(report.summary[strategy].usage, null);
  }
});

test("the gateway receives chronological removals only for A and the authoritative current search only for C", async t => {
  configureGateway(t);
  const requests: string[] = [];
  const replies = [
    { query: "Bali", from: "2027-01-01", to: "2027-01-31", budgetEur: 900 },
    { from: "2027-02-01", to: "2027-02-28", budgetEur: 900 },
    { budgetEur: 900 },
    { from: "2027-02-01", to: "2027-02-28" },
  ];
  t.mock.method(globalThis, "fetch", async (_input: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push(body.messages.at(-1).content);
    return reply(replies[requests.length - 1]);
  });
  const result = await compareState("manual-clear", true);
  assert.equal(requests.length, 4);
  const a = JSON.parse(requests[1]);
  const c = JSON.parse(requests[3]);
  assert.equal(a.currentSearch, undefined);
  assert.deepEqual(a.history.at(-1), { edit: { budgetEur: null } });
  assert.equal(c.currentSearch.query, "Bali");
  assert.equal(c.currentSearch.budgetEur, undefined);
  assert.deepEqual(a.history.filter((entry: object) => "question" in entry), c.history);
  assert.doesNotMatch(requests.join(""), /expected|2027-02-01|15-10|script/);
  assert.equal(result.paired.A.calls, 2);
  assert.equal(result.summary.A.exact, 1);
  assert.equal(result.summary.C.exact, 2);
  assert.deepEqual(result.trials[0].turns[3].forgotten, ["query"]);
  assert.deepEqual(result.trials[0].turns[3].restored, ["budgetEur"]);
  assert.deepEqual(result.summary.A.usage, { input: 140, output: 24 });
  assert.equal(result.paired.A.estimatedUSD, 0.000212);
  assert.ok(result.summary.C.latencyMs > 0);
});

test("the paired suite resets between conversations and keeps the partial evidence control offline", async () => {
  const { trials, summary, control } = await compareState();
  assert.equal(trials.length, 10);
  for (const strategy of ["A", "C"] as const) {
    assert.equal(summary[strategy].exact, 15);
    assert.equal(summary[strategy].calls, 15);
    const turns = trials.filter(t => t.strategy === strategy).flatMap(t => t.turns);
    assert.equal(turns.length, 28);
    assert.ok(turns.every(t => t.exact && !t.forgotten.length && !t.restored.length));
  }
  assert.equal(control?.id, "partial");
  assert.equal(control?.turns.length, 4);
  assert.ok(control?.turns.every(t => !t.calls && !t.issues.length));
});

test("missing credentials, malformed proposals and provider failures cannot earn state credit", async t => {
  configureGateway(t, "");
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    if (fetch.mock.callCount() % 2 === 1) return new Response("private", { status: 503 });
    return reply({ partySize: 0 });
  });
  await assert.rejects(compareState("manual-clear", true), /AI_GATEWAY_API_KEY/);
  assert.equal(fetch.mock.callCount(), 0);
  process.env.AI_GATEWAY_API_KEY = "fixture";
  const report = await compareState("manual-clear", true);
  assert.equal(fetch.mock.callCount(), 4);
  assert.equal(report.paired.C.calls, 0);
  assert.equal(report.trials[0].turns[3].status, 503);
  for (const result of Object.values(report.summary)) {
    assert.equal(result.invalid, 1);
    assert.equal(result.provider, 1);
    assert.equal(result.exact, 0);
    assert.equal(result.usage, null);
    assert.equal(result.forgotten + result.restored, 0);
  }
  assert.doesNotMatch(JSON.stringify(report), /private|fixture/);
});

test("the matched comparison excludes an outage and subsequent turns from the same conversation", async t => {
  configureGateway(t);
  let call = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (++call === 2) throw new Error("unavailable");
    return reply({});
  });
  const result = await compareState("bali-recovery", true);
  assert.equal(result.summary.A.calls, 4);
  assert.equal(result.summary.C.calls, 4);
  assert.equal(result.paired.A.calls, 1);
  assert.equal(result.paired.C.calls, 1);
});


test("a failed activity request cannot make a later manual date edit forget the activity", async t => {
  configureGateway(t);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  const result = await compareState("hypothetical", true);
  for (const trial of result.trials) {
    assert.equal(trial.turns[0].failure, "provider");
    assert.equal(trial.turns[1].exact, false);
    assert.deepEqual(trial.turns[1].forgotten, []);
  }
});
