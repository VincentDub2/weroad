import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import { searchWithAlternatives, type Alternative } from "@/app/catalog/alternatives";
import { createTripSearch, type CurrentSearch, type TripResult } from "@/app/catalog/current-search";
import { referenceDate, trips } from "@/app/catalog/sample-catalog";
import type { ChatEvent } from "@/lib/agent/chat-events";
import { simulatedGateway } from "@/lib/agent/gateway.fixture";
import { POST } from "./route";

const search = createTripSearch(trips);
const bali = {
  query: "Bali",
  from: "2027-02-01",
  to: "2027-02-28",
  budgetEur: 800,
  partySize: 1,
  referenceDate,
};

function tripCall(name: string, args: object, index = 0) {
  return {
    index,
    id: crypto.randomUUID(),
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
  };
}

type ToolResult = {
  filters: CurrentSearch;
  results: Pick<TripResult, "id" | "title" | "featuredDeparture">[];
  count: number;
  alternatives: Alternative[];
};

function toolResults(messages: { role: string; content: string }[]): ToolResult[] {
  return messages.slice(messages.findLastIndex(m => m.role === "user") + 1).filter(({ role }) => role === "tool").map(({ content }) => JSON.parse(content));
}

function gateway(t: TestContext, reply: Parameters<typeof simulatedGateway>[0]) {
  const original = process.env;
  process.env = { ...original, AI_GATEWAY_API_KEY: "fixture", AI_GATEWAY_BASE_URL: "https://fixture.invalid/v1" };
  t.after(() => { process.env = original; });
  t.mock.method(globalThis, "fetch", simulatedGateway(reply).fetch);
}

async function turn(question: string, currentSearch: CurrentSearch, sessionId?: string, continuation = false) {
  const response = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { cookie: "weroad_owner=" + "b".repeat(64) },
    body: JSON.stringify({ question, currentSearch, sessionId, continuation }),
  }));
  assert.match(response.headers.get("content-type") ?? "", /application\/x-ndjson/);
  const events: ChatEvent[] = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(events.at(-1)?.type, "done");
  return {
    events,
    update: events.find((event) => event.type === "search_updated"),
    answer: events.filter((event) => event.type === "text_delta").map(({ text }) => text).join(""),
  };
}

test("a hypothetical Bali compromise and rejection preserve the €800 cap until acceptance", async (t) => {
  const ordinary = searchWithAlternatives(search, bali);
  assert.deepEqual(ordinary.exactMatches, []);
  const offer = ordinary.alternatives.find((offer) => offer.kind === "budget");
  assert.ok(offer);
  assert.equal(offer.gapEur, 129);
  assert.equal(offer.departure.id, "15-10");

  gateway(t, ({ messages }) => {
    const results = toolResults(messages);
    const question = messages.findLast(({ role }) => role === "user")?.content;
    const updated = question === "Yes, raise the cap to that price." && results.length > 0;
    const context = JSON.parse(messages[0].content.split("\n").at(-1)!);
    assert.equal(context.budgetEur, updated ? 929 : 800);
    assert.equal(context.availableTripCount, updated ? 1 : 0);
    if (question === "No, keep my cap.") {
      return [{ role: "assistant", content: "I’ll keep your €800 cap." }];
    }
    const accepted = question === "Yes, raise the cap to that price.";
    if (!results.length) return [{ role: "assistant", tool_calls: [accepted
      ? tripCall("updateSearchFilters", { changes: offer.changes })
      : tripCall("searchTrips", {}),
    ] }];
    const [result] = results;
    if (accepted) {
      assert.deepEqual(result.alternatives, []);
      assert.equal(result.results[0].featuredDeparture.id, offer.departure.id);
      return [{ role: "assistant", content: `Your new cap is €${result.filters.budgetEur}.` }];
    }
    assert.deepEqual(result.filters, bali);
    assert.deepEqual(result.results, []);
    assert.deepEqual(result.alternatives, ordinary.alternatives);
    const alternative = result.alternatives.find((offer) => offer.kind === "budget");
    assert.ok(alternative);
    return [{
      role: "assistant",
      content: `Bali in February costs €${alternative.departure.priceEur}, €${alternative.gapEur} above your cap. Apply that change?`,
    }];
  });

  const question = "What would a February trip to Bali cost if I could spend a little more?";
  const id = crypto.randomUUID();
  const hypothetical = await turn(question, bali, id);
  assert.match(hypothetical.answer, /€929.*€129/);
  assert.equal(hypothetical.update, undefined);

  const rejected = await turn("No, keep my cap.", bali, id, true);
  assert.match(rejected.answer, /€800/);
  assert.equal(rejected.update, undefined);

  const accepted = await turn("Yes, raise the cap to that price.", bali, id, true);
  assert.deepEqual(accepted.update?.filters, { ...bali, budgetEur: 929 });
  assert.deepEqual(accepted.update?.results.map(({ featuredDeparture }) => featuredDeparture.id), ["15-10"]);
  assert.match(accepted.answer, /€929/);
});

