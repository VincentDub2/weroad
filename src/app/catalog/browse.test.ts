import assert from "node:assert/strict";
import { test } from "node:test";
import { browseTrips, type BrowseTrip, type Departure } from "./browse";
import { referenceDate, trips } from "./sample-catalog";

function departure(id: string, changes: Partial<Departure> = {}): Departure {
  return {
    id,
    startingDate: "2026-10-17",
    endingDate: "2026-10-20",
    priceEur: 600,
    salesStatus: "CONFIRMED",
    seatsLeft: 4,
    ageBand: "25-35",
    ...changes,
  };
}

function trip(id: number, scheduledDepartures: Departure[]): BrowseTrip {
  return {
    id,
    title: "Test trip",
    destinationLabel: "Test destination",
    url: "https://www.weroad.com/destinations/test",
    shortDescription: "A sample itinerary.",
    numberOfDays: 4,
    scheduledDepartures,
  };
}

test("only upcoming departures with open sales and available seats appear", () => {
  const results = browseTrips([
    trip(1, [
      departure("past", { startingDate: "2026-10-15" }),
      departure("starts-today", { startingDate: "2026-10-16" }),
      departure("sold-out", { salesStatus: "SOLD_OUT", seatsLeft: 0 }),
      departure("waiting", { salesStatus: "WAITING_LIST" }),
      departure("closed-sale", { salesStatus: "NOT_AVAILABLE" }),
      departure("unavailable", { salesStatus: "NOT_AVAILABLE", seatsLeft: 0 }),
      departure("zero-seats", { seatsLeft: 0 }),
      departure("confirmed"),
      departure("planned", { salesStatus: "PLANNED" }),
      departure("almost-confirmed", { salesStatus: "ALMOST_CONFIRMED" }),
      departure("almost-full", { salesStatus: "ALMOST_FULL" }),
    ]),
    trip(2, [departure("closed-trip", { salesStatus: "NOT_AVAILABLE" })]),
  ], { referenceDate: "2026-10-16", partySize: 1 });

  assert.deepEqual(results.map(({ id }) => id), [1]);
  assert.deepEqual(results[0].departures.map(({ id }) => id), [
    "confirmed",
    "planned",
    "almost-confirmed",
    "almost-full",
  ]);
});

test("the cheapest departure featured on the card is also in the available details", () => {
  const results = browseTrips([
    trip(1, [
      departure("more-expensive", { priceEur: 730 }),
      departure("too-small", { seatsLeft: 3, priceEur: 200 }),
      departure("exact-fit", { seatsLeft: 4, priceEur: 420 }),
      departure("cheapest-waiting", { salesStatus: "WAITING_LIST", priceEur: 100 }),
    ]),
  ], { referenceDate: "2026-10-16", partySize: 4 });

  assert.equal(results[0].featuredDeparture.id, "exact-fit");
  assert.deepEqual(results[0].departures.map(({ id }) => id), ["exact-fit", "more-expensive"]);
});

test("moving the reference date removes a departure once it starts", () => {
  const trips = [trip(1, [
    departure("soon", { startingDate: "2026-10-17", priceEur: 440 }),
    departure("later", { startingDate: "2026-10-24", priceEur: 620 }),
  ])];

  assert.equal(browseTrips(trips, { referenceDate: "2026-10-16", partySize: 1 })[0].featuredDeparture.id, "soon");
  assert.equal(browseTrips(trips, { referenceDate: "2026-10-17", partySize: 1 })[0].featuredDeparture.id, "later");
  assert.deepEqual(browseTrips(trips, { referenceDate: "2026-10-24", partySize: 1 }), []);
});

test("the full sample catalog can be browsed with the default date and one traveler", () => {
  assert.equal(referenceDate, "2026-10-16");
  assert.equal(trips.length, 50);
  assert.equal(trips.reduce((total, { scheduledDepartures }) => total + scheduledDepartures.length, 0), 500);
  assert.equal(browseTrips(trips, { referenceDate, partySize: 1 }).length, 50);
});
