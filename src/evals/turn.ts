import { setTimeout as delay } from "node:timers/promises";
import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { ChatOpenAI } from "@langchain/openai";
import type { Departure } from "@/app/catalog/browse";
import type { Alternative } from "@/app/catalog/alternatives";
import { defaultLimits, streamAgentTurn, type ChatThread } from "@/lib/agent/agent";
import type { ChatEvent } from "@/lib/agent/chat-events";
import { gatewayOptions } from "@/lib/agent/gateway";
import { fixtureArgs, fixtureText, simulatedGateway } from "@/lib/agent/gateway.fixture";
import { key, type Candidate, type Outcome } from "./grade";
import type { startTrace } from "@/lib/agent/langfuse";
import type { Step } from "./scenarios";

export type Session = Pick<Outcome, "filters" | "checks"> & { thread: ChatThread };
export type Usage = { input: number; output: number };

type Playback = Pick<Step, "question" | "script" | "interruption">;

function scriptedModel(step: Playback) {
  const gateway = simulatedGateway(({ messages }, call) => {
    const reply = step.script?.[call - 1];
    if (!reply) throw new Error("End of fixture stream");
    if (typeof reply === "string") return [{ role: "assistant", content: fixtureText(reply, messages) }];
    return [{ role: "assistant", tool_calls: [{
      index: 0, id: crypto.randomUUID(), type: "function",
      function: { name: reply.name, arguments: JSON.stringify(fixtureArgs(reply, messages)) },
    }] }];
  });
  return new ChatOpenAI({
    apiKey: "fixture", model: "fixture", streaming: true, streamUsage: false, maxRetries: 0,
    configuration: {
      baseURL: "https://fixture.invalid/v1",
      fetch: step.interruption === "elapsed" ? async (input, init) => {
        await delay(100, undefined, { signal: init?.signal ?? undefined });
        return gateway.fetch(input, init);
      } : gateway.fetch,
    },
  });
}

export type TrialOptions = { apiKey?: string; exportTrace?: () => void; trace?: ReturnType<typeof startTrace> };

type ToolCall = { name: string; input: unknown; output?: unknown; error?: boolean };

function decode(value: unknown) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
}

export async function play(step: Playback, session: Session, { apiKey, exportTrace, trace }: TrialOptions) {
  const events: ChatEvent[] = [];
  const explored: Departure[] = [];
  const details: Candidate[] = [];
  const searches = new Map<string, Candidate[][]>();
  const live = apiKey && step.question ? gatewayOptions(apiKey, { streamUsage: true }) : undefined;
  const limits = { ...live?.limits ?? defaultLimits };
  if (step.interruption === "model_calls") limits.modelCalls = 1;
  if (step.interruption === "tool_calls") limits.toolCalls = 1;
  let calls = 0;
  let responses = 0;
  let providerError = false;
  const tools = new Map<string, ToolCall>();
  const costs: number[] = [];
  const tokens = { input: 0, output: 0 };
  if (step.question) {
    const model = live?.model ?? scriptedModel(step);
    const seen = new Set<string>();
    const callbacks: ChatOpenAI["callbacks"] = [{
      handleChatModelStart(_model, batches) {
        calls++;
        // Only count passages actually delivered to the model, once per tool response.
        const messages = batches.flat();
        for (const message of messages.slice(messages.findLastIndex(m => m.type === "human") + 1)) {
          if (!ToolMessage.isInstance(message) || seen.has(message.tool_call_id)) continue;
          seen.add(message.tool_call_id);
          if (!message.text.startsWith("{")) continue;
          const data = JSON.parse(message.text);
          if (data.results) {
            for (const row of data.results) explored.push(row.featuredDeparture);
            for (const offer of data.alternatives as Alternative[]) explored.push(offer.departure);
          }
          if (data.itinerary) {
            explored.push(...data.departures);
            details.push({ tripId: data.id, excerpts: [
              ...[data.title, data.shortDescription, data.description].map(text => ({ source: "Overview", text })),
              ...data.itinerary.flatMap((day: { day: number; title: string; highlights: string[] }) =>
                [day.title, ...day.highlights].map(text => ({ source: "Day " + day.day, text }))),
            ] });
          }
          if (data.activity && data.candidates) {
            const activity = key(data.activity);
            const queries = searches.get(activity) ?? [];
            queries.push(data.candidates);
            searches.set(activity, queries);
          }
        }
      },
      handleToolStart(tool, input, runId, _parent, _tags, _metadata, name) {
        tools.set(runId, { name: name ?? tool.id.at(-1) ?? "tool", input: decode(input) });
      },
      handleToolEnd(output, runId) {
        const call = tools.get(runId);
        if (call) call.output = decode(ToolMessage.isInstance(output) ? output.text : output);
      },
      handleToolError(_error, runId) {
        const call = tools.get(runId);
        if (call) call.error = true;
      },
      handleLLMError() { providerError = true; },
      handleLLMEnd({ generations }) {
        const generation = generations[0]?.[0];
        if (!generation || !("message" in generation) || !AIMessage.isInstance(generation.message)) return;
        const billing = generation.message.response_metadata.usage;
        const cost = billing && typeof billing === "object" && "cost" in billing && billing.cost;
        if (typeof cost === "number") costs.push(cost);
        const usage = generation.message.usage_metadata;
        if (!usage?.total_tokens) return;
        responses++;
        tokens.input += usage.input_tokens;
        tokens.output += usage.output_tokens;
      },
    }];
    if (exportTrace) callbacks.push({ handleLLMEnd: exportTrace });
    if (step.interruption === "elapsed") limits.elapsedMs = 10;
    const question = step.question;
    if (trace) callbacks.push(...trace.callbacks);
    const run = () => streamAgentTurn(question, {
      model, callbacks, limits, summaryTokens: live?.summaryTokens, currentSearch: session.filters, activityChecks: session.checks, thread: session.thread,
    }, event => {
      trace?.record(event);
      events.push(event);
    });
    await (trace ? trace.run(run) : run());
  }
  for (const queries of searches.values()) if (details.length) queries.push(details);
  return { events, searches, explored, calls, limits, providerError, tools: [...tools.values()],
    costUSD: calls && costs.length === calls ? costs.reduce((a, b) => a + b, 0) : null,
    usage: calls && responses === calls ? tokens : null };
}
