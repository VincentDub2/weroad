import type { ActivityReviews } from "@/app/catalog/activity-checks";

type ModelRequest = { messages: { role: string; content: string }[] };
type Delta = Record<string, unknown>;

export function simulatedGateway(reply: (request: ModelRequest, call: number) => Delta[]) {
  let calls = 0;
  const fetch: typeof globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body));
    const messages = request.messages.map(({ role, content }: {
      role: string;
      content: string | { text?: string }[];
    }) => ({ role, content: Array.isArray(content) ? content.map((part) => part.text).join("") : content }));
    const deltas = reply({ messages }, ++calls);
    const id = crypto.randomUUID();
    const body = deltas.map((delta, index) => `data: ${JSON.stringify({
      id,
      object: "chat.completion.chunk",
      created: 0,
      model: "fixture",
      choices: [{ index: 0, delta, finish_reason: index === deltas.length - 1
        ? (deltas.some((entry) => entry.tool_calls) ? "tool_calls" : "stop") : null }],
    })}\n\n`).join("");
    return new Response(`${body}data: [DONE]\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  };
  return { fetch, calls: () => calls };
}

export function faqCall(query: string, destination: string | null = null, index = 0) {
  return {
    index,
    id: crypto.randomUUID(),
    type: "function",
    function: { name: "searchFaqs", arguments: JSON.stringify({ query, destination }) },
  };
}

// Resolve dynamic references from actual tool responses, scoped to this traveler message.
function toolOutputs(messages: ModelRequest["messages"]) {
  return messages.slice(messages.findLastIndex(m => m.role === "user") + 1)
    .filter(m => m.role === "tool").map(m => JSON.parse(m.content));
}

// {{search index:trip ID}} stands for the reference the live model would copy.
export function fixtureText(text: string, messages: ModelRequest["messages"]) {
  if (!text.includes("{{")) return text;
  const sets = toolOutputs(messages).filter(o => o.results);
  return text.replace(/\{\{(\d+):(\d+)\}\}/g, (_, index, id) => {
    const trip = sets[index].results.find((r: { id: number }) => r.id === Number(id));
    if (!trip?.ref) throw new Error("Missing fixture trip " + id);
    return "[trip:" + trip.ref + "]";
  });
}

export function fixtureArgs(call: { args: object; reviews?: ActivityReviews }, messages: ModelRequest["messages"]) {
  if (!call.reviews) return call.args;
  const outputs = toolOutputs(messages);
  const addActivities = call.reviews.map(({ activity, retrievalComplete, reviews }) => {
    const candidates = outputs.filter(o => o.activity === activity).flatMap(o => o.candidates);
    const evidenceIds = reviews.flatMap(({ tripId, evidence }) => {
      if (!evidence) return [];
      const passages = candidates.filter(c => c.tripId === tripId).flatMap(c => c.excerpts);
      const passage = passages.find(p => p.source === evidence.source && p.text.includes(evidence.text));
      if (!passage) throw new Error(`Fixture could not find ${activity} evidence for trip ${tripId}`);
      return [passage.ref];
    });
    return { activity, evidenceIds, retrievalComplete,
      unsupportedTripIds: reviews.filter(r => !r.evidence).map(r => r.tripId) };
  });
  return { ...call.args, addActivities };
}
