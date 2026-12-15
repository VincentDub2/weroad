import { useEffect, useRef, useState } from "react";
import { chatModelSchema } from "@/lib/agent/chat-model";
import type { ChatEvent } from "@/lib/agent/chat-events";
import { activityKey } from "./activity-checks";
import type { CurrentSearch } from "./current-search";
import {
  applySearchUpdate, applyTurnEvent, newChat, editSearch, freshSession, interruptedMessage, type Session,
} from "./search-session";
import { createSessionStorage, loadSession } from "./search-session-storage";

function newSessionId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // HTTP previews still have getRandomValues. Set the UUID v4 version and variant bits.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function useSearchSession(initial: CurrentSearch) {
  const [session, setSession] = useState<Session>(() => freshSession(initial));
  const current = useRef(session);
  const startedAt = useRef(0);
  const active = useRef<AbortController | null>(null);

  const [storage] = useState(() => createSessionStorage());

  function save(next: Session, batch = false) {
    current.current = next;
    setSession(next);
    if (batch) storage.schedule(next);
    else storage.save(next);
  }

  useEffect(() => {
    const initialSession = current.current;
    const restored = loadSession();
    if (restored) {
      queueMicrotask(() => {
        if (current.current === initialSession) {
          current.current = restored;
          setSession(restored);
        }
      });
    }
    window.addEventListener("pagehide", storage.flush);
    return () => {
      window.removeEventListener("pagehide", storage.flush);
      storage.flush();
    };
  }, [storage]);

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

  const [cleaning, setCleaning] = useState(false);

  async function deleteRetired(ids = current.current.pendingDeletion ?? []) {
    setCleaning(true);
    try {
      for (const sessionId of ids) {
        for (let attempt = 0; attempt < 5; attempt++) {
          const response = await fetch("/api/chat", {
            method: "DELETE", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId }), keepalive: true,
          });
          if (response.ok) {
            const snapshot = current.current;
            save({ ...snapshot, pendingDeletion: snapshot.pendingDeletion?.filter(id => id !== sessionId) });
            break;
          }
          if (response.status !== 409) break;
          await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
    } catch {
      // Keep retired IDs in the display snapshot so cleanup can be retried after a reload.
    } finally {
      setCleaning(false);
    }
  }

  function clearConversation(fullReset: boolean) {
    const snapshot = current.current;
    active.current?.abort();
    active.current = null;
    const pendingDeletion = [...(snapshot.pendingDeletion ?? [])];
    if (snapshot.sessionId) pendingDeletion.push(snapshot.sessionId);
    const next = fullReset ? freshSession(initial) : newChat(snapshot);
    save({ ...next, pendingDeletion });
    if (pendingDeletion.length) void deleteRetired(pendingDeletion);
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
    return {
      controller, sessionId, model: snapshot.model, continuation: Boolean(snapshot.sessionId), currentSearch: snapshot.filters,
      activityChecks: snapshot.activityChecks,
    };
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
      turns[last] = applyTurnEvent(turn, event);
      if (turns[last] !== turn) save({ ...snapshot, turns }, event.type === "text_delta");
    }
  }

  return {
    session, update, removeActivity, start, stop, finish, receive,
    reset: () => clearConversation(true),
    newChat: () => clearConversation(false),
    retryDeletion: () => deleteRetired(),
    cleaning,
    setOpen: (open: boolean) => save({ ...current.current, open }),
    setModel: (value: string) => save({ ...current.current, model: chatModelSchema.parse(value) }),
    setDraft: (draft: string) => save({ ...current.current, draft }, true),
  };
}

export type SearchSession = ReturnType<typeof useSearchSession>;
