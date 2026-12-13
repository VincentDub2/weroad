import assert from "node:assert/strict";
import { test } from "node:test";
import { searchWithActivityChecks } from "./activity-checks";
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

test("inspection counts each excluded departure once, including missing activity evidence", () => {
  const filters = { ...initial, query: "Thailand", partySize: 4 };
  const counts = {};
  const matches = search(filters, counts);
  assert.deepEqual(matches.flatMap(t => t.departures.map(d => d.id)), ["19-3"]);
  assert.deepEqual(counts, { query: 490, closed: 7, soldOut: 1, seats: 1 });

  const withActivity = {};
  const required = { ...filters, requiredActivities: ["cooking class"] };
  assert.deepEqual(searchWithActivityChecks(search, required, [], withActivity), []);
  assert.deepEqual(withActivity, { query: 490, closed: 7, soldOut: 1, seats: 1, activity: 1 });
});
