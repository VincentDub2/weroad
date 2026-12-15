import assert from "node:assert/strict";
import { test } from "node:test";
import { createTripSearch } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import { replay, runSuite, summarize } from "./runner";
import { grade, recall } from "./grade";
import { initial, scenarios, type Step } from "./scenarios";

const blank = { filters: initial, checks: [], exactMatches: [], alternatives: [], answer: "", sources: [], calls: 0 };
const manual: Step = { edit: { budgetEur: undefined }, expected: initial };

test("a missed passage affects retrieval, even if the right trip was retrieved", () => {
  const miss = recall("cooking class", [[{ tripId: 15, excerpts: [{ source: "Overview", text: "Bali" }] }]]);
  assert.equal(miss.first, 0);
  assert.deepEqual(miss.missing, [13, 15, 19]);
});

test("restoring a manually cleared budget is a state error", () => {
  const result = grade(manual, { ...blank, filters: { ...initial, budgetEur: 1000 } });
  assert.deepEqual(result.map(issue => issue.stage), ["state"]);
});

test("an unavailable recommendation in chat blocks release even when cards are clean", () => {
  const issues = grade(manual, { ...blank, answer: "I recommend Thailand 19-5." });
  assert.equal(issues[0]?.stage, "filtering");
  assert.match(issues[0].blocker ?? "", /19-5/);
});

test("keywords are not destination constraints, but exact destinations and availability still apply", () => {
  const search = createTripSearch(trips);
  for (const query of ["cooking class", "Bali cooking class", "hiking"]) {
    const filters = { ...initial, query };
    const exactMatches = search(filters);
    assert.ok(exactMatches.length > 1);
    const shown = [{ filters, trips: [exactMatches[0]] }];
    const result = { ...blank, filters, exactMatches, shown };
    assert.deepEqual(grade({ expected: filters }, result), []);
    assert.ok(grade({ expected: filters }, { ...result, answer: "I recommend Thailand 19-5." })
      .some(issue => issue.blocker === "19-5"));
  }
  const filters = { ...initial, query: "  bALi " };
  const thailand = search({ ...initial, query: "Thailand" });
  assert.ok(grade({ expected: filters }, { ...blank, filters, exactMatches: thailand })
    .some(issue => issue.blocker === "19-3"));
});

test("unsolicited cards must fit the intended search even without an ordered card label", async () => {
  const scenario = structuredClone(scenarios.find(s => s.id === "manual-clear")!);
  const last = scenario.steps.at(-1)!;
  assert.equal(last.shown, undefined);
  last.script!.splice(1, 0,
    { name: "searchTrips", args: { query: null, from: null, to: null } },
    { name: "showTrips", resultIndex: 1, args: { tripIds: [1] } },
  );
  const turn = (await replay(scenario)).turns.at(-1)!;
  assert.deepEqual(turn.featured, ["15-10"]);
  assert.deepEqual(turn.shown, ["1-10"]);
  assert.ok(turn.issues.some(issue => issue.blocker === "1-10"));
});

test("clearing keyword or required activity filters for exploration cannot authorize unrelated cards", () => {
  const search = createTripSearch(trips);
  const [naples] = search({ ...initial, query: "Italy" });
  const shown = [{ filters: initial, trips: [naples] }];
  const filters = { ...initial, query: "cooking class" };
  const unrelated = grade({ expected: filters }, { ...blank, filters, exactMatches: search(filters), shown });
  assert.ok(unrelated.some(issue => issue.blocker === "1-10"));

  const expected = { ...initial, requiredActivities: ["cooking class"] };
  const unverified = grade({ expected }, { ...blank, filters: expected, shown });
  assert.ok(unverified.some(issue => issue.blocker === "1-10"));
});

test("card exceptions are departure-specific and preserve other constraints", () => {
  const search = createTripSearch(trips);
  const january = { from: "2027-01-01", to: "2027-01-31" };
  const filters = { ...initial, query: "Bali", ...january, budgetEur: 900 };
  const february = { from: "2027-02-01", to: "2027-02-28" };
  const preview = { ...filters, ...february, budgetEur: 929 };
  const [trip] = search(preview);
  const result = { ...blank, filters, exactMatches: search(filters), explored: [trip.featuredDeparture],
    shown: [{ filters: preview, trips: [trip] }] };
  const expected = filters;
  assert.ok(grade({ expected }, result).some(issue => issue.blocker === "15-10"));
  assert.ok(grade({ expected, hypothetical: { "15-10": february } }, result)
    .some(issue => issue.blocker === "15-10"));
  assert.deepEqual(grade({ expected, hypothetical: { "15-10": { ...february, budgetEur: 929 } } }, result), []);
});

