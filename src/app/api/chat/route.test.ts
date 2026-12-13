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
  process.env = { ...original, AI_GATEWAY_API_KEY: key, AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1" };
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

test("the chat endpoint signals an interrupted turn without sending provider details", async (t) => {
  configureGateway(t, "fixture");
  t.mock.method(globalThis, "fetch", async () => new Response("private provider details", { status: 403 }));
  const events = await readEvents(await POST(request()));
  assert.deepEqual(events.at(-1), { type: "interrupted", reason: "provider", status: 403 });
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

function searchRequest(question: string, currentSearch: CurrentSearch = january, history?: { question: string; answer: string }[]) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ question, currentSearch, history }),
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

for (const afterUpdate of [false, true]) {
  test(`signals provider interruption ${afterUpdate ? "after" : "before"} applying a search update`, async (t) => {
    configureGateway(t, "fixture");
    const gateway = simulatedGateway(() => [{
      role: "assistant",
      tool_calls: [tripCall("updateSearchFilters", { changes: february })],
    }]);
    t.mock.method(globalThis, "fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      afterUpdate && gateway.calls() === 0
        ? gateway.fetch(input, init)
        : Promise.resolve(new Response("fixture failure", { status: 500 })));
    const events = await readEvents(await POST(searchRequest("Change to February")));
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
