import type { ActivityChecks } from "@/app/catalog/activity-checks";
import type { CurrentSearch } from "@/app/catalog/current-search";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessageChunk } from "@langchain/core/messages";
import { createAgent, createMiddleware, tool } from "langchain";
import { z } from "zod";
import { faqAnswer } from "./answer";
import type { ChatEvent } from "./chat-events";
import { faqSystemPrompt, tripSystemPrompt } from "./prompt";
import type { ChatHistory } from "./search-context";
import { tripTools } from "./trip-tools";
import { mentionedDestinations, searchFaqs, type Faq } from "./search";

export const defaultLimits = { modelCalls: 10, toolCalls: 20, elapsedMs: 60_000 };

type TurnOptions = {
  model: BaseChatModel;
  currentSearch?: CurrentSearch;
  activityChecks?: ActivityChecks;
  history?: ChatHistory;
  limits?: typeof defaultLimits;
  signal?: AbortSignal;
  now?: () => number;
};

type Limit = Exclude<Extract<ChatEvent, { type: "interrupted" }>["reason"], "provider">;

export async function streamFaqTurn(
  question: string,
  { model, currentSearch, activityChecks = [], history = [], limits = defaultLimits, signal, now = () => performance.now() }: TurnOptions,
  emit: (event: ChatEvent) => void,
) {
  const startedAt = now();
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();

  let interruption: Limit | undefined;
  let modelCalls = 0;
  let toolCalls = 0;
  const expire = () => {
    interruption ??= "elapsed";
    controller.abort(new Error("Chat turn elapsed"));
  };
  const timer = setTimeout(expire, limits.elapsedMs);
  timer.unref();

  function requireTime() {
    if (now() - startedAt >= limits.elapsedMs) expire();
    controller.signal.throwIfAborted();
  }

  function requireBudget() {
    requireTime();
    if (modelCalls >= limits.modelCalls) interruption ??= "model_calls";
    if (toolCalls >= limits.toolCalls) interruption ??= "tool_calls";
    if (interruption) throw new Error("Chat turn limit reached");
  }

  const destinations = mentionedDestinations(question);
  if (!destinations.length && currentSearch?.query) {
    destinations.push(...mentionedDestinations(currentSearch.query));
  }
  let faqRequested = false;
  let tripRequested = false;
  const catalog = currentSearch && tripTools(currentSearch, emit, requireTime, activityChecks);
  const articles = new Map<number, Faq>();
  const faqTool = tool(
    ({ query, destination }) => {
      const requestedDestination = destination?.trim().toLowerCase();
      const scope = destinations.find((name) => name.toLowerCase() === requestedDestination)
        ?? (destinations.length === 1 ? destinations[0] : null);
      const results = searchFaqs(query, scope);
      for (const article of results) articles.set(article.id, article);
      emit({ type: "tool_result", tool: "searchFaqs", count: results.length });
      return results.map(({ id, title, body, destination }) => ({ id, title, body, destination }));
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
        "After a search update returns matches, explain why the first three ranked trips fit, or cover all if fewer. Keep the tool’s order and use the facts it returned.",
        "Current search from the application (JSON data):",
        JSON.stringify({ ...currentSearch, resolvedDates: catalog.dates }),
        "Activity verification from this session (JSON data):",
        JSON.stringify(activityChecks),
      ].join("\n")
      : faqSystemPrompt,
    middleware: [
      createMiddleware({
        name: "TurnLimits",
        async wrapModelCall(request, handler) {
          requireBudget();
          modelCalls += 1;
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
          requireBudget();
          toolCalls += 1;
          if (request.toolCall.name === "searchFaqs") faqRequested = true;
          else tripRequested = true;
          return handler(request);
        },
      }),
    ],
  });

  const answer = faqAnswer(question, articles, emit, catalog ? () => ({ faqRequested, tripRequested }) : undefined);
  const messages = history.flatMap(({ question, answer }) => [
    { role: "user", content: question },
    ...(answer ? [{ role: "assistant", content: answer }] : []),
  ]);
  try {
    const stream = await agent.stream(
      { messages: [...messages, { role: "user", content: question }] },
      {
        streamMode: "messages",
        recursionLimit: 2 * limits.modelCalls + 10,
        signal: controller.signal,
      },
    );
    for await (const [chunk] of stream) {
      requireTime();
      if (AIMessageChunk.isInstance(chunk) && chunk.text && (articles.size || catalog)) {
        answer.write(chunk.text);
      }
    }
    requireTime();
    answer.finish();
  } catch (error) {
    if (signal?.aborted) return;
    if (interruption) {
      emit({ type: "interrupted", reason: interruption });
    } else {
      const status = error instanceof Error && "status" in error ? error.status : undefined;
      emit({
        type: "interrupted",
        reason: "provider",
        status: typeof status === "number" && status >= 400 && status <= 599 ? status : undefined,
      });
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
