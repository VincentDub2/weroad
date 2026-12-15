import { randomUUID } from "node:crypto";
import { STATUS_CODES } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { AIMessage } from "@langchain/core/messages";
import type { LLMResult } from "@langchain/core/outputs";
import { CallbackHandler } from "@langfuse/langchain";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { propagateAttributes, setLangfuseTracerProvider, startObservation } from "@langfuse/tracing";
import { context, createContextKey, ROOT_CONTEXT, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { NodeTracerProvider, type ReadableSpan } from "@opentelemetry/sdk-trace-node";
import { z } from "zod";
import type { CurrentSearch } from "@/app/catalog/current-search";
import type { ChatEvent, Recommendations, ToolResult } from "./chat-events";
import type { ChatModel } from "./chat-model";

const pricing = z.object({ cost: z.number().nonnegative() });

export function langfuseConfig() {
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = process.env.LANGFUSE_SECRET_KEY?.trim();
  const base = URL.parse(process.env.LANGFUSE_BASE_URL?.trim() ?? "");
  if (!publicKey || !secretKey || !base || base.username || base.password || base.search || base.hash) return;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(local && base.protocol === "http:")) return;
  const project = process.env.LANGFUSE_PROJECT_ID?.trim();
  const validProject = project && project !== secretKey && !/^(sk-|pk-|vck[_-])/i.test(project) && /^[\w-]+$/.test(project)
    && (project !== publicKey || /^c[a-z0-9]{24}$/.test(project));
  return {
    capture: process.env.LANGFUSE_CAPTURE_CONTENT === "true",
    base: base.href.replace(/\/$/, ""),
    project: base.protocol === "https:" && validProject ? project : undefined,
    publicKey, secretKey,
  };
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

type Config = NonNullable<ReturnType<typeof langfuseConfig>>;
const turnKey = createContextKey("weroad.turn");

// Keep LangChain's model and tool observations. Graph nodes would repeat the same messages.
class TurnCallbacks extends CallbackHandler {
  override ignoreChain = true;
  override awaitHandlers = true;
  readonly results: ToolResult[] = [];
  pendingModel?: PromiseWithResolvers<void>;
  failure?: string;
  cost?: number;

  constructor(readonly capture: boolean) {
    super();
  }

  override handleChatModelStart(...args: Parameters<CallbackHandler["handleChatModelStart"]>) {
    // The production bundle minifies the class name used as the default observation name.
    const [model, messages, run, parent, params, tags, metadata] = args;
    this.pendingModel = Promise.withResolvers();
    this.cost = undefined;
    this.failure = undefined;
    const name = metadata?.lc_source === "summarization" ? "chat-summary" : "chat-model";
    return super.handleChatModelStart(model, messages, run, parent, params, tags, metadata, name);
  }

  override async handleLLMEnd(output: LLMResult, runId: string, parent?: string) {
    const generation = output.generations[0]?.[0];
    const message = generation && "message" in generation ? generation.message : undefined;
    this.cost = AIMessage.isInstance(message) ? pricing.safeParse(message.response_metadata.usage).data?.cost : undefined;
    await super.handleLLMEnd(output, runId, parent);
    this.pendingModel?.resolve();
  }

  override async handleLLMError(error: unknown, runId: string, parent?: string) {
    this.failure = modelFailure(error, this.capture);
    await super.handleLLMError(new Error(this.failure), runId, parent);
    this.pendingModel?.resolve();
  }
}

function decoded(value: unknown) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
}

function masked(value: unknown) {
  return JSON.stringify(decoded(value), (key, part) => {
    if (/^(authorization|api[_-]?key|password|token|secret)$/i.test(key)) return "[redacted]";
    return typeof part === "string" ? redact(part) : part;
  });
}

