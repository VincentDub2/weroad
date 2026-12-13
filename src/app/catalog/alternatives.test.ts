import assert from "node:assert/strict";
import { test } from "node:test";
import { searchWithAlternatives } from "./alternatives";
import { createTripSearch, type CurrentSearch } from "./current-search";
import { referenceDate, trips } from "./sample-catalog";

const search = createTripSearch(trips);
const february: CurrentSearch = {
  query: "Bali",
  from: "2027-02-01",
  to: "2027-02-28",
  referenceDate,
  partySize: 1,
  budgetEur: 800,
};

test("Bali in February offers a €129 budget increase without changing the current search", () => {
  const { exactMatches, alternatives } = searchWithAlternatives(search, february);
  assert.deepEqual(exactMatches, []);
  const offer = alternatives.find(offer => offer.kind === "budget");
  assert.ok(offer);
  assert.equal(offer.departure.id, "15-10");
  assert.equal(offer.departure.priceEur, 929);
  assert.equal(offer.gapEur, 129);
  assert.equal(february.budgetEur, 800);

  assert.deepEqual(offer.changes, { budgetEur: 929 });
  const accepted = searchWithAlternatives(search, { ...february, ...offer.changes });
  assert.deepEqual(accepted.exactMatches.map(trip => trip.featuredDeparture.id), ["15-10"]);
  assert.deepEqual(accepted.alternatives, []);
});

test("the closest date compromise preserves the destination and budget", () => {
  const filters = { ...february, budgetEur: 900 };
  const { exactMatches, alternatives } = searchWithAlternatives(search, filters);
  assert.deepEqual(exactMatches, []);
  const offer = alternatives.find(offer => offer.kind === "dates");
  assert.ok(offer);
  assert.equal(offer.departure.id, "15-9");
  assert.equal(offer.earlierDays, 12);
  assert.equal(offer.laterDays, 0);
  assert.deepEqual(offer.changes, { relativeDates: undefined, from: "2027-01-20", to: "2027-02-28" });
  assert.deepEqual(search({ ...filters, ...offer.changes }).map(trip => trip.featuredDeparture.id), ["15-9"]);
});

test("date compromises expand only the boundaries required by the date mode", () => {
  const filters = { ...february, from: "2027-02-04", to: "2027-02-05", budgetEur: 929 };
  const offer = searchWithAlternatives(search, filters).alternatives[0];
  assert.equal(offer.kind, "dates");
  assert.equal(offer.earlierDays, 1);
  assert.equal(offer.laterDays, 5);
  assert.deepEqual(search({ ...filters, ...offer.changes }).map(trip => trip.featuredDeparture.id), ["15-10"]);

  const departureOnly = { ...filters, dateMode: "departure" } as const;
  const departureOffer = searchWithAlternatives(search, departureOnly).alternatives[0];
  assert.equal(departureOffer.kind, "dates");
  assert.equal(departureOffer.earlierDays, 1);
  assert.equal(departureOffer.laterDays, 0);
  assert.equal(departureOffer.changes.to, "2027-02-05");
  assert.deepEqual(search({ ...departureOnly, ...departureOffer.changes }).map(trip => trip.featuredDeparture.id), ["15-10"]);
});

test("budget compromises use the whole party price when requested", () => {
  const filters = { ...february, partySize: 2, budgetScope: "party", budgetEur: 1600 } as const;
  const offer = searchWithAlternatives(search, filters).alternatives[0];
  assert.equal(offer.kind, "budget");
  assert.equal(offer.gapEur, 258);
  assert.deepEqual(offer.changes, { budgetEur: 1858 });
  assert.deepEqual(search({ ...filters, ...offer.changes }).map(trip => trip.featuredDeparture.id), ["15-10"]);
});

test("closed departures with enough seats and open departures without enough seats cannot be alternatives", () => {
  const bali = trips.find(trip => trip.id === 15);
  assert.ok(bali);
  const available = bali.scheduledDepartures.find(departure => departure.id === "15-10");
  assert.ok(available);
  const withUnavailable = createTripSearch([{
    ...bali,
    scheduledDepartures: [
      available,
      { ...available, id: "closed", seatsLeft: 20, priceEur: 815, salesStatus: "NOT_AVAILABLE" },
      { ...available, id: "waiting", seatsLeft: 20, priceEur: 810, salesStatus: "WAITING_LIST" },
      { ...available, id: "started", seatsLeft: 20, priceEur: 790, startingDate: referenceDate },
      { ...available, id: "too-small", seatsLeft: 1, priceEur: 825 },
    ],
  }]);
  const result = searchWithAlternatives(withUnavailable, { ...february, partySize: 2 });
  assert.deepEqual(result.alternatives.map(offer => offer.departure.id), ["15-10"]);
  assert.deepEqual(searchWithAlternatives(withUnavailable, { ...february, partySize: 13 }), {
    exactMatches: [],
    alternatives: [],
  });
});