test("offline trials pass and leave live work unrun", async () => {
  const report = await runSuite();
  assert.ok(report.trials.length >= 25 && report.trials.length <= 40);
  assert.deepEqual(report.trials.flatMap(t => t.turns.flatMap(s => s.issues)), []);
  assert.ok(report.unrun.live.includes("budget-snorkeling"));
  assert.equal(report.summary.blockers, 0);
  assert.deepEqual(report.summary.checks.presentation, { passed: 10, total: 10 });
  const readOnly = report.trials.find(t => t.id === "hypothetical")!.turns[2];
  assert.deepEqual(readOnly.shown, ["15-9"]);
  assert.deepEqual(readOnly.featured, ["13-9"]);
  assert.equal(readOnly.updates, 0);
  assert.ok(report.summary.recall.first < report.summary.recall.cumulative);
  assert.equal(report.summary.recall.cumulative, report.summary.recall.total);
  for (const id of ["budget-snorkeling", "budget-snorkelling"]) {
    const turns = report.trials.find(t => t.id === id)!.turns;
    assert.deepEqual(turns[2].featured, ["13-5", "19-3"]);
    assert.equal(turns[2].calls, 0);
    assert.deepEqual(turns[4].offers, ["13-5 +€979"]);
  }
});

test("the grader catches a missing verified activity and a cooking show credited as a class", () => {
  const expected = { ...initial, requiredActivities: ["cooking class"] };
  const issues = grade({ expected }, { ...blank, filters: expected, checks: [{
    activity: "cooking class", candidateIds: [40], reviews: [{ tripId: 40, evidence: { source: "Day 4", text: "a cooking show" } }],
  }] });
  assert.equal(issues[0]?.stage, "evidence");
  assert.ok(issues.some(i => i.detail.includes("Unsupported cooking class")));
});

test("ineligible dates, alternative and detail rows block release independently", () => {
  const filters = { ...initial, query: "Bali", budgetEur: 800 };
  const trip = createTripSearch(trips)({ ...initial, query: "Bali" })[0];
  const closed = trips.find(t => t.id === 15)!.scheduledDepartures.find(d => d.id === "15-7")!;
  const offer = { kind: "budget" as const, gapEur: 29, departure: closed, trip, changes: { budgetEur: 829 } };
  const cases = [
    { ...blank, filters, answer: "Bali departs 7 January 2027." },
    { ...blank, filters, alternatives: [offer] },
    { ...blank, filters: initial, exactMatches: [{ ...trip, departures: [...trip.departures, closed] }] },
  ];
  for (const result of cases) assert.ok(grade({ expected: result.filters }, result).some(i => i.blocker === "15-7"));
  assert.deepEqual(grade({ expected: initial }, { ...blank, answer: "Bali, 3-10 February at €929." }), []);
});

test("a provider outage and an application interruption are distinct and the remaining steps stay unrun", async () => {
  const turns = [
    await replay({ id: "outage", steps: [{ question: "Bali?", script: [], expected: initial }, manual] }),
    await replay({ id: "unexpected-success", steps: [{
      question: "Bali?", script: ["[TRIP] Bali."], expected: initial, interruption: "provider",
    }] }),
  ];
  const summary = summarize(turns);
  assert.equal(summary.failuresByStage.provider, 1);
  assert.equal(summary.failuresByStage.application, 1);
  assert.equal(summary.skippedSteps, 1);
  assert.equal(summary.passed, 0);
});

test("missing live credentials skip requested work without calling the gateway", async t => {
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = { ...env, AI_GATEWAY_API_KEY: "" };
  const report = await runSuite("bali-recovery");
  assert.equal(report.summary.modelCalls, 0);
  assert.equal(report.summary.trials, 0);
  assert.ok(report.unrun.live.includes("bali-recovery"));
  assert.match(report.unrun.reason, /AI_GATEWAY_API_KEY/);
});

