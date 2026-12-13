# 22 — Summarize long conversations in the native thread

**What to build:** Keep earlier traveler preferences useful as conversations grow. Let LangChain compress the message history and LangGraph persist the result through either saver. Leave the visible conversation and its original trip cards intact.

**Blocked by:** [21 Checkpointed conversations and New chat](21-checkpointed-conversations.md)

**Status:** ready-for-agent

Priority: High

## Implementation plan

1. Establish a baseline with the checkpointed agent from ticket 21. Compare a short trip search, more than eight turns, and a conversation with large tool results. Record input tokens, latency, cost and the response to a question about an earlier option. Use the same scripted scenarios for both savers.
2. Register [`summarizationMiddleware`](https://docs.langchain.com/oss/javascript/langchain/middleware/built-in#summarization) in the existing `createAgent` pipeline alongside the native execution limits. Reuse the configured AI Gateway model without binding trip tools to the summary call. Start with an absolute token trigger and a smaller recent-message budget. Tune from the baseline, allowing room for the fresh search prompt, tool schemas and output. Force a low threshold in tests. A message count includes tool exchanges and is different from a count of traveler turns.
3. Use the native message update and the existing thread ID for persistence. The next request supplies just its new question and current search context. Do not extract, transmit or store a summary separately. No browser summary field, history cursor, `memory_updated` event, custom reducer, summary table or second summarization service.
4. Preserve traveler preferences, rejected alternatives and important earlier choices. Keep current filters and verified activities authoritative. Keep ordered trip and departure references in recent tool results, retain visible cards independently, and resolve older references against the catalog when possible. Clarify ambiguous references. Never infer current availability from a summary or reuse a previous turn's result set.
5. Verify streaming and observability with the official Langfuse handler introduced in ticket 20. The installed LangChain 1.6.11 marks the internal call with `lc_source: "summarization"` and `nostream`. Distinguish that generation from the reply using the existing callback. Keep it in the same trace and session. Preserve redaction, opt-in content capture, usage, cost and end-of-stream flushing. Do not add a second model span.

## Acceptance criteria

- [x] Short conversations incur no summary call. Crossing the threshold produces a native summary and retained recent messages. Inspect the latest checkpoint and the next model input. The older exchanges are not appended again. Verify repeated compression, including a threshold reached between tools, with valid tool call and result pairs.
- [x] Run the same tests with `MemorySaver` in one process and `PostgresSaver` across fresh processes using the same database. Verify same-tab refresh. The browser never supplies model history or summary text.
- [ ] Verify a separate Vercel invocation against Neon. Inspect a real opt-in trace using synthetic data on an isolated preview.
- [x] Summary tokens, intermediate text and failures never appear as traveler replies or cards. Test cancellation, timeout, provider failure and recovery. Confirm internal calls respect the deadline and measure how they interact with native call limits and billing. Do not assume a direct summary invocation counts against the main model loop limit.
- [x] Check the installed version's failure path before rollout. It can turn a failed summary call into an error string. Prove a failed call cannot replace useful memory with error text, expose provider details or replay tools. Prefer a supported upstream fix or version if needed. Keep this a release blocker rather than adding a second memory implementation.
- [x] Validate search and retrieval, search state and presentation independently. Include manual changes that contradict the summary, questions about past departures, rejected destinations and historical cards. Compare outcomes, latency, tokens and cost with the ticket 21 baseline.
- [x] After summarization, **New chat** and **Reset** both delete the old thread, including its summaries and earlier checkpoints. Only New chat preserves the current search. A fresh request carries no earlier preferences, tool messages or cards. Confirm isolation across users and sessions.
- [x] Document threshold choices, added model calls, verification steps and limitations in the README. Document any configurable settings with safe placeholders in `.env.example`. Explain that compression reduces active model context while historical PostgreSQL checkpoints can remain until cleanup.

[Back to the plan](../spec.md#conversation-memory-follow-up)

## Comments

Use the [JavaScript middleware reference](https://reference.langchain.com/javascript/langchain/index/summarizationMiddleware) and [LangGraph persistence guide](https://docs.langchain.com/oss/javascript/langgraph/persistence). Keep the existing UI history independent of the model's shorter context. When a native saver is present, ordinary message streaming is sufficient for the UI.

### Local verification on 13 December 2026

- [Measured the baseline and compressed turns](../../../docs/local-evaluations.md#conversation-memory) with the configured gateway. The 6,000-token history trigger kept short and ten-turn text conversations untouched. Nine full itinerary lookups triggered one summary. The next main generation used about half the original context.
- Verified native summaries in both savers and checked real Langfuse generations. Both backends remembered the €879 January card, the rejection of Japan and the cooking-class preference after a manual switch to February. A fresh Next.js process restored the PostgreSQL summary. No frontend history or summary was supplied.
- Passed 130 default tests, 16 PostgreSQL checks, 80 offline evaluation steps, the state experiment, lint, type checking and the production build. Verified original cards after compression and refresh, New chat and Reset at desktop and mobile widths. The isolated test schema contained zero checkpoints, writes, blobs and active turns after cleanup.
- Forced a summary with only one allowed main generation and forced compression between a tool call and the next generation. The summary is billed separately. A guard around the native hook in LangChain 1.6.11 rejects empty or failed summaries before LangGraph applies the update. Cancellation, timeout and provider failures preserved earlier memory and allowed recovery.
- Preview verification awaits publication of this branch.
