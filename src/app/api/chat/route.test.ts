import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import { HumanMessage } from "@langchain/core/messages";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-node";
import type { CurrentSearch } from "@/app/catalog/current-search";
import type { ChatEvent } from "@/lib/agent/chat-events";
import { faqCall, simulatedGateway } from "@/lib/agent/gateway.fixture";
import { langfuseConfig, startTrace } from "@/lib/agent/langfuse";
import { GET, POST } from "./route";

function request() {
  const currentSearch = { partySize: 1, referenceDate: "2026-10-16" };
  return new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ question: "Are flights included?", currentSearch }),
  });
}

function configureGateway(t: TestContext, key: string) {
  const original = process.env;
  process.env = { ...original, LANGFUSE_SECRET_KEY: "", AI_GATEWAY_API_KEY: key, AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1" };
  t.after(() => { process.env = original; });
}

test("reports how to enable chat when the server has no gateway key", async (t) => {
  configureGateway(t, "");
  assert.deepEqual(await (await GET(request())).json(), { enabled: false });
  const response = await POST(request());
  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /AI_GATEWAY_API_KEY.*\.env\.local/);
});

test("rejects a chat turn without the application search context", async t => {
  configureGateway(t, "fixture");
  const response = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ question: "Are flights included?" }),
  }));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { message: "Invalid chat context." });
});

async function readEvents(response: Response): Promise<ChatEvent[]> {
  assert.match(response.headers.get("content-type") ?? "", /application\/x-ndjson/);
  return (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
}

test("the chat endpoint streams a sourced flight answer", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "International flights " }, { content: "are not included.[faq:f1]" }]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(request()));
  const chunks = events.filter((event) => event.type === "text_delta");
  assert.ok(chunks.length > 1);
  assert.match(chunks.map(({ text }) => text).join(""), /international flights are not included/i);
  assert.ok(events.some((event) => event.type === "source" && event.url.includes("9841189586194")));
  assert.equal(events.at(-1)?.type, "done");
});

test("authentication errors stop immediately without sending provider details", async (t) => {
  configureGateway(t, "fixture");
  const provider = t.mock.method(globalThis, "fetch", async () => new Response("private provider details", { status: 401 }));
  const events = await readEvents(await POST(request()));
  assert.equal(provider.mock.callCount(), 1);
  assert.deepEqual(events.at(-1), { type: "interrupted", reason: "provider", status: 401 });
  assert.doesNotMatch(JSON.stringify(events), /private provider details/);
});

const january = {
  query: "Bali",
  from: "2027-01-01",
  to: "2027-01-31",
  budgetEur: 1000,
  partySize: 1,
  referenceDate: "2026-10-16",
};

const february = { from: "2027-02-01", to: "2027-02-28" };

function searchRequest(
  question: string, currentSearch: CurrentSearch = january,
  sessionId?: string, continuation = false, model?: unknown,
) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { cookie: "weroad_owner=" + "a".repeat(64) },
    body: JSON.stringify({ question, currentSearch, sessionId, continuation, model }),
  });
}

test("chat model defaults to Max and rejects invalid choices without changing the thread", async t => {
  configureGateway(t, "fixture");
  process.env.AI_GATEWAY_MODEL = "evaluation-only";
  const id = crypto.randomUUID();
  const gateway = simulatedGateway(() => [{ role: "assistant", content: "Remembered." }]);
  const requests: { model: string; messages: unknown[] }[] = [];
  t.mock.method(globalThis, "fetch", (input: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return gateway.fetch(input, init);
  });
  await readEvents(await POST(searchRequest("First trip", january, id)));
  assert.equal(requests[0].model, "alibaba/qwen4-max");
  for (const invalid of ["unknown", "evaluation-only", "", null, 1, {}, ["alibaba/qwen4-max"]]) {
    const response = await POST(searchRequest("Invalid turn", january, id, true, invalid));
    assert.equal(response.status, 400);
  }
  assert.equal(requests.length, 1);
  for (const choice of ["alibaba/qwen4-35b-a3b", "alibaba/qwen4-max"]) {
    const events = await readEvents(await POST(searchRequest("Next trip", january, id, true, choice)));
    assert.equal(events.at(-1)?.type, "done");
    const request = requests.at(-1)!;
    assert.equal(request.model, choice);
    assert.match(JSON.stringify(request.messages), /First trip/);
    assert.doesNotMatch(JSON.stringify(request.messages), /Invalid turn/);
  }
});

function tripCall(name: string, args: object | string, index = 0) {
  return {
    index,
    id: crypto.randomUUID(),
    type: "function",
    function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) },
  };
}

test("applies a February Bali refinement before streaming the sourced flights answer", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) {
      assert.match(messages[0].content, /"query":"Bali"/);
      assert.match(messages[0].content, /"budgetEur":1000/);
      assert.match(messages[0].content, /"partySize":1/);
      assert.match(messages[0].content, /2027-01-01/);
      return [{ role: "assistant", tool_calls: [
        tripCall("updateSearchFilters", { changes: february }),
        faqCall("Are flights included?", null, 1),
      ] }];
    }
    const change = messages.find(({ role, content }) => role === "tool" && content.includes("2027-02-03"));
    assert.match(change?.content ?? "", /"priceEur":929/);
    const { ref } = JSON.parse(change!.content).results[0];
    assert.match(ref, /^\[trip:r[0-9a-f]{8}-\d+\]$/);
    return [
      { role: "assistant", content: "Bali has a February trip at €929.[faq:f999]" + ref },
      { content: "Return international flights are not included.[faq:f1]" },
    ];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);

  const events = await readEvents(await POST(searchRequest("Change to February. Are flights included?")));
  const applied = events.find((event) => event.type === "search_updated");
  assert.deepEqual(applied?.filters, { ...january, ...february });
  assert.equal(applied?.results[0]?.featuredDeparture.priceEur, 929);
  assert.equal(events.find(e => e.type === "trips_shown")?.recommendations.trips[0].featuredDeparture.id, "15-10");
  assert.equal(applied?.results[0]?.featuredDeparture.startingDate, "2027-02-03");
  assert.ok(events.findIndex((event) => event.type === "search_updated") <
    events.findIndex((event) => event.type === "text_delta"));
  assert.ok(events.some((event) => event.type === "source" && event.title === "Are flights included?"));
  assert.equal(events.at(-1)?.type, "done");
});

