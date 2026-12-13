import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { BaseCheckpointSaver } from "@langchain/langgraph-checkpoint";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { MemorySaver } from "@langchain/langgraph";
import { checkpointConfig, checkpoints, database, initializeCheckpoints, sharedCheckpoints } from "@/lib/faq/checkpoints";
import { faqCall, simulatedGateway } from "@/lib/faq/gateway.fixture";
import { DELETE, GET, POST } from "./route";
import { openThread } from "./thread";

const postgres = process.env.CHAT_CHECKPOINTER === "postgres";
const url = "https://example.test/api/chat";
const currentSearch = { partySize: 1, referenceDate: "2026-10-16" };

before(async () => {
  Object.assign(process.env, {
    AI_GATEWAY_API_KEY: "fixture", AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1", LANGFUSE_SECRET_KEY: "",
    CHAT_MAX_MODEL_CALLS: "2", CHAT_MAX_TOOL_CALLS: "1",
  });
  if (postgres) {
    const direct = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
    assert.ok(direct && process.env.NODE_TEST_CONTEXT);
    const db = database(direct);
    try {
      await db.setup();
    } finally {
      await db.pool.end();
    }
  }
});

after(async () => {
  const { saver } = await checkpoints();
  if (saver instanceof PostgresSaver) await saver.end();
});

test("local auto, explicit modes and hosted configuration fail closed when required", () => {
  const env = { ...process.env, VERCEL: "", VERCEL_ENV: "", CHAT_CHECKPOINTER: "", DATABASE_URL: "" };
  assert.equal(checkpointConfig(env).url, undefined);
  env.DATABASE_URL = "configured";
  assert.equal(checkpointConfig(env).url, "configured");
  assert.equal(checkpointConfig({ ...env, CHAT_CHECKPOINTER: "memory" }).url, undefined);
  assert.throws(() => checkpointConfig({ ...env, CHAT_CHECKPOINTER: "other" }));
  assert.throws(() => checkpointConfig({ ...env, CHAT_CHECKPOINTER: "postgres", DATABASE_URL: "" }));
  for (const VERCEL_ENV of ["preview", "production"]) {
    assert.throws(() => checkpointConfig({ ...env, VERCEL_ENV, DATABASE_URL: "" }));
    assert.throws(() => checkpointConfig({ ...env, VERCEL_ENV, CHAT_CHECKPOINTER: "memory" }));
    assert.equal(checkpointConfig({ ...env, VERCEL_ENV }).url, "configured");
  }
});

test("concurrent first requests share initialization and recover from a failed start", async () => {
  let calls = 0;
  const get = sharedCheckpoints(async () => {
    if (++calls === 1) throw Error("offline");
    return checkpoints();
  });
  await assert.rejects(Promise.all([get(), get()]));
  const [a, b] = await Promise.all([get(), get()]);
  assert.equal(calls, 2);
  assert.equal(a, b);
  assert.ok(a.saver instanceof (postgres ? PostgresSaver : MemorySaver));
});

async function browser(t: TestContext, sessionId = crypto.randomUUID()) {
  const response = await GET(new Request(url));
  assert.deepEqual(await response.json(), { enabled: true });
  const header = response.headers.get("set-cookie")!;
  assert.match(header, /HttpOnly; SameSite=Lax; Secure/);
  const cookie = header.split(";")[0];
  const request = (method: string, data = {}, signal?: AbortSignal) => new Request(url, {
    method, headers: { cookie, origin: "https://example.test" }, signal,
    body: JSON.stringify({ sessionId, ...data }),
  });
  const context = await openThread(request("POST"), sessionId, 0);
  assert.ok(!(context instanceof Response));
  await context.release();
  const { id, saver } = context.thread;
  const config = { configurable: { thread_id: id } };
  t.after(() => saver.deleteThread(id));
  return {
    id, config, saver,
    send: (question: string, continuation = false, signal?: AbortSignal) => POST(request("POST", {
      question, continuation, currentSearch, history: [{ question: "spoofed", answer: "ignored" }],
    }, signal)),
    clear: () => DELETE(request("DELETE")),
  };
}

