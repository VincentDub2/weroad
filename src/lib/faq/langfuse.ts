import { randomBytes, randomUUID } from "node:crypto";
import { AIMessage } from "@langchain/core/messages";
import type { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import type { ChatEvent } from "./chat-events";

const tokenCounts = z.object({
  input_tokens: z.int().nonnegative(),
  output_tokens: z.int().nonnegative(),
  total_tokens: z.int().positive(),
});
const pricing = z.object({ cost: z.number().nonnegative() });

export function langfuseConfig() {
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = process.env.LANGFUSE_SECRET_KEY?.trim();
  const base = URL.parse(process.env.LANGFUSE_BASE_URL?.trim() ?? "");
  if (!publicKey || !secretKey || !base || base.username || base.password || base.search || base.hash) return;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(local && base.protocol === "http:")) return;
  const project = process.env.LANGFUSE_PROJECT_ID?.trim();
  const validProject = project && project !== publicKey && project !== secretKey && /^[\w-]+$/.test(project);
  return {
    base: base.href.replace(/\/$/, ""),
    project: base.protocol === "https:" && validProject ? project : undefined,
    authorization: "Basic " + Buffer.from(publicKey + ":" + secretKey).toString("base64"),
  };
}

function nanos(ms: number) {
  return String(BigInt(Math.round(ms * 1e6)));
}

// Build OTLP spans from an allowlist. Automatic LangChain tracing includes traveler
// messages, tool arguments and replies, none of which should cross this boundary.
export function startTrace(
  config: NonNullable<ReturnType<typeof langfuseConfig>>,
  session: unknown,
  model: string,
) {
  const { base, authorization } = config;
  const sessionId = z.uuidv4().safeParse(session).data ?? randomUUID();
  const traceId = randomBytes(16).toString("hex");
  const rootId = randomBytes(8).toString("hex");
  const start = Date.now();
  const clock = performance.now();
  const now = () => start + (performance.now() - clock);
  const url = config.project ? `${config.base}/project/${config.project}/traces/${traceId}` : undefined;

  function span(name: string, type: "agent" | "generation" | "tool", from: number, to: number, details: Record<string, string>) {
    return {
      traceId, name, kind: 1,
      spanId: type === "agent" ? rootId : randomBytes(8).toString("hex"),
      parentSpanId: type === "agent" ? undefined : rootId,
      startTimeUnixNano: nanos(from), endTimeUnixNano: nanos(to),
      attributes: Object.entries({
        "session.id": sessionId,
        "langfuse.trace.name": "trip-search",
        "langfuse.observation.type": type,
        ...details,
      }).map(([key, stringValue]) => ({ key, value: { stringValue } })),
    };
  }

  const children: ReturnType<typeof span>[] = [];
  let outcome = "cancelled";
  let modelStart = start;
  const callbacks: ChatOpenAI["callbacks"] = [{
    handleChatModelStart() { modelStart = now(); },
    handleLLMEnd({ generations }) {
      const generation = generations[0]?.[0];
      const message = generation && "message" in generation && AIMessage.isInstance(generation.message) ? generation.message : undefined;
      const usage = tokenCounts.safeParse(message?.usage_metadata).data;
      const cost = pricing.safeParse(message?.response_metadata.usage).data?.cost;
      const details: Record<string, string> = { "langfuse.observation.model.name": model };
      if (usage) {
        details["langfuse.observation.usage_details"] = JSON.stringify({
          input: usage.input_tokens, output: usage.output_tokens, total: usage.total_tokens,
        });
      }
      if (cost !== undefined) {
        details["langfuse.observation.cost_details"] = JSON.stringify({ total: cost });
      }
      children.push(span("chat-model", "generation", modelStart, now(), details));
    },
    handleLLMError() {
      children.push(span("chat-model", "generation", modelStart, now(), {
        "langfuse.observation.model.name": model, "langfuse.observation.level": "ERROR",
      }));
    },
  }];

  function record(event: ChatEvent) {
    if (event.type === "done") outcome = "completed";
    if (event.type === "interrupted") outcome = event.reason;
    if (event.type === "tool_result") {
      const end = now();
      children.push(span(event.tool, "tool", end - event.durationMs, end, {
        "langfuse.observation.output": JSON.stringify({ count: event.count, durationMs: event.durationMs, rejected: event.rejected }),
      }));
    }
  }

  async function send() {
    const root = span("trip-search", "agent", start, now(), { "langfuse.observation.output": outcome });
    const response = await fetch(base + "/api/public/otel/v1/traces", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(3000),
      headers: { "Content-Type": "application/json", Authorization: authorization },
      body: JSON.stringify({ resourceSpans: [{
        resource: { attributes: [{ key: "service.name", value: { stringValue: "weroad" } }] },
        scopeSpans: [{ scope: { name: "weroad.chat" }, spans: [root, ...children] }],
      }] }),
    });
    if (!response.ok) throw new Error("Trace export failed");
  }

  return { callbacks, record, url, send };
}
