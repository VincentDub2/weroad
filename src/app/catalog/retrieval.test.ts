import assert from "node:assert/strict";
import { test } from "node:test";
import { createTripIndex } from "./retrieval";
import { cookingClassCases } from "./cooking-class-cases";
import { trips } from "./sample-catalog";

test("a destination search groups overview and itinerary evidence by trip", () => {
  const results = createTripIndex(trips)("Bali");

  assert.deepEqual([...results.keys()], [15]);
  const excerpts = results.get(15)!.excerpts;
  assert.ok(excerpts.some(({ source, text }) => source === "Overview" && text.includes("Bali 360°")));
  assert.ok(excerpts.some(({ source, text }) => source === "Day 1" && text.includes("Welcome to Bali")));
});

test("cooking class ranks explicit evidence ahead of related references without dropping candidates", () => {
  const results = createTripIndex(trips)("cooking class");
  const explicit = cookingClassCases.filter((item) => item.confirmsClass);
  assert.deepEqual(new Set([...results.keys()].slice(0, 3)), new Set(explicit.map((item) => item.tripId)));

  for (const { tripId, source, text } of cookingClassCases) {
    const excerpts = results.get(tripId)?.excerpts;
    assert.ok(excerpts?.some((entry) => entry.source === source && entry.text.includes(text)), text);
  }
});

test("compact quotes preserve both titles and matches deep in a description", () => {
  const results = createTripIndex(trips)("cooking class");
  const excerpt = results.get(40)?.excerpts.find(({ source }) => source === "Overview");
  assert.ok(excerpt && excerpt.text.includes("cooking with local families"));
  assert.ok(excerpt.text.length <= 240);
  const baliTitle = results.get(15)?.excerpts[0].text;
  assert.equal(baliTitle, "Bali 360°: Seminyak, Ubud, Rice Terraces & a Balinese Cooking Class");
});
