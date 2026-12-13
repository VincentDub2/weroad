import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import type { CurrentSearch } from "@/app/catalog/current-search";
import type { ChatEvent } from "@/lib/faq/chat-events";
import { faqCall, simulatedGateway } from "@/lib/faq/gateway.fixture";
import { GET, POST } from "./route";

function request() {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ question: "Are flights included?" }),
  });
}

function configureGateway(t: TestContext, key: string) {
  const original = process.env;
  process.env = { ...original, LANGFUSE_SECRET_KEY: "", AI_GATEWAY_API_KEY: key, AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1" };
  t.after(() => { process.env = original; });
}

test("reports how to enable chat when the server has no gateway key", async (t) => {
  configureGateway(t, "");
  assert.deepEqual(await GET().json(), { enabled: false });
  const response = await POST(request());
  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /AI_GATEWAY_API_KEY.*\.env\.local/);
});

async function readEvents(response: Response): Promise<ChatEvent[]> {
  assert.match(response.headers.get("content-type") ?? "", /application\/x-ndjson/);
  return (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
}

test("the chat endpoint streams a sourced flight answer", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "[FAQ 1] International flights " }, { content: "are not included." }]);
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
  history?: { question: string; answer: string }[], sessionId?: string,
) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ question, currentSearch, history, sessionId }),
  });
}

function tripCall(name: string, args: object | string, index = 0) {
  return {
    index,
    id: `trip-${index}`,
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
    return [
      { role: "assistant", content: "[FAQ 1] Bali has a February trip at €929. " },
      { content: "Return international flights are not included." },
    ];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);

  const events = await readEvents(await POST(searchRequest("Change to February. Are flights included?")));
  const applied = events.find((event) => event.type === "search_updated");
  assert.deepEqual(applied?.filters, { ...january, ...february });
  assert.equal(applied?.results[0]?.featuredDeparture.priceEur, 929);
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

test("FAQ-only turns leave the existing search unchanged", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "[FAQ 1] International flights are not included." }]);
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
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) {
      assert.match(messages[0].content, /"query":"Bali"/);
      assert.doesNotMatch(messages[0].content, /"budgetEur"/);
      assert.ok(messages.some(({ role, content }) => role === "user" && content.includes("€1,000")));
      return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: february })] }];
    }
    return [{ role: "assistant", content: "I changed the dates to February." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const withoutBudget: CurrentSearch = { ...january };
  delete withoutBudget.budgetEur;
  const events = await readEvents(await POST(searchRequest("Change to February", withoutBudget, [
    { question: "Keep it under €1,000", answer: "I set the budget." },
  ])));
  assert.deepEqual(events.find((event) => event.type === "search_updated")?.filters, { ...withoutBudget, ...february });
});

test("a successful trip update keeps its reply when the accompanying FAQ has no source", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [
      tripCall("updateSearchFilters", { changes: february }),
      faqCall("teleportation", null, 1),
    ] }]
    : [{ role: "assistant", content: "[FAQ unavailable] I changed the Bali dates and found a €929 departure." }]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Change to February. Can I teleport there?")));
  const text = events.filter((event) => event.type === "text_delta").map(({ text }) => text).join("");
  assert.match(text, /couldn’t verify/i);
  assert.match(text, /€929/);
  assert.equal(events.some((event) => event.type === "source"), false);
  assert.equal(events.at(-1)?.type, "done");
});

test("the assistant can ask a trip clarification before calling a tool", async (t) => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(() => [
    { role: "assistant", content: "[TR" },
    { content: "IP] When would you like to travel?" },
  ]);
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("I forgot to tell you when I can travel")));
  assert.ok(events.some((event) => event.type === "text_delta" && event.text === "When would you like to travel?"));
  assert.equal(events.some((event) => event.type === "search_updated"), false);
});

