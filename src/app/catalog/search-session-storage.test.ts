import assert from "node:assert/strict";
import { test } from "node:test";
import { freshSession, interruptedMessage, newChat } from "./search-session";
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

test("pre-checkpoint snapshots retain the search without replaying the old chat", () => {
  const snapshot = {
    ...freshSession({ query: "Bali", partySize: 2, referenceDate: "2026-10-16" }),
    sessionId: crypto.randomUUID(), turns: [{ question: "Old", answer: "Old reply", sources: [] }],
    open: true, draft: "old draft",
  };
  const migrated = loadSession({
    getItem: () => JSON.stringify(snapshot), setItem() {}, removeItem() {},
  });
  assert.deepEqual(migrated, { ...freshSession(snapshot.filters), open: true });
});

test("New chat retains the search, activity evidence and results and discards queued text", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const filters = { partySize: 2, referenceDate: "2026-10-16", requiredActivities: ["hiking"] };
  const activityChecks = [{ activity: "hiking", candidateIds: [1], reviews: [{ tripId: 1, evidence: null }] }];
  const current = {
    ...freshSession(filters), activityChecks, results: [], exclusions: {}, draft: "old draft",
    sessionId: crypto.randomUUID(), turns: [{ question: "Old", answer: "Old reply", sources: [] }],
    streaming: true,
  };
  let saved = "";
  const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; }, removeItem() {} };
  const writer = createSessionStorage(storage);
  writer.schedule(current);
  const next = newChat(current);
  assert.equal(next.results, current.results);
  assert.equal(next.exclusions, current.exclusions);
  writer.save(next);
  t.mock.timers.tick(1000);
  assert.deepEqual(loadSession(storage), { ...freshSession(filters), activityChecks, open: true });
});

test("the model stays with the chat across reloads and older snapshots default to Max", () => {
  const session = freshSession({ partySize: 1, referenceDate: "2026-10-16" });
  assert.equal(session.model, "alibaba/qwen4-max");
  let saved = "";
  const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; }, removeItem() {} };
  createSessionStorage(storage).save({ ...session, model: "alibaba/qwen4-35b-a3b" });
  const restored = loadSession(storage);
  assert.equal(restored?.model, "alibaba/qwen4-35b-a3b");
  assert.ok(restored);
  assert.equal(newChat(restored).model, "alibaba/qwen4-max");
  saved = JSON.stringify({ ...session, version: 2, model: undefined, draft: "Bali" });
  assert.deepEqual(loadSession(storage), { ...session, draft: "Bali" });
});
