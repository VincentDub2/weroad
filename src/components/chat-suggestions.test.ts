import assert from "node:assert/strict";
import { test } from "node:test";
import { searchBadges, suggestedQuestions } from "./chat-suggestions";

const initial = { partySize: 1, referenceDate: "2026-10-16" };

test("badges show the current search without simulation settings or defaults", () => {
  assert.deepEqual(searchBadges(initial), []);
  assert.deepEqual(searchBadges({
    ...initial, query: " Bali ", partySize: 2, mood: "relax", requiredActivities: ["cooking class"],
    relativeDates: "next-month", budgetEur: 1000, budgetScope: "party",
  }), [
    "“Bali”", "Prefer relaxation", "Travel window · 1 Nov 2026 – 30 Nov 2026",
    "2 travelers", "Up to €1,000 total", "Must include cooking class",
  ]);
  assert.deepEqual(searchBadges({ ...initial, dateMode: "departure", from: "2027-01-01", budgetEur: 0 }),
    ["Departure · from 1 Jan 2027", "Up to €0 per person"]);
});

test("each mood and the general fallback offer three distinct questions without inventing filters", () => {
  for (const mood of ["nature", "culture", "history", "party", "relax", undefined] as const) {
    const questions = suggestedQuestions({ ...initial, mood });
    assert.equal(questions.length, 3);
    assert.equal(new Set(questions).size, 3);
    assert.doesNotMatch(questions.join(" "), /€|travelers|my dates|travel window|undefined/);
  }
});

test("nature questions respect the selected budget and date modes", () => {
  const search = { ...initial, mood: "nature", budgetEur: 1000, to: "2027-01-31" } as const;
  const window = suggestedQuestions(search).join(" ");
  assert.match(window, /scenery|hiking|wildlife|outdoors/);
  assert.match(window, /€1,000 per person/);
  assert.match(window, /within my travel window/);
  const departures = suggestedQuestions({ ...search, dateMode: "departure", budgetScope: "party" }).join(" ");
  assert.match(departures, /€1,000 total/);
  assert.match(departures, /departing on my dates/);
  assert.doesNotMatch(departures, /per person|travel window/);
});