test("hypothetical exploration and trip details leave the current search unchanged", async (t) => {
  configureGateway(t, "fixture");
  let exploredTrip: number;
  const gateway = simulatedGateway(({ messages }, call) => {
    const results = messages.filter(({ role }) => role === "tool");
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", february)] }];
    if (call === 2) {
      const result = JSON.parse(results[0].content);
      exploredTrip = result.results[0].id;
      assert.equal(result.results[0].featuredDeparture.priceEur, 929);
      return [{ role: "assistant", tool_calls: [tripCall("getTripDetails", { tripId: exploredTrip })] }];
    }
    const details = JSON.parse(results[1].content);
    assert.equal(details.id, exploredTrip);
    assert.ok(details.itinerary.length);
    assert.ok(details.departures.every(({ startingDate }: { startingDate: string }) => startingDate.startsWith("2027-01-")));
    return [{ role: "assistant", content: "In February, Bali starts at €929. Would those dates work for you?" }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);

  const events = await readEvents(await POST(searchRequest("What if I went in February?")));
  assert.ok(events.some((event) => event.type === "text_delta" && event.text.includes("€929")));
  assert.equal(events.some((event) => event.type === "search_updated"), false);
  assert.equal(events.at(-1)?.type, "done");
});

test("saved context counts all matches and ignores hypothetical results, cards and rejected edits", async t => {
  configureGateway(t, "fixture");
  const prompts: string[] = [];
  const gateway = simulatedGateway(({ messages }, call) => {
    prompts.push(messages[0].content);
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", { query: "Bali" })] }];
    if (call === 2) return [{ role: "assistant", tool_calls: [
      tripCall("updateSearchFilters", { changes: { budgetEur: 1 }, removeActivities: ["kayaking"] }),
    ] }];
    const { ref } = JSON.parse(messages.find(m => m.role === "tool")!.content).results[0];
    return [{ role: "assistant", content: "Bali is another option." + ref }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("What about Bali?", {
    referenceDate: january.referenceDate, partySize: 1, query: "hiking",
  })));
  assert.ok(events.some(e => e.type === "trips_shown"));
  assert.ok(events.some(e => e.type === "tool_result" && e.rejected));
  assert.equal(prompts.length, 3);
  assert.equal(new Set(prompts).size, 1);
  const context = JSON.parse(prompts[0].split("\n").at(-1)!);
  assert.equal(context.exactMatchCount, 5);
  assert.equal(context.query, "hiking");
  assert.equal(context.from, null);
  assert.equal(context.to, null);
});

test("the model sees the effective month and party budget while the stored preset stays relative", async t => {
  configureGateway(t, "fixture");
  const prompts: string[] = [];
  const gateway = simulatedGateway(({ messages }, call) => {
    prompts.push(messages[0].content);
    if (call === 1) return [{ role: "assistant", tool_calls: [
      tripCall("updateSearchFilters", { changes: { relativeDates: "next-month" } }),
    ] }];
    return [{ role: "assistant", content: "I switched to November." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const filters = {
    referenceDate: january.referenceDate, query: "Thailand", partySize: 2, dateMode: "departure",
    budgetScope: "party", budgetEur: 3500,
  } as const;
  const events = await readEvents(await POST(searchRequest("Next month", filters)));
  assert.deepEqual(events.find(e => e.type === "search_updated")?.filters, { ...filters, relativeDates: "next-month" });
  assert.deepEqual(JSON.parse(prompts[1].split("\n").at(-1)!), {
    ...filters, relativeDates: "next-month", from: "2026-11-01", to: "2026-11-30",
    requiredActivities: [], mood: null, feature: "cheapest", exactMatchCount: 1,
    activityChecksIncomplete: false, activityChecks: [],
  });
});

test("FAQ-only turns leave the existing search unchanged", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "International flights are not included.[faq:f1]" }]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Are flights included?")));
  assert.equal(events.some((event) => event.type === "search_updated"), false);
  assert.ok(events.some((event) => event.type === "source" && event.title === "Are flights included?"));
});

for (const [label, args] of [
  ["unfinished JSON", '{"changes":{"from":"2027-02-01","to":"2027-02-28"'],
  ["reversed dates", { changes: { from: "2027-02-28", to: "2027-02-01" } }],
  ["all omitted", { changes: {} }],
  ["invalid party size", { changes: { ...february, partySize: 0 } }],
] as const) {
  test(`rejects an update with ${label} without applying any change`, async (t) => {
    configureGateway(t, "fixture");
    const gateway = simulatedGateway((_request, call) => call === 1
      ? [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", args)] }]
      : [{ role: "assistant", content: "Could you confirm your dates and number of travelers?" }]);
    t.mock.method(globalThis, "fetch", gateway.fetch);
    const events = await readEvents(await POST(searchRequest("Change my dates")));
    assert.equal(events.some((event) => event.type === "search_updated"), false);
    if (label === "reversed dates" || label === "all omitted") {
      assert.ok(events.some(event => event.type === "tool_result" && event.tool === "updateSearchFilters" && event.rejected));
    }
    assert.ok(["interrupted", "done"].includes(events.at(-1)?.type ?? ""));
  });
}

test("explicitly clears the budget while retaining omitted dates and party size", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: { budgetEur: null } })] }]
    : [{ role: "assistant", content: "I removed your budget cap." }]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Remove my budget cap")));
  const applied = events.find((event) => event.type === "search_updated");
  assert.ok(applied);
  const withoutBudget: CurrentSearch = { ...january };
  delete withoutBudget.budgetEur;
  assert.deepEqual(applied.filters, withoutBudget);
});