for (const status of [503, 429]) {
  test(`retries a transient HTTP ${status} once within the same logical generation`, async t => {
    configureGateway(t, "fixture");
    process.env.CHAT_MAX_MODEL_CALLS = "2";
    const gateway = simulatedGateway((_, call) => call === 1
      ? [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: february })] }]
      : [{ role: "assistant", content: "Updated to February." }]);
    let attempts = 0;
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (++attempts === 2) {
        return Response.json({ error: { message: "Temporarily busy" } }, { status, headers: { "Retry-After": "1" } });
      }
      return gateway.fetch(input, init);
    });
    const events = await readEvents(await POST(searchRequest("Change to February")));
    assert.equal(attempts, 3);
    assert.equal(events.filter(e => e.type === "search_updated").length, 1);
    assert.deepEqual(events.filter(e => e.type === "text_delta"), [{ type: "text_delta", text: "Updated to February." }]);
    assert.equal(events.at(-1)?.type, "done");
  });
}

test("cancelling during retry backoff prevents a second request", async t => {
  configureGateway(t, "fixture");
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
});

test("a broken stream preserves the update, cards and partial text without replay", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: february })] }];
    if (call === 2) {
      const { resultSetId } = JSON.parse(messages.at(-1)!.content);
      return [{ role: "assistant", tool_calls: [tripCall("showTrips", { resultSetId, tripIds: [15] })] }];
    }
    return [{ role: "assistant", content: "Here is Bali." }];
  });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await gateway.fetch(input, init);
    if (gateway.calls() < 3) return response;
    const stream = (await response.text()).replace("[DONE]", JSON.stringify({ error: { message: "Broken stream" } }));
    return new Response(stream, { headers: response.headers });
  });
  const events = await readEvents(await POST(searchRequest("Switch to February and show me Bali.")));
  assert.equal(gateway.calls(), 3);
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
    : [{ role: "assistant", content: "[FAQ 1] Flights are not included." }]);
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

function readSpans(body: string) {
  return JSON.parse(body).resourceSpans[0].scopeSpans[0].spans;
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
  let body = "";
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    if (!String(input).startsWith("https://traces.invalid/")) return gateway(input, init);
    body = String(init.body);
    return Response.json({});
  });
  return () => {
    assert.doesNotMatch(body, /traveler@example|private-history|secret-fixture|gateway-fixture|private-token|5551234567|systemPrompt/);
    return readSpans(body).map((span: { attributes: { key: string; value: { stringValue: string } }[] }) =>
      Object.fromEntries(span.attributes.map(({ key, value }) => [key.replace("langfuse.observation.", ""), value.stringValue])));
  };
}

test("detailed tracing connects the reply and model calls to the selected search result", async t => {
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: february })] }];
    if (call === 2) {
      const { resultSetId } = JSON.parse(messages.at(-1)!.content);
      return [{ role: "assistant", tool_calls: [tripCall("showTrips", { resultSetId, tripIds: [15] })] }];
    }
    return [{ role: "assistant", content: "Here is Bali." }];
  });
  const readTrace = captureTrace(t, gateway.fetch);
  const events = await readEvents(await POST(searchRequest("February please traveler@example.org +15551234567",
    january, [{ question: "private-history", answer: "OK" }])));
  assert.equal(events.at(-1)?.type, "done");
  assert.doesNotMatch(JSON.stringify(events), /resultSetId|tool_calls/);
  const [turn, first, update, second, show, last] = readTrace();
  assert.match(JSON.parse(turn.input).question, /February please/);
  assert.deepEqual(JSON.parse(turn.input).currentSearch, january);
  assert.equal(JSON.parse(turn.output).answer, "Here is Bali.");
  assert.equal(JSON.parse(turn.output).recommendations.trips[0].featuredDeparture.id, "15-10");
  assert.match(first.input, /February please/);
  assert.match(first.output, /updateSearchFilters/);
  assert.deepEqual(JSON.parse(update.input), { changes: february });
  const result = JSON.parse(update.output);
  assert.equal(result.results[0].featuredDeparture.id, "15-10");
  assert.ok(result.resultSetId && second.input.includes(result.resultSetId));
  assert.deepEqual(JSON.parse(show.input), { resultSetId: result.resultSetId, tripIds: [15] });
  assert.deepEqual(JSON.parse(show.output), { shown: [15] });
  assert.match(last.output, /Here is Bali/);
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
  assert.match(readTrace()[0].status_message, /time limit/);
});

