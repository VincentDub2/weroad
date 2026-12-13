import { tool } from "langchain";
import { z } from "zod";
import { searchWithAlternatives } from "@/app/catalog/alternatives";
import { browseTrips, resolveDates } from "@/app/catalog/browse";
import { createTripSearch, type CurrentSearch, type TripResult } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import {
  activityChecksIncomplete, activityReviewsSchema, activityKey, activityNameSchema,
  keepActivityChecks, searchWithActivityChecks, type ActivityChecks,
} from "@/app/catalog/activity-checks";
import { findActivityCandidates, mergeActivityChecks, validateActivityEvidence } from "./activity-evidence";
import type { ChatEvent } from "./chat-events";
import { applySearchChanges, searchChangesSchema } from "./search-context";

const searchCatalog = createTripSearch(trips);

function summarize(trips: TripResult[]) {
  return trips.slice(0, 3).map(({ id, title, featuredDeparture, excerpts, activityEvidence }) => ({
    id, title, featuredDeparture, excerpts: excerpts.slice(0, 3), activityEvidence,
  }));
}

export function tripTools(
  initialSearch: CurrentSearch,
  emit: (event: ChatEvent) => void,
  requireTime: () => void,
  initialChecks: ActivityChecks = [],
) {
  let current = initialSearch;
  let checks = keepActivityChecks(current.requiredActivities, initialChecks);
  const retrievedByActivity = new Map<string, Set<number>>();
  const inspectedTrips = new Set<number>();
  const search = (filters: CurrentSearch) => searchWithActivityChecks(searchCatalog, filters, checks);
  const incomplete = (filters: CurrentSearch) => activityChecksIncomplete(filters.requiredActivities, checks);

  const explore = tool(
    ({ activitySearch, ...changes }) => {
      if (activitySearch) {
        if (Object.keys(changes).length) return { error: "Search for activity evidence without trip filters." };
        const { activity, query } = activitySearch;
        const key = activityKey(activity);
        const candidates = findActivityCandidates(query);
        const retrieved = retrievedByActivity.get(key) ?? new Set<number>();
        for (const { tripId } of candidates) retrieved.add(tripId);
        retrievedByActivity.set(key, retrieved);
        emit({ type: "tool_result", tool: "searchTrips", count: candidates.length });
        return { activity, catalogSize: trips.length, candidates };
      }
      const proposed = applySearchChanges(current, changes);
      if (!proposed) return { error: "Use valid dates and a valid range." };
      if (proposed.partySize < current.partySize) {
        return { error: "Explore options with enough seats for the current party." };
      }
      const { exactMatches: results, alternatives } = searchWithAlternatives(search, proposed);
      emit({ type: "tool_result", tool: "searchTrips", count: results.length });
      return { filters: proposed, results: summarize(results), count: results.length, alternatives, activityChecksIncomplete: incomplete(proposed) };
    },
    {
      name: "searchTrips",
      description: "Explore up to three top-ranked trips. Uses the current search plus optional hypothetical changes. Pass {} to explore the current search. For activity evidence, pass activitySearch with one activity label and a BM25 query. It searches the entire catalog independently of other constraints. Reformulate to check variants. This never updates the traveler's search. Null temporarily clears an optional filter. Use YYYY-MM-DD or a relative month preset, not both.",
      schema: searchChangesSchema.extend({
      activitySearch: z.strictObject({
        activity: activityNameSchema,
        query: z.string().trim().min(1).max(1000),
      }).optional(),
    }),
    },
  );

  const details = tool(
    ({ tripId }) => {
      const trip = trips.find(({ id }) => id === tripId);
      if (!trip) return { error: "Unknown trip ID." };
      inspectedTrips.add(tripId);
      const { id, title, shortDescription, description, itinerary, url } = trip;
      const [available] = browseTrips([trip], current);
      const departures = available?.departures ?? [];
      emit({ type: "tool_result", tool: "getTripDetails", count: departures.length });
      return { id, title, shortDescription, description, itinerary, url, departures };
    },
    {
      name: "getTripDetails",
      description: "Look up source itinerary evidence and all eligible departures for a trip ID returned by searchTrips or updateSearchFilters. Departures respect the current search dates, budget and party size.",
      schema: z.strictObject({ tripId: z.number().int().positive() }),
    },
  );

  const update = tool(
    ({ changes, activityChecks = [] }) => {
      const filters = applySearchChanges(current, changes);
      if (!filters || (!Object.keys(changes).length && !activityChecks.length)) {
        return { error: "Provide at least one valid filter change. The current search is unchanged." };
      }
      const activeReviews = activityChecks.filter(({ activity }) => filters.requiredActivities?.some(name => activityKey(name) === activityKey(activity)));
      const reviewed = activeReviews.every(({ activity, reviews }) => reviews.every(({ tripId }) =>
        inspectedTrips.has(tripId) || retrievedByActivity.get(activityKey(activity))?.has(tripId),
      ));
      if (activeReviews.length !== activityChecks.length || !reviewed || !validateActivityEvidence(activeReviews)) {
        return { error: "Review a retrieved candidate or its trip details and quote its catalog source for an active requirement. The current search is unchanged." };
      }
      requireTime();
      checks = mergeActivityChecks(filters.requiredActivities ?? [], checks, activeReviews, retrievedByActivity);
      const { exactMatches: results, alternatives } = searchWithAlternatives(search, filters);
      requireTime();
      current = filters;
      emit({ type: "search_updated", filters, results, ...(checks.length ? { activityChecks: checks } : {}) });
      emit({ type: "tool_result", tool: "updateSearchFilters", count: results.length });
      return { filters, results: summarize(results), count: results.length, alternatives, activityChecksIncomplete: incomplete(filters) };
    },
    {
      name: "updateSearchFilters",
      description: "Change the current search only when the latest traveler message explicitly requests it. Supply only changed fields. Omitted filters survive, and null explicitly clears an optional filter. Use YYYY-MM-DD or a relative month preset, not both. For replacing a month, supply both start (from) and end (to). Dates are inclusive. To add or remove a mandatory activity, pass the desired full list in changes.requiredActivities. Send activityChecks with activity, reviews of trip IDs already retrieved for that activity (or inspected in getTripDetails), and verbatim evidence {source, text}, or null when reviewed without support. Set retrievalComplete:true after checking query variants for that activity. Use changes:{} to publish further reviews of active requirements.",
      schema: z.strictObject({ changes: searchChangesSchema, activityChecks: activityReviewsSchema.optional() }),
    },
  );

  return { tools: [explore, details, update], dates: resolveDates(initialSearch) };
}
