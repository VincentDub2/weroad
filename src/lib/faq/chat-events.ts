import type { ActivityChecks } from "@/app/catalog/activity-checks";
import type { CurrentSearch, TripResult } from "@/app/catalog/current-search";

export type FaqSource = { type: "source"; title: string; url: string };

export type ChatEvent =
  | { type: "text_delta"; text: string }
  | FaqSource
  | { type: "tool_result"; tool: "searchFaqs" | "searchTrips" | "getTripDetails" | "updateSearchFilters"; count: number }
  | { type: "search_updated"; filters: CurrentSearch; results: TripResult[]; activityChecks?: ActivityChecks }
  | { type: "interrupted"; reason: "model_calls" | "tool_calls" | "elapsed" }
  | { type: "interrupted"; reason: "provider"; status?: number }
  | { type: "done" };

export const missingKeyMessage =
  "Add AI_GATEWAY_API_KEY to .env.local and restart the app to enable chat. You can keep browsing trips in the meantime.";

export const maxQuestionLength = 1000;
