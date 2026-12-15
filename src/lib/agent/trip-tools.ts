import { tool } from "langchain";
import { z } from "zod";
import { searchWithAlternatives } from "@/app/catalog/alternatives";
import { browseTrips, type Exclusions } from "@/app/catalog/browse";
import { createTripSearch, type CurrentSearch, type TripResult } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import {
  activityChecksIncomplete, activityNameSchema,
  keepActivityChecks, searchWithActivityChecks, type ActivityChecks,
} from "@/app/catalog/activity-checks";
import { activityAdditionSchema, activityEvidenceForTurn, mergeActivityChecks } from "./activity-evidence";
import { timeTool, type EmitChatEvent, type Recommendations, type ToolResult } from "./chat-events";
import { applySearchChanges, modelSearchContext, searchChangesSchema } from "./search-context";

const searchCatalog = createTripSearch(trips);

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
  signal: AbortSignal,
  initialChecks: ActivityChecks = [],
) {
  let current = initialSearch;
  let checks = keepActivityChecks(current.requiredActivities, initialChecks);
  const activities = activityEvidenceForTurn();
  const resultSets = new Map<string, Recommendations>();
  let presented = false;
  const search = (filters: CurrentSearch, exclusions?: Exclusions) => searchWithActivityChecks(searchCatalog, filters, checks, exclusions);
  let context = modelSearchContext(current, checks, search(current).length);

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

  const evidence = tool(
    ({ activity, query }) => {
      const { report } = timeTool("findActivityEvidence", emit);
      const candidates = activities.find(activity, query);
      return report(candidates.length, { activity, catalogSize: trips.length, candidates }, { candidates: true });
    },
    {
      name: "findActivityEvidence",
      description: "Find passages for one mandatory activity across the entire catalog. Optionally vary query while keeping the activity name. Select directly supporting refs for updateSearchFilters. These candidates are not available trip results or cards.",
      schema: z.strictObject({ activity: activityNameSchema, query: z.string().trim().min(1).max(1000).optional() }),
    },
  );

  const explore = tool(
    (changes) => {
      const { report, reject } = timeTool("searchTrips", emit);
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
      description: "Explore available trips using the current search plus optional hypothetical changes. Pass {} for the current search. Use query for tentative interests. Null clears an optional filter temporarily. Pass the returned resultSetId and selected tripIds to showTrips to display cards from the top three results. Never changes the saved search.",
      schema: searchChangesSchema,
    },
  );

  const details = tool(
    (input) => {
      const { tripId } = input;
      const { report, reject } = timeTool("getTripDetails", emit);
      const trip = trips.find(({ id }) => id === tripId);
      if (!trip) return reject("Unknown trip ID.");
      const { id, title, shortDescription, description, itinerary, url } = trip;
      const [available] = browseTrips([trip], current);
      const departures = available?.departures ?? [];
      return report(departures.length, { id, title, shortDescription, description, itinerary, url, departures });
    },
    {
      name: "getTripDetails",
      description: "Look up source itinerary evidence and all eligible departures for a trip ID returned by searchTrips, findActivityEvidence or updateSearchFilters. Departures respect the current search dates, budget and party size.",
      schema: z.strictObject({ tripId: z.number().int().positive() }),
    },
  );

  const update = tool(
    ({ changes = {}, addActivities = [], removeActivities = [] }) => {
      const { report, reject } = timeTool("updateSearchFilters", emit);
      if (!Object.keys(changes).length && !addActivities.length && !removeActivities.length) {
        return reject("Supply changes, addActivities or removeActivities. Use searchTrips to explore without changing filters.");
      }
      const resolved = activities.resolve(current.requiredActivities ?? [], addActivities, removeActivities);
      if (resolved.error !== undefined) return reject(resolved.error);
      const filters = applySearchChanges(current, addActivities.length || removeActivities.length
        ? { ...changes, requiredActivities: resolved.names.length ? resolved.names : null }
        : changes);
      if (!filters) return reject("Check the date range and use either relative dates or explicit dates.");
      signal.throwIfAborted();
      checks = mergeActivityChecks(filters.requiredActivities ?? [], checks, resolved.incoming, activities.retrieved);
      const { results, inspection, output } = runSearch(filters, resolved.incoming.some(a => a.reviews.length > 0));
      signal.throwIfAborted();
      current = filters;
      context = modelSearchContext(current, checks, results.length);
      emit({ type: "search_updated", filters, results, exclusions: inspection.exclusions, ...(checks.length ? { activityChecks: checks } : {}) });
      return report(output.count, output, inspection);
    },
    {
      name: "updateSearchFilters",
      description: "Apply requested refinements only. In changes, omit unchanged filters and use null to clear a filter. Set both dates when replacing a month. For mandatory activities, addActivities adds or extends requirements. In evidenceIds, copy supporting refs from findActivityEvidence this turn. Use unsupportedTripIds for reviewed negatives and omit unchecked trips. Set retrievalComplete after checking variants. removeActivities drops only the named requirements.",
      schema: z.strictObject({
        changes: searchChangesSchema.omit({ requiredActivities: true }).optional(),
        addActivities: z.array(activityAdditionSchema).max(10).optional(),
        removeActivities: z.array(activityNameSchema).max(10).optional(),
      }),
    },
  );

  const show = tool(
    (input) => {
      const { resultSetId, tripIds } = input;
      const { report, reject } = timeTool("showTrips", emit);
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
      signal.throwIfAborted();
      presented = true;
      emit({ type: "trips_shown", recommendations: { filters: set.filters, trips: selected } });
      return report(selected.length, {
        cards: selected.map(({ id, featuredDeparture }) => ({ tripId: id, departureId: featuredDeparture.id })),
      });
    },
    {
      name: "showTrips",
      description: "Display cards once in this reply. Copy resultSetId and one to three distinct IDs in display order from the results of one searchTrips or updateSearchFilters call this turn. Never use activity candidates or alternative IDs. Does not change filters.",
      schema: z.strictObject({ resultSetId: z.string(), tripIds: z.array(z.int().positive()).min(1).max(3) }),
    },
  );

  return { tools: [explore, evidence, details, update, show], context: () => context };
}
