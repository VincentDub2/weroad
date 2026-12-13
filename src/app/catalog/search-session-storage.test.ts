import assert from "node:assert/strict";
import { test } from "node:test";
import { freshSession, interruptedMessage } from "./search-session";
import { createSessionStorage, loadSession } from "./search-session-storage";

test("draft and text bursts coalesce, interruptions survive reload and reset cancels writes", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const writes: string[] = [];
  const storage = {
    getItem: () => writes.at(-1) ?? null,
    setItem: (_key: string, value: string) => writes.push(value),
    removeItem: () => { writes.length = 0; },
  };
  const writer = createSessionStorage(storage);
  const session = freshSession({ partySize: 1, referenceDate: "2026-10-16" });
  for (const draft of ["B", "Ba", "Bal", "Bali"]) writer.schedule({ ...session, draft });
  assert.equal(writes.length, 0);
  writer.flush();
  assert.equal(loadSession(storage)?.draft, "Bali");
  assert.equal(writes.length, 1);
  const filters = { ...session.filters, budgetEur: 800 };
  for (const answer of ["Here", "Here is Bali"]) {
    writer.schedule({ ...session, filters, streaming: true, turns: [{ question: "Bali?", answer, sources: [] }] });
  }
  t.mock.timers.tick(1000);
  assert.equal(writes.length, 2);
  assert.equal(loadSession(storage)?.turns[0].answer, "Here is Bali");
  assert.equal(loadSession(storage)?.turns[0].status, interruptedMessage);
  assert.equal(loadSession(storage)?.streaming, false);
  assert.deepEqual(loadSession(storage)?.filters, filters);
  writer.schedule({ ...session, draft: "old" });
  writer.save({ ...session, draft: "completed" });
  t.mock.timers.tick(1000);
  assert.equal(loadSession(storage)?.draft, "completed");
  writer.schedule(session);
  writer.clear();
  t.mock.timers.tick(1000);
  assert.equal(loadSession(storage), undefined);
});
