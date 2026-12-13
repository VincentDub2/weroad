import { strict as assert } from "node:assert";
import { test } from "node:test";
import { GET, POST } from "./route";

test("reports how to enable chat when the server has no gateway key", async () => {
  const priorKey = process.env.AI_GATEWAY_API_KEY;
  delete process.env.AI_GATEWAY_API_KEY;
  try {
    assert.deepEqual(await GET().json(), { enabled: false });
    const response = await POST(new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ question: "Are flights included?" }),
    }));
    assert.equal(response.status, 503);
    assert.match((await response.json()).message, /AI_GATEWAY_API_KEY.*\.env\.local/);
  } finally {
    if (priorKey !== undefined) process.env.AI_GATEWAY_API_KEY = priorKey;
  }
});
