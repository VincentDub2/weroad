import { tool } from "langchain";
import { z } from "zod";
import { searchWithAlternatives } from "@/app/catalog/alternatives";
import { browseTrips, resolveDates } from "@/app/catalog/browse";
import { createTripSearch, type CurrentSearch, type TripResult } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import type { ChatEvent } from "./chat-events";
import { applySearchChanges, searchChangesSchema } from "./search-context";

const search = createTripSearch(trips);

function summarize(trips: TripResult[]) {
  return trips.slice(0, 3).map(({ id, title, featuredDeparture, excerpts }) => ({
    id, title, featuredDeparture, excerpts: excerpts.slice(0, 3),
  }));
}

export function tripTools(initialSearch: CurrentSearch, emit: (event: ChatEvent) => void, requireTime: () => void) {
  let current = initialSearch;

  const explore = tool(
    (changes) => {
      const proposed = applySearchChanges(current, changes);
      if (!proposed) return { error: "Use valid dates and a valid range." };
      if (proposed.partySize < current.partySize) {
        return { error: "Explore options with enough seats for the current party." };
      }
      const { exactMatches: results, alternatives } = searchWithAlternatives(search, proposed);
      emit({ type: "tool_result", tool: "searchTrips", count: results.length });
      return { filters: proposed, results: summarize(results), count: results.length, alternatives };
    },
    {
      name: "searchTrips",
      description: "Explore up to three top-ranked trips. Uses the current search plus optional hypothetical changes. Pass {} to explore the current search. This never updates the traveler's search. Null temporarily clears an optional filter. Use YYYY-MM-DD or a relative month preset, not both.",
      schema: searchChangesSchema,
    },
  );

  const details = tool(
    ({ tripId }) => {
      const trip = trips.find(({ id }) => id === tripId);
      if (!trip) return { error: "Unknown trip ID." };
      const { id, title, description, itinerary, url } = trip;
      const [available] = browseTrips([trip], current);
      const departures = available?.departures ?? [];
      emit({ type: "tool_result", tool: "getTripDetails", count: departures.length });
      return { id, title, description, itinerary, url, departures };
    },
    {
      name: "getTripDetails",
      description: "Look up source itinerary evidence and all eligible departures for a trip ID returned by searchTrips or updateSearchFilters. Departures respect the current search dates, budget and party size.",
      schema: z.strictObject({ tripId: z.number().int().positive() }),
    },
  );

  const update = tool(
    ({ changes }) => {
      const filters = applySearchChanges(current, changes);
      if (!filters || !Object.keys(changes).length) {
        return { error: "Provide at least one valid filter change. The current search is unchanged." };
      }
      const { exactMatches: results, alternatives } = searchWithAlternatives(search, filters);
      requireTime();
      current = filters;
      emit({ type: "search_updated", filters, results });
      emit({ type: "tool_result", tool: "updateSearchFilters", count: results.length });
      return { filters, results: summarize(results), count: results.length, alternatives };
    },
    {
      name: "updateSearchFilters",
      description: "Change the current search only when the latest traveler message explicitly requests it. Supply only changed fields. Omitted filters survive, and null explicitly clears an optional filter. Use YYYY-MM-DD or a relative month preset, not both. For replacing a month, supply both start (from) and end (to). Dates are inclusive.",
      schema: z.strictObject({ changes: searchChangesSchema }),
    },
  );

  return { tools: [explore, details, update], dates: resolveDates(initialSearch) };
}