test("an unavailable cheap departure never reaches either search tool, chat text or cards", async (t) => {
  const trip = trips.find(({ id }) => id === 15);
  assert.ok(trip);
  const scheduled = trip.scheduledDepartures;
  const eligible = scheduled.find(({ id }) => id === "15-10");
  assert.ok(eligible);
  const closed = { ...eligible, id: "bali-closed-fixture", priceEur: 813, salesStatus: "NOT_AVAILABLE", seatsLeft: 20 };
  trip.scheduledDepartures = [...scheduled, closed];
  t.after(() => { trip.scheduledDepartures = scheduled; });

  const filters = { ...bali, partySize: 2 };
  const expected = searchWithAlternatives(search, filters);
  assert.deepEqual(expected.alternatives.map(({ departure }) => departure.id), ["15-10"]);
  gateway(t, ({ messages }) => {
    const results = toolResults(messages);
    if (messages.findLast(({ role }) => role === "user")?.content === "Set the cap to €929.") {
      if (!results.length) return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: { budgetEur: 929 } })] }];
      assert.equal(results[0].results[0].featuredDeparture.id, eligible.id);
      assert.doesNotMatch(JSON.stringify(results), /bali-closed-fixture|"priceEur":813/);
      return [{ role: "assistant", content: `February Bali is available at €${results[0].results[0].featuredDeparture.priceEur}.` }];
    }
    if (!results.length) return [{ role: "assistant", tool_calls: [tripCall("updateSearchFilters", { changes: { budgetEur: 800 } })] }];
    if (results.length === 1) return [{ role: "assistant", tool_calls: [tripCall("searchTrips", { changes: { budgetEur: 929 } }, 1)] }];
    assert.deepEqual(results[0].alternatives, expected.alternatives);
    assert.deepEqual(results[0].results, []);
    assert.deepEqual(results[1].alternatives, []);
    assert.equal(results[1].results[0].featuredDeparture.id, eligible.id);
    assert.doesNotMatch(JSON.stringify(results), /bali-closed-fixture|"priceEur":813/);
    const alternative = results[0].alternatives.find((offer) => offer.kind === "budget");
    assert.ok(alternative);
    return [{
      role: "assistant",
      content: `The closest February trip is €${alternative.departure.priceEur}, €${alternative.gapEur} above your cap.`,
    }];
  });

  const result = await turn("Set the cap to €800. What is the nearest option?", { ...filters, budgetEur: 1000 });
  assert.deepEqual(result.update?.filters, filters);
  assert.deepEqual(result.update?.results, []);
  assert.match(result.answer, /€929.*€129/);
  assert.doesNotMatch(result.answer, /813/);
  assert.doesNotMatch(JSON.stringify(result.events), /bali-closed-fixture|"priceEur":813/);
  const accepted = await turn("Set the cap to €929.", filters);
  assert.deepEqual(accepted.update?.results.flatMap(({ departures }) => departures.map(({ id }) => id)), [eligible.id]);
  assert.match(accepted.answer, /€929/);
  assert.doesNotMatch(accepted.answer, /813/);
  assert.doesNotMatch(JSON.stringify(accepted.events), /bali-closed-fixture|"priceEur":813/);
});

test("one read-only turn explores two destinations under a fixed party budget", async (t) => {
  const filters = { ...bali, query: "Greece", partySize: 2, budgetEur: 1200, budgetScope: "party" } as const;
  const currentCards = search(filters);
  assert.ok(currentCards.length);
  const destinations = ["Morocco", "Romania"];
  gateway(t, ({ messages }) => {
    const results = toolResults(messages);
    if (!results.length) return [{
      role: "assistant",
      tool_calls: destinations.map((query, index) => tripCall("searchTrips", { changes: { query } }, index)),
    }];
    assert.equal(results.length, destinations.length);
    const options = results.map((result) => {
      assert.ok(destinations.includes(result.filters.query ?? ""));
      assert.deepEqual(result.filters, { ...filters, query: result.filters.query });
      assert.deepEqual(result.alternatives, []);
      assert.ok(result.results.length);
      assert.ok(result.results.every(({ featuredDeparture }) =>
        featuredDeparture.priceEur * filters.partySize <= filters.budgetEur &&
        featuredDeparture.seatsLeft >= filters.partySize));
      return `${result.filters.query} at €${result.results[0].featuredDeparture.priceEur * filters.partySize} for both travelers`;
    });
    return [{ role: "assistant", content: options.join(" or ") }];
  });

  const result = await turn("Could we look at Morocco and Romania instead, keeping our €1,200 total cap?", filters);
  assert.match(result.answer, /Morocco at €1198/);
  assert.match(result.answer, /Romania at €1078/);
  assert.equal(result.update, undefined);
  assert.deepEqual(search(filters), currentCards);
});

test("read-only exploration cannot shrink the party while a requested update can", async (t) => {
  const filters = { ...bali, partySize: 13, budgetEur: 929 };
  assert.deepEqual(searchWithAlternatives(search, filters), { exactMatches: [], alternatives: [] });
  gateway(t, ({ messages }) => {
    const results = messages.filter(({ role }) => role === "tool");
    const changed = messages.findLast(({ role }) => role === "user")?.content === "Change my party size to one.";
    if (!results.length) return [{ role: "assistant", tool_calls: [changed
      ? tripCall("updateSearchFilters", { changes: { partySize: 1 } })
      : tripCall("searchTrips", { changes: { partySize: 1 } }),
    ] }];
    if (changed) {
      assert.equal(toolResults(messages)[0].results[0].featuredDeparture.id, "15-10");
      return [{ role: "assistant", content: "I set the party size to one." }];
    }
    assert.match(JSON.parse(results[0].content).error, /current party/);
    return [{ role: "assistant", content: "There are no February departures with seats for 13 travelers." }];
  });
  const explored = await turn("Can you find an option for us?", filters);
  assert.equal(explored.update, undefined);
  const updated = await turn("Change my party size to one.", filters);
  assert.deepEqual(updated.update?.filters, { ...filters, partySize: 1 });
});