test("prior turns are context while a manual budget removal stays in force", async (t) => {
  configureGateway(t, "fixture");
  const prompts: string[] = [];
  const gateway = simulatedGateway(({ messages }, call) => {
    prompts.push(messages[0].content);
    if (call === 1) return [{ role: "assistant", content: "I set the budget." }];
    if (call === 2) {
      assert.ok(messages.some(({ role, content }) => role === "user" && content.includes("€1,000")));
      return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: february })] }];
    }
    return [{ role: "assistant", content: "I changed the dates to February." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const withoutBudget: CurrentSearch = { ...january };
  delete withoutBudget.budgetEur;
  const id = crypto.randomUUID();
  await readEvents(await POST(searchRequest("Keep it under €1,000", january, id)));
  const events = await readEvents(await POST(searchRequest("Change to February", withoutBudget, id, true)));
  assert.deepEqual(events.find((event) => event.type === "search_updated")?.filters, { ...withoutBudget, ...february });
  assert.equal(prompts.length, 3);
  assert.match(prompts[0], /"budgetEur":1000/);
  assert.match(prompts[1], /"budgetEur":null/);
  const cleared = JSON.parse(prompts[1].split("\n").at(-1)!);
  assert.deepEqual(cleared, {
    ...withoutBudget, budgetEur: null, budgetScope: "person", dateMode: "window", relativeDates: null,
    requiredActivities: [], mood: null, feature: "cheapest", exactMatchCount: 1,
    activityChecksIncomplete: false, activityChecks: [],
  });
  assert.deepEqual(JSON.parse(prompts[2].split("\n").at(-1)!), { ...cleared, ...february });
  assert.doesNotMatch(prompts[2], /2027-01-01/);
});

test("a successful trip update keeps its reply when the accompanying FAQ has no source", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [
      tripCall("updateSearchFilters", { changes: february }),
      faqCall("teleportation", null, 1),
    ] }]
    : [{ role: "assistant", content: "I couldn’t verify teleportation. I changed the Bali dates and found a €929 departure." }]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Change to February. Can I teleport there?")));
  const text = events.filter((event) => event.type === "text_delta").map(({ text }) => text).join("");
  assert.match(text, /couldn’t verify/i);
  assert.match(text, /€929/);
  assert.equal(events.some((event) => event.type === "source"), false);
  assert.equal(events.at(-1)?.type, "done");
});

test("the assistant streams a plain clarification before calling a tool", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(() => [
    { role: "assistant", content: "When would you " },
    { content: "like to travel?" },
  ]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("I forgot to tell you when I can travel")));
  const chunks = events.filter(e => e.type === "text_delta").map(e => e.text);
  assert.equal(chunks.length, 2);
  assert.equal(chunks.join(""), "When would you like to travel?");
  assert.equal(events.some((event) => event.type === "search_updated"), false);
});

for (const status of [503, 429]) {
  test(`retries a transient HTTP ${status} once within the same logical generation`, async t => {
    configureGateway(t, "fixture");
    process.env.CHAT_MAX_MODEL_CALLS = "2";
    const gateway = simulatedGateway((_, call) => call === 1
      ? [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: february })] }]
      : [{ role: "assistant", content: "Updated to February." }]);
    Object.assign(process.env, langfuse);
    const { spans } = captureSpans(t);
    let attempts = 0;
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (++attempts === 2) {
        return Response.json({ error: { message: "Temporarily busy" } }, { status, headers: { "Retry-After": "1" } });
      }
      return gateway.fetch(input, init);
    });
    const events = await readEvents(await POST(searchRequest("Change to February")));
    assert.equal(attempts, 3);
    assert.equal(spans.filter(span => span.attributes["langfuse.observation.type"] === "generation").length, 2);
    assert.equal(events.filter(e => e.type === "search_updated").length, 1);
    assert.deepEqual(events.filter(e => e.type === "text_delta"), [{ type: "text_delta", text: "Updated to February." }]);
    assert.equal(events.at(-1)?.type, "done");
  });
}

test("cancelling during retry backoff prevents a second request", async t => {
  configureGateway(t, "fixture");
  Object.assign(process.env, langfuse, { LANGFUSE_PROJECT_ID: "" });
  const flushes: number[] = [];
  const { spans } = captureSpans(t, async () => { flushes.push(spans.length); });
  const controller = new AbortController();
  const provider = t.mock.method(globalThis, "fetch", async () => {
    setTimeout(() => controller.abort(), 50);
    return new Response("Busy", { status: 503 });
  });
  const response = await POST(new Request(request(), { signal: controller.signal }));
  assert.equal(await response.text(), "");
  // The client's first randomized retry delay is at most two seconds.
  await new Promise(resolve => setTimeout(resolve, 2100));
  assert.equal(provider.mock.callCount(), 1);
  assert.equal(spans.length, 2);
  assert.deepEqual(flushes, [2]);
  assert.equal(spans.at(-1)?.attributes["langfuse.observation.output"], "cancelled");
});

test("a broken stream preserves the update, cards and partial text without replay", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: february })] }];
    const { ref } = JSON.parse(messages.at(-1)!.content).results[0];
    return [{ role: "assistant", content: "Here is Bali." + ref }];
  });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await gateway.fetch(input, init);
    if (gateway.calls() < 2) return response;
    const stream = (await response.text()).replace("[DONE]", JSON.stringify({ error: { message: "Broken stream" } }));
    return new Response(stream, { headers: response.headers });
  });
  const events = await readEvents(await POST(searchRequest("Switch to February and show me Bali.")));
  assert.equal(gateway.calls(), 2);
  assert.equal(events.filter(e => e.type === "search_updated").length, 1);
  assert.equal(events.filter(e => e.type === "trips_shown").length, 1);
  assert.deepEqual(events.filter(e => e.type === "text_delta"), [{ type: "text_delta", text: "Here is Bali." }]);
  assert.deepEqual(events.at(-1), { type: "interrupted", reason: "provider" });
});

for (const afterUpdate of [false, true]) {
  test(`signals provider interruption ${afterUpdate ? "after" : "before"} applying a search update`, async (t) => {
    configureGateway(t, "fixture");
    const gateway = simulatedGateway(() => [{
      role: "assistant",
      tool_calls: [tripCall("updateSearchFilters", { changes: february })],
    }]);
    const provider = t.mock.method(globalThis, "fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      afterUpdate && gateway.calls() === 0
        ? gateway.fetch(input, init)
        : Promise.resolve(new Response("fixture failure", { status: 500 })));
    const events = await readEvents(await POST(searchRequest("Change to February")));
    assert.equal(provider.mock.callCount(), afterUpdate ? 3 : 2);
    const applied = events.find((event) => event.type === "search_updated");
    if (afterUpdate) {
      assert.deepEqual(applied?.filters, { ...january, ...february });
      assert.equal(applied?.results[0]?.featuredDeparture.priceEur, 929);
    } else {
      assert.equal(applied, undefined);
    }
    assert.equal(events.at(-1)?.type, "interrupted");
  });
}

