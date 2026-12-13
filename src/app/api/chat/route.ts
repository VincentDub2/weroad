import { after } from "next/server";
import { activityChecksSchema, keepActivityChecks } from "@/app/catalog/activity-checks";
import { validateActivityEvidence } from "@/lib/faq/activity-evidence";
import { streamFaqTurn } from "@/lib/faq/agent";
import { maxQuestionLength, missingKeyMessage, type ChatEvent } from "@/lib/faq/chat-events";
import { gatewayKey, gatewayOptions } from "@/lib/faq/gateway";
import { langfuseConfig, startTrace } from "@/lib/faq/langfuse";
import { chatHistorySchema, currentSearchSchema } from "@/lib/faq/search-context";

export function GET() {
  return Response.json({ enabled: Boolean(gatewayKey()) }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const key = gatewayKey();
  if (!key) return Response.json({ message: missingKeyMessage }, { status: 503 });

  const body: { sessionId?: unknown; question?: unknown; currentSearch?: unknown; history?: unknown; activityChecks?: unknown } | null = await request.json().catch(() => null);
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
  const config = langfuseConfig();
  const gateway = gatewayOptions(key, { streamUsage: Boolean(config) });
  const trace = config && startTrace(config, body?.sessionId, { question, currentSearch: currentSearch.data });
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      function emit(event: ChatEvent) {
        trace?.record(event);
        if (!signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      }
      if (trace?.url) emit({ type: "trace", url: trace.url });
      const run = () => streamFaqTurn(question, {
        ...gateway, callbacks: trace?.callbacks, currentSearch: currentSearch.data,
        history: history.data, activityChecks: checks, signal,
      }, emit);
      const finished = (trace ? trace.run(run) : run())
        .catch(() => emit({ type: "interrupted", reason: "provider" }));
      if (trace) {
        const delivery = finished.then(trace.send).catch(() => console.warn("Langfuse trace export failed."));
        try {
          after(delivery);
        } catch {
          // Direct CLI calls have no Next.js request scope. Delivery already started.
        }
      }
      void finished.then(() => {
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