test("a rejected tool explains its own failure even if the agent recovers", async t => {
  const gateway = simulatedGateway((_, call) => call === 1
    ? [{ role: "assistant", tool_calls: [tripCall("showTrips", { resultSetId: "unknown", tripIds: [15] })] }]
    : [{ role: "assistant", content: "Please search again." }]);
  const readTrace = captureTrace(t, gateway.fetch);
  await readEvents(await POST(searchRequest("Show me Bali.")));
  const [turn, , show] = readTrace();
  assert.equal(turn.level, undefined);
  assert.equal(show.level, "ERROR");
  assert.match(show.status_message, /Use a resultSetId from this turn/);
  assert.equal(JSON.parse(show.output).error, show.status_message);
});

test("a private turn links to its trace with model usage and timed tools only", async t => {
  configureGateway(t, "gateway-fixture");
  Object.assign(process.env, langfuse, { AI_GATEWAY_MODEL: "demo-model" });
  const sessionId = crypto.randomUUID();
  const gateway = simulatedGateway((_, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "[FAQ 1] International flights are not included." }]);
  const exports: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    if (String(input) === "https://traces.invalid/api/public/otel/v1/traces") {
      exports.push(String(init.body));
      return Response.json({});
    }
    const response = await gateway.fetch(input, init);
    if (!JSON.parse(String(init.body)).stream_options?.include_usage) return response;
    const usage = { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50, cost: 0.001 };
    const body = (await response.text()).replace("data: [DONE]", 'data: ' + JSON.stringify({ choices: [], usage }) + '\n\ndata: [DONE]');
    return new Response(body, { headers: response.headers });
  });
  const turnRequest = searchRequest("Are flights included? traveler@example.org", january, [], sessionId);
  const events = await readEvents(await POST(turnRequest));
  assert.equal(events.at(-1)?.type, "done");
  assert.equal(exports.length, 1);
  assert.doesNotMatch(exports[0], /traveler|flights|Bali|2027-01|fixture|Bearer/i);
  const spans = readSpans(exports[0]);
  const [turn, first, tool, last] = spans;
  assert.equal(spans.length, 4);
  assert.equal(tool.name, "searchFaqs");
  assert.match(turn.traceId, /^[0-9a-f]{32}$/);
  for (const span of spans) {
    assert.equal(span.traceId, turn.traceId);
    if (span !== turn) assert.equal(span.parentSpanId, turn.spanId);
    assert.ok(BigInt(span.endTimeUnixNano) >= BigInt(span.startTimeUnixNano));
    const attrs = Object.fromEntries(span.attributes.map(({ key, value }: { key: string; value: { stringValue: string } }) => [key, value.stringValue]));
    assert.equal(attrs["session.id"], sessionId);
    if (span === tool) {
      assert.equal(attrs["langfuse.observation.type"], "tool");
      const result = events.find(event => event.type === "tool_result");
      assert.ok(result);
      assert.deepEqual(JSON.parse(attrs["langfuse.observation.output"]), { count: result.count, durationMs: result.durationMs });
    }
    if (span === first || span === last) {
      assert.equal(attrs["langfuse.observation.type"], "generation");
      assert.equal(attrs["langfuse.observation.model.name"], "demo-model");
      assert.deepEqual(JSON.parse(attrs["langfuse.observation.usage_details"]), { input: 40, output: 10, total: 50 });
      assert.deepEqual(JSON.parse(attrs["langfuse.observation.cost_details"]), { total: 0.001 });
    }
  }
  assert.deepEqual(events.find(event => event.type === "trace"), {
    type: "trace", url: "https://traces.invalid/project/demo/traces/" + turn.traceId,
  });
  assert.doesNotMatch(JSON.stringify(events), /fixture/);
});

