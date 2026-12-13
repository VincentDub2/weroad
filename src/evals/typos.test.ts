import assert from "node:assert/strict";
import { test } from "node:test";
import { compareTypos, retrieveActivity } from "./typos";

const report = compareTypos();

test("correcting a misspelled class recovers evidence but adds misleading candidates", () => {
  const result = report.rows.find(row => row.id === "class-typo")!;
  assert.equal(result.bm25.query, "cookng clas");
  assert.deepEqual(result.bm25.candidates, []);
  assert.equal(result.corrected.query, "cooking class");
  assert.deepEqual(result.corrected.supported, [13, 15, 19]);
  assert.deepEqual(result.corrected.falsePositives, [24, 40, 50]);
});

test("the nine first queries count trips separately from supporting passages and known negatives", () => {
  const { rows, summary, referenceDate } = report;
  assert.equal(referenceDate, "2026-10-16");
  assert.equal(rows.length, 9);
  assert.deepEqual(summary.bm25, { hits: 14, supported: 12, positives: 22, falsePositives: 8, negatives: 15, unjudged: 40 });
  assert.deepEqual(summary.corrected, { hits: 18, supported: 16, positives: 22, falsePositives: 11, negatives: 15, unjudged: 44 });
  for (const row of rows.filter(r => !r.id.endsWith("-typo"))) {
    assert.deepEqual(row.corrected, row.bm25);
  }
  const paraphrase = rows.find(r => r.id === "class-paraphrase")!;
  assert.deepEqual(paraphrase.bm25.hits, [13, 15]);
  assert.deepEqual(paraphrase.bm25.supported, []);
  const us = rows.find(r => r.id === "swim-us")!;
  const uk = rows.find(r => r.id === "swim-uk")!;
  assert.deepEqual(us.corrected.supported, [19]);
  assert.deepEqual(uk.corrected.supported, [13]);
  const typo = rows.find(r => r.id === "swim-typo")!;
  assert.equal(typo.corrected.query, "snorkeling");
  assert.deepEqual(typo.corrected.falsePositives, []);
  assert.equal(typo.corrected.unjudged.length, 4);
});

test("the benchmark times both methods equally for every first query", () => {
  const { rows, latency } = report;
  for (const method of ["bm25", "corrected"] as const) {
    assert.equal(latency[method].samples, rows.length * latency.rounds);
    assert.ok(latency[method].p50Ms > 0);
    assert.ok(latency[method].p95Ms >= latency[method].p50Ms);
    assert.ok(rows.every(row => row.latency[method].samples === latency.rounds));
  }
});

test("one missing, extra or substituted letter recovers kayaking without guessing ambiguous words", () => {
  for (const typo of ["kayakin", "kayakingg", "kayakimg"]) {
    const { query, results } = retrieveActivity(typo, "corrected");
    assert.equal(query, "kayaking");
    assert.ok(results.some(row => row.tripId === 13));
  }
  // Both "class" and "crash" are a single substitution away from "clash".
  for (const word of ["clash", "kay", "kyaaking", "kayak2ng"]) {
    assert.equal(retrieveActivity(word, "corrected").query, word);
  }
});

test("scripted reformulations count each candidate once across a probe", () => {
  for (const method of ["bm25", "corrected"] as const) {
    const total = report.cumulative[method];
    assert.equal(total.positives, 22);
    assert.equal(total.hits, 22);
    assert.equal(total.supported, 22);
    assert.equal(total.falsePositives, 15);
    const row = report.rows.find(r => r.id === "swim-typo")!.cumulative[method];
    assert.deepEqual(row.supported, [13, 19]);
    assert.equal(row.candidates.length, new Set(row.candidates).size);
  }
});
