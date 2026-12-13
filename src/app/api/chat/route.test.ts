import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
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
