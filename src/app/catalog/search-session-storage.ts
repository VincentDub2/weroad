import { freshSession, interruptedMessage, savedSession, type Session } from "./search-session";

const storageKey = "weroad:search-session";
type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function loadSession(storage?: SessionStorage) {
  try {
    const raw = (storage ?? sessionStorage).getItem(storageKey);
    if (!raw) return;
    const data = JSON.parse(raw);
    const restored = savedSession.parse(data);
    if (data.version !== 2) {
      return { ...freshSession(restored.filters), activityChecks: restored.activityChecks, open: restored.open };
    }
    const last = restored.turns.at(-1);
    if (restored.streaming && last) last.status = interruptedMessage;
    restored.streaming = false;
    return restored;
  } catch {
    // Invalid sessions and unavailable storage both start fresh.
  }
}

export function createSessionStorage(storage?: SessionStorage) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Session | undefined;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  }

  function save({ sessionId, pendingDeletion, filters, model, activityChecks, turns, draft, open, streaming }: Session) {
    cancel();
    try {
      (storage ?? sessionStorage).setItem(storageKey, JSON.stringify({
        version: 2, sessionId, pendingDeletion, filters, model, activityChecks, turns, draft, open, streaming,
      }));
    } catch {
      // The in-memory session still works if browser storage is full or unavailable.
    }
  }

  function flush() {
    if (pending) save(pending);
  }

  return {
    save, flush,
    schedule(next: Session) {
      pending = next;
      timer ??= setTimeout(flush, 250);
    },
    clear() {
      cancel();
      try {
        (storage ?? sessionStorage).removeItem(storageKey);
      } catch {
        // Storage is unavailable.
      }
    },
  };
}
