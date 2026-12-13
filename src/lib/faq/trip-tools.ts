import { tool } from "langchain";
import { z } from "zod";
import { searchWithAlternatives } from "@/app/catalog/alternatives";
import { browseTrips, resolveDates, type Exclusions } from "@/app/catalog/browse";
import { createTripSearch, type CurrentSearch, type TripResult } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import {
  activityChecksIncomplete, activityReviewsSchema, activityKey, activityNameSchema,
  keepActivityChecks, searchWithActivityChecks, type ActivityChecks,
} from "@/app/catalog/activity-checks";
import { findActivityCandidates, mergeActivityChecks, validateActivityEvidence } from "./activity-evidence";
import { timeTool, type EmitChatEvent, type Recommendations, type ToolResult } from "./chat-events";
import { applySearchChanges, searchChangesSchema } from "./search-context";

const searchCatalog = createTripSearch(trips);
const titles = new Map(trips.map(trip => [trip.id, trip.title]));

// Report the changed dimensions, never the model's raw tool arguments.
function changedFields(before: CurrentSearch, after: CurrentSearch, reviewed = false) {
  const fields: NonNullable<ToolResult["fields"]> = [];
  if (before.query !== after.query) fields.push("query");
  if (before.from !== after.from || before.to !== after.to || before.relativeDates !== after.relativeDates
    || before.dateMode !== after.dateMode) fields.push("dates");
  if (before.budgetEur !== after.budgetEur || before.budgetScope !== after.budgetScope) fields.push("budget");
  if (before.partySize !== after.partySize) fields.push("travelers");
  if (before.mood !== after.mood) fields.push("mood");
  if (before.feature !== after.feature) fields.push("ordering");
  if (JSON.stringify(before.requiredActivities) !== JSON.stringify(after.requiredActivities)) fields.push("activities");
  if (reviewed) fields.push("evidence");
  return fields;
}

function summarize(trips: TripResult[]) {
  return trips.slice(0, 3).map(({ id, title, featuredDeparture, excerpts, activityEvidence }) => ({
    id, title, featuredDeparture, excerpts: excerpts.slice(0, 3), activityEvidence,
  }));
}

