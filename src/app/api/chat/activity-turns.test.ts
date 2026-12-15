import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import {
  activityChecksIncomplete, activityVerificationNotice, searchWithActivityChecks, type ActivityChecks,
} from "@/app/catalog/activity-checks";
import { createTripSearch, type CurrentSearch, type TripResult } from "@/app/catalog/current-search";
import { trips } from "@/app/catalog/sample-catalog";
import type { ChatEvent } from "@/lib/agent/chat-events";
import { simulatedGateway } from "@/lib/agent/gateway.fixture";
import { POST } from "./route";

const initial = { partySize: 1, referenceDate: "2026-10-16" };
const january = { from: "2027-01-01", to: "2027-01-31" };
const november = { from: "2026-11-01", to: "2026-11-30" };
const searchCatalog = createTripSearch(trips);
const cooking = "cooking class";
const kayak = "kayaking";
const cookingReviews = [
  { tripId: 13, evidence: { source: "Day 4", text: "Kayaking and a cooking class" } },
  { tripId: 15, evidence: { source: "Overview", text: "a Balinese Cooking Class" } },
  { tripId: 19, evidence: { source: "Day 4", text: "Nature and Thai cooking class" } },
  { tripId: 24, evidence: null },
  { tripId: 40, evidence: null },
  { tripId: 50, evidence: null },
];
const kayakReview = { tripId: 13, evidence: { source: "Day 4", text: "Tortuguero National Park: kayaking through the mangroves" } };
type SearchUpdate = Extract<ChatEvent, { type: "search_updated" }>;
type GatewayArguments = Parameters<typeof simulatedGateway>[0];

function setup(t: TestContext) {
  const original = process.env;
  process.env = { ...original, AI_GATEWAY_API_KEY: "fixture", AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1" };
  t.after(() => { process.env = original; });
}

async function turn(question: string, currentSearch: CurrentSearch, activityChecks: ActivityChecks, reply: GatewayArguments) {
  const gateway = simulatedGateway(reply);
  const original = globalThis.fetch;
  try {
    globalThis.fetch = gateway.fetch;
    const response = await POST(new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ question, currentSearch, activityChecks }),
    }));
    assert.equal(response.status, 200);
    const events: ChatEvent[] = (await response.text()).trim().split("\n").map(line => JSON.parse(line));
    return { events, calls: gateway.calls };
  } finally {
    globalThis.fetch = original;
  }
}

function call(name: string, args: object, index = 0) {
  return {
    index, id: `${name}-${index}`, type: "function",
    function: { name, arguments: JSON.stringify(args) },
  };
}

function retrieve(activity: string, query = activity, index = 0) {
  return call("searchTrips", { activitySearch: { activity, query } }, index);
}

function toolMessages(...calls: ReturnType<typeof call>[]) {
  return [{ role: "assistant", tool_calls: calls }];
}

function updated(events: ChatEvent[]) {
  const event = events.findLast((event): event is SearchUpdate => event.type === "search_updated");
  assert.ok(event);
  return event;
}

function departures(results: TripResult[]) {
  return results.map(({ featuredDeparture }) => featuredDeparture.id).sort();
}

