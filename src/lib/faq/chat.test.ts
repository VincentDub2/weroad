import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ChatOpenAI } from "@langchain/openai";
import { streamFaqTurn } from "./agent";
import type { ChatEvent } from "./chat-events";
import { faqCall, simulatedGateway } from "./gateway.fixture";

function simulatedModel(reply: Parameters<typeof simulatedGateway>[0]) {
  const { fetch, calls } = simulatedGateway(reply);
  const model = new ChatOpenAI({
    model: "fixture",
    apiKey: "fixture",
    streaming: true,
    streamUsage: false,
    maxRetries: 0,
    configuration: { fetch },
  });
  return { model, calls };
}

async function run(question: string, options: Parameters<typeof streamFaqTurn>[1]) {
  const events: ChatEvent[] = [];
  await streamFaqTurn(question, options, (event) => events.push(event));
  return events;
}

test("streams the answer in deltas and includes the source from the real FAQ tool", async () => {
  const fixture = simulatedModel(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }];
    const toolResult = messages.find(({ role }) => role === "tool");
    assert.match(toolResult?.content ?? "", /return international flights are not included/i);
    return [
      { role: "assistant", content: "[FA" },
      { content: "Q 1] Return international flights " },
      { content: "are not included." },
    ];
  });
  const events = await run("Are flights included?", fixture);
  const chunks = events.filter((event) => event.type === "text_delta");
  assert.ok(chunks.length > 1);
  assert.doesNotMatch(chunks.map(({ text }) => text).join(""), /\[FAQ/i);
  assert.match(chunks.map(({ text }) => text).join(""), /Return international flights are not included/);
  assert.deepEqual(events.find((event) => event.type === "source"), {
    type: "source",
    title: "Are flights included?",
    url: "https://weroadsupport-travel.zendesk.com/hc/en-gb/articles/9841189586194-Are-flights-included",
  });
  assert.equal(events.at(-1)?.type, "done");
});

function assertGap(events: ChatEvent[]) {
  const text = events.filter((event) => event.type === "text_delta").map(({ text }) => text).join("");
  assert.match(text, /couldn.t|can.t|unable|no answer|not (supported|available|covered)/i);
  assert.doesNotMatch(text, /is included|Albania/i);
  assert.equal(events.some((event) => event.type === "source"), false);
  assert.equal(events.at(-1)?.type, "done");
}

test("acknowledges an unsupported question even if the model invents an answer", async () => {
  const fixture = simulatedModel((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("teleportation")] }]
    : [{ role: "assistant", content: "Yes, teleportation is included. [FAQ 1]" }]);
  const events = await run("Can I teleport to my trip?", fixture);
  assertGap(events);
});

test("rejects a different destination even when the model asks for it", async () => {
  const fixture = simulatedModel(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [faqCall("currency", "Albania")] }];
    const toolResult = messages.find(({ role }) => role === "tool");
    assert.doesNotMatch(JSON.stringify(toolResult?.content), /Albania/i);
    return [{ role: "assistant", content: "I couldn’t verify the currency used in Japan." }];
  });
  const events = await run("Which currency is used in Japan?", fixture);
  assertGap(events);
});

test("stops after the model call limit without starting another action", async () => {
  const fixture = simulatedModel((_request, call) => [{ role: "assistant", tool_calls: [faqCall("Are flights included?", null, call)] }]);
  const events = await run("Are flights included?", {
    ...fixture,
    limits: { modelCalls: 2, toolCalls: 20, elapsedMs: 60_000 },
  });
  assert.equal(fixture.calls(), 2);
  assert.equal(events.filter((event) => event.type === "tool_result").length, 1);
  assert.deepEqual(events.at(-1), { type: "interrupted", reason: "model_calls" });
});

test("stops at the tool call limit even when the model requests a batch", async () => {
  const fixture = simulatedModel(() => [{
    role: "assistant",
    tool_calls: [0, 1, 2].map((index) => faqCall("Are flights included?", null, index)),
  }]);
  const events = await run("Are flights included?", {
    ...fixture,
    limits: { modelCalls: 10, toolCalls: 2, elapsedMs: 60_000 },
  });
  assert.equal(fixture.calls(), 1);
  assert.equal(events.filter((event) => event.type === "tool_result").length, 2);
  assert.deepEqual(events.at(-1), { type: "interrupted", reason: "tool_calls" });
});

test("starts no further calls after the elapsed limit", async () => {
  let now = 0;
  const fixture = simulatedModel(() => {
    now = 60_000;
    return [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }];
  });
  const events = await run("Are flights included?", { ...fixture, now: () => now });
  assert.equal(fixture.calls(), 1);
  assert.deepEqual(events, [{ type: "interrupted", reason: "elapsed" }]);
});

test("uses the retrieved exact-question article when the model omits its citation", async () => {
  const fixture = simulatedModel((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "Return international flights are not included." }]);
  const events = await run("Are flights included?", fixture);
  const sources = events.filter((event) => event.type === "source");
  assert.deepEqual(sources.map(({ title }) => title), ["Are flights included?"]);
});

test("does not stream an unsupported claim when only unrelated booking FAQs match", async () => {
  const fixture = simulatedModel((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Does my booking include a helicopter?")] }]
    : [{ role: "assistant", content: "Yes, a helicopter is included. [FAQ 999]" }]);
  const events = await run("Does my booking include a helicopter?", fixture);
  assert.ok(events.some((event) => event.type === "tool_result" && event.count > 0));
  assertGap(events);
});

test("links a verbatim FAQ answer to a paraphrased question without a citation marker", async () => {
  const fixture = simulatedModel((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [{ role: "assistant", content: "International flights are not included." }]);
  const events = await run("Do flights come with the trip?", fixture);
  assert.ok(events.some((event) => event.type === "source" && event.title === "Are flights included?"));
  assert.ok(events.some((event) => event.type === "text_delta" && /international flights are not included/i.test(event.text)));
});

test("turns extra citations split across tokens into links without displaying raw markers", async () => {
  const fixture = simulatedModel((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("Are flights included?")] }]
    : [
        { role: "assistant", content: "[FAQ 1] International flights are excluded. " },
        { content: "You can share flight details with the group [F" },
        { content: "AQ 6]." },
      ]);
  const events = await run("Are flights included?", fixture);
  const answer = events.filter((event) => event.type === "text_delta").map(({ text }) => text).join("");
  assert.doesNotMatch(answer, /\[FAQ/);
  const sources = events.filter((event) => event.type === "source");
  assert.ok(sources.some((source) => source.url.includes("10182243241362")));
  assert.ok(sources.some((source) => source.url.includes("9841189586194")));
});
