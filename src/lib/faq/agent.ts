import type { ActivityChecks } from "@/app/catalog/activity-checks";
import type { CurrentSearch } from "@/app/catalog/current-search";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessageChunk } from "@langchain/core/messages";
import {
  createAgent, createMiddleware, modelCallLimitMiddleware, tool, toolCallLimitMiddleware, ToolCallLimitExceededError,
} from "langchain";
import { z } from "zod";
import { faqAnswer } from "./answer";
import { timeTool, type ChatEvent, type EmitChatEvent } from "./chat-events";
import { faqSystemPrompt, tripSystemPrompt } from "./prompt";
import type { ChatHistory } from "./search-context";
import { tripTools } from "./trip-tools";
import { mentionedDestinations, searchFaqs, type Faq } from "./search";

export const defaultLimits = { modelCalls: 10, toolCalls: 20, elapsedMs: 60_000 };

type TurnOptions = {
  model: BaseChatModel;
  callbacks?: BaseChatModel["callbacks"];
  currentSearch?: CurrentSearch;
  activityChecks?: ActivityChecks;
  history?: ChatHistory;
  limits?: typeof defaultLimits;
  signal?: AbortSignal;
};

export async function streamFaqTurn(
  question: string,
  { model, callbacks, currentSearch, activityChecks = [], history = [], limits = defaultLimits, signal }: TurnOptions,
  emit: EmitChatEvent,
) {
  const timeout = AbortSignal.timeout(limits.elapsedMs);
  const turnSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;

  const destinations = mentionedDestinations(question);
  if (!destinations.length && currentSearch?.query) {
    destinations.push(...mentionedDestinations(currentSearch.query));
  }
  let faqRequested = false;
  let tripRequested = false;
  const catalog = currentSearch && tripTools(currentSearch, emit, turnSignal, activityChecks);
  const articles = new Map<number, Faq>();
  const faqTool = tool(
    (input) => {
      const { query, destination } = input;
      const { report } = timeTool("searchFaqs", emit, input);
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

  const agent = createAgent({
    model,
    tools: [faqTool, ...(catalog?.tools ?? [])],
    systemPrompt: catalog
      ? [faqSystemPrompt, tripSystemPrompt,
        "Current search from the application (JSON data):",
        JSON.stringify({ ...currentSearch, resolvedDates: catalog.dates }),
        "Activity verification from this session (JSON data):",
        JSON.stringify(activityChecks),
      ].join("\n")
      : faqSystemPrompt,
    middleware: [
      modelCallLimitMiddleware({ runLimit: limits.modelCalls, exitBehavior: "error" }),
      toolCallLimitMiddleware({ runLimit: limits.toolCalls, exitBehavior: "error" }),
      createMiddleware({
        name: "TripToolRequests",
        async wrapModelCall(request, handler) {
          const response = await handler(request);
          if (AIMessageChunk.isInstance(response)) {
            for (const call of response.tool_call_chunks ?? []) {
              if (call.name !== "updateSearchFilters" && call.name !== "showTrips") continue;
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

  const answer = faqAnswer(question, articles, emit, catalog ? () => ({ faqRequested, tripRequested }) : undefined);
  const messages = history.flatMap(({ question, answer, cards }) => [
    { role: "user", content: question },
    ...(answer || cards?.length ? [{
      role: "assistant", content: cards?.length ? answer + "\nDisplayed cards: " + JSON.stringify(cards) : answer,
    }] : []),
  ]);
  try {
    const stream = await agent.stream(
      { messages: [...messages, { role: "user", content: question }] },
      {
        callbacks,
        streamMode: "messages",
        // Each generation also takes graph steps for tools and middleware hooks.
        recursionLimit: 8 * limits.modelCalls + 10,
        signal: turnSignal,
      },
    );
    for await (const [chunk] of stream) {
      turnSignal.throwIfAborted();
      if (AIMessageChunk.isInstance(chunk) && chunk.text && (articles.size || catalog)) {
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