for (const swim of ["snorkeling", "snorkelling"]) {
  test(`reuses all-catalog cooking and ${swim} evidence on manual budget edits and follow-up turns`, async t => {
    setup(t);
    const budgets = { ...initial, budgetEur: 1600 };
    const requiredActivities = [cooking, swim];
    const searchTurn = await turn(`Only trips with a cooking class and ${swim}`, budgets, [], ({ messages }, modelCall) => {
      if (modelCall === 1) return toolMessages(retrieve(cooking), retrieve(swim, swim, 1));
      if (modelCall === 2) {
        const toolText = messages.filter(message => message.role === "tool").map(message => message.content).join("\n");
        assert.match(toolText, /"catalogSize":50/);
        assert.match(toolText, /Kayaking and a cooking class/);
        assert.match(toolText, /Balinese Cooking Class/);
        assert.match(toolText, /Forts, observatory and a cooking show/);
        return toolMessages(retrieve(swim, swim === "snorkeling" ? "snorkelling" : "snorkeling", 2));
      }
      if (modelCall === 3) {
        const toolText = messages.filter(message => message.role === "tool").map(message => message.content).join("\n");
        assert.match(toolText, /snorkeling, and nightlife/);
        assert.match(toolText, /lots of snorkelling await/);
        return toolMessages(call("updateSearchFilters", { changes: { requiredActivities }, activityChecks: [
          { activity: cooking, reviews: cookingReviews, retrievalComplete: true },
          { activity: swim, reviews: [
            { tripId: 13, evidence: { source: "Overview", text: "lots of snorkelling await" } },
            { tripId: 19, evidence: { source: "Overview", text: "beaches, snorkeling, and nightlife" } },
          ] },
        ] }));
      }
      return [{ role: "assistant", content: "Thailand has both required activities. Activity checks are incomplete." }];
    });
    const first = updated(searchTurn.events);
    assert.deepEqual(departures(first.results), ["19-3"]);
    assert.equal(first.results[0].featuredDeparture.priceEur, 1519);
    assert.equal(first.results[0].activityEvidence?.length, 2);
    assert.equal(first.activityChecks?.find(check => check.activity === cooking)?.reviews.find(review => review.tripId === 40)?.evidence, null);
    assert.ok(first.activityChecks?.find(check => check.activity === swim)?.reviews.some(review => review.tripId === 13));
    const filters = { ...first.filters, budgetEur: 2600 };
    assert.deepEqual(departures(searchWithActivityChecks(searchCatalog, filters, first.activityChecks ?? [])), ["13-5", "19-3"]);
    assert.equal(searchTurn.calls(), 4);

    const add = await turn("Kayaking is also a must", filters, first.activityChecks ?? [], (_request, modelCall) => {
      if (modelCall === 1) return toolMessages(retrieve(kayak));
      if (modelCall === 2) return toolMessages(call("updateSearchFilters", {
        changes: { requiredActivities: [...requiredActivities, kayak] },
        activityChecks: [{ activity: kayak, reviews: [kayakReview] }],
      }));
      return [{ role: "assistant", content: "Costa Rica has evidence for all three activities." }];
    });
    const added = updated(add.events);
    assert.deepEqual(departures(added.results), ["13-5"]);
    assert.equal(added.results[0].activityEvidence?.length, 3);
    const lowerBudget = { ...added.filters, budgetEur: 1600 };
    assert.deepEqual(searchWithActivityChecks(searchCatalog, lowerBudget, added.activityChecks ?? []), []);

    const drop = await turn("Drop kayaking, keep the other two", lowerBudget, added.activityChecks ?? [], (_request, modelCall) =>
      modelCall === 1 ? toolMessages(call("updateSearchFilters", { changes: { requiredActivities } }))
        : [{ role: "assistant", content: "Thailand fits your budget again." }],
    );
    const dropped = updated(drop.events);
    assert.deepEqual(dropped.filters.requiredActivities, requiredActivities);
    assert.deepEqual(dropped.activityChecks, first.activityChecks);
    assert.deepEqual(departures(dropped.results), ["19-3"]);
    assert.deepEqual(departures(searchWithActivityChecks(
      searchCatalog, { ...dropped.filters, budgetEur: undefined }, dropped.activityChecks ?? [],
    )), ["13-5", "19-3"]);
  });
}

