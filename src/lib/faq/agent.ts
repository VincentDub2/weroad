import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessageChunk } from "@langchain/core/messages";
import { createAgent, createMiddleware, tool } from "langchain";
import { z } from "zod";
import type { ChatEvent } from "./chat-events";
import { faqSystemPrompt } from "./prompt";
import { mentionedDestinations, searchFaqs } from "./search";

export const defaultLimits = { modelCalls: 10, toolCalls: 20, elapsedMs: 60_000 };

type TurnOptions = {
  model: BaseChatModel;
  limits?: typeof defaultLimits;
  signal?: AbortSignal;
  now?: () => number;
};

type Limit = Exclude<Extract<ChatEvent, { type: "interrupted" }>["reason"], "provider">;

export async function streamFaqTurn(
  question: string,
  { model, limits = defaultLimits, signal, now = () => performance.now() }: TurnOptions,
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
  const articles = new Map<number, ReturnType<typeof searchFaqs>[number]>();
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
    tools: [faqTool],
    systemPrompt: faqSystemPrompt,
    middleware: [
      createMiddleware({
        name: "TurnLimits",
        wrapModelCall(request, handler) {
          requireBudget();
          modelCalls += 1;
          return handler(request);
        },
        wrapToolCall(request, handler) {
          requireBudget();
          toolCalls += 1;
          return handler(request);
        },
      }),
    ],
  });

  let answer = "";
  try {
    const stream = await agent.stream(
      { messages: [{ role: "user", content: question }] },
      {
        streamMode: "messages",
        recursionLimit: 2 * limits.modelCalls + 10,
        signal: controller.signal,
      },
    );
    for await (const [chunk] of stream) {
      requireTime();
      if (AIMessageChunk.isInstance(chunk) && chunk.text && articles.size > 0) {
        answer += chunk.text;
        emit({ type: "text_delta", text: chunk.text });
      }
    }
    requireTime();
    if (!answer.trim()) {
      emit({ type: "text_delta", text: "I couldn’t find an answer to that in the WeRoad FAQs." });
    }
    const citedIds = new Set([...answer.matchAll(/\[FAQ (\d+)\]/gi)].map((match) => Number(match[1])));
    const sources = [...articles.values()].filter(({ id }) => citedIds.has(id));
    if (answer.trim() && sources.length === 0) {
      const match = [...articles.values()].find(({ title }) =>
        title.toLowerCase().replace(/\W/g, "") === question.toLowerCase().replace(/\W/g, ""),
      );
      if (match) sources.push(match);
    }
    for (const { title, url } of sources) emit({ type: "source", title, url });
    emit({ type: "done" });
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
