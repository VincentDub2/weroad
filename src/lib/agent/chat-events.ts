import { z } from "zod";
import { exclusionReasons, type Exclusions } from "@/app/catalog/browse";
import type { ActivityChecks } from "@/app/catalog/activity-checks";
import type { CurrentSearch, TripResult } from "@/app/catalog/current-search";
import { currentSearchSchema } from "./search-context";

// Keep only the facts shown with this reply. Static itinerary data stays in the catalog.
export const recommendationsSchema = z.object({
  filters: currentSearchSchema,
  trips: z.array(z.object({
    id: z.int().positive(),
    offset: z.int().nonnegative().optional(),
    featuredDeparture: z.object({
      id: z.string(), startingDate: z.iso.date(), endingDate: z.iso.date(),
      priceEur: z.number().nonnegative(), seatsLeft: z.int().positive(),
      salesStatus: z.string(), ageBand: z.string(),
    }),
    activityEvidence: z.array(z.object({ activity: z.string(), source: z.string(), text: z.string() })).optional(),
  })).min(1).max(3),
});
export type Recommendations = z.infer<typeof recommendationsSchema>;

// Older snapshots have no offsets and render after the text.
export function* answerParts(answer: string, cards?: Recommendations) {
  let start = 0;
  for (const card of cards?.trips ?? []) {
    const end = Math.max(start, card.offset ?? answer.length);
    yield { text: answer.slice(start, end), card };
    start = end;
  }
  yield { text: answer.slice(start), card: undefined };
}

export type FaqSource = { type: "source"; title: string; url: string };

export const toolResultSchema = z.object({
  type: z.literal("tool_result"),
  // Older saved conversations and benchmark runs include showTrips diagnostics.
  tool: z.enum(["searchFaqs", "searchTrips", "findActivityEvidence", "getTripDetails", "updateSearchFilters", "showTrips"]),
  count: z.int().nonnegative(),
  durationMs: z.number().nonnegative(),
  fields: z.array(z.enum(["query", "dates", "budget", "travelers", "mood", "ordering", "activities", "evidence"])).optional(),
  alternatives: z.int().nonnegative().optional(),
  exclusions: z.partialRecord(z.enum(exclusionReasons), z.int().nonnegative()).optional(),
  candidates: z.boolean().optional(),
  rejected: z.boolean().optional(),
});

export type ToolResult = z.infer<typeof toolResultSchema>;

export type EmitChatEvent = (event: ChatEvent) => void;

export function timeTool(tool: ToolResult["tool"], emit: EmitChatEvent) {
  const started = performance.now();
  function report<T>(count: number, output: T, summary: Omit<ToolResult, "type" | "tool" | "count" | "durationMs"> = {}) {
    emit({ type: "tool_result", tool, count, durationMs: performance.now() - started, ...summary });
    return output;
  }
  function reject(error: string) {
    return report(0, { error }, { rejected: true });
  }
  return { report, reject };
}

export type ChatEvent =
  | { type: "text_delta"; text: string }
  | FaqSource
  | ToolResult
  | { type: "trace"; url: string }
  | { type: "trips_shown"; recommendations: Recommendations }
  | { type: "search_updated"; filters: CurrentSearch; results: TripResult[]; exclusions?: Exclusions; activityChecks?: ActivityChecks }
  | { type: "interrupted"; reason: "model_calls" | "tool_calls" | "elapsed" }
  | { type: "interrupted"; reason: "provider"; status?: number }
  | { type: "done" };

export const missingKeyMessage =
  "Add AI_GATEWAY_API_KEY to .env.local and restart the app to enable chat. You can keep browsing trips in the meantime.";

export const maxQuestionLength = 1000;