// Apply the application's capture policy before the SDK queues a span for export.
class ChatSpanProcessor extends LangfuseSpanProcessor {
  override onEnd(span: ReadableSpan) {
    const turn = context.active().getValue(turnKey) as TurnCallbacks | undefined;
    if (!turn) return;
    const attrs = span.attributes;
    const prefix = "langfuse.observation.";
    const type = attrs[prefix + "type"];
    const output = prefix + "output";
    const status = prefix + "status_message";
    // Graph metadata can include arbitrary state. Never export it implicitly.
    for (const key of Object.keys(attrs)) {
      if (!span.parentSpanContext && key === "langfuse.trace.metadata.model") continue;
      if (key.startsWith(prefix + "metadata") || key.startsWith("langfuse.trace.metadata")) delete attrs[key];
    }
    if (type === "generation") {
      if (turn.cost !== undefined) attrs[prefix + "cost_details"] = JSON.stringify({ total: turn.cost });
      if (turn.failure) {
        attrs[status] = turn.failure;
        attrs[output] = JSON.stringify({ error: turn.failure });
      }
      if (attrs[prefix + "usage_details"] === "{}") delete attrs[prefix + "usage_details"];
    }
    if (type === "tool") {
      const index = turn.results.findIndex(result => result.tool === span.name);
      const result = index < 0 ? undefined : turn.results.splice(index, 1)[0];
      const message = decoded(attrs[output]);
      const value = decoded(message?.kwargs?.content ?? message?.content ?? message);
      if (result?.rejected || attrs[status]) {
        attrs[prefix + "level"] = "ERROR";
        attrs[status] = turn.capture && typeof value?.error === "string" ? redact(value.error) : "Tool rejected the request.";
      }
      if (turn.capture) attrs[output] = JSON.stringify(value);
      else if (result) attrs[output] = JSON.stringify({ count: result.count, durationMs: result.durationMs, rejected: result.rejected });
      else delete attrs[output];
    }
    for (const key of [prefix + "input", output]) {
      if (attrs[key] === undefined) continue;
      if (turn.capture) attrs[key] = masked(attrs[key]);
      else if (key !== output || type === "generation") delete attrs[key];
    }
    super.onEnd(span);
  }
}

let processor: ChatSpanProcessor | undefined;

function tracing({ base, publicKey, secretKey }: Config) {
  if (!processor) {
    const instance = new ChatSpanProcessor({ baseUrl: base, publicKey, secretKey, timeout: 3, mediaUploadEnabled: false });
    // Use an isolated provider so framework spans never go to Langfuse.
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    setLangfuseTracerProvider(new NodeTracerProvider({ spanProcessors: [instance] }));
    processor = instance;
  }
  return processor;
}

export function startTrace(
  config: Config,
  session: unknown,
  input: { question: string; currentSearch?: CurrentSearch },
  model?: ChatModel,
) {
  const { base, project, capture } = config;
  const sessionId = z.uuidv4().safeParse(session).data ?? randomUUID();
  const exporter = tracing(config);
  const handler = new TurnCallbacks(capture);
  const scope = ROOT_CONTEXT.setValue(turnKey, handler);
  const root = context.with(scope, () => propagateAttributes({
    sessionId, traceName: "trip-search", metadata: model ? { model } : undefined,
  }, () => startObservation("trip-search", { input: capture ? input : undefined }, { asType: "agent" })));
  const url = project ? `${base}/project/${project}/traces/${root.traceId}` : undefined;
  let outcome = "cancelled";
  let turnError: string | undefined;
  let answer = "";
  let recommendations: Recommendations | undefined;

  function record(event: ChatEvent) {
    if (capture && event.type === "text_delta") answer += event.text;
    if (capture && event.type === "trips_shown") recommendations = event.recommendations;
    if (event.type === "tool_result") handler.results.push(event);
    if (event.type === "done") outcome = "completed";
    if (event.type === "interrupted") {
      outcome = event.reason;
      turnError = event.reason === "provider" ? handler.failure ?? providerFailure(event.status) : limits[event.reason];
    }
  }

  function run(task: () => Promise<void>) {
    return context.with(trace.setSpan(scope, root.otelSpan), () =>
      propagateAttributes({ sessionId, traceName: "trip-search" }, task));
  }

  async function send() {
    // Aborting a graph can release its stream while the model is still exiting retry backoff.
    if (handler.pendingModel && (outcome === "cancelled" || outcome === "elapsed")) {
      await Promise.race([handler.pendingModel.promise, delay(3000, undefined, { ref: false })]);
    }
    context.with(scope, () => root.update({
      output: capture ? { outcome, answer, recommendations, error: turnError } : outcome,
      level: turnError ? "ERROR" : undefined, statusMessage: turnError,
    }).end());
    return exporter.forceFlush();
  }

  return { callbacks: [handler], record, run, traceId: root.traceId, url, send };
}
