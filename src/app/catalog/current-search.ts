import { normalize } from "@/lib/bm25";
import { browseTrips, exclude, type Exclusions, type BrowseFilters, type BrowseTrip, type Mood } from "./browse";
import { createTripIndex } from "./retrieval";

export type CurrentSearch = BrowseFilters & {
  query?: string;
  mood?: Mood;
  requiredActivities?: string[];
};

export function createTripSearch(trips: readonly BrowseTrip[]) {
  const retrieve = createTripIndex(trips);

  return (filters: CurrentSearch, exclusions?: Exclusions) => {
    const query = normalize(filters.query?.trim() ?? "");
    const matches = query ? retrieve(query) : undefined;
    // A named destination is more specific than an incidental mention elsewhere.
    const destinations = query ? trips.filter(trip =>
      normalize(trip.destination) === query || normalize(trip.destinationLabel) === query
    ) : [];
    const candidates = !matches ? trips : trips.filter(trip => {
      if (matches.has(trip.id) && (!destinations.length || destinations.includes(trip))) return true;
      return exclude(exclusions, "query", trip.scheduledDepartures.length);
    });

    return browseTrips(candidates, filters, exclusions).map(trip => {
      const match = matches?.get(trip.id);
      // Mood contributes at most one point alongside the best BM25 passage.
      const preference = filters.mood ? trip.moods[filters.mood] / 100 : 0;
      const score = (match?.score ?? 0) + preference;
      return { ...trip, score, excerpts: match?.excerpts ?? [] };
    }).sort((a, b) => b.score - a.score);
  };
}

export type TripResult = ReturnType<ReturnType<typeof createTripSearch>>[number] & {
  activityEvidence?: { activity: string; source: string; text: string }[];
};