test("reuses kayaking and cooking evidence for January and keeps hypothetical removals read-only", async t => {
  setup(t);
  const first = updated((await turn("I need kayaking and a cooking class", initial, [], (_request, modelCall) => {
    if (modelCall === 1) return toolMessages(retrieve(kayak), retrieve(cooking, cooking, 1));
    if (modelCall === 2) return toolMessages(call("updateSearchFilters", { changes: { requiredActivities: [kayak, cooking] }, activityChecks: [
      { activity: kayak, reviews: [kayakReview] },
      { activity: cooking, reviews: cookingReviews, retrievalComplete: true },
    ] }));
    return [{ role: "assistant", content: "Costa Rica has both activities." }];
  })).events);
  assert.deepEqual(departures(first.results), ["13-5"]);
  const filters = { ...first.filters, ...january };
  const januaryMatches = searchWithActivityChecks(searchCatalog, filters, first.activityChecks ?? []);
  assert.deepEqual(departures(januaryMatches), ["13-9"]);
  assert.equal(januaryMatches[0].featuredDeparture.priceEur, 2679);
  const explore = await turn("Would dropping kayaking give me cheaper options?", filters, first.activityChecks ?? [], ({ messages }, modelCall) => {
    if (modelCall === 1) return toolMessages(call("searchTrips", { requiredActivities: [cooking] }));
    const result = JSON.parse(messages.find(message => message.role === "tool")?.content ?? "{}");
    assert.deepEqual(departures(result.results), ["13-9", "15-9"]);
    assert.equal(result.activityChecksIncomplete, false);
    return [{ role: "assistant", content: "Bali would also be an option." }];
  });
  assert.equal(explore.events.some(event => event.type === "search_updated"), false);
  const drop = await turn("Yes, drop kayaking. Keep the cooking class.", filters, first.activityChecks ?? [], (_request, modelCall) =>
    modelCall === 1 ? toolMessages(call("updateSearchFilters", { changes: { requiredActivities: [cooking] } }))
      : [{ role: "assistant", content: "Bali and Costa Rica fit." }],
  );
  const dropped = updated(drop.events);
  assert.deepEqual(departures(dropped.results), ["13-9", "15-9"]);
  assert.deepEqual(departures(searchWithActivityChecks(
    searchCatalog, { ...dropped.filters, ...november }, dropped.activityChecks ?? [],
  )), ["19-3"]);
});

test("preserves confirmed matches and incomplete coverage across interruption and manual edits", async t => {
  setup(t);
  const limited = await turn("I require a cooking class", { ...initial, budgetEur: 1600 }, [], (_request, modelCall) => {
    if (modelCall === 1) return toolMessages(retrieve(cooking));
    if (modelCall === 2) return toolMessages(call("updateSearchFilters", {
      changes: { requiredActivities: [cooking] },
      activityChecks: [{ activity: cooking, retrievalComplete: true, reviews: [cookingReviews[1], cookingReviews[4]] }],
    }));
    throw new Error("Interrupted fixture");
  });
  assert.equal(limited.events.at(-1)?.type, "interrupted");
  const applied = updated(limited.events);
  assert.deepEqual(departures(applied.results), ["15-9"]);
  const checks = applied.activityChecks ?? [];
  assert.ok(activityChecksIncomplete(applied.filters.requiredActivities, checks));
  assert.ok(checks[0].candidateIds.includes(19));
  assert.equal(checks[0].reviews.some(review => review.tripId === 19), false);
  assert.equal(checks[0].reviews.find(review => review.tripId === 40)?.evidence, null);
  const noMatches = searchWithActivityChecks(searchCatalog, { ...applied.filters, ...november }, checks);
  assert.equal(noMatches.length, 0);
  assert.match(activityVerificationNotice(false), /incomplete.*No matches have been verified/i);
  assert.deepEqual(departures(searchWithActivityChecks(searchCatalog, applied.filters, checks)), ["15-9"]);
  assert.equal(limited.calls(), 4); // Two successful generations, then a failure and its retry.
  assert.equal(limited.events.filter(event => event.type === "search_updated").length, 1);

  const fresh = await turn("Find cooking classes in November", { ...initial, ...november }, [], ({ messages }, modelCall) => {
    if (modelCall === 1) {
      assert.doesNotMatch(messages[0].content, /Balinese Cooking Class/);
      return toolMessages(call("updateSearchFilters", { changes: { requiredActivities: [cooking] } }));
    }
    return [{ role: "assistant", content: "I haven't verified an exact match yet." }];
  });
  assert.deepEqual(updated(fresh.events).results, []);
});

test("rejects evidence quotes that do not occur at the cited source", async t => {
  setup(t);
  const { events } = await turn("I require a cooking class", initial, [], (_request, modelCall) => {
    if (modelCall === 1) return toolMessages(retrieve(cooking));
    if (modelCall === 2) return toolMessages(call("updateSearchFilters", {
      changes: { requiredActivities: [cooking] },
      activityChecks: [{ activity: cooking, reviews: [{ tripId: 40, evidence: { source: "Day 4", text: "Forts, observatory and a cooking class" } }] }],
    }));
    return [{ role: "assistant", content: "I could not verify a cooking class there." }];
  });
  assert.equal(events.some(event => event.type === "search_updated"), false);
});
