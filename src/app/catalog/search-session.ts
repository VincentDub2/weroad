import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { ChatEvent } from "@/lib/faq/chat-events";
import { currentSearchSchema } from "@/lib/faq/search-context";
import type { CurrentSearch, TripResult } from "./current-search";

export const interruptedMessage = "The reply was interrupted. You can try asking again.";

const storageKey = "weroad:search-session";
const turnSchema = z.object({
  question: z.string(),
  answer: z.string(),
  sources: z.array(z.object({ type: z.literal("source"), title: z.string(), url: z.url({ protocol: /^https?$/ }) })),
  status: z.string().optional(),
});

const savedSession = z.object({
  filters: currentSearchSchema,
  turns: z.array(turnSchema),
  draft: z.string(),
  open: z.boolean(),
  streaming: z.boolean(),
});

type Session = z.infer<typeof savedSession> & { results?: TripResult[] };

export function useSearchSession(initial: CurrentSearch) {
  const [session, setSession] = useState<Session>({
    filters: initial, turns: [], draft: "", open: false, streaming: false,
  });
  const current = useRef(session);
  const active = useRef<AbortController | null>(null);

  function save(next: Session) {
    current.current = next;
    setSession(next);
    const { filters, turns, draft, open, streaming } = next;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ filters, turns, draft, open, streaming }));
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
    const snapshot = current.current;
    save({ ...snapshot, filters: { ...snapshot.filters, ...changes }, results: undefined });
  }

  function reset() {
    active.current?.abort();
    active.current = null;
    save({ filters: initial, turns: [], draft: "", open: false, streaming: false });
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
    if (status) turns[turns.length - 1] = { ...turns[turns.length - 1], status };
    save({ ...snapshot, turns, streaming: false });
  }

  function start(question: string) {
    if (active.current) return;
    const snapshot = current.current;
    const controller = new AbortController();
    active.current = controller;
    save({
      ...snapshot,
      draft: "",
      streaming: true,
      turns: [...snapshot.turns, { question, answer: "", sources: [] }],
    });
    const history = snapshot.turns.slice(-8).map(({ question, answer }) => ({ question, answer: answer.slice(0, 4000) }));
    return { controller, history, currentSearch: snapshot.filters };
  }

  function receive(controller: AbortController, event: ChatEvent) {
    if (active.current !== controller) return;
    const snapshot = current.current;
    if (event.type === "search_updated") {
      save({ ...snapshot, filters: event.filters, results: event.results });
    } else if (event.type === "text_delta" || event.type === "source") {
      const turns = [...snapshot.turns];
      const last = turns.length - 1;
      const turn = turns[last];
      if (event.type === "text_delta") turns[last] = { ...turn, answer: turn.answer + event.text };
      else if (!turn.sources.some(({ url }) => url === event.url)) {
        turns[last] = { ...turn, sources: [...turn.sources, event] };
      }
      save({ ...snapshot, turns });
    } else if (event.type === "done" || event.type === "interrupted") {
      finish(controller, event.type === "interrupted" ? interruptedMessage : undefined);
    }
  }

  return {
    session, update, reset, start, stop, finish, receive,
    setOpen: (open: boolean) => save({ ...current.current, open }),
    setDraft: (draft: string) => save({ ...current.current, draft }),
  };
}

export type SearchSession = ReturnType<typeof useSearchSession>;
