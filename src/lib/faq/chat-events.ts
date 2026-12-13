import { z } from "zod";
import { exclusionReasons, type Exclusions } from "@/app/catalog/browse";
import type { ActivityChecks } from "@/app/catalog/activity-checks";
import type { CurrentSearch, TripResult } from "@/app/catalog/current-search";

export type FaqSource = { type: "source"; title: string; url: string };

export const toolResultSchema = z.object({
  type: z.literal("tool_result"),
  tool: z.enum(["searchFaqs", "searchTrips", "getTripDetails", "updateSearchFilters"]),
  count: z.int().nonnegative(),
  durationMs: z.number().nonnegative(),
  fields: z.array(z.enum(["query", "dates", "budget", "travelers", "mood", "ordering", "activities", "evidence"])).optional(),
  alternatives: z.int().nonnegative().optional(),
  exclusions: z.partialRecord(z.enum(exclusionReasons), z.int().nonnegative()).optional(),
  candidates: z.boolean().optional(),
  rejected: z.boolean().optional(),
});

export type ToolResult = z.infer<typeof toolResultSchema>;

export function timeTool(tool: ToolResult["tool"], emit: (event: ChatEvent) => void) {
  const started = performance.now();
  function report(count: number, summary: Omit<ToolResult, "type" | "tool" | "count" | "durationMs"> = {}) {
    emit({ type: "tool_result", tool, count, durationMs: performance.now() - started, ...summary });
  }
  function reject(error: string) {
    report(0, { rejected: true });
    return { error };
  }
  return { report, reject };
}

export type ChatEvent =
  | { type: "text_delta"; text: string }
  | FaqSource
  | ToolResult
  | { type: "trace"; url: string }
  | { type: "search_updated"; filters: CurrentSearch; results: TripResult[]; exclusions?: Exclusions; activityChecks?: ActivityChecks }
  | { type: "interrupted"; reason: "model_calls" | "tool_calls" | "elapsed" }
  | { type: "interrupted"; reason: "provider"; status?: number }
  | { type: "done" };

export const missingKeyMessage =
  "Add AI_GATEWAY_API_KEY to .env.local and restart the app to enable chat. You can keep browsing trips in the meantime.";

export const maxQuestionLength = 1000;