test("isolates owners with the same UUID, restores one copy and deletes only the selected thread", async t => {
  const id = crypto.randomUUID();
  const a = await browser(t, id);
  const b = await browser(t, id);
  assert.notEqual(a.id, b.id);
  const prompts: string[][] = [];
  const gateway = simulatedGateway(({ messages }) => {
    prompts.push(messages.map(m => m.content));
    return [{ role: "assistant", content: "[TRIP] Ready." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  await (await a.send("A")).text();
  assert.equal((await b.send("B", true)).status, 410);
  await (await b.send("B")).text();
  await (await a.send("A again", true)).text();
  assert.deepEqual(prompts.map(m => m.slice(1)), [["A"], ["B"], ["A", "Ready.", "A again"]]);
  assert.equal((await b.clear()).status, 204);
  assert.equal((await b.clear()).status, 204);
  assert.equal(await b.saver.getTuple(b.config), undefined);
  assert.ok(await a.saver.getTuple(a.config));
  assert.equal((await b.send("lost", true)).status, 410);
  const error = t.mock.method(a.saver, "deleteThread", async () => { throw Error("private failure"); });
  const failed = await a.clear();
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /private failure/);
  error.mock.restore();
  assert.equal((await a.clear()).status, 204);
  assert.equal(await a.saver.getTuple(a.config), undefined);
});

test("only same-origin requests with a valid conversation ID may change memory", async () => {
  const body = JSON.stringify({ sessionId: crypto.randomUUID(), question: "hi" });
  for (const method of ["DELETE", "POST"]) {
    const mutate = method === "POST" ? POST : DELETE;
    const foreign = new Request(url, { method, headers: { origin: "https://foreign.test" }, body });
    assert.equal((await mutate(foreign)).status, 403);
    assert.equal((await mutate(new Request(url, { method, body: JSON.stringify({ question: "hi", sessionId: "raw" }) }))).status, 400);
  }
  assert.equal((await DELETE(new Request(url, { method: "DELETE", body }))).status, 403);
});

test("tool limits reset each turn and the next generation sees the visible FAQ answer and fallback", async t => {
  const a = await browser(t);
  const prompts: string[][] = [];
  const gateway = simulatedGateway(({ messages }, call) => {
    prompts.push(messages.map(m => m.content));
    if (call % 2) return [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }];
    return [{ role: "assistant", content: call === 2 ? "[FAQ 1] Flights are extra." : "Unsupported claim." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  for (const [i, question] of ["Flights?", "Is parking free?", "More?"].entries()) {
    const reply = await a.send(question, i > 0);
    assert.match(await reply.text(), /"type":"done"/);
  }
  assert.equal(prompts[2][4], "Flights are extra.");
  assert.match(prompts[4][8], /couldn’t find/);
  assert.doesNotMatch(JSON.stringify(prompts[4]), /Unsupported claim/);
});

test("deletion cannot race a stopped turn or its pending checkpoint", async t => {
  const a = await browser(t);
  const controller = new AbortController();
  const entered = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<void>();
  const gateway = simulatedGateway(() => [{ role: "assistant", tool_calls: [faqCall("flights")] }]);
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (gateway.calls()) {
      entered.resolve();
      await delayed.promise;
      return new Response(null, { status: 401 });
    }
    return gateway.fetch(input, init);
  });
  const reply = await a.send("Flights?", false, controller.signal);
  await entered.promise;
  assert.equal((await a.clear()).status, 409);
  assert.equal((await a.send("concurrent")).status, 409);
  if (postgres) {
    const other = await initializeCheckpoints(process.env);
    assert.ok(other.saver instanceof PostgresSaver);
    assert.equal(await other.acquire(a.id, 1000), undefined);
    await other.saver.end();
  }
  controller.abort();
  delayed.resolve();
  await reply.text();
  assert.equal((await a.clear()).status, 204);
  assert.equal(await a.saver.getTuple(a.config), undefined);
});

test("a second runtime restores durable state and starts empty in memory mode", async t => {
  const a = await browser(t);
  t.mock.method(globalThis, "fetch", simulatedGateway(() => [{ role: "assistant", content: "[TRIP] Ready." }]).fetch);
  await (await a.send("Hello")).text();
  const other = await initializeCheckpoints(process.env);
  try {
    assert.equal(Boolean(await other.saver.getTuple(a.config)), postgres);
  } finally {
    if (other.saver instanceof PostgresSaver) await other.saver.end();
  }
});

test("a rejected batch leaves no unmatched tool requests in a follow-up", async t => {
  const a = await browser(t);
  const prompts: string[][] = [];
  const gateway = simulatedGateway(({ messages }, call) => {
    prompts.push(messages.map(m => m.role));
    if (call === 1) return [{ role: "assistant", tool_calls: [faqCall("flights"), faqCall("visas", null, 1)] }];
    return [{ role: "assistant", content: "[TRIP] Ready." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  assert.match(await (await a.send("Both?")).text(), /tool_calls/);
  const followup = await a.send("What next?", true);
  assert.match(await followup.text(), /Ready/);
  assert.equal(prompts[1].filter(role => role === "assistant").length, 0);
});

test("an aborted stream holds its lease until a delayed native save completes", { timeout: 10000 }, async t => {
  const a = await browser(t);
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const saver: BaseCheckpointSaver = a.saver;
  const put = saver.put.bind(saver);
  t.mock.method(a.saver, "put", async (...args: Parameters<typeof put>) => {
    started.resolve();
    await resume.promise;
    return put(...args);
  });
  t.mock.method(globalThis, "fetch", simulatedGateway(() => [{ role: "assistant", content: "[TRIP] Ready." }]).fetch);
  const controller = new AbortController();
  const reply = await a.send("Delayed", false, controller.signal);
  await started.promise;
  controller.abort();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal((await a.clear()).status, 409);
  } finally {
    resume.resolve();
    await reply.text();
  }
  assert.equal((await a.clear()).status, 204);
  assert.equal(await a.saver.getTuple(a.config), undefined);
});
