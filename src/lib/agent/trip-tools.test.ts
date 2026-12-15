import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createTripSearch } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import type { ChatEvent } from "./chat-events";
import { tripTools } from "./trip-tools";

const initial = { partySize: 1, referenceDate: "2026-10-16" };
const january = { from: "2027-01-01", to: "2027-01-31" };
const search = createTripSearch(trips);

function setup() {
  const events: ChatEvent[] = [];
  const catalog = tripTools(initial, event => events.push(event), new AbortController().signal);
  const [explore, , update] = catalog.tools;
  return { events, explore, update, catalog };
}

test("independent searches group evidence per keyword while the page gets all eligible trips", async () => {
  const { events, update, catalog } = setup();
  const result = await update.invoke({ changes: january, keywords: ["kayaking", "cooking class", "Kayaking"] });
  assert.ok("results" in result);
  const page = search({ ...initial, ...january });
  const change = events.find(event => event.type === "search_updated");
  assert.deepEqual(change?.results, page);
  assert.deepEqual(change?.filters, { ...initial, ...january });
  assert.equal(catalog.context().availableTripCount, page.length);
  assert.equal(result.availableTripCount, page.length);
  assert.equal(result.candidateCount, 5);
  const [first] = result.results;
  assert.equal(first.id, 13);
  assert.match(first.ref, /^\[trip:r.+\]$/);
  assert.deepEqual(first.evidence.map(group => group.keyword), ["kayaking", "cooking class"]);
  assert.match(JSON.stringify(first.evidence[0]), /kayaking/i);
  assert.match(JSON.stringify(first.evidence[1]), /cooking class/i);
  assert.deepEqual(result.results.find(trip => trip.id === 15)?.evidence[0].excerpts, []);
});

test("a semantic miss can be explored beyond a budget without persisting the relaxation", async () => {
  const { events, update, explore, catalog } = setup();
  const keywords = ["kayaking"];
  const miss = await update.invoke({ changes: { ...january, budgetEur: 1600 }, keywords });
  assert.ok("results" in miss);
  assert.ok(miss.availableTripCount > 0);
  assert.equal(miss.candidateCount, 0);
  assert.deepEqual(miss.results, []);
  const recovery = await explore.invoke({ changes: { budgetEur: null }, keywords });
  assert.ok("results" in recovery);
  assert.equal(recovery.results[0].id, 13);
  assert.equal(recovery.results[0].featuredDeparture.priceEur, 2679);
  assert.equal(catalog.context().budgetEur, 1600);
  assert.equal(events.filter(event => event.type === "search_updated").length, 1);
});

test("explicit cheapest compares all eligible trips before limiting the recommendations", async () => {
  const { explore } = setup();
  const changes = { ...january, feature: "cheapest" as const, partySize: 2 };
  const page = search({ ...initial, ...changes });
  for (const keywords of [[], ["nature"]]) {
    const result = await explore.invoke({ changes, keywords });
    assert.ok("results" in result);
    assert.ok(result.candidateCount > result.results.length);
    const eligible = keywords.length ? search({ ...initial, ...changes, query: "nature" }) : page;
    const prices = eligible.map(t => t.featuredDeparture.priceEur).sort((a, b) => a - b);
    assert.deepEqual(result.results.map(t => t.featuredDeparture.priceEur), prices.slice(0, result.results.length));
    assert.ok(result.results.every(t => t.featuredDeparture.seatsLeft >= 2));
  }
});

test("keyword hits cannot bypass closed sales, budget scope or the party seat check", async () => {
  const { update, explore, catalog } = setup();
  const keywords = ["cooking class"];
  const changes = { query: "Bali", ...january, partySize: 2, budgetScope: "party" as const, budgetEur: 1758 };
  const found = await update.invoke({ changes, keywords });
  assert.ok("results" in found);
  assert.deepEqual(found.results.map(t => t.featuredDeparture.id), ["15-9"]);
  for (const change of [{ budgetEur: 1757 }, { partySize: 100 }, { from: "2027-01-07", to: "2027-01-14" }]) {
    const result = await explore.invoke({ changes: change, keywords });
    assert.ok("results" in result);
    assert.deepEqual(result.results, []);
  }
  assert.ok("error" in await explore.invoke({ changes: { partySize: 1 }, keywords }));
  assert.equal(catalog.context().partySize, 2);
});
