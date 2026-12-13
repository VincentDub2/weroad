import { randomBytes, randomUUID } from "node:crypto";
import { STATUS_CODES } from "node:http";
import type { CurrentSearch } from "@/app/catalog/current-search";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import type { ChatEvent, Recommendations, ToolDetails } from "./chat-events";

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
    capture: process.env.LANGFUSE_CAPTURE_CONTENT === "true",
    base: base.href.replace(/\/$/, ""),
    project: base.protocol === "https:" && validProject ? project : undefined,
    authorization: "Basic " + Buffer.from(publicKey + ":" + secretKey).toString("base64"),
  };
}

function nanos(ms: number) {
  return String(BigInt(Math.round(ms * 1e6)));
}

function redact(text: string) {
  for (const key of [process.env.AI_GATEWAY_API_KEY, process.env.LANGFUSE_SECRET_KEY, process.env.LANGFUSE_PUBLIC_KEY]) {
    if (key?.trim()) text = text.replaceAll(key.trim(), "[redacted]");
  }
  return text
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "[redacted]")
    .replace(/\b(?:Bearer|Basic)\s+[^\s",]+|\b(?:sk-|pk-|vck[_-])[\w-]+/gi, "[redacted]")
    .replace(/\b(?:api[_-]?key|password|token|secret)\s*[:=]\s*[^\s",]+/gi, "[redacted]")
    .replace(/[\w.+-]{1,128}@[\w.-]+\.[a-z]{2,}/gi, "[redacted]")
    .replace(/(?<![\w-])\+?\d(?:[ ().-]?\d){8,14}(?![\w-])/g, "[redacted]");
}

// Serialize only values chosen by the caller, never raw SDK objects or headers.
function content(value: unknown) {
  const json = JSON.stringify(value, (key, part) => {
    if (/^(authorization|api[_-]?key|password|token|secret)$/i.test(key)) return "[redacted]";
    return typeof part === "string" ? redact(part) : part;
  });
  return json.length > 32_000 ? JSON.stringify({ truncated: true, preview: json.slice(0, 32_000) }) : json;
}

function modelMessage(message: BaseMessage) {
  if (AIMessage.isInstance(message)) {
    return {
      role: "assistant", content: message.text,
      tool_calls: message.tool_calls?.map(({ id, name, args }) => ({ id, name, args })),
    };
  }
  return { role: message.type === "human" ? "user" : message.type, content: message.text };
}

function providerFailure(status?: number) {
  return status ? `Model request failed (HTTP ${status} ${STATUS_CODES[status] ?? ""}).` : "Model request failed.";
}

function modelFailure(error: unknown, detailed: boolean) {
  const info = z.object({
    status: z.int().min(400).max(599).optional().catch(undefined),
    error: z.object({ message: z.string() }).optional().catch(undefined),
  }).safeParse(error).data;
  if (error instanceof Error && error.name === "AbortError") return "Model request was aborted.";
  const summary = providerFailure(info?.status);
  if (!detailed) return summary;
  // HTTP exceptions can embed entire response bodies. Only read their structured message.
  const reason = info?.error?.message ?? (!info?.status && error instanceof Error ? error.message : "");
  const line = reason.split(/[\r\n]/, 1)[0].trim();
  return line && !/^[{[<]/.test(line) ? summary + " " + redact(line).slice(0, 500) : summary;
}

const limits = {
  model_calls: "Chat reached the model call limit.",
  tool_calls: "Chat reached the tool call limit.",
  elapsed: "Chat exceeded the time limit.",
};

export function startTrace(
  config: NonNullable<ReturnType<typeof langfuseConfig>>,
  session: unknown,
  model: string,
  input: { question: string; currentSearch?: CurrentSearch },
) {
  const { base, authorization, capture } = config;
  const sessionId = z.uuidv4().safeParse(session).data ?? randomUUID();
  const traceId = randomBytes(16).toString("hex");
  const rootId = randomBytes(8).toString("hex");
  const start = Date.now();
  const clock = performance.now();
  const now = () => start + (performance.now() - clock);
  const url = config.project ? `${config.base}/project/${config.project}/traces/${traceId}` : undefined;

  function span(name: string, type: "agent" | "generation" | "tool", from: number, to: number, details: Record<string, string>, error?: string) {
    return {
      traceId, name, kind: 1,
      status: error ? { code: 2, message: error } : undefined,
      spanId: type === "agent" ? rootId : randomBytes(8).toString("hex"),
      parentSpanId: type === "agent" ? undefined : rootId,
      startTimeUnixNano: nanos(from), endTimeUnixNano: nanos(to),
      attributes: Object.entries({
        "session.id": sessionId,
        "langfuse.trace.name": "trip-search",
        "langfuse.observation.type": type,
        ...details,
        ...(error && { "langfuse.observation.level": "ERROR", "langfuse.observation.status_message": error }),
      }).map(([key, stringValue]) => ({ key, value: { stringValue } })),
    };
  }

  const children: ReturnType<typeof span>[] = [];
  let outcome = "cancelled";
  let modelStart = start;
  let modelInput: Record<string, string> = {};
  let modelError: string | undefined;
  let turnError: string | undefined;
  let answer = "";
  let recommendations: Recommendations | undefined;
  const callbacks: ChatOpenAI["callbacks"] = [{
    handleChatModelStart(_, [messages]) {
      modelStart = now();
      if (!capture) return;
      // Only include the current exchange, excluding the system prompt and prior turns.
      const lastUser = messages.findLastIndex(message => message.type === "human");
      const exchange = lastUser < 0 ? [] : messages.slice(lastUser);
      modelInput = { "langfuse.observation.input": content(exchange.map(modelMessage)) };
    },
    handleLLMEnd({ generations }) {
      const generation = generations[0]?.[0];
      const message = generation && "message" in generation && AIMessage.isInstance(generation.message) ? generation.message : undefined;
      const usage = tokenCounts.safeParse(message?.usage_metadata).data;
      const cost = pricing.safeParse(message?.response_metadata.usage).data?.cost;
      const details: Record<string, string> = { ...modelInput, "langfuse.observation.model.name": model };
      if (capture) details["langfuse.observation.output"] = content(message ? modelMessage(message) : generation?.text ?? "");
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
    handleLLMError(error) {
      modelError = modelFailure(error, capture);
      children.push(span("chat-model", "generation", modelStart, now(), {
        ...modelInput, "langfuse.observation.model.name": model,
        "langfuse.observation.output": content({ error: modelError }),
      }, modelError));
    },
  }];

  function record(event: ChatEvent, details?: ToolDetails) {
    if (capture && event.type === "text_delta") answer += event.text;
    if (capture && event.type === "trips_shown") recommendations = event.recommendations;
    if (event.type === "done") outcome = "completed";
    if (event.type === "interrupted") {
      outcome = event.reason;
      turnError = event.reason === "provider" ? modelError ?? providerFailure(event.status) : limits[event.reason];
    }
    if (event.type === "tool_result") {
      const end = now();
      const error = event.rejected
        ? z.object({ error: z.string() }).safeParse(details?.output).data?.error ?? "Tool rejected the request."
        : undefined;
      children.push(span(event.tool, "tool", end - event.durationMs, end, capture && details ? {
        "langfuse.observation.input": content(details.input),
        "langfuse.observation.output": content(details.output),
      } : {
        "langfuse.observation.output": JSON.stringify({ count: event.count, durationMs: event.durationMs, rejected: event.rejected }),
      }, error));
    }
  }

  async function send() {
    const root = span("trip-search", "agent", start, now(), capture ? {
      "langfuse.observation.input": content(input),
      "langfuse.observation.output": content({ outcome, answer, recommendations, error: turnError }),
    } : { "langfuse.observation.output": outcome }, turnError);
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
