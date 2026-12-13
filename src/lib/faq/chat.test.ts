import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ChatOpenAI } from "@langchain/openai";
import { streamFaqTurn } from "./agent";
import type { ChatEvent } from "./chat-events";

type ModelRequest = { messages: { role: string; content: string }[] };
type Delta = Record<string, unknown>;

function simulatedModel(reply: (request: ModelRequest, call: number) => Delta[]) {
  let calls = 0;
  const model = new ChatOpenAI({
    model: "fixture",
    apiKey: "fixture",
    streaming: true,
    streamUsage: false,
    maxRetries: 0,
    configuration: {
      fetch: async (_input, init) => {
        const deltas = reply(JSON.parse(String(init?.body)) as ModelRequest, ++calls);
        const body = deltas.map((delta, index) => `data: ${JSON.stringify({
          id: `fixture-${calls}`,
          object: "chat.completion.chunk",
          created: 0,
          model: "fixture",
          choices: [{ index: 0, delta, finish_reason: index === deltas.length - 1
            ? (deltas.some((entry) => entry.tool_calls) ? "tool_calls" : "stop") : null }],
        })}\n\n`).join("");
        return new Response(`${body}data: [DONE]\n\n`, {
          headers: { "content-type": "text/event-stream" },
        });
      },
    },
  });
  return { model, calls: () => calls };
}

function faqCall(query: string, destination: string | null = null, index = 0) {
  return {
    index,
    id: `faq-${index}`,
    type: "function",
    function: { name: "searchFaqs", arguments: JSON.stringify({ query, destination }) },
  };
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
      { role: "assistant", content: "Return international flights " },
      { content: "are not included. [FA" },
      { content: "Q 1]" },
    ];
  });
  const events = await run("Are flights included?", fixture);
  const chunks = events.filter((event) => event.type === "text_delta");
  assert.ok(chunks.length > 1);
  assert.match(chunks.map(({ text }) => text).join(""), /Return international flights are not included/);
  assert.deepEqual(events.find((event) => event.type === "source"), {
    type: "source",
    title: "Are flights included?",
    url: "https://weroadsupport-travel.zendesk.com/hc/en-gb/articles/9841189586194-Are-flights-included",
  });
  assert.equal(events.at(-1)?.type, "done");
});

test("acknowledges an unsupported question even if the model invents an answer", async () => {
  const fixture = simulatedModel((_request, call) => call === 1
    ? [{ role: "assistant", tool_calls: [faqCall("teleportation")] }]
    : [{ role: "assistant", content: "Yes, teleportation is included. [FAQ 1]" }]);
  const events = await run("Can I teleport to my trip?", fixture);
  assert.deepEqual(events, [
    { type: "tool_result", tool: "searchFaqs", count: 0 },
    { type: "text_delta", text: "I couldn’t find an answer to that in the WeRoad FAQs." },
    { type: "done" },
  ]);
});

test("rejects a different destination even when the model asks for it", async () => {
  const fixture = simulatedModel(({ messages }, call) => {
    if (call === 1) return [{ role: "assistant", tool_calls: [faqCall("currency", "Albania")] }];
    const toolResult = messages.find(({ role }) => role === "tool");
    assert.doesNotMatch(JSON.stringify(toolResult?.content), /Albania/i);
    return [{ role: "assistant", content: "I couldn’t verify the currency used in Japan." }];
  });
  const events = await run("Which currency is used in Japan?", fixture);
  assert.match(events.filter((event) => event.type === "text_delta").map(({ text }) => text).join(""), /couldn’t/i);
  assert.equal(events.at(-1)?.type, "done");
  assert.equal(events.some((event) => event.type === "source"), false);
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