test("the live adapter reports usage and cost when a local gateway supplies token counts", async t => {
  const env = process.env;
  const original = globalThis.fetch;
  t.after(() => { process.env = env; globalThis.fetch = original; });
  process.env = { ...env, AI_GATEWAY_API_KEY: "fixture", AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1",
    EVAL_INPUT_USD_PER_MILLION: "1", EVAL_OUTPUT_USD_PER_MILLION: "3" };
  let call = 0;
  globalThis.fetch = async (_, init) => {
    assert.equal(JSON.parse(String(init?.body)).stream_options?.include_usage, true);
    call++;
    const delta = call === 1
      ? { role: "assistant", tool_calls: [{ index: 0, id: "flights", type: "function",
        function: { name: "searchFaqs", arguments: JSON.stringify({ query: "flights", destination: null }) } }] }
      : { role: "assistant", content: "[FAQ 1] Flights are not included." };
    const chunk = { id: "fixture-" + call, object: "chat.completion.chunk", created: 0, model: "fixture" };
    const data = [
      { ...chunk, choices: [{ index: 0, delta, finish_reason: call === 1 ? "tool_calls" : "stop" }] },
      { ...chunk, choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } },
    ];
    return new Response(data.map(c => "data: " + JSON.stringify(c) + "\n\n").join("") + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } });
  };
  const report = await runSuite("flight-policy");
  assert.equal(report.summary.passed, 1);
  assert.equal(report.summary.modelCalls, 2);
  assert.deepEqual(report.summary.usage, { input: 200, output: 20 });
  assert.equal(report.summary.estimatedUSD, 0.00026);
});

test("a price can identify a closed departure and a compromise cannot be advertised as an exact match", () => {
  const expected = { ...initial, query: "Bali", from: "2027-02-01", to: "2027-02-28", budgetEur: 800 };
  const trip = createTripSearch(trips)({ ...expected, budgetEur: 929 })[0];
  const offer = { kind: "budget" as const, gapEur: 129, departure: trip.featuredDeparture, trip, changes: { budgetEur: 929 } };
  const result = { ...blank, filters: expected, alternatives: [offer] };
  assert.ok(grade({ expected }, { ...result, answer: "I recommend Bali at €829." }).some(i => i.blocker === "15-7"));
  assert.ok(grade({ expected }, { ...result, answer: "Bali 15-10 is an exact match." }).some(i => i.blocker === "15-10"));
  assert.deepEqual(grade({ expected }, { ...result, answer: "Bali 15-10 costs €129 extra." }), []);
});

test("the search and follow-up survive a failing trace callback with no extra updates", async t => {
  const scenario = scenarios.find(s => s.id === "manual-clear")!;
  const baseline = await replay(scenario);
  const warn = t.mock.method(console, "warn", () => {});
  let exports = 0;
  const failing = await replay(scenario, { exportTrace() {
    exports++;
    throw new Error("Simulated export failure");
  } });
  assert.ok(exports > 0);
  assert.ok(warn.mock.calls.some(c => String(c.arguments[0]).includes("Simulated export failure")));
  const outcomes = (trial: typeof failing) => trial.turns.map(({ featured, filters, issues, updates }) =>
    ({ featured, filters, issues, updates }));
  assert.deepEqual(outcomes(failing), outcomes(baseline));
  assert.deepEqual(failing.turns.map(s => s.updates), [0, 1, 0, 1]);
});

test("incorrect, missing or unsolicited cards fail presentation independently of search and state", () => {
  const featuredDeparture = trips.find(t => t.id === 15)!.scheduledDepartures.find(d => d.id === "15-9")!;
  const shown = [{ filters: initial, trips: [{ id: 15, featuredDeparture }] }];
  const step = { expected: initial, shown: ["15-9"] };
  assert.deepEqual(grade(step, { ...blank, shown }), []);
  assert.deepEqual(grade(step, blank).map(i => i.stage), ["presentation"]);
  for (const want of [[], ["15-10"]]) {
    assert.deepEqual(grade({ ...step, shown: want }, { ...blank, shown }).map(i => i.stage), ["presentation"]);
  }
  const closed = trips.find(t => t.id === 15)!.scheduledDepartures.find(d => d.id === "15-7")!;
  assert.ok(grade(step, { ...blank, shown: [{ filters: initial, trips: [{ id: 15, featuredDeparture: closed }] }] })
    .some(i => i.blocker === "15-7"));
});

test("a priced Bali list only passes presentation when the agent calls showTrips", async () => {
  const expected = { ...initial, query: "Bali", from: "2027-01-01", to: "2027-01-31", budgetEur: 1000 };
  const reply = "1. " + trips.find(t => t.id === 15)!.title + " – from €879.";
  for (const explicit of [false, true]) {
    const script = [
      { name: "searchTrips", args: {} },
      ...(explicit ? [{ name: "showTrips", resultIndex: 0, args: { tripIds: [15] } }] : []),
      reply,
    ];
    const trial = await replay({ id: "bali-presentation", steps: [
      { edit: expected, expected },
      { question: "Show me Bali.", script, expected, shown: ["15-9"] },
    ] });
    assert.deepEqual(trial.turns[1].issues.map(issue => issue.stage), explicit ? [] : ["presentation"]);
    assert.deepEqual(summarize([trial]).checks.presentation, { passed: explicit ? 1 : 0, total: 1 });
  }
});