test("inspection reports the applied search and FAQ lookup without exposing private model data", async t => {
  configureGateway(t, "private-fixture-key");
  const gateway = simulatedGateway((_, call) => call === 1
    ? [{ role: "assistant", reasoning_content: "private reasoning", tool_calls: [
      tripCall("updateSearchFilters", { changes: february }),
      faqCall("Are flights included?", null, 1),
    ] }]
    : [{ role: "assistant", content: "Flights are not included.[faq:f1]" }]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Change to February. Are flights included?")));
  const tools = events.filter(event => event.type === "tool_result");
  const applied = tools.find(event => event.tool === "updateSearchFilters");
  assert.equal(applied?.count, 1);
  assert.deepEqual(applied?.fields, ["dates"]);
  assert.ok(tools.some(event => event.tool === "searchFaqs" && event.count > 0));
  assert.ok(tools.every(event => Number.isFinite(event.durationMs) && event.durationMs >= 0));
  assert.doesNotMatch(JSON.stringify(tools), /private|Are flights included|messages|arguments/i);
});

test("zero-result exploration and application count only the exact search exclusions", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", { budgetEur: 800 })] }];
    if (call === 2) return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: { budgetEur: 800 } }, 1)] }];
    return [{ role: "assistant", content: "Bali would be €129 over your budget." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Check €800, then set that cap.", { ...january, ...february })));
  const tools = events.filter(event => event.type === "tool_result");
  assert.deepEqual(new Set(tools.map(event => event.tool)), new Set(["searchTrips", "updateSearchFilters"]));
  for (const event of tools) {
    assert.equal(event.count, 0);
    assert.deepEqual(event.fields, ["budget"]);
    assert.equal(event.alternatives, 1);
    assert.deepEqual(event.exclusions, { query: 490, closed: 5, dates: 4, budget: 1 });
  }
  assert.equal(events.filter(event => event.type === "search_updated").length, 1);
});

function captureSpans(t: TestContext, flush = async () => {}) {
  const spans: ReadableSpan[] = [];
  t.mock.method(LangfuseSpanProcessor.prototype, "onEnd", (span: ReadableSpan) => {
    spans.push(span);
  });
  const delivery = t.mock.method(LangfuseSpanProcessor.prototype, "forceFlush", flush);
  return { spans, delivery };
}

const langfuse = {
  LANGFUSE_CAPTURE_CONTENT: "false",
  LANGFUSE_PUBLIC_KEY: "public-fixture",
  LANGFUSE_SECRET_KEY: "secret-fixture",
  LANGFUSE_BASE_URL: "https://traces.invalid",
  LANGFUSE_PROJECT_ID: "demo",
};

function captureTrace(t: TestContext, gateway: typeof fetch, detailed = true) {
  configureGateway(t, "gateway-fixture");
  Object.assign(process.env, langfuse, { LANGFUSE_CAPTURE_CONTENT: String(detailed) });
  const { spans } = captureSpans(t);
  t.mock.method(globalThis, "fetch", gateway);
  return () => {
    const attributes = spans.map(span => span.attributes);
    assert.doesNotMatch(JSON.stringify(attributes), /traveler@example|private-history|secret-fixture|gateway-fixture|private-token|5551234567|systemPrompt/);
    return [attributes.at(-1)!, ...attributes.slice(0, -1)].map(attrs =>
      Object.fromEntries(Object.entries(attrs).map(([key, value]) => [key.replace("langfuse.observation.", ""), String(value)])));
  };
}

test("detailed tracing connects the reply and model calls to the selected search result", async t => {
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: february })] }];
    const { ref } = JSON.parse(messages.at(-1)!.content).results[0];
    return [{ role: "assistant", content: "Here is Bali." + ref }];
  });
  const readTrace = captureTrace(t, gateway.fetch);
  const events = await readEvents(await POST(searchRequest("February please traveler@example.org +15551234567",
    january)));
  assert.equal(events.at(-1)?.type, "done");
  assert.doesNotMatch(JSON.stringify(events), /resultSetId|tool_calls/);
  const [turn, first, update, second] = readTrace();
  assert.match(JSON.parse(turn.input).question, /February please/);
  assert.deepEqual(JSON.parse(turn.input).currentSearch, january);
  assert.equal(JSON.parse(turn.output).answer, "Here is Bali.");
  assert.equal(JSON.parse(turn.output).recommendations.trips[0].featuredDeparture.id, "15-10");
  assert.match(first.input, /February please/);
  assert.match(first.output, /updateSearchFilters/);
  assert.deepEqual(JSON.parse(update.input), { changes: february });
  const result = JSON.parse(update.output);
  assert.equal(result.results[0].featuredDeparture.id, "15-10");
  assert.ok(result.results[0].ref && second.input.includes(result.results[0].ref));
  assert.match(second.output, /Here is Bali/);
});

test("every generation matches the gateway's complete history, tool exchanges and available schemas", async t => {
  configureGateway(t, "fixture");
  // Exercise large trace payloads without compressing this particular conversation.
  process.env.CHAT_SUMMARY_TOKENS = "30000";
  const id = crypto.randomUUID();
  const seed = simulatedGateway((_, call) => [{ role: "assistant", content: "A".repeat(3980) + " end " + call }]);
  const mock = t.mock.method(globalThis, "fetch", seed.fetch);
  for (let i = 0; i < 9; i++) await readEvents(await POST(searchRequest("Previous question " + i, january, id, i > 0)));
  mock.mock.restore();
  const gateway = simulatedGateway((_, call) => call <= 2
    ? [{ role: "assistant", tool_calls: [{ ...tripCall("searchTrips", call === 1 ? {} : february), id: "call-" + call }] }]
    : [{ role: "assistant", content: "Here are the options." }]);
  const requests: { messages: object[]; tools: { function: { name: string } }[]; tool_choice?: unknown }[] = [];
  const readTrace = captureTrace(t, (input, init) => {
    requests.push(JSON.parse(String(init?.body)));
    return gateway.fetch(input, init);
  });
  await readEvents(await POST(searchRequest("Compare both months.", january, id, true)));
  const spans = readTrace();
  assert.deepEqual(spans.map(span => span.type), ["agent", "generation", "tool", "generation", "tool", "generation"]);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[0].tools.map(tool => tool.function.name).sort(),
    ["findActivityEvidence", "getTripDetails", "searchFaqs", "searchTrips", "updateSearchFilters"]);
  for (const [index, request] of requests.entries()) {
    const input = JSON.parse(spans[1 + 2 * index].input);
    assert.deepEqual(input.tools, request.tools);
    assert.deepEqual(input.tool_choice, request.tool_choice);
    assert.ok(JSON.stringify(input.messages).length > 32_000);
    assert.equal(input.messages.length, request.messages.length);
    for (const [i, message] of request.messages.entries()) {
      // LangChain adds streaming indices and omits the gateway's assistant display name.
      const actual = input.messages[i];
      for (const call of actual.tool_calls ?? []) delete call.index;
      if (actual.role === "assistant") actual.name = "model";
      if (actual.role === "tool") {
        assert.deepEqual(actual.additional_kwargs, {});
        delete actual.additional_kwargs;
      }
      assert.deepEqual(actual, message);
    }
  }
});

