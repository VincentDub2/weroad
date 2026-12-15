import { after } from "next/server";
import { activityChecksSchema, keepActivityChecks } from "@/app/catalog/activity-checks";
import { validateActivityEvidence } from "@/lib/agent/activity-evidence";
import { streamAgentTurn } from "@/lib/agent/agent";
import { maxQuestionLength, missingKeyMessage, type ChatEvent } from "@/lib/agent/chat-events";
import { chatModelSchema } from "@/lib/agent/chat-model";
import { gatewayKey, gatewayOptions } from "@/lib/agent/gateway";
import { langfuseConfig, startTrace } from "@/lib/agent/langfuse";
import { currentSearchSchema } from "@/lib/agent/search-context";
import { checkpoints } from "@/lib/agent/checkpoints";
import { openThread, owner, sameOrigin, storageUnavailable } from "./thread";

export async function GET(request: Request) {
  const { headers } = owner(request);
  if (!gatewayKey()) return Response.json({ enabled: false }, { headers });
  try {
    await checkpoints();
    return Response.json({ enabled: true }, { headers });
  } catch {
    return Response.json({ enabled: false, message: storageUnavailable }, { headers });
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null);
  const context = await openThread(request, body?.sessionId, 0);
  if (context instanceof Response) return context;
  try {
    await context.thread.saver.deleteThread(context.thread.id);
    return new Response(null, { status: 204 });
  } catch {
    return Response.json({ message: storageUnavailable }, { status: 503 });
  } finally {
    await context.release().catch(() => console.warn("Chat deletion lease release failed."));
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const key = gatewayKey();
  if (!key) return Response.json({ message: missingKeyMessage }, { status: 503 });

  const body: {
    sessionId?: unknown;
    question?: unknown;
    currentSearch?: unknown;
    continuation?: unknown;
    model?: unknown;
    activityChecks?: unknown;
  } | null = await request.json().catch(() => null);
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (!question || question.length > maxQuestionLength) {
    return Response.json(
      { message: `Enter a question of 1–${maxQuestionLength} characters.` },
      { status: 400 },
    );
  }

  const model = chatModelSchema.safeParse(body?.model);
  if (!model.success) return Response.json({ message: "Invalid chat model." }, { status: 400 });

  const currentSearch = currentSearchSchema.safeParse(body?.currentSearch);
  const activityChecks = activityChecksSchema.default([]).safeParse(body?.activityChecks);
  if (!currentSearch.success || !activityChecks.success || !validateActivityEvidence(activityChecks.data)) {
    return Response.json({ message: "Invalid chat context." }, { status: 400 });
  }

  const checks = keepActivityChecks(currentSearch.data.requiredActivities, activityChecks.data);
  const client = new AbortController();
  const signal = AbortSignal.any([request.signal, client.signal]);
  const encoder = new TextEncoder();
  const config = langfuseConfig();
  const gateway = gatewayOptions(key, { streamUsage: Boolean(config), model: model.data });
  const context = await openThread(request, body?.sessionId ?? crypto.randomUUID(), gateway.limits.elapsedMs, body?.continuation === true);
  if (context instanceof Response) return context;
  const { thread, sessionId, headers, release } = context;
  const trace = config && startTrace(config, sessionId, { question, currentSearch: currentSearch.data }, model.data);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let terminal: ChatEvent | undefined;
      function emit(event: ChatEvent) {
        if (event.type === "done" || event.type === "interrupted") {
          terminal = event;
          return;
        }
        send(event);
      }
      function send(event: ChatEvent) {
        trace?.record(event);
        if (!signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      }
      if (trace?.url) emit({ type: "trace", url: trace.url });
      const run = () => streamAgentTurn(question, {
        ...gateway, callbacks: trace?.callbacks, currentSearch: currentSearch.data,
        thread, activityChecks: checks, signal,
      }, emit);
      const finished = (trace ? trace.run(run) : run())
        .catch(() => emit({ type: "interrupted", reason: "provider" }))
        .then(async () => {
          await release().catch(() => console.warn("Chat turn lease release failed."));
          if (terminal) send(terminal);
          if (!client.signal.aborted) controller.close();
        });
      const delivery = finished.then(trace?.send).catch(() => console.warn("Chat finalization failed."));
      try {
        after(delivery);
      } catch {
        // Direct CLI calls have no Next.js request scope. Delivery already started.
      }
    },
    cancel() {
      client.abort();
    },
  });
  headers.set("Content-Type", "application/x-ndjson; charset=utf-8");
  return new Response(stream, { headers });
}
