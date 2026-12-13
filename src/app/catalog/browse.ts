import { addMonths, endOfMonth, formatISO, parseISO, startOfMonth } from "date-fns";

export type Departure = {
  id: string;
  startingDate: string;
  endingDate: string;
  priceEur: number;
  salesStatus: string;
  seatsLeft: number;
  ageBand: string;
};

export type Mood = "party" | "relax" | "nature" | "culture" | "history";

export type BrowseTrip = {
  id: number;
  title: string;
  destinationLabel: string;
  destination: string;
  description: string;
  itinerary: readonly { day: number; title: string; highlights: readonly string[] }[];
  moods: Record<Mood, number>;
  url: string;
  shortDescription: string;
  numberOfDays: number;
  scheduledDepartures: readonly Departure[];
};

const openSales = new Set([
  "PLANNED",
  "ALMOST_CONFIRMED",
  "CONFIRMED",
  "ALMOST_FULL",
]);

export type BrowseFilters = {
  partySize: number;
  referenceDate: string;
  dateMode?: "window" | "departure";
  relativeDates?: "this-month" | "next-month";
  from?: string;
  to?: string;
  budgetEur?: number;
  budgetScope?: "person" | "party";
  feature?: "cheapest" | "earliest";
};

export function resolveDates({ referenceDate, relativeDates, from, to }: BrowseFilters) {
  if (!relativeDates) return { from, to };
  const month = addMonths(parseISO(referenceDate), relativeDates === "next-month" ? 1 : 0);
  return {
    from: formatISO(startOfMonth(month), { representation: "date" }),
    to: formatISO(endOfMonth(month), { representation: "date" }),
  };
}

export function browseTrips(
  trips: readonly BrowseTrip[],
  filters: BrowseFilters,
) {
  const { partySize, referenceDate, dateMode, budgetEur, budgetScope, feature } = filters;
  const { from, to } = resolveDates(filters);
  const travelersToPrice = budgetScope === "party" ? partySize : 1;
  return trips.flatMap(({ scheduledDepartures, ...trip }) => {
    const departures = scheduledDepartures
      .filter(
        (departure) =>
          departure.startingDate > referenceDate &&
          (!from || departure.startingDate >= from) &&
          (!to || (dateMode === "departure" ? departure.startingDate : departure.endingDate) <= to) &&
          (budgetEur === undefined || departure.priceEur * travelersToPrice <= budgetEur) &&
          departure.seatsLeft > 0 &&
          departure.seatsLeft >= partySize &&
          openSales.has(departure.salesStatus),
      )
      .sort((a, b) => {
        const date = a.startingDate.localeCompare(b.startingDate);
        const price = a.priceEur - b.priceEur;
        return feature === "earliest" ? date || price : price || date;
      });

    const [featuredDeparture] = departures;
    return featuredDeparture ? [{ ...trip, departures, featuredDeparture }] : [];
  });
}

export type BrowsableTrip = ReturnType<typeof browseTrips>[number];