export function tripTools(
  initialSearch: CurrentSearch,
  emit: EmitChatEvent,
  requireTime: () => void,
  initialChecks: ActivityChecks = [],
) {
  let current = initialSearch;
  let checks = keepActivityChecks(current.requiredActivities, initialChecks);
  const retrievedByActivity = new Map<string, Set<number>>();
  const resultSets = new Map<string, Recommendations>();
  let presented = false;
  let recovering = false;
  const inspectedTrips = new Set<number>();
  const search = (filters: CurrentSearch, exclusions?: Exclusions) => searchWithActivityChecks(searchCatalog, filters, checks, exclusions);

  function runSearch(filters: CurrentSearch, reviewed = false) {
    const exclusions: Exclusions = {};
    const { exactMatches: results, alternatives } = searchWithAlternatives(search, filters, exclusions);
    const count = results.length;
    const resultSetId = crypto.randomUUID();
    const ranked = summarize(results);
    resultSets.set(resultSetId, {
      filters,
      trips: ranked.map(({ id, featuredDeparture, activityEvidence }) => ({ id, featuredDeparture, activityEvidence })),
    });
    return {
      results,
      inspection: { fields: changedFields(current, filters, reviewed), exclusions, alternatives: alternatives.length },
      output: {
        resultSetId, filters, results: ranked, count, alternatives,
        activityChecksIncomplete: activityChecksIncomplete(filters.requiredActivities, checks),
      },
    };
  }

  const explore = tool(
    (input) => {
      const { activitySearch, ...changes } = input;
      const { report, reject } = timeTool("searchTrips", emit, input);
      if (activitySearch) {
        if (Object.keys(changes).length) return reject("Search for activity evidence without trip filters.");
        const { activity, query } = activitySearch;
        const key = activityKey(activity);
        const candidates = findActivityCandidates(query);
        const retrieved = retrievedByActivity.get(key) ?? new Set<number>();
        for (const { tripId } of candidates) retrieved.add(tripId);
        retrievedByActivity.set(key, retrieved);
        return report(candidates.length, { activity, catalogSize: trips.length, candidates }, { candidates: true });
      }
      const proposed = applySearchChanges(current, changes);
      if (!proposed) return reject("Use valid dates and a valid range.");
      if (proposed.partySize < current.partySize) {
        return reject("Explore options with enough seats for the current party.");
      }
      const { inspection, output } = runSearch(proposed);
      return report(output.count, output, inspection);
    },
    {
      name: "searchTrips",
      description: "Explore up to three top-ranked trips. Results are private until you call showTrips with the returned resultSetId and your chosen tripIds. Uses the current search plus optional hypothetical changes. Pass {} to explore the current search. For activity evidence, pass activitySearch with one activity label and a BM25 query. It searches the entire catalog independently of other constraints. Reformulate to check variants. This never updates the traveler's search. Null temporarily clears an optional filter. Use YYYY-MM-DD or a relative month preset, not both.",
      schema: searchChangesSchema.extend({
      activitySearch: z.strictObject({
        activity: activityNameSchema,
        query: z.string().trim().min(1).max(1000),
      }).optional(),
    }),
    },
  );

  const details = tool(
    (input) => {
      const { tripId } = input;
      const { report, reject } = timeTool("getTripDetails", emit, input);
      const trip = trips.find(({ id }) => id === tripId);
      if (!trip) return reject("Unknown trip ID.");
      inspectedTrips.add(tripId);
      const { id, title, shortDescription, description, itinerary, url } = trip;
      const [available] = browseTrips([trip], current);
      const departures = available?.departures ?? [];
      return report(departures.length, { id, title, shortDescription, description, itinerary, url, departures });
    },
    {
      name: "getTripDetails",
      description: "Look up source itinerary evidence and all eligible departures for a trip ID returned by searchTrips or updateSearchFilters. Departures respect the current search dates, budget and party size.",
      schema: z.strictObject({ tripId: z.number().int().positive() }),
    },
  );

  const update = tool(
    (input) => {
      const { changes, activityChecks = [] } = input;
      const { report, reject } = timeTool("updateSearchFilters", emit, input);
      const filters = applySearchChanges(current, changes);
      if (!filters || (!Object.keys(changes).length && !activityChecks.length)) {
        return reject("Provide at least one valid filter change. The current search is unchanged.");
      }
      const activeReviews = activityChecks.filter(({ activity }) => filters.requiredActivities?.some(name => activityKey(name) === activityKey(activity)));
      const reviewed = activeReviews.every(({ activity, reviews }) => reviews.every(({ tripId }) =>
        inspectedTrips.has(tripId) || retrievedByActivity.get(activityKey(activity))?.has(tripId),
      ));
      if (activeReviews.length !== activityChecks.length || !reviewed || !validateActivityEvidence(activeReviews)) {
        return reject("Review a retrieved candidate or its trip details and quote its catalog source for an active requirement. The current search is unchanged.");
      }
      requireTime();
      checks = mergeActivityChecks(filters.requiredActivities ?? [], checks, activeReviews, retrievedByActivity);
      const { results, inspection, output } = runSearch(filters, activeReviews.length > 0);
      requireTime();
      current = filters;
      emit({ type: "search_updated", filters, results, exclusions: inspection.exclusions, ...(checks.length ? { activityChecks: checks } : {}) });
      return report(output.count, output, inspection);
    },
    {
      name: "updateSearchFilters",
      description: "Change the current search only when the latest traveler message explicitly requests it. Supply only changed fields. Omitted filters survive, and null explicitly clears an optional filter. Use YYYY-MM-DD or a relative month preset, not both. For replacing a month, supply both start (from) and end (to). Dates are inclusive. To add or remove a mandatory activity, pass the desired full list in changes.requiredActivities. Send activityChecks with activity, reviews of trip IDs already retrieved for that activity (or inspected in getTripDetails), and verbatim evidence {source, text}, or null when reviewed without support. Set retrievalComplete:true after checking query variants for that activity. Use changes:{} to publish further reviews of active requirements.",
      schema: z.strictObject({ changes: searchChangesSchema, activityChecks: activityReviewsSchema.optional() }),
    },
  );

  const show = tool(
    (input) => {
      const { resultSetId, tripIds } = input;
      const { report, reject } = timeTool("showTrips", emit, input);
      if (presented) return reject("This reply already has cards.");
      const set = resultSets.get(resultSetId);
      if (!set) return reject("Use a resultSetId from this turn.");
      const selected: Recommendations["trips"] = [];
      for (const id of tripIds) {
        const trip = set.trips.find(t => t.id === id);
        if (!trip || selected.includes(trip)) return reject("Select distinct IDs from this result set.");
        if (trip.featuredDeparture.seatsLeft < current.partySize) {
          return reject("Search again for departures with room for the current party.");
        }
        selected.push(trip);
      }
      requireTime();
      presented = true;
      emit({ type: "trips_shown", recommendations: { filters: set.filters, trips: selected } });
      return report(selected.length, { shown: tripIds }, recovering ? { recovered: true } : {});
    },
    {
      name: "showTrips",
      description: "Display cards once in this reply. Copy resultSetId and one to three distinct IDs in display order from the results of one searchTrips or updateSearchFilters call this turn. Never use activity candidates or alternative IDs. Does not change filters.",
      schema: z.strictObject({ resultSetId: z.string(), tripIds: z.array(z.int().positive()).min(1).max(3) }),
    },
  );

  // Some models list priced trips instead of calling showTrips. Require the whole
  // list to identify one result set. A title alone cannot distinguish departures.
  async function showListedTrips(reply: string) {
    const rows = [...reply.matchAll(/^\s*(?:\d+[.)]|[-*•])\s+(.+)$/gm)]
      .map(match => match[1].replaceAll("**", "").trim());
    if (!rows.length || rows.length > 3) return;

    const matches = [];
    for (const [resultSetId, set] of resultSets) {
      const selection = rows.map(row => set.trips.find(t => row.startsWith(titles.get(t.id)!)));
      if (selection.every(t => t !== undefined)) matches.push({ resultSetId, selection });
    }
    if (matches.length !== 1) return;
    const { resultSetId, selection } = matches[0];
    const tripIds = selection.map(t => t.id);
    if (new Set(tripIds).size !== rows.length) return;
    for (const [index, row] of rows.entries()) {
      const prices = [...row.matchAll(/€\s*(\d+(?:,\d{3})*)(?![\d.,]\d)/g)];
      if (prices.length !== 1 || Number(prices[0][1].replaceAll(",", "")) !== selection[index].featuredDeparture.priceEur) return;
    }

    recovering = true;
    await show.invoke({ resultSetId, tripIds });
  }

  return { tools: [explore, details, update, show], dates: resolveDates(initialSearch), showListedTrips };
}
