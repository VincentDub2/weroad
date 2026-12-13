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
    destination: "Italy",
    description: "Test itinerary",
    itinerary: [],
    moods: { party: 0, relax: 0, nature: 0, culture: 0, history: 0 },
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

const january = {
  referenceDate,
  partySize: 1,
  from: "2027-01-01",
  to: "2027-01-31",
  budgetEur: 1000,
};

test("Bali in January under €1,000 features the cheapest or the earliest eligible departure", () => {
  const bali = trips.filter(({ id }) => id === 15);
  const [trip] = browseTrips(bali, january);
  assert.equal(trip.featuredDeparture.id, "15-9");
  assert.equal(trip.featuredDeparture.priceEur, 879);
  assert.deepEqual(trip.departures.map(({ id }) => id), ["15-9", "15-8", "15-6"]);
  const [earliest] = browseTrips(bali, { ...january, feature: "earliest" });
  assert.equal(earliest.featuredDeparture.id, "15-6");
});

test("the €879 Bali departure fits exactly at €1,758 for two travelers", () => {
  const bali = trips.filter(({ id }) => id === 15);
  const two = { ...january, partySize: 2 };
  assert.equal(browseTrips(bali, two)[0].departures.length, 3);
  const group = { ...two, budgetScope: "party" as const, budgetEur: 1758 };
  assert.deepEqual(browseTrips(bali, group)[0].departures.map(({ id }) => id), ["15-9"]);
  assert.deepEqual(browseTrips(bali, { ...group, budgetEur: 1757 }), []);
});

test("Costa Rica 13-7 leaves in December but returns outside the travel window", () => {
  const costaRica = trips.filter(({ id }) => id === 13);
  const december = { referenceDate, partySize: 1, from: "2026-12-01", to: "2026-12-31" };
  const [wholeTrip] = browseTrips(costaRica, december);
  assert.deepEqual(wholeTrip.departures.map(({ id }) => id), ["13-5"]);
  const [leaving] = browseTrips(costaRica, { ...december, dateMode: "departure" });
  assert.deepEqual(leaving.departures.map(({ id }) => id), ["13-5", "13-7"]);
});

test("dates and price must fit the same departure, including both boundaries", () => {
  const options = [trip(1, [
    departure("in-window", { priceEur: 601 }),
    departure("affordable", { startingDate: "2026-10-18", endingDate: "2026-10-21" }),
  ])];
  const window = { referenceDate, partySize: 1, from: "2026-10-17", to: "2026-10-20" };
  assert.deepEqual(browseTrips(options, { ...window, budgetEur: 600 }), []);
  assert.equal(browseTrips(options, { ...window, budgetEur: 601 })[0].featuredDeparture.id, "in-window");
});

test("next month follows the reference date across the new year", () => {
  const bali = trips.filter(({ id }) => id === 15);
  const filters = { partySize: 1, relativeDates: "next-month" as const };
  const [december] = browseTrips(bali, { ...filters, referenceDate: "2026-12-03" });
  assert.equal(december.featuredDeparture.id, "15-9");
  const [january] = browseTrips(bali, { ...filters, referenceDate: "2027-01-01" });
  assert.deepEqual(january.departures.map(({ id }) => id), ["15-10"]);
});