test("the callback retains explicit tool choice while dropping private graph metadata", async t => {
  configureGateway(t, "gateway-fixture");
  Object.assign(process.env, langfuse, { LANGFUSE_CAPTURE_CONTENT: "true" });
  const { spans } = captureSpans(t);
  const trace = startTrace(langfuseConfig()!, crypto.randomUUID(), { question: "Search" });
  const [handler] = trace.callbacks;
  const choice = { type: "function", function: { name: "searchTrips" } };
  await trace.run(async () => {
    await handler.handleChatModelStart(
      { lc: 1, type: "not_implemented", id: ["model"] }, [[new HumanMessage("Search")]], "run", undefined,
      { invocation_params: { model: "demo", tool_choice: choice } }, ["private-tag"], { state: "private-state" },
    );
    await handler.handleLLMEnd({ generations: [[{ text: "Bearer private-token" }]] }, "run");
  });
  await trace.send();
  const attrs = spans[0].attributes;
  assert.deepEqual(JSON.parse(String(attrs["langfuse.observation.input"])).tool_choice, choice);
  assert.doesNotMatch(JSON.stringify(attrs), /private-tag|private-state|private-token/);
});

test("concurrent searches keep separate session IDs, messages and parents", async t => {
  configureGateway(t, "gateway-fixture");
  const project = "c" + "a".repeat(24);
  Object.assign(process.env, langfuse, {
    LANGFUSE_PUBLIC_KEY: project, LANGFUSE_PROJECT_ID: project, LANGFUSE_CAPTURE_CONTENT: "true",
  });
  const { spans, delivery } = captureSpans(t);
  const gateway = simulatedGateway(() => [{ role: "assistant", content: "Let's explore." }]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  await Promise.all(["First traveler", "Second traveler"].map(async question => {
    const sessionId = crypto.randomUUID();
    const events = await readEvents(await POST(searchRequest(question, january, sessionId)));
    const turn = spans.filter(span => span.attributes["session.id"] === sessionId);
    assert.equal(turn.length, 2);
    const [model, root] = turn;
    assert.equal(model.parentSpanContext?.spanId, root.spanContext().spanId);
    assert.equal(model.spanContext().traceId, root.spanContext().traceId);
    assert.equal(root.parentSpanContext, undefined);
    const input = JSON.parse(String(model.attributes["langfuse.observation.input"]));
    assert.equal(input.messages.at(-1).content, question);
    assert.deepEqual(events[0], { type: "trace", url: "https://traces.invalid/project/" + project + "/traces/" + root.spanContext().traceId });
  }));
  assert.equal(delivery.mock.callCount(), 2);
  assert.equal(new Set(spans.map(span => span.spanContext().traceId)).size, 2);
});

for (const detailed of [true, false]) {
  test(`trace explains a failed generation without leaking credentials (content ${detailed})`, async t => {
    const readTrace = captureTrace(t, async () => Response.json({
      error: { message: "Too many calls for traveler@example.org Bearer private-token gateway-fixture", extra: "private-history" },
    }, { status: 429 }), detailed);
    const events = await readEvents(await POST(request()));
    assert.deepEqual(events.at(-1), { type: "interrupted", reason: "provider", status: 429 });
    assert.doesNotMatch(JSON.stringify(events), /Too many|private-token/);
    const spans = readTrace();
    assert.equal(spans.length, 2);
    for (const span of spans) {
      assert.equal(span.level, "ERROR");
      assert.match(span.status_message, /429/);
      if (detailed) {
        assert.match(span.input, /Are flights included/);
        assert.match(span.status_message, /Too many calls/);
        assert.match(span.output, /Too many calls/);
      } else {
        assert.doesNotMatch(JSON.stringify(span), /Too many|flights/);
      }
    }
  });
}

test("a non-JSON gateway error retains the HTTP description without the response body", async t => {
  const readTrace = captureTrace(t, async () => new Response("private-history", { status: 503 }));
  await readEvents(await POST(request()));
  const [turn, generation] = readTrace();
  assert.match(generation.status_message, /503 Service Unavailable/);
  assert.equal(turn.status_message, generation.status_message);
});

test("the turn explains a model call limit separately from a provider error", async t => {
  const gateway = simulatedGateway(() => [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }]);
  const readTrace = captureTrace(t, gateway.fetch);
  process.env.CHAT_MAX_MODEL_CALLS = "2";
  await readEvents(await POST(searchRequest("Find Bali.")));
  const [turn] = readTrace();
  assert.match(turn.status_message, /model call limit/);
});

test("a tool limit preserves an earlier update and rejects the next batch before it can change the search", async t => {
  const gateway = simulatedGateway((_, call) => [{
    role: "assistant",
    tool_calls: call === 1 ? [tripCall("updateSearchFilters", { changes: february })] : [
      tripCall("updateSearchFilters", { changes: { budgetEur: 800 } }),
      tripCall("searchTrips", {}, 1),
    ],
  }]);
  const readTrace = captureTrace(t, gateway.fetch);
  process.env.CHAT_MAX_TOOL_CALLS = "2";
  const events = await readEvents(await POST(searchRequest("Switch to February and lower my budget.")));
  assert.deepEqual(events.filter(e => e.type === "search_updated").map(e => e.filters), [{ ...january, ...february }]);
  assert.equal(events.filter(e => e.type === "tool_result").length, 1);
  assert.deepEqual(events.at(-1), { type: "interrupted", reason: "tool_calls" });
  assert.match(readTrace()[0].status_message, /tool call limit/);
});

