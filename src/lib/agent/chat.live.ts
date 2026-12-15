import { POST } from "../../app/api/chat/route";
import { gatewayKey } from "./gateway";
import type { ChatEvent } from "./chat-events";

async function verifyGateway() {
  if (!gatewayKey()) {
    console.log("Live FAQ smoke test skipped. AI_GATEWAY_API_KEY is missing.");
    return;
  }

  const response = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ question: "Are flights included?", currentSearch: { partySize: 1, referenceDate: "2026-10-16" } }),
  }));
  if (!response.ok) throw new Error(`Chat endpoint returned HTTP ${response.status}.`);

  const events: ChatEvent[] = (await response.text()).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const interrupted = events.find((event) => event.type === "interrupted");
  if (interrupted) {
    const status = interrupted.reason === "provider" && interrupted.status ? ` HTTP ${interrupted.status}` : "";
    throw new Error(`Live chat interrupted (${interrupted.reason}${status}).`);
  }

  const chunks = events.filter((event) => event.type === "text_delta");
  const answer = chunks.map((event) => event.text).join("");
  const source = events.find((event) => event.type === "source"
    && event.url.endsWith("/9841189586194-Are-flights-included"));
  const usedTool = events.some((event) => event.type === "tool_result" && event.tool === "searchFaqs" && event.count > 0);
  const supportedAnswer = /international flights/i.test(answer)
    && /not included|exclud|aren’t included|aren't included/i.test(answer);
  if (!usedTool || !supportedAnswer || chunks.length < 2 || !source || events.at(-1)?.type !== "done") {
    throw new Error(`Live FAQ check failed (tool: ${usedTool}, flight policy: ${supportedAnswer}, chunks: ${chunks.length}, matching source: ${Boolean(source)}).`);
  }
  console.log(`Live FAQ check passed. The gateway made a FAQ tool call and streamed ${chunks.length} text chunks with the matching flight policy source.`);
}

verifyGateway().catch((error: unknown) => {
  // Report only our own assertions. Provider responses may contain credentials or request details.
  console.error(error instanceof Error && /^(Chat endpoint returned HTTP \d+\.|Live chat interrupted \(\w+(?: HTTP \d+)?\)\.|Live FAQ check failed \()/.test(error.message)
    ? error.message
    : "Live FAQ check failed before verification.");
  process.exitCode = 1;
});