test("a search and follow-up apply once each with tracing disabled, stalled or failing", { timeout: 5000 }, async t => {
  configureGateway(t, "gateway-fixture");
  const sessionId = crypto.randomUUID();
  const gateway = simulatedGateway(({ messages }, call) => {
    switch ((call - 1) % 5) {
      case 0: return [{ role: "assistant", tool_calls: [
        tripCall("updateSearchFilters", { changes: february }),
        faqCall("Are flights included?", null, 1),
      ] }];
      case 1: {
        const set = messages.find(m => m.role === "tool" && m.content.includes("resultSetId"))!;
        return [{ role: "assistant", tool_calls: [
          tripCall("showTrips", { resultSetId: JSON.parse(set.content).resultSetId, tripIds: [15] }),
        ] }];
      }
      case 2: return [{ role: "assistant", content: "[FAQ 1] Flights are not included." }];
      case 3: return [{ role: "assistant", tool_calls: [
        tripCall("searchTrips", { budgetEur: 800 }),
        tripCall("getTripDetails", { tripId: 15 }, 1),
        tripCall("updateSearchFilters", { changes: { budgetEur: 800 } }, 2),
      ] }];
      default: return [{ role: "assistant", content: "No matches under €800." }];
    }
  });
  const pending = Promise.withResolvers<Response>();
  const requests: string[] = [];
  const warnings = t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    if (!String(input).startsWith("https://traces.invalid/")) return gateway.fetch(input, init);
    requests.push(String(init.body));
    if (requests.length === 1) return pending.promise;
    throw new Error("private export failure");
  });

  async function search() {
    const history: { question: string; answer: string }[] = [];
    let currentSearch: CurrentSearch = january;
    const turns = [];
    for (const question of ["Change to February. Are flights included?", "Lower my budget to €800."]) {
      const events = await readEvents(await POST(searchRequest(question, currentSearch, history, sessionId)));
      assert.equal(events.at(-1)?.type, "done");
      const updates = events.filter(event => event.type === "search_updated");
      assert.equal(updates.length, 1);
      currentSearch = updates[0].filters;
      history.push({ question, answer: events.filter(event => event.type === "text_delta").map(event => event.text).join("") });
      turns.push(events.map(event => event.type === "tool_result" ? { ...event, durationMs: 0 } : event));
    }
    assert.deepEqual(currentSearch, { ...january, ...february, budgetEur: 800 });
    return turns;
  }

  const baseline = await search();
  assert.equal(requests.length, 0);
  Object.assign(process.env, langfuse, { LANGFUSE_PROJECT_ID: "" });
  assert.deepEqual(await search(), baseline);
  pending.resolve(new Response("private response", { status: 503 }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(gateway.calls(), 10);
  assert.equal(requests.length, 2);
  assert.equal(warnings.mock.callCount(), 2);
  assert.doesNotMatch(JSON.stringify(warnings.mock.calls.map(call => call.arguments)), /private/);
  const traces = requests.map(body => readSpans(body)[0].traceId);
  assert.notEqual(traces[0], traces[1]);
  for (const body of requests) {
    assert.ok(body.includes(sessionId));
    assert.doesNotMatch(body, /cost_details|usage_details|Bali|flights|February|budgetEur/);
  }
  for (const tool of ["updateSearchFilters", "getTripDetails", "searchTrips", "searchFaqs", "showTrips"]) {
    assert.ok(requests.some(body => body.includes(tool)));
  }
});