test("the turn deadline covers retry backoff and reports an elapsed interruption", async t => {
  const readTrace = captureTrace(t, async () => new Response("Busy", { status: 503 }));
  process.env.CHAT_MAX_ELAPSED_MS = "100";
  const events = await readEvents(await POST(request()));
  assert.deepEqual(events.at(-1), { type: "interrupted", reason: "elapsed" });
  // The graph releases the response before the aborted model finishes its retry delay.
  await new Promise(resolve => setTimeout(resolve, 2100));
  const [turn, generation] = readTrace();
  assert.match(turn.status_message, /time limit/);
  assert.equal(generation.level, "ERROR");
});

test("a rejected tool explains its own failure even if the agent recovers", async t => {
  const gateway = simulatedGateway((_, call) => call === 1
    ? [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { removeActivities: ["kayaking"] })] }]
    : [{ role: "assistant", content: "Please search again." }]);
  const readTrace = captureTrace(t, gateway.fetch);
  await readEvents(await POST(searchRequest("Show me Bali.")));
  const [turn, , rejected] = readTrace();
  assert.equal(turn.level, undefined);
  assert.equal(rejected.level, "ERROR");
  assert.match(rejected.status_message, /inactive/);
  assert.equal(JSON.parse(rejected.output).error, rejected.status_message);
});

test("a private turn links to its trace with model usage and timed tools only", async t => {
  configureGateway(t, "gateway-fixture");
  Object.assign(process.env, langfuse);
  const sessionId = crypto.randomUUID();
  const gateway = simulatedGateway((_, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "International flights are not included.[faq:f1]" }]);
  const { spans, delivery } = captureSpans(t);
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const response = await gateway.fetch(input, init);
    if (!JSON.parse(String(init.body)).stream_options?.include_usage) return response;
    const usage = { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50, cost: 0.001 };
    const body = (await response.text()).replace("data: [DONE]", 'data: ' + JSON.stringify({ choices: [], usage }) + '\n\ndata: [DONE]');
    return new Response(body, { headers: response.headers });
  });
  const turnRequest = searchRequest("Are flights included? traveler@example.org", january, sessionId);
  const events = await readEvents(await POST(turnRequest));
  assert.equal(events.at(-1)?.type, "done");
  assert.equal(delivery.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(spans.map(span => span.attributes)), /traveler|flights|Bali|2027-01|fixture|Bearer/i);
  const [first, tool, last, turn] = spans;
  assert.equal(spans.length, 4);
  assert.equal(tool.name, "searchFaqs");
  assert.match(turn.spanContext().traceId, /^[0-9a-f]{32}$/);
  for (const span of spans) {
    assert.equal(span.spanContext().traceId, turn.spanContext().traceId);
    if (span !== turn) assert.equal(span.parentSpanContext?.spanId, turn.spanContext().spanId);
    assert.ok(span.duration[0] >= 0);
    const attrs = span.attributes as Record<string, string>;
    assert.equal(attrs["session.id"], sessionId);
    if (span === tool) {
      assert.equal(attrs["langfuse.observation.type"], "tool");
      const result = events.find(event => event.type === "tool_result");
      assert.ok(result);
      assert.deepEqual(JSON.parse(attrs["langfuse.observation.output"]), { count: result.count, durationMs: result.durationMs });
    }
    if (span === first || span === last) {
      assert.equal(attrs["langfuse.observation.type"], "generation");
      assert.equal(attrs["langfuse.observation.model.name"], "alibaba/qwen4-max");
      assert.deepEqual(JSON.parse(attrs["langfuse.observation.usage_details"]), { input: 40, output: 10, total: 50 });
      assert.deepEqual(JSON.parse(attrs["langfuse.observation.cost_details"]), { total: 0.001 });
    }
  }
  assert.deepEqual(events.find(event => event.type === "trace"), {
    type: "trace", url: "https://traces.invalid/project/demo/traces/" + turn.spanContext().traceId,
  });
  assert.doesNotMatch(JSON.stringify(events), /fixture/);
});

