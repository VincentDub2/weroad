import { tool } from "langchain";
import { z } from "zod";
import { searchWithAlternatives } from "@/app/catalog/alternatives";
import { browseTrips, type Exclusions } from "@/app/catalog/browse";
import { createTripSearch, type CurrentSearch } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import { createTripIndex } from "@/app/catalog/retrieval";
import { timeTool, type EmitChatEvent, type Recommendations, type ToolResult } from "./chat-events";
import { applySearchChanges, modelSearchContext, searchChangesSchema } from "./search-context";

const retrieve = createTripIndex(trips);
const searchCatalog = createTripSearch(trips, retrieve);
const keywordsSchema = z.array(z.string().trim().min(1).max(100)).max(10).optional();
const searchHelp = "Pass one keyword or phrase per experience in keywords, separate from the page query. availableTripCount counts page matches before keywords. Hits are possible matches. Read the excerpts. Set changes.feature explicitly for cheapest or earliest across trips. Null clears an optional filter.";

// Report the changed dimensions, never the model's raw tool arguments.
function changedFields(before: CurrentSearch, after: CurrentSearch) {
  const fields: NonNullable<ToolResult["fields"]> = [];
  if (before.query !== after.query) fields.push("query");
  if (before.from !== after.from || before.to !== after.to || before.relativeDates !== after.relativeDates
    || before.dateMode !== after.dateMode) fields.push("dates");
  if (before.budgetEur !== after.budgetEur || before.budgetScope !== after.budgetScope) fields.push("budget");
  if (before.partySize !== after.partySize) fields.push("travelers");
  if (before.mood !== after.mood) fields.push("mood");
  if (before.feature !== after.feature) fields.push("ordering");
  return fields;
}

export function tripTools(
  initialSearch: CurrentSearch,
  emit: EmitChatEvent,
  signal: AbortSignal,
) {
  let current = initialSearch;
  const prefix = "r" + crypto.randomUUID().slice(0, 8);
  const references = new Map<string, { filters: CurrentSearch; card: Recommendations["trips"][number] }>();
  let context = modelSearchContext(current, searchCatalog(current).length);

  function runSearch(filters: CurrentSearch, terms: string[], order?: CurrentSearch["feature"] | null) {
    const exclusions: Exclusions = {};
    const { exactMatches: results, alternatives } = searchWithAlternatives(searchCatalog, filters, exclusions);
    // Normalize against each keyword’s highest-scoring passage before combining scores.
    const searches = [...new Set(terms.map(term => term.toLowerCase()))].map(keyword => {
      const matches = retrieve(keyword);
      return { keyword, matches, best: matches.values().next().value?.score || 1 };
    });
    const candidates = results.flatMap(trip => {
      let coverage = 0;
      let relevance = 0;
      const evidence = searches.map(({ keyword, matches, best }) => {
        const hit = matches.get(trip.id);
        if (hit) {
          coverage++;
          relevance += hit.score / best;
        }
        return { keyword, excerpts: hit?.excerpts.slice(0, 3) ?? [] };
      });
      return searches.length && !coverage ? [] : [{ trip, evidence, coverage, relevance }];
    });
    // The default featured departure is cheapest within a trip. Cross-trip ordering is opt-in.
    candidates.sort((a, b) => {
      const left = a.trip.featuredDeparture;
      const right = b.trip.featuredDeparture;
      const priority = order === "cheapest" ? left.priceEur - right.priceEur :
        order === "earliest" ? left.startingDate.localeCompare(right.startingDate) : 0;
      return priority || b.coverage - a.coverage || b.relevance - a.relevance;
    });
    const ranked = candidates.slice(0, searches.length ? 6 : 3).map(({ trip, evidence }) => {
      const ref = prefix + "-" + (references.size + 1);
      const { id, title, featuredDeparture, excerpts } = trip;
      references.set(ref, { filters, card: { id, featuredDeparture } });
      return { ref: `[trip:${ref}]`, id, title, featuredDeparture, excerpts: excerpts.slice(0, 3), evidence };
    });
    return {
      results,
      inspection: { fields: changedFields(current, filters), exclusions, alternatives: alternatives.length },
      output: { filters, availableTripCount: results.length, candidateCount: candidates.length, results: ranked, alternatives },
    };
  }

  const explore = tool(
    ({ changes = {}, keywords = [] }) => {
      const { report, reject } = timeTool("searchTrips", emit);
      const proposed = applySearchChanges(current, changes);
      if (!proposed) return reject("Use valid dates and a valid range.");
      if (proposed.partySize < current.partySize) {
        return reject("Explore options with enough seats for the current party.");
      }
      const { inspection, output } = runSearch(proposed, keywords, changes.feature);
      return report(output.candidateCount, output, inspection);
    },
    {
      name: "searchTrips",
      description: "Explore current or hypothetical filters without changing the saved search. Pass {} for current filters. " + searchHelp,
      schema: z.strictObject({ changes: searchChangesSchema.optional(), keywords: keywordsSchema }),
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
      description: "Look up source itinerary evidence and all eligible departures for a trip ID returned by searchTrips or updateSearchFilters. Departures respect the current search dates, budget and party size.",
      schema: z.strictObject({ tripId: z.number().int().positive() }),
    },
  );

  const update = tool(
    ({ changes, keywords = [] }) => {
      const { report, reject } = timeTool("updateSearchFilters", emit);
      if (!Object.keys(changes).length) return reject("Supply filter changes or use searchTrips to explore.");
      const filters = applySearchChanges(current, changes);
      if (!filters) return reject("Check the date range and use either relative dates or explicit dates.");
      signal.throwIfAborted();
      const { results, inspection, output } = runSearch(filters, keywords, changes.feature);
      signal.throwIfAborted();
      current = filters;
      context = modelSearchContext(current, results.length);
      emit({ type: "search_updated", filters, results, exclusions: inspection.exclusions });
      return report(output.candidateCount, output, inspection);
    },
    {
      name: "updateSearchFilters",
      description: "Save only explicitly requested page filter changes. Omit unchanged filters. Set both dates when replacing a month. Keywords guide recommendations only and are never saved on the page. " + searchHelp,
      schema: z.strictObject({ changes: searchChangesSchema, keywords: keywordsSchema }),
    },
  );

  // Every search has its own filters object, even for identical criteria.
  function resolveTrip(ref: string, shown: Recommendations | undefined, offset: number): Recommendations | undefined {
    const match = references.get(ref);
    if (!match || signal.aborted || match.card.featuredDeparture.seatsLeft < current.partySize) return;
    if (shown && (shown.filters !== match.filters || shown.trips.length >= 3 ||
        shown.trips.some(card => card.id === match.card.id))) return;
    return { filters: match.filters, trips: [...shown?.trips ?? [], { ...match.card, offset }] };
  }

  return { tools: [explore, details, update] as const, context: () => context, resolveTrip };
}
