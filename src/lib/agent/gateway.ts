import { ChatOpenAI } from "@langchain/openai";
import { defaultSummaryTokens } from "./summarization";
import type { ChatModel } from "./chat-model";
import { defaultLimits } from "./agent";

function positiveInteger(value: string | undefined, fallback: number) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= 2_147_483_647 ? number : fallback;
}

export function gatewayKey() {
  return process.env.AI_GATEWAY_API_KEY?.trim();
}

export function gatewayOptions(
  apiKey: string,
  { streamUsage = false, model }: { streamUsage?: boolean; model?: ChatModel } = {},
) {
  return {
    model: new ChatOpenAI({
      apiKey,
      model: model ?? (process.env.AI_GATEWAY_MODEL?.trim() || "alibaba/qwen4-35b-a3b"),
      configuration: {
        baseURL: process.env.AI_GATEWAY_BASE_URL?.trim() || "https://ai-gateway.vercel.sh/v1",
      },
      streaming: true,
      streamUsage,
      maxRetries: 1,
    }),
    summaryTokens: positiveInteger(process.env.CHAT_SUMMARY_TOKENS, defaultSummaryTokens),
    limits: {
      modelCalls: positiveInteger(process.env.CHAT_MAX_MODEL_CALLS, defaultLimits.modelCalls),
      toolCalls: positiveInteger(process.env.CHAT_MAX_TOOL_CALLS, defaultLimits.toolCalls),
      elapsedMs: positiveInteger(process.env.CHAT_MAX_ELAPSED_MS, defaultLimits.elapsedMs),
    },
  };
}