test("a search and follow-up apply once each with tracing disabled, stalled or failing", { timeout: 5000 }, async t => {
  configureGateway(t, "gateway-fixture");
  const sessionId = crypto.randomUUID();
  const gateway = simulatedGateway(({ messages }, call) => {
    switch ((call - 1) % 4) {
      case 0: return [{ role: "assistant", tool_calls: [
        tripCall("updateSearchFilters", { changes: february }),
        faqCall("Are flights included?", null, 1),
      ] }];
      case 1: {
        const set = messages.findLast(m => m.role === "tool" && m.content.includes('"results"'))!;
        const { ref } = JSON.parse(set.content).results[0];
        return [{ role: "assistant", content: "Flights are not included.[faq:f1]" + ref }];
      }
      case 2: return [{ role: "assistant", tool_calls: [
        tripCall("searchTrips", { budgetEur: 800 }),
        tripCall("getTripDetails", { tripId: 15 }, 1),
        tripCall("updateSearchFilters", { changes: { budgetEur: 800 } }, 2),
      ] }];
      default: return [{ role: "assistant", content: "No matches under €800." }];
    }
  });
  const pending = Promise.withResolvers<void>();
  const warnings = t.mock.method(console, "warn", () => {});
  let flushes = 0;
  const { spans } = captureSpans(t, async () => {
    if (++flushes === 1) return pending.promise;
    throw new Error("private export failure");
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);

  async function search(id: string) {
    let currentSearch: CurrentSearch = january;
    const turns = [];
    for (const question of ["Change to February. Are flights included?", "Lower my budget to €800."]) {
      const events = await readEvents(await POST(searchRequest(question, currentSearch, id, turns.length > 0)));
      assert.equal(events.at(-1)?.type, "done");
      const updates = events.filter(event => event.type === "search_updated");
      assert.equal(updates.length, 1);
      currentSearch = updates[0].filters;
      turns.push(events.map(event => event.type === "tool_result" ? { ...event, durationMs: 0 } : event));
    }
    assert.deepEqual(currentSearch, { ...january, ...february, budgetEur: 800 });
    return turns;
  }

  const baseline = await search(crypto.randomUUID());
  assert.equal(flushes, 0);
  Object.assign(process.env, langfuse, { LANGFUSE_PROJECT_ID: "" });
  assert.deepEqual(await search(sessionId), baseline);
  pending.reject(new Error("private timeout"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(gateway.calls(), 8);
  assert.equal(flushes, 2);
  assert.equal(warnings.mock.callCount(), 2);
  assert.doesNotMatch(JSON.stringify(warnings.mock.calls.map(call => call.arguments)), /private/);
  assert.equal(new Set(spans.map(span => span.spanContext().traceId)).size, 2);
  for (const { attributes } of spans) {
    assert.equal(attributes["session.id"], sessionId);
    assert.doesNotMatch(JSON.stringify(attributes), /cost_details|usage_details|Bali|flights|February|budgetEur/);
  }
  for (const tool of ["updateSearchFilters", "getTripDetails", "searchTrips", "searchFaqs"]) {
    assert.ok(spans.some(span => span.name === tool), tool + " missing from " + spans.map(s => s.name));
  }
});

test("split inline references present only the selected departures in mention order", async t => {
  configureGateway(t, "fixture");
  let output: { results: { id: number; ref: string }[] } | undefined;
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
    const result = JSON.parse(messages.at(-1)!.content);
    output = result;
    const [a, b] = result.results;
    return [
      { role: "assistant", content: "First" + b.ref.slice(0, 4) },
      { content: `${b.ref.slice(4)}Next${a.ref}${a.ref}End` },
    ];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Two ideas", { partySize: 1, referenceDate: january.referenceDate })));
  assert.equal(gateway.calls(), 2);
  assert.ok(output && !("resultSetId" in output));
  assert.match(output.results[0].ref, /^\[trip:r[0-9a-f]{8}-\d+\]$/);
  assert.deepEqual(events.filter(e => e.type === "text_delta").map(e => e.text), ["First", "Next", "End"]);
  const cards = events.filter(e => e.type === "trips_shown");
  assert.equal(cards.length, 2);
  assert.deepEqual(cards[1].recommendations.trips.map(c => [c.id, c.offset]), [
    [output.results[1].id, 5], [output.results[0].id, 9],
  ]);
});

test("a reference selects the requested Bali result set even after searching another month", async t => {
  configureGateway(t, "fixture");
  for (const [index, id, price] of [[0, "15-9", 879], [1, "15-10", 929]] as const) {
    const gateway = simulatedGateway(({ messages }, call) => {
      const sets = messages.filter(m => m.role === "tool").map(m => JSON.parse(m.content));
      if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
      if (call === 2) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", february)] }];
      const ref = sets[index].results[0].ref;
      const other = sets[1 - index].results[0].ref;
      return [{ role: "assistant", content: "Here is Bali." + ref + other }];
    });
    const mock = t.mock.method(globalThis, "fetch", gateway.fetch);
    const events = await readEvents(await POST(searchRequest("Explore both months.")));
    mock.mock.restore();
    const shown = events.filter(e => e.type === "trips_shown");
    assert.equal(shown.length, 1);
    assert.equal(shown[0].recommendations.trips[0].featuredDeparture.id, id);
    assert.equal(shown[0].recommendations.trips[0].featuredDeparture.priceEur, price);
    assert.equal(shown[0].recommendations.filters.from, index ? february.from : january.from);
    assert.ok(!events.some(e => e.type === "search_updated"));
  }
});

test("a second search cannot contribute a different trip to the same reply", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call <= 2) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
    const [first, second] = messages.filter(m => m.role === "tool").map(m => JSON.parse(m.content).results);
    return [{ role: "assistant", content: first[0].ref + second[1].ref }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Two searches", { partySize: 1, referenceDate: january.referenceDate })));
  assert.equal(events.filter(e => e.type === "trips_shown").length, 1);
  assert.equal(gateway.calls(), 3);
});

test("unknown, expired and incomplete references cannot present cards or cause a retry", async t => {
  configureGateway(t, "fixture");
  let previous = "";
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call % 2) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
    const { ref } = JSON.parse(messages.at(-1)!.content).results[0];
    const key = ref.slice("[trip:".length, -1);
    const content = `Before${previous}after[B trip:${key}][Btrip:${key}][${key}][trip:unknown]${ref.slice(0, -1)}`;
    previous = ref;
    return [{ role: "assistant", content }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  for (let i = 0; i < 2; i++) {
    const events = await readEvents(await POST(searchRequest("Show me Bali.")));
    assert.ok(!events.some(e => e.type === "trips_shown"));
    assert.equal(events.filter(e => e.type === "text_delta").map(e => e.text).join(""), "Beforeafter");
    assert.equal(events.at(-1)?.type, "done");
  }
  assert.equal(gateway.calls(), 4);
});

test("a follow-up includes the earlier cards in display order even after a manual edit", async t => {
  configureGateway(t, "fixture");
  const id = crypto.randomUUID();
  let restored: { role: string; content: string }[] = [];
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
    if (call === 2) {
      const [a, b] = JSON.parse(messages.at(-1)!.content).results;
      return [{ role: "assistant", content: "Here are two." + b.ref + a.ref }];
    }
    restored = messages;
    return [{ role: "assistant", content: "The second one." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Show me two trips.", { partySize: 1, referenceDate: january.referenceDate }, id)));
  const cards = events.findLast(e => e.type === "trips_shown")!.recommendations.trips;
  assert.equal(cards.length, 2);
  const next = await readEvents(await POST(searchRequest("What was the second one?", january, id, true)));
  assert.deepEqual(next.map(e => e.type), ["text_delta", "done"]);
  assert.match(restored[0].content, /"query":"Bali"/);
  assert.deepEqual(restored.map(m => m.role), ["system", "user", "assistant", "tool", "assistant", "user"]);
  assert.equal(restored[4].content, "Here are two.");
  assert.deepEqual(JSON.parse(restored[3].content).displayedCards, cards.map(({ id, featuredDeparture }) => ({
    tripId: id, departureId: featuredDeparture.id,
  })));

});

test("an earlier result set cannot offer too few seats after a party size update", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(({ messages }, call) => {
    const first = messages.find(m => m.role === "tool");
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
    if (call === 2) return [{ role: "assistant", tool_calls: [
      tripCall("updateSearchFilters", { changes: { partySize: 9 } }),
    ] }];
    const { ref } = JSON.parse(first!.content).results[0];
    return [{ role: "assistant", content: "That departure only seats eight." + ref }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("There are nine of us now.")));
  assert.equal(events.find(e => e.type === "search_updated")?.filters.partySize, 9);
  assert.equal(events.filter(e => e.type === "trips_shown").length, 0);
});

test("maybe hiking stays text-only when the model omits a reference", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_, call) => call === 1
    ? [{ role: "assistant", tool_calls: [tripCall("searchTrips", { query: "hiking" })] }]
    : [
      { role: "assistant", content: "Here are three options from your search:\n\n1. **Peru 360°: Machu Picchu, Rainbow Mountain" },
      { content: " and Lake Titicaca** – from €2,189 for the Jan 7, 2027 departure.\n" },
      { content: "2. **Ecuador 360°: the Amazon, the Andes & Snorkeling the Galapagos Islands** – from €4,429 for Jan 15, 2027.\n" },
      { content: "3. **Italy Express: Naples and the Amalfi Coast** – from €719 for Dec 5, 2026.\n\nShould I make hiking a requirement?" },
    ]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const filters = { partySize: 2, referenceDate: "2026-10-16", query: "Nature" };
  const events = await readEvents(await POST(searchRequest("maybe hiking", filters)));
  assert.equal(events.at(-1)?.type, "done");
  assert.ok(!events.some(e => e.type === "search_updated"));
  assert.equal(gateway.calls(), 2);
  assert.ok(events.some(e => e.type === "text_delta" && e.text.includes("Peru")));
  assert.ok(!events.some(e => e.type === "trips_shown"));
});

test("a priced list cannot bypass an explicit text-only request, rejected selection or ambiguous search", async t => {
  configureGateway(t, "fixture");
  for (const mode of ["text only", "no cards", "ambiguous", "rejected", "wrong price", "wrong title", "explicit"]) {
    const gateway = simulatedGateway(({ messages }, call) => {
      if (call === 1 || (mode === "ambiguous" && call === 2)) {
        return [{ role: "assistant", tool_calls: [tripCall("searchTrips", call === 1 ? {} : { budgetEur: 950 })] }];
      }
      const { ref } = JSON.parse(messages.find(m => m.role === "tool")!.content).results[0];
      const marker = mode === "explicit" ? ref : mode === "rejected" ? "[trip:stale]" : "";
      return [{ role: "assistant", content: "1. **Bali 360°: Seminyak, Ubud, Rice Terraces & a Balinese Cooking Class** from €"
        + (mode === "wrong price" ? "999" : "879") + (mode === "wrong title" ? "\n2. Imaginary island €700" : "") + marker }];
    });
    const mock = t.mock.method(globalThis, "fetch", gateway.fetch);
    const events = await readEvents(await POST(searchRequest("Bali, " + mode)));
    mock.mock.restore();
    assert.equal(events.at(-1)?.type, "done");
    assert.equal(events.filter(e => e.type === "trips_shown").length, mode === "explicit" ? 1 : 0, mode);
  }
});

for (const capture of [false, true]) {
  test(`one private summary generation shares the turn trace and capture policy (content ${capture})`, async t => {
    configureGateway(t, "gateway-fixture");
    Object.assign(process.env, langfuse, { LANGFUSE_CAPTURE_CONTENT: String(capture), CHAT_SUMMARY_TOKENS: "250" });
    const { spans, delivery } = captureSpans(t);
    const id = crypto.randomUUID();
    const gateway = simulatedGateway((_, call) => [{ role: "assistant", content: [
      "Long message. ".repeat(100),
      "Private summary traveler@example.org",
      "Public answer",
    ][call - 1] }]);
    const requests: { tools?: unknown[]; model: string }[] = [];
    t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
      requests.push(JSON.parse(String(init.body)));
      const response = await gateway.fetch(input, init);
      const usage = { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50, cost: 0.001 };
      const body = (await response.text()).replace("data: [DONE]", 'data: ' + JSON.stringify({ choices: [], usage }) + '\n\ndata: [DONE]');
      return new Response(body, { headers: response.headers });
    });
    await readEvents(await POST(searchRequest("Original", january, id)));
    assert.equal(JSON.parse(String(spans.at(-1)?.attributes["langfuse.trace.metadata.model"])), "alibaba/qwen4-max");
    assert.equal(spans.at(-1)?.attributes["session.id"], id);
    spans.length = 0;
    const selected = "alibaba/qwen4-35b-a3b";
    const events = await readEvents(await POST(searchRequest("Next", january, id, true, selected)));
    assert.deepEqual(requests.map(r => r.model), ["alibaba/qwen4-max", selected, selected]);
    assert.deepEqual(events.filter(e => e.type === "text_delta"), [{ type: "text_delta", text: "Public answer" }]);
    assert.deepEqual(requests.map(r => r.tools?.length ?? 0), [5, 0, 5]);
    assert.deepEqual(spans.map(s => s.name), ["chat-summary", "chat-model", "trip-search"]);
    assert.equal(delivery.mock.callCount(), 2);
    const [summary, model, root] = spans;
    assert.equal(JSON.parse(String(root.attributes["langfuse.trace.metadata.model"])), selected);
    assert.equal(root.attributes["session.id"], id);
    for (const span of [summary, model]) {
      assert.equal(span.attributes["langfuse.observation.model.name"], selected);
      assert.equal(span.spanContext().traceId, root.spanContext().traceId);
      assert.equal(span.parentSpanContext?.spanId, root.spanContext().spanId);
      assert.equal(span.attributes["session.id"], id);
      assert.equal(span.attributes["langfuse.observation.type"], "generation");
      assert.equal(JSON.parse(String(span.attributes["langfuse.observation.usage_details"])).total, 50);
      assert.equal(JSON.parse(String(span.attributes["langfuse.observation.cost_details"])).total, 0.001);
    }
    const attributes = JSON.stringify(spans.map(s => s.attributes));
    assert.doesNotMatch(attributes, /traveler@example/);
    if (capture) {
      assert.match(String(summary.attributes["langfuse.observation.output"]), /Private summary/);
      assert.match(String(model.attributes["langfuse.observation.input"]), /Private summary/);
    } else assert.doesNotMatch(attributes, /Private summary|Public answer|Long message/);
  });
}
