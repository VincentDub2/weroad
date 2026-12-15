import { cookingClassCases } from "@/app/catalog/cooking-class-cases";
import { createTripIndex, tripPassages } from "@/app/catalog/retrieval";
import { trips } from "@/app/catalog/sample-catalog";
import { tokenize } from "@/lib/bm25";
import { labeledTripIds, recall } from "./grade";
import { initial, probes } from "./scenarios";

const eligible = /^[a-z]{4,}$/;
const vocabulary = new Set(trips.flatMap(tripPassages)
  .flatMap(p => tokenize(p.parts.join(" "))).filter(word => eligible.test(word)));

// Only unknown tokens reach this check. Skip the first difference and compare suffixes.
function oneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

function correct(query: string) {
  return query.replace(/[a-z0-9]+/gi, word => {
    const [token] = tokenize(word);
    if (!token || !eligible.test(token) || vocabulary.has(token)) return word;
    let match: string | undefined;
    for (const candidate of vocabulary) {
      if (!oneEdit(token, candidate)) continue;
      if (match) return word;
      match = candidate;
    }
    return match ?? word;
  });
}

// Trip 50's overview offers a merengue and bachata class. Other unlabeled
// candidates stay unjudged, including those outside the snorkeling cohort.
const classNegatives = [...new Set([
  ...cookingClassCases.filter(row => !row.confirmsClass).map(row => row.tripId), 50,
])];

type Method = "bm25" | "corrected";

const retrieve = createTripIndex(trips);

export function retrieveActivity(input: string, method: Method) {
  const query = method === "bm25" ? input : correct(input);
  return { query, results: Array.from(retrieve(query), ([tripId, { excerpts }]) => ({ tripId, excerpts: excerpts.slice(0, 3) })) };
}

function score(activity: string, searches: ReturnType<typeof retrieveActivity>[], positives: number[], negatives: number[]) {
  const results = searches.map(search => search.results);
  const candidates = [...new Set(results.flat().map(row => row.tripId))];
  const { missing } = recall(activity, results);
  return {
    candidates,
    hits: positives.filter(id => candidates.includes(id)),
    supported: positives.filter(id => !missing.includes(id)),
    falsePositives: negatives.filter(id => candidates.includes(id)),
    unjudged: candidates.filter(id => !positives.includes(id) && !negatives.includes(id)),
  };
}

function percentiles(times: number[]) {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (p: number) => sorted[Math.ceil(sorted.length * p) - 1];
  return { samples: times.length, p50Ms: at(0.5), p95Ms: at(0.95) };
}

export function compareTypos() {
  const warmup = 20;
  const rounds = 100;
  const inputs = probes.map(([id, activity, queries]) => ({
    id, activity, queries, times: { bm25: [] as number[], corrected: [] as number[] },
  }));
  for (let round = -warmup; round < rounds; round++) {
    // Alternate which method runs first. Time correction and retrieval, never grading.
    const order: Method[] = round % 2 ? ["corrected", "bm25"] : ["bm25", "corrected"];
    for (const { queries, times } of inputs) {
      for (const method of order) {
        const start = performance.now();
        retrieveActivity(queries[0], method);
        const ms = performance.now() - start;
        if (round >= 0) times[method].push(ms);
      }
    }
  }

  const rows = inputs.map(({ id, activity, queries, times }) => {
    const positives = labeledTripIds(activity);
    const negatives = activity === "cooking class" ? classNegatives : [];
    function evaluate(method: Method) {
      const searches = queries.map(query => retrieveActivity(query, method));
      return {
        first: { query: searches[0].query, ...score(activity, [searches[0]], positives, negatives) },
        cumulative: { queries: searches.map(s => s.query), ...score(activity, searches, positives, negatives) },
      };
    }
    const bm25 = evaluate("bm25");
    const corrected = evaluate("corrected");
    return {
      id, activity, positives, negatives,
      bm25: bm25.first, corrected: corrected.first,
      cumulative: { bm25: bm25.cumulative, corrected: corrected.cumulative },
      latency: { bm25: percentiles(times.bm25), corrected: percentiles(times.corrected) },
    };
  });
  function summarize(method: Method, cumulative = false) {
    const totals = { hits: 0, supported: 0, positives: 0, falsePositives: 0, negatives: 0, unjudged: 0 };
    for (const row of rows) {
      const result = (cumulative ? row.cumulative : row)[method];
      totals.positives += row.positives.length;
      totals.negatives += row.negatives.length;
      totals.hits += result.hits.length;
      totals.supported += result.supported.length;
      totals.falsePositives += result.falsePositives.length;
      totals.unjudged += result.unjudged.length;
    }
    return totals;
  }
  return {
    referenceDate: initial.referenceDate, catalogSize: trips.length, node: process.version, rows,
    latency: {
      warmup, rounds,
      bm25: percentiles(inputs.flatMap(t => t.times.bm25)),
      corrected: percentiles(inputs.flatMap(t => t.times.corrected)),
    },
    summary: { bm25: summarize("bm25"), corrected: summarize("corrected") },
    cumulative: { bm25: summarize("bm25", true), corrected: summarize("corrected", true) },
  };
}
