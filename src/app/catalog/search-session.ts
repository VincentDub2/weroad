import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { toolResultSchema, type ChatEvent } from "@/lib/faq/chat-events";
import { currentSearchSchema } from "@/lib/faq/search-context";
import { activityChecksSchema, activityKey, keepActivityChecks } from "./activity-checks";
import type { Exclusions } from "./browse";
import type { CurrentSearch, TripResult } from "./current-search";

export const interruptedMessage = "The reply was interrupted. You can try asking again.";

const storageKey = "weroad:search-session";
const traceUrl = z.url({ protocol: /^https$/ }).refine(value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash;
});

const turnSchema = z.object({
  question: z.string(),
  answer: z.string(),
  sources: z.array(z.object({ type: z.literal("source"), title: z.string(), url: z.url({ protocol: /^https?$/ }) })),
  status: z.string().optional(),
  tools: z.array(toolResultSchema).optional(),
  durationMs: z.number().nonnegative().optional(),
  traceUrl: traceUrl.optional(),
});

const savedSession = z.object({
  sessionId: z.uuidv4().optional(),
  filters: currentSearchSchema,
  activityChecks: activityChecksSchema.default([]),
  turns: z.array(turnSchema),
  draft: z.string(),
  open: z.boolean(),
  streaming: z.boolean(),
});

type Session = z.infer<typeof savedSession> & { results?: TripResult[]; exclusions?: Exclusions };

function newSessionId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // HTTP previews still have getRandomValues. Set the UUID v4 version and variant bits.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function freshSession(filters: CurrentSearch): Session {
  return { filters, activityChecks: [], turns: [], draft: "", open: false, streaming: false };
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

export function useSearchSession(initial: CurrentSearch) {
  const [session, setSession] = useState<Session>(() => freshSession(initial));
  const current = useRef(session);
  const startedAt = useRef(0);
  const active = useRef<AbortController | null>(null);

  function save(next: Session) {
    current.current = next;
    setSession(next);
    const { sessionId, filters, activityChecks, turns, draft, open, streaming } = next;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ sessionId, filters, activityChecks, turns, draft, open, streaming }));
    } catch {
      // The current page still works when browser storage is unavailable.
    }
  }

  useEffect(() => {
    const initialSession = current.current;
    try {
      const loaded = savedSession.safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? "null"));
      if (!loaded.success) return;
      const restored = loaded.data;
      if (restored.streaming && restored.turns.length) {
        restored.turns[restored.turns.length - 1].status = interruptedMessage;
      }
      queueMicrotask(() => {
        if (current.current === initialSession) save({ ...restored, streaming: false });
      });
    } catch {
      // An obsolete session starts fresh.
    }
  }, []);

  function update(changes: Partial<CurrentSearch>) {
    stop();
    save(editSearch(current.current, changes));
  }

  function removeActivity(activity: string) {
    const requiredActivities = current.current.filters.requiredActivities?.filter(
      name => activityKey(name) !== activityKey(activity),
    );
    update({ requiredActivities: requiredActivities?.length ? requiredActivities : undefined });
  }

  function reset() {
    active.current?.abort();
    active.current = null;
    save(freshSession(initial));
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // Browser storage is unavailable.
    }
  }

  function stop() {
    const controller = active.current;
    if (!controller) return;
    controller.abort();
    finish(controller, interruptedMessage);
  }

  function finish(controller: AbortController, status?: string) {
    if (active.current !== controller) return;
    active.current = null;
    const snapshot = current.current;
    const turns = [...snapshot.turns];
    turns[turns.length - 1] = { ...turns[turns.length - 1], status, durationMs: performance.now() - startedAt.current };
    save({ ...snapshot, turns, streaming: false });
  }

  function start(question: string) {
    if (active.current) return;
    const snapshot = current.current;
    const controller = new AbortController();
    active.current = controller;
    const sessionId = snapshot.sessionId ?? newSessionId();
    startedAt.current = performance.now();
    save({
      ...snapshot,
      sessionId,
      draft: "",
      streaming: true,
      turns: [...snapshot.turns, { question, answer: "", sources: [], tools: [] }],
    });
    const history = snapshot.turns.slice(-8).map(({ question, answer }) => ({ question, answer: answer.slice(0, 4000) }));
    return { controller, sessionId, history, currentSearch: snapshot.filters, activityChecks: snapshot.activityChecks };
  }

  function receive(controller: AbortController, event: ChatEvent) {
    if (active.current !== controller) return;
    const snapshot = current.current;
    if (event.type === "search_updated") {
      save(applySearchUpdate(snapshot, event));
    } else if (event.type === "done" || event.type === "interrupted") {
      finish(controller, event.type === "interrupted" ? interruptedMessage : undefined);
    } else {
      const turns = [...snapshot.turns];
      const last = turns.length - 1;
      const turn = turns[last];
      if (event.type === "tool_result") {
        const tool = toolResultSchema.safeParse(event);
        if (!tool.success) return;
        turns[last] = { ...turn, tools: [...(turn.tools ?? []), tool.data] };
      } else if (event.type === "trace") {
        const link = traceUrl.safeParse(event.url);
        if (!link.success) return;
        turns[last] = { ...turn, traceUrl: link.data };
      } else if (event.type === "text_delta") {
        turns[last] = { ...turn, answer: turn.answer + event.text };
      } else if (event.type === "source" && !turn.sources.some(({ url }) => url === event.url)) {
        turns[last] = { ...turn, sources: [...turn.sources, event] };
      }
      save({ ...snapshot, turns });
    }
  }

  return {
    session, update, removeActivity, reset, start, stop, finish, receive,
    setOpen: (open: boolean) => save({ ...current.current, open }),
    setDraft: (draft: string) => save({ ...current.current, draft }),
  };
}

export type SearchSession = ReturnType<typeof useSearchSession>;
