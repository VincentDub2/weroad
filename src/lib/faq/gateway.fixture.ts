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
export function fixtureArgs(call: { args: object; resultIndex?: number }, messages: ModelRequest["messages"]) {
  if (call.resultIndex === undefined) return call.args;
  const sets = messages.slice(messages.findLastIndex(m => m.role === "user") + 1)
    .filter(m => m.role === "tool").map(m => JSON.parse(m.content)).filter(value => value.resultSetId);
  return { ...call.args, resultSetId: sets[call.resultIndex].resultSetId };
}
