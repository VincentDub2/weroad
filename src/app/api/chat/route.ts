import { activityChecksSchema, keepActivityChecks } from "@/app/catalog/activity-checks";
import { validateActivityEvidence } from "@/lib/faq/activity-evidence";
import { streamFaqTurn } from "@/lib/faq/agent";
import { maxQuestionLength, missingKeyMessage, type ChatEvent } from "@/lib/faq/chat-events";
import { gatewayKey, gatewayOptions } from "@/lib/faq/gateway";
import { chatHistorySchema, currentSearchSchema } from "@/lib/faq/search-context";

export function GET() {
  return Response.json({ enabled: Boolean(gatewayKey()) }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const key = gatewayKey();
  if (!key) return Response.json({ message: missingKeyMessage }, { status: 503 });

  const body: { question?: unknown; currentSearch?: unknown; history?: unknown; activityChecks?: unknown } | null = await request.json().catch(() => null);
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (!question || question.length > maxQuestionLength) {
    return Response.json(
      { message: `Enter a question of 1–${maxQuestionLength} characters.` },
      { status: 400 },
    );
  }

  const currentSearch = currentSearchSchema.optional().safeParse(body?.currentSearch);
  const history = chatHistorySchema.optional().safeParse(body?.history);
  const activityChecks = activityChecksSchema.default([]).safeParse(body?.activityChecks);
  if (!currentSearch.success || !history.success || !activityChecks.success || !validateActivityEvidence(activityChecks.data)) {
    return Response.json({ message: "Invalid chat context." }, { status: 400 });
  }

  const checks = keepActivityChecks(currentSearch.data?.requiredActivities, activityChecks.data);
  const client = new AbortController();
  const signal = AbortSignal.any([request.signal, client.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      function emit(event: ChatEvent) {
        if (!signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      }
      void streamFaqTurn(question, { ...gatewayOptions(key), currentSearch: currentSearch.data, history: history.data, activityChecks: checks, signal }, emit)
        .catch(() => emit({ type: "interrupted", reason: "provider" }))
        .finally(() => {
          if (!client.signal.aborted) controller.close();
        });
    },
    cancel() {
      client.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
