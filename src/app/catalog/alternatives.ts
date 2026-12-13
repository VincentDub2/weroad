import { differenceInCalendarDays, parseISO } from "date-fns";
import { resolveDates, type Departure, type Exclusions } from "./browse";
import type { createTripSearch, CurrentSearch, TripResult } from "./current-search";

type Candidate = {
  trip: Pick<TripResult, "id" | "title">;
  departure: Departure;
};

export type Alternative = Candidate & (
  | { kind: "budget"; gapEur: number; changes: { budgetEur: number } }
  | {
    kind: "dates";
    earlierDays: number;
    laterDays: number;
    changes: Pick<CurrentSearch, "from" | "to" | "relativeDates">;
  }
);

type TripSearch = ReturnType<typeof createTripSearch>;

export function searchWithAlternatives(search: TripSearch, filters: CurrentSearch, exclusions?: Exclusions) {
  const exactMatches = search(filters, exclusions);
  const alternatives: Alternative[] = [];
  if (exactMatches.length) return { exactMatches, alternatives };

  if (filters.budgetEur !== undefined) {
    const budgetEur = filters.budgetEur;
    const travelers = filters.budgetScope === "party" ? filters.partySize : 1;
    let closest: Extract<Alternative, { kind: "budget" }> | undefined;
    for (const { id, title, departures } of search({ ...filters, budgetEur: undefined })) {
      for (const departure of departures) {
        const price = departure.priceEur * travelers;
        const gapEur = price - budgetEur;
        if (!closest || gapEur < closest.gapEur) {
          closest = { kind: "budget", trip: { id, title }, departure, gapEur, changes: { budgetEur: price } };
        }
      }
    }
    if (closest) alternatives.push(closest);
  }

  const { from, to } = resolveDates(filters);
  if (from || to) {
    let closest: Extract<Alternative, { kind: "dates" }> | undefined;
    for (const { id, title, departures } of search({ ...filters, relativeDates: undefined, from: undefined, to: undefined })) {
      for (const departure of departures) {
        const lastDate = filters.dateMode === "departure" ? departure.startingDate : departure.endingDate;
        const earlierDays = from ? Math.max(0, differenceInCalendarDays(parseISO(from), parseISO(departure.startingDate))) : 0;
        const laterDays = to ? Math.max(0, differenceInCalendarDays(parseISO(lastDate), parseISO(to))) : 0;
        if (!closest || earlierDays + laterDays < closest.earlierDays + closest.laterDays) {
          closest = {
            kind: "dates",
            trip: { id, title },
            departure,
            earlierDays,
            laterDays,
            changes: {
              relativeDates: undefined,
              from: earlierDays ? departure.startingDate : from,
              to: laterDays ? lastDate : to,
            },
          };
        }
      }
    }
    if (closest) alternatives.push(closest);
  }

  return { exactMatches, alternatives };
}
