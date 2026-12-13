import assert from "node:assert/strict";
import { test } from "node:test";
import { createTripSearch } from "./current-search";
import { referenceDate, trips } from "./sample-catalog";

const search = createTripSearch(trips);
const initial = { referenceDate, partySize: 1 };

test("an exact destination narrows the catalog before applying departure filters", () => {
  const january = { ...initial, from: "2027-01-01", to: "2027-01-31", query: " Bali " };
  const results = search({ ...january, budgetEur: 1000 });
  assert.deepEqual(results.map(trip => trip.featuredDeparture.id), ["15-9"]);
  assert.match(results[0].excerpts[0].text, /Bali/i);
  assert.deepEqual(search({ ...january, budgetEur: 878 }), []);
  assert.deepEqual(search({ ...initial, query: "costa rica" }).map(trip => trip.id), [13]);
});

test("preferring nature reorders eligible trips without removing any", () => {
  const all = search(initial);
  const preferred = search({ ...initial, mood: "nature" });
  assert.equal(preferred[0].moods.nature, 100);
  assert.notEqual(preferred[0].id, all[0].id);
  assert.deepEqual(new Set(preferred.map(trip => trip.id)), new Set(all.map(trip => trip.id)));
});
