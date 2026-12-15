# 19: Simplify agent execution with native LangChain limits and retries

**What to build:** Replace the custom execution policy in [agent.ts](../../../src/lib/agent/agent.ts) with native per-turn limits, one model request retry and a shared cancellation signal. Keep search updates and card selection under application validation.

**Blocked by:** [02 Stream FAQ answers](02-stream-faq.md) and [16 Conversational trip cards](16-conversational-trip-cards.md) (both implemented)

**Status:** ready-for-agent

Priority: High

## Acceptance criteria

- [x] Use `modelCallLimitMiddleware` and `toolCallLimitMiddleware` with `runLimit` and `exitBehavior: "error"`. Keep the configurable defaults of 10 logical model calls and 20 tool calls per turn. Remove `TurnLimits`, duplicate counters and `requireBudget()`.
- [x] Allow the last permitted generation to request tools within budget. Allow a final answer after the last permitted tool if model budget remains. Reject an oversized tool batch before executing any of it. Preserve successful earlier updates.
- [x] Give LangGraph enough recursion headroom to reach the configured limits. Verify a repeated tool loop reaches the model limit at 10 generations. The previous 30 graph steps stopped the combined native middleware after six in a local replay.
- [x] Set `ChatOpenAI.maxRetries` to 1 in [gateway.ts](../../../src/lib/agent/gateway.ts). Keep tool retries off. Document that one logical generation can make two HTTP attempts. Use the existing simulated gateway to check a transient 503, a 429 with a short retry delay, authentication failure, cancellation during backoff and an interrupted stream after visible text. Verify no duplicate text or tool effects.
- [x] Replace the manual timer and cancellation listeners with `AbortSignal.timeout()` and `AbortSignal.any()`. Keep a configurable 60-second deadline for the whole turn. Check cancellation before applying filters or displaying cards. Preserve complete JSON validation for both writes.
- [x] Preserve the existing interruption reasons for limits, timeout and provider failures in chat, evaluations and Langfuse. Keep manual cancellation distinct. Verify an accepted search change and cards survive a later interruption.
- [x] Update the limit tests, scripted evaluations and documentation for the native behavior. Check retrieval, search state and presentation independently. A missing agent call on a labeled recommendation must fail presentation even if the application can reconstruct the intended cards.

## Scope

Reuse the installed packages. Keep retries at the model client only. Exclude tool retries, summarization, checkpointers and changes to session persistence.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Presentation decision

Removed `showListedTrips` and the reply parser. A valid `showTrips` call is now the only way to publish cards. This keeps all tool calls within LangChain’s budget and leaves result-set, departure and availability checks in place. See [ADR 0001](../../../docs/adr/0001-stream-search-updates.md#require-explicit-card-selection).

Before the change, a scripted “Show me Bali” reply omitted `showTrips`. The server inferred departure `15-9` from the price and title and the grader awarded 1/1 for presentation. The [paired replay](../../../src/evals/evaluations.test.ts) now scores 0/1 for that omission and 1/1 for the same reply with a validated selection. Retrieval and search state pass in both cases.

### Verification on 13 December 2026

- All 107 tests passed, including retries, cancellation, partial streams, complete tool arguments, interruption reasons and the ten-generation loop. Lint, type checking and the production build passed.
- All 40 offline trials passed across 80 steps. Search and retrieval passed 80/80, search state passed 71/71 and presentation passed 10/10. The isolated state comparison kept retries disabled and scored 15/15 decisions for each strategy.
- All 10 desktop and emulated mobile Chromium checks passed. The hiking journey explicitly selects Peru, Ecuador and Italy. The route test for the omitted call leaves the same priced recommendations as text.
- The gateway and trace receiver were simulated. No live model or external Langfuse requests were needed.
