import type { ActivityChecks } from "@/app/catalog/activity-checks";
import type { CurrentSearch } from "@/app/catalog/current-search";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, AIMessageChunk, RemoveMessage, ToolMessage, type BaseMessage } from "@langchain/core/messages";
import type { BaseCheckpointSaver } from "@langchain/langgraph-checkpoint";
import {
  createAgent, createMiddleware, dynamicSystemPromptMiddleware, modelCallLimitMiddleware,
  tool, toolCallLimitMiddleware, ToolCallLimitExceededError,
} from "langchain";
import { z } from "zod";
import { streamAnswer } from "./answer";
import { timeTool, type EmitChatEvent } from "./chat-events";
import { systemPrompt } from "./prompt";
import { chatSummarization, defaultSummaryTokens } from "./summarization";
import { tripTools } from "./trip-tools";
import { mentionedDestinations, searchFaqs, type Faq } from "../faq/search";

export const defaultLimits = { modelCalls: 10, toolCalls: 20, elapsedMs: 60_000 };

export type ChatThread = { id: string; saver: BaseCheckpointSaver };

type TurnOptions = {
  model: BaseChatModel;
  callbacks?: BaseChatModel["callbacks"];
  currentSearch: CurrentSearch;
  activityChecks?: ActivityChecks;
  thread?: ChatThread;
  summaryTokens?: number;
  limits?: typeof defaultLimits;
  signal?: AbortSignal;
};

export async function streamAgentTurn(
  question: string,
  {
    model, callbacks, currentSearch, activityChecks = [], thread,
    summaryTokens = defaultSummaryTokens, limits = defaultLimits, signal,
  }: TurnOptions,
  emit: EmitChatEvent,
) {
  const timeout = AbortSignal.timeout(limits.elapsedMs);
  const turnSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;

  const destinations = mentionedDestinations(question);
  if (!destinations.length && currentSearch.query) {
    destinations.push(...mentionedDestinations(currentSearch.query));
  }
  let faqRequested = false;
  let tripRequested = false;
  const catalog = tripTools(currentSearch, emit, turnSignal, activityChecks);
  const articles = new Map<number, Faq>();
  const faqTool = tool(
    (input) => {
      const { query, destination } = input;
      const { report } = timeTool("searchFaqs", emit);
      const requestedDestination = destination?.trim().toLowerCase();
      const scope = destinations.find((name) => name.toLowerCase() === requestedDestination)
        ?? (destinations.length === 1 ? destinations[0] : null);
      const results = searchFaqs(query, scope);
      for (const article of results) articles.set(article.id, article);
      return report(results.length, results.map(({ id, title, body, destination }) => ({ id, title, body, destination })));
    },
    {
      name: "searchFaqs",
      description: "Search the WeRoad FAQ sample. Use the specific policy or topic as the search query. Supply the country named in the traveler question, or null for a general question.",
      schema: z.object({ query: z.string().trim().min(1).max(1000), destination: z.string().nullable() }),
    },
  );

  const scope = () => ({ faqRequested, tripRequested });
  const answer = streamAnswer(question, articles, emit, scope, catalog.resolveTrip);
  const agent = createAgent({
    checkpointer: thread?.saver,
    // Cancel models and tools, but let the graph drain its last checkpoint before releasing the thread.
    signal: turnSignal,
    model,
    tools: [faqTool, ...catalog.tools],
    systemPrompt,
    middleware: [
      modelCallLimitMiddleware({ runLimit: limits.modelCalls, exitBehavior: "error" }),
      toolCallLimitMiddleware({ runLimit: limits.toolCalls, exitBehavior: "error" }),
      chatSummarization(model, summaryTokens, turnSignal),
      dynamicSystemPromptMiddleware(() =>
        "\nCurrent search from the application (JSON data):\n" + JSON.stringify(catalog.context())),
      createMiddleware({
        name: "TripToolRequests",
        beforeAgent({ messages }) {
          // A stopped or rejected batch can end on a tool request with no corresponding results.
          const previous = messages.at(-2);
          if (previous?.id && AIMessage.isInstance(previous) && previous.tool_calls?.length) {
            return { messages: [new RemoveMessage({ id: previous.id })] };
          }
        },
        afterAgent({ messages }) {
          const last = messages.at(-1);
          if (!thread || !AIMessage.isInstance(last) || last.tool_calls?.length) return;
          // Replace the same message by ID so future turns see the public answer, including FAQ fallbacks.
          let text = "";
          const display = streamAnswer(question, articles, event => {
            if (event.type === "text_delta") text += event.text;
          }, scope, catalog.resolveTrip);
          display.write(last.text);
          display.finish();
          const updates: (AIMessage | ToolMessage)[] = [];
          if (text !== last.text) updates.push(new AIMessage({ id: last.id, content: text }));
          // Store display order with the search. Assistant prose is an example the model may copy.
          const selection = answer.selection() ?? display.selection();
          if (selection) {
            const source = messages.findLast((m: BaseMessage) => ToolMessage.isInstance(m) &&
              (m.name === "searchTrips" || m.name === "updateSearchFilters") && m.text.includes(selection.ref));
            if (ToolMessage.isInstance(source) && source.id) {
              const displayedCards = selection.cards.map(card => ({ tripId: card.id, departureId: card.featuredDeparture.id }));
              const content = JSON.stringify({ ...JSON.parse(source.text), displayedCards });
              updates.push(new ToolMessage({ ...source, content }));
            }
          }
          if (updates.length) return { messages: updates };
        },
        async wrapModelCall(request, handler) {
          const response = await handler(request);
          if (AIMessageChunk.isInstance(response)) {
            for (const call of response.tool_call_chunks ?? []) {
              if (call.name !== "updateSearchFilters") continue;
              // LangChain may repair partial tool JSON for display. Writes require complete JSON.
              JSON.parse(call.args ?? "");
            }
          }
          return response;
        },
        wrapToolCall(request, handler) {
          if (request.toolCall.name === "searchFaqs") faqRequested = true;
          else tripRequested = true;
          return handler(request);
        },
      }),
    ],
  });

  try {
    const stream = await agent.stream(
      { messages: [{ role: "user", content: question }] },
      {
        callbacks,
        configurable: thread && { thread_id: thread.id },
        durability: "exit",
        streamMode: "messages",
        // Each generation also takes graph steps for tools and middleware hooks.
        recursionLimit: 8 * limits.modelCalls + 10,
      },
    );
    for await (const [chunk] of stream) {
      if (turnSignal.aborted) continue;
      if (AIMessageChunk.isInstance(chunk) && chunk.text) {
        answer.write(chunk.text);
      }
    }
    turnSignal.throwIfAborted();
    answer.finish();
  } catch (error) {
    if (signal?.aborted) return;
    if (timeout.aborted) {
      emit({ type: "interrupted", reason: "elapsed" });
    } else if (error instanceof ToolCallLimitExceededError) {
      emit({ type: "interrupted", reason: "tool_calls" });
    } else if (error instanceof Error && error.name === "ModelCallLimitMiddlewareError") {
      // LangChain 1.6.11 does not export the model limit error class.
      emit({ type: "interrupted", reason: "model_calls" });
    } else {
      const status = error instanceof Error && "status" in error ? error.status : undefined;
      emit({
        type: "interrupted",
        reason: "provider",
        status: typeof status === "number" && status >= 400 && status <= 599 ? status : undefined,
      });
    }
  }
}
