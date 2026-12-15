import { z } from "zod";
import { recommendationsSchema, toolResultSchema, type ChatEvent } from "@/lib/agent/chat-events";
import { chatModels, chatModelSchema } from "@/lib/agent/chat-model";
import { currentSearchSchema } from "@/lib/agent/search-context";
import { activityChecksSchema, keepActivityChecks } from "./activity-checks";
import type { Exclusions } from "./browse";
import type { CurrentSearch, TripResult } from "./current-search";

export const interruptedMessage = "The reply was interrupted. You can try asking again.";

const traceUrl = z.url({ protocol: /^https$/ }).refine(value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash;
});

const turnSchema = z.object({
  question: z.string(),
  answer: z.string(),
  recommendations: recommendationsSchema.optional(),
  sources: z.array(z.object({ type: z.literal("source"), title: z.string(), url: z.url({ protocol: /^https?$/ }) })),
  status: z.string().optional(),
  tools: z.array(toolResultSchema).optional(),
  durationMs: z.number().nonnegative().optional(),
  traceUrl: traceUrl.optional(),
});

export const savedSession = z.object({
  sessionId: z.uuidv4().optional(),
  pendingDeletion: z.array(z.uuidv4()).optional(),
  filters: currentSearchSchema,
  model: chatModelSchema,
  activityChecks: activityChecksSchema.default([]),
  turns: z.array(turnSchema),
  draft: z.string(),
  open: z.boolean(),
  streaming: z.boolean(),
});

export type Session = z.infer<typeof savedSession> & { results?: TripResult[]; exclusions?: Exclusions };

export function freshSession(filters: CurrentSearch): Session {
  return { filters, model: chatModels[0].id, activityChecks: [], turns: [], draft: "", open: false, streaming: false };
}

export function editSearch(snapshot: Session, changes: Partial<CurrentSearch>): Session {
  const filters = { ...snapshot.filters, ...changes };
  return {
    ...snapshot, filters, results: undefined, exclusions: undefined,
    activityChecks: keepActivityChecks(filters.requiredActivities, snapshot.activityChecks),
  };
}

export function applySearchUpdate(snapshot: Session, event: Extract<ChatEvent, { type: "search_updated" }>): Session {
  return { ...snapshot, filters: event.filters, results: event.results, exclusions: event.exclusions, activityChecks: event.activityChecks ?? [] };
}

export function newChat({ filters, activityChecks, results, exclusions }: Session): Session {
  return { ...freshSession(filters), activityChecks, results, exclusions, open: true };
}

type Turn = Session["turns"][number];

export function applyTurnEvent(turn: Turn, event: ChatEvent): Turn {
  switch (event.type) {
    case "trips_shown": {
      const cards = recommendationsSchema.safeParse(event.recommendations);
      return cards.success && cards.data.trips.length > (turn.recommendations?.trips.length ?? 0) ? { ...turn, recommendations: cards.data } : turn;
    }
    case "tool_result": {
      const tool = toolResultSchema.safeParse(event);
      return tool.success ? { ...turn, tools: [...(turn.tools ?? []), tool.data] } : turn;
    }
    case "trace": {
      const link = traceUrl.safeParse(event.url);
      return link.success ? { ...turn, traceUrl: link.data } : turn;
    }
    case "text_delta":
      return { ...turn, answer: turn.answer + event.text };
    case "source":
      return turn.sources.some(({ url }) => url === event.url) ? turn : { ...turn, sources: [...turn.sources, event] };
    default:
      return turn;
  }
}
