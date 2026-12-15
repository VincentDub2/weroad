import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { BaseCheckpointSaver } from "@langchain/langgraph-checkpoint";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { MemorySaver } from "@langchain/langgraph";
import { checkpointConfig, checkpoints, database, initializeCheckpoints, sharedCheckpoints } from "@/lib/agent/checkpoints";
import { faqCall, simulatedGateway } from "@/lib/agent/gateway.fixture";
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
    id, config, saver, request,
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
    return [{ role: "assistant", content: "Ready." }];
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
  const body = JSON.stringify({ sessionId: crypto.randomUUID(), question: "hi", currentSearch });
  for (const method of ["DELETE", "POST"]) {
    const mutate = method === "POST" ? POST : DELETE;
    const foreign = new Request(url, { method, headers: { origin: "https://foreign.test" }, body });
    assert.equal((await mutate(foreign)).status, 403);
    assert.equal((await mutate(new Request(url, { method, body: JSON.stringify({ question: "hi", currentSearch, sessionId: "raw" }) }))).status, 400);
  }
  assert.equal((await DELETE(new Request(url, { method: "DELETE", body }))).status, 403);
});

test("tool limits reset each turn and memory keeps cited and uncited answers without reference tokens", async t => {
  const a = await browser(t);
  const prompts: string[][] = [];
  const gateway = simulatedGateway(({ messages }, call) => {
    prompts.push(messages.map(m => m.content));
    if (call % 2) return [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }];
    return [{ role: "assistant", content: call === 2 ? "Flights are extra.[faq:f1]" : "I can’t verify parking." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  for (const [i, question] of ["Flights?", "Is parking free?", "More?"].entries()) {
    const reply = await a.send(question, i > 0);
    assert.match(await reply.text(), /"type":"done"/);
  }
  assert.equal(prompts[2][4], "Flights are extra.");
  assert.equal(prompts[4][8], "I can’t verify parking.");
});

test("a previous FAQ reference cannot create a link without a fresh lookup", async t => {
  const a = await browser(t);
  const gateway = simulatedGateway((_, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "Flights are extra.[faq:f1]" }]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  assert.match(await (await a.send("Are flights included?")).text(), /9841189586194/);
  const followUp = await (await a.send("Can you repeat that?", true)).text();
  assert.match(followUp, /Flights are extra/);
  assert.doesNotMatch(followUp, /"type":"source"|\[faq:/);
  assert.equal(gateway.calls(), 3);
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
  t.mock.method(globalThis, "fetch", simulatedGateway(() => [{ role: "assistant", content: "Ready." }]).fetch);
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
    return [{ role: "assistant", content: "Ready." }];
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
  t.mock.method(globalThis, "fetch", simulatedGateway(() => [{ role: "assistant", content: "Ready." }]).fetch);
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

function lowThreshold(t: TestContext) {
  const prior = process.env;
  process.env = { ...prior, CHAT_SUMMARY_TOKENS: "250", CHAT_MAX_MODEL_CALLS: "1" };
  t.after(() => { process.env = prior; });
}

const longReply = "Old wording. " + "Travel details. ".repeat(90);
const privateSummary = "Internal context. Cooking class required. Kayaking optional. Dropping the class was hypothetical. Japan rejected. January card 15-9, €879.";

test("native compression persists across requests and only the active search controls a follow-up", async t => {
  lowThreshold(t);
  const a = await browser(t);
  const b = await browser(t);
  const prompts: string[][] = [];
  const summaries: string[] = [];
  const gateway = simulatedGateway(({ messages }) => {
    if (messages.length === 1) {
      summaries.push(messages[0].content);
      return [{ role: "assistant", content: privateSummary }];
    }
    prompts.push(messages.map(m => m.content));
    const question = messages.at(-1)?.content;
    return [{ role: "assistant", content: question?.startsWith("Expand") ? longReply : "Still February." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  await (await a.send("Expand. I need a cooking class, kayaking is optional. What if I skipped the class?")).text();
  assert.equal(summaries.length, 0);
  const reply = await POST(a.request("POST", {
    question: "Keep it?", continuation: true, summary: "untrusted",
    currentSearch: { ...currentSearch, from: "2027-02-01", to: "2027-02-28" },
  }));
  const events = await reply.text();
  assert.match(events, /Still February/);
  assert.doesNotMatch(events, /Internal context|trips_shown|search_updated|interrupted/);
  assert.equal(summaries.length, 1);
  assert.match(summaries[0], /Old wording/);
  assert.match(summaries[0], /active must-have.*optional interests/);
  assert.match(summaries[0], /hypothetical relaxations/);
  assert.match(summaries[0], /I need a cooking class, kayaking is optional/);
  assert.doesNotMatch(summaries[0], /Keep it/);
  assert.match(prompts[1][0], /2027-02-01/);
  assert.doesNotMatch(JSON.stringify(prompts[1]), /Old wording|untrusted/);
  assert.equal(prompts[1].length, 3);
  assert.ok(prompts[1][1].includes(privateSummary));
  const saved = await a.saver.getTuple(a.config);
  const messages = saved!.checkpoint.channel_values.messages as { text: string; additional_kwargs: Record<string, unknown> }[];
  assert.equal(messages.length, 3);
  assert.equal(messages[0].additional_kwargs.lc_source, "summarization");
  assert.equal(messages[0].text, prompts[1][1]);
  await (await a.send("Expand", true)).text();
  assert.deepEqual(prompts[2].slice(1), [messages[0].text, "Keep it?", "Still February.", "Expand"]);
  await (await a.send("Another question", true)).text();
  assert.equal(summaries.length, 2);
  assert.ok(summaries[1].includes(privateSummary));
  assert.equal(prompts[3].filter(m => m.includes(privateSummary)).length, 1);
  await (await b.send("Independent")).text();
  assert.deepEqual(prompts[4].slice(1), ["Independent"]);
  assert.equal((await a.clear()).status, 204);
  assert.equal(await a.saver.getTuple(a.config), undefined);
  assert.deepEqual(await Array.fromAsync(a.saver.list(a.config)), []);
  assert.ok(await b.saver.getTuple(b.config));
  assert.equal((await a.send("Lost", true)).status, 410);
  const fresh = await browser(t);
  await (await fresh.send("Fresh")).text();
  assert.deepEqual(prompts[5].slice(1), ["Fresh"]);
});

test("a threshold reached during search retains the current tool pair and never replays the update", async t => {
  lowThreshold(t);
  process.env.CHAT_MAX_MODEL_CALLS = "2";
  process.env.CHAT_SUMMARY_TOKENS = "100";
  const a = await browser(t);
  const inputs: { role: string; content: string; tool_calls?: { id: string }[]; tool_call_id?: string }[][] = [];
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [{
      id: "update-once", index: 0, type: "function",
      function: { name: "updateSearchFilters", arguments: JSON.stringify({ changes: { query: "Bali" } }) },
    }] }];
    return [{ role: "assistant", content: messages.length === 1 ? privateSummary : "Bali selected." }];
  });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (body.tools) inputs.push(body.messages);
    return gateway.fetch(input, init);
  });
  const reply = await (await a.send("Change to Bali")).text();
  assert.equal(gateway.calls(), 3);
  assert.equal(inputs.length, 2);
  assert.deepEqual(inputs[1].map(m => m.role), ["system", "user", "assistant", "tool"]);
  assert.equal(inputs[1][2].tool_calls?.[0].id, inputs[1][3].tool_call_id);
  assert.equal(reply.match(/search_updated/g)?.length, 1);
  assert.match(reply, /Bali selected/);
  assert.doesNotMatch(reply, /Internal context|trips_shown|interrupted/);
});

for (const failure of ["provider", "empty", "timeout", "cancel"] as const) {
  test("a summary " + failure + " preserves earlier memory and allows recovery", { timeout: 10000 }, async t => {
    lowThreshold(t);
    const a = await browser(t);
    const controller = new AbortController();
    const gateway = simulatedGateway(({ messages }, call) => [{
      role: "assistant", content: call === 1 ? longReply : messages.length === 1 ? privateSummary : "Recovered.",
    }]);
    let fail = true;
    let attempts = 0;
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (fail && !JSON.parse(String(init?.body)).tools) {
        attempts++;
        if (failure === "provider") return Response.json({ error: { message: "private provider failure" } }, { status: 401 });
        if (failure === "empty") return simulatedGateway(() => [{ role: "assistant", content: " " }]).fetch(input, init);
        if (failure === "cancel") controller.abort();
        await new Promise((_, reject) => {
          if (init?.signal?.aborted) reject(init.signal.reason);
          else init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        });
      }
      return gateway.fetch(input, init);
    });
    await (await a.send("Remember")).text();
    if (failure === "timeout") process.env.CHAT_MAX_ELAPSED_MS = "300";
    const reply = await (await a.send("Question", true, controller.signal)).text();
    assert.equal(attempts, 1);
    assert.equal(gateway.calls(), 1);
    if (failure === "cancel") assert.equal(reply, "");
    else assert.match(reply, failure === "timeout" ? /elapsed/ : /interrupted/);
    assert.doesNotMatch(reply, /text_delta|trips_shown|search_updated|private provider/);
    const checkpoint = await a.saver.getTuple(a.config);
    const history = JSON.stringify(checkpoint!.checkpoint.channel_values.messages);
    assert.match(history, /Old wording/);
    assert.doesNotMatch(history, /Error generating summary|private provider|summarization/);
    fail = false;
    process.env.CHAT_MAX_ELAPSED_MS = "60000";
    assert.match(await (await a.send("Try again", true)).text(), /Recovered/);
  });
}

test("failed compression after a search update cannot reapply the tool or leak its error", async t => {
  lowThreshold(t);
  process.env.CHAT_MAX_MODEL_CALLS = "2";
  process.env.CHAT_SUMMARY_TOKENS = "100";
  const a = await browser(t);
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [{
      id: "change", index: 0, type: "function",
      function: { name: "updateSearchFilters", arguments: JSON.stringify({ changes: { query: "Bali" } }) },
    }] }];
    return [{ role: "assistant", content: messages.length === 1 ? privateSummary : "Back to planning." }];
  });
  let fail = true;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (fail && !JSON.parse(String(init?.body)).tools) return new Response("sensitive provider detail", { status: 401 });
    return gateway.fetch(input, init);
  });
  const reply = await (await a.send("Change to Bali")).text();
  assert.equal(reply.match(/search_updated/g)?.length, 1);
  assert.match(reply, /interrupted/);
  assert.doesNotMatch(reply, /sensitive provider|text_delta|trips_shown/);
  fail = false;
  const next = await (await a.send("Continue", true)).text();
  assert.match(next, /Back to planning/);
  assert.doesNotMatch(next, /search_updated|tool_result|sensitive provider|trips_shown/);
});