test("showTrips selects the requested Bali result set even after searching another month", async t => {
  configureGateway(t, "fixture");
  for (const [index, id, price] of [[0, "15-9", 879], [1, "15-10", 929]] as const) {
    const gateway = simulatedGateway(({ messages }, call) => {
      const sets = messages.filter(m => m.role === "tool").map(m => JSON.parse(m.content));
      if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
      if (call === 2) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", february)] }];
      if (call === 3) return [{ role: "assistant", tool_calls: [
        tripCall("showTrips", { resultSetId: sets[index].resultSetId, tripIds: [15] }),
      ] }];
      return [{ role: "assistant", content: "Here is Bali." }];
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

test("an incomplete showTrips argument cannot publish cards even with a valid selection", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
    const { resultSetId } = JSON.parse(messages.at(-1)!.content);
    const partial = JSON.stringify({ resultSetId, tripIds: [15] }).slice(0, -1);
    return [{ role: "assistant", tool_calls: [tripCall("showTrips", partial)] }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Show me Bali.")));
  assert.equal(events.at(-1)?.type, "interrupted");
  assert.ok(!events.some(e => e.type === "trips_shown"));
});

test("showTrips rejects stale, mismatched and duplicate choices and presents only once", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(({ messages }, call) => {
    const tools = messages.filter(m => m.role === "tool").map(m => JSON.parse(m.content));
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
    if (call === 2) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", { query: "Japan", budgetEur: null })] }];
    if (call <= 7) return [{ role: "assistant", tool_calls: [tripCall("showTrips", {
      resultSetId: call === 3 ? "expired" : tools[0].resultSetId,
      tripIds: call === 4 ? [2] : call === 5 ? [15, 15] : [15],
    })] }];
    return [{ role: "assistant", content: "Bali." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("Show me Bali.")));
  assert.equal(events.filter(e => e.type === "trips_shown").length, 1);
  assert.equal(events.filter(e => e.type === "tool_result" && e.rejected).length, 4);
  assert.ok(!events.some(e => e.type === "search_updated"));
});

test("a follow-up includes the earlier cards in display order even after a manual edit", async t => {
  configureGateway(t, "fixture");
  const cards = [{ tripId: 19, departureId: "19-3" }, { tripId: 15, departureId: "15-9" }];
  let previous = "";
  const gateway = simulatedGateway(({ messages }) => {
    previous = messages.find(m => m.role === "assistant")?.content ?? "";
    return [{ role: "assistant", content: "[TRIP] Bali." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const history = [{ question: "Show me two trips.", answer: "Here are two.", cards }];
  await readEvents(await POST(searchRequest("What was the second one?", january, history)));
  assert.ok(previous.includes(JSON.stringify(cards)));
});

test("an earlier result set cannot offer too few seats after a party size update", async t => {
  configureGateway(t, "fixture");
  const gateway = simulatedGateway(({ messages }, call) => {
    const first = messages.find(m => m.role === "tool");
    if (call === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", {})] }];
    if (call === 2) return [{ role: "assistant", tool_calls: [
      tripCall("updateSearchFilters", { changes: { partySize: 9 } }),
    ] }];
    if (call === 3) return [{ role: "assistant", tool_calls: [
      tripCall("showTrips", { resultSetId: JSON.parse(first!.content).resultSetId, tripIds: [15] }),
    ] }];
    return [{ role: "assistant", content: "That departure only seats eight." }];
  });
  t.mock.method(globalThis, "fetch", gateway.fetch);
  const events = await readEvents(await POST(searchRequest("There are nine of us now.")));
  assert.equal(events.find(e => e.type === "search_updated")?.filters.partySize, 9);
  assert.equal(events.filter(e => e.type === "trips_shown").length, 0);
});

test("maybe hiking stays text-only when the model omits showTrips", async t => {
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
  const events = await readEvents(await POST(searchRequest("maybe hiking", filters, [
    { question: "Help me", answer: "Any activities or vibes you want?" },
  ])));
  assert.equal(events.at(-1)?.type, "done");
  assert.ok(!events.some(e => e.type === "search_updated"));
  assert.equal(gateway.calls(), 2);
  assert.ok(events.some(e => e.type === "text_delta" && e.text.includes("Peru")));
  assert.ok(!events.some(e => e.type === "tool_result" && e.tool === "showTrips"));
  assert.ok(!events.some(e => e.type === "trips_shown"));
});

test("a priced list cannot bypass an explicit text-only request, rejected selection or ambiguous search", async t => {
  configureGateway(t, "fixture");
  for (const mode of ["text only", "no cards", "ambiguous", "rejected", "wrong price", "wrong title", "explicit"]) {
    const gateway = simulatedGateway(({ messages }, call) => {
      if (call === 1 || (mode === "ambiguous" && call === 2)) {
        return [{ role: "assistant", tool_calls: [tripCall("searchTrips", call === 1 ? {} : { budgetEur: 950 })] }];
      }
      if ((mode === "explicit" || mode === "rejected") && call === 2) {
        const { resultSetId } = JSON.parse(messages.find(m => m.role === "tool")!.content);
        return [{ role: "assistant", tool_calls: [tripCall("showTrips", {
          resultSetId: mode === "explicit" ? resultSetId : "stale", tripIds: [15],
        })] }];
      }
      return [{ role: "assistant", content: "1. **Bali 360°: Seminyak, Ubud, Rice Terraces & a Balinese Cooking Class** from €"
        + (mode === "wrong price" ? "999" : "879") + (mode === "wrong title" ? "\n2. Imaginary island €700" : "") }];
    });
    const mock = t.mock.method(globalThis, "fetch", gateway.fetch);
    const events = await readEvents(await POST(searchRequest("Bali, " + mode)));
    mock.mock.restore();
    assert.equal(events.at(-1)?.type, "done");
    assert.equal(events.filter(e => e.type === "trips_shown").length, mode === "explicit" ? 1 : 0, mode);
  }
});
