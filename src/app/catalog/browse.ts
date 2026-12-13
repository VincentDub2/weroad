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

export const exclusionReasons = ["query", "started", "soldOut", "closed", "seats", "dates", "budget", "activity"] as const;
type Exclusion = typeof exclusionReasons[number];
export type Exclusions = Partial<Record<Exclusion, number>>;

// Count only the first failed condition for each departure.
export function exclude(counts: Exclusions | undefined, reason: Exclusion, count = 1) {
  if (counts) counts[reason] = (counts[reason] ?? 0) + count;
  return false;
}

export function browseTrips(
  trips: readonly BrowseTrip[],
  filters: BrowseFilters,
  exclusions?: Exclusions,
) {
  const { partySize, referenceDate, dateMode, budgetEur, budgetScope, feature } = filters;
  const { from, to } = resolveDates(filters);
  const travelersToPrice = budgetScope === "party" ? partySize : 1;
  return trips.flatMap(({ scheduledDepartures, ...trip }) => {
    const departures = scheduledDepartures
      .filter(departure => {
        if (departure.startingDate <= referenceDate) return exclude(exclusions, "started");
        if (departure.salesStatus === "SOLD_OUT") return exclude(exclusions, "soldOut");
        if (!openSales.has(departure.salesStatus)) return exclude(exclusions, "closed");
        if (departure.seatsLeft < partySize || departure.seatsLeft <= 0) return exclude(exclusions, "seats");
        const lastDate = dateMode === "departure" ? departure.startingDate : departure.endingDate;
        if ((from && departure.startingDate < from) || (to && lastDate > to)) return exclude(exclusions, "dates");
        if (budgetEur !== undefined && departure.priceEur * travelersToPrice > budgetEur) return exclude(exclusions, "budget");
        return true;
      })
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
