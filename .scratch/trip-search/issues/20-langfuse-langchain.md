# 20: Inspect complete model inputs with the official Langfuse integration

**What to build:** Let a developer open any generation in a chat trace and see the context the model received for that call. Replace the hand-built OpenTelemetry exporter with the [official Langfuse integration for LangChain](https://langfuse.com/integrations/frameworks/langchain).

**Blocked by:** [17 Trace details](17-langfuse-trace-details.md) and [19 Native execution middleware](19-native-execution-middleware.md) (implemented on the base branch)

**Status:** ready-for-agent

Priority: High

Target: Next, before summarization

## Acceptance criteria

- [x] Use a single server-side `LangfuseSpanProcessor` per runtime and a request-scoped `CallbackHandler` on the agent stream. Retire manual model and tool spans and the custom OTLP transport. Verify one `trip-search` root per turn, one generation per logical model call and one tool observation per actual execution, including repeated calls to the same tool.
- [x] With `LANGFUSE_CAPTURE_CONTENT=true`, inspect each generation’s input in Langfuse. Include the complete system prompt, current search, resolved dates, activity evidence, history actually sent (including earlier card references), latest question and all preceding tool exchanges in order. Preserve tool call IDs, arguments and corresponding results.
- [x] Include every tool offered on that call, even unused tools. Compare names, descriptions and full JSON parameter schemas with the outbound request. For trip search, cover `searchFaqs`, `searchTrips`, `getTripDetails`, `updateSearchFilters` and `showTrips`. Verify tool choice when supplied. Check a large input for silent truncation.
- [x] Preserve the session through follow-ups and refresh. Reset starts a new session. Keep **Open trace** working for both project-key and project-ID configurations, including a project ID equal to `LANGFUSE_PUBLIC_KEY`. Never expose secret keys.
- [x] Keep turn-level search context, answer, displayed departures, outcome and interruption reason. Preserve rejected-tool explanations, provider errors, timings, model identity, usage and available cost. Enrich existing observations with application details. Keep browser events and the developer panel independent of export.
- [x] Keep tracing optional and detailed capture opt-in. Test masking across SDK-generated inputs, outputs, metadata and errors. Missing credentials or failed export must leave streaming and search updates working exactly once.
- [ ] On Vercel, wait for LangChain callbacks to finish and observations to end before flushing the processor. Use a platform-managed lifecycle such as Next.js `after` with bounded delivery time. Cover completion, cancellation and errors. Avoid blocking the chat stream or shutting down the shared processor after each request.

## Verification required before closing

1. Compare captured gateway requests against exported generations in a deterministic multi-turn test. Check both message and tool payloads, correct parentage, and isolation between concurrent sessions.
2. Run a real multi-turn conversation on a Vercel deployment with the configured model and Langfuse project. Use non-sensitive test data. Search for Bali, request a February refinement and cards, then ask about an earlier option. Include a follow-up after refresh and a new turn after Reset.
3. Open the private traces from the developer panel and read them back from Langfuse. Inspect raw generation inputs and the [Messages view](https://langfuse.com/docs/observability/features/messages). Match tool calls to results, confirm session grouping, count observations and verify the last generation and root arrived after streaming ended, without relying on another request to flush them.
4. Record the deployment revision, private trace references, observed counts and any gaps in the verification notes. Keep credentials and conversation payloads out of the repo. Simulated tests alone cannot close this ticket.

## Scope

Keep the current history window, search state, execution limits and card behavior. Defer summarization, checkpointers and storage changes until these traces provide a verified baseline.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

The original [exporter](../../../src/lib/agent/langfuse.ts) sliced the input at the latest user message and ignored invocation parameters. In a three-generation replay, the gateway received 4, 6 and 8 messages while the exporter recorded 1, 3 and 5. All five tool schemas were present in LangChain callbacks and absent from the export.

Review the [serverless callback guidance](https://langfuse.com/integrations/frameworks/langchain#serverless-environments-js-ts) and [Next.js response lifecycle](https://nextjs.org/docs/app/api-reference/functions/after) during implementation. Check the actual SDK version against the installed LangChain and OpenTelemetry packages.

### Verification on 13 December 2026

The local production build on the ticket 20 branch, based on `456369e`, used the configured AI Gateway model and Langfuse Cloud. The browser test collected the developer panel links and the Langfuse CLI retrieved the stored observations. The February trace also rendered the two tool calls and the reply in the Langfuse Messages view.

| Turn | Private trace ID | Generations | Tools |
| --- | --- | ---: | ---: |
| Bali | `ba2bd85d110209fe5482e7ff9971b3b9` | 4 | 3 |
| February refinement | `2604e27ea643714027ca9d4f06e4930e` | 3 | 2 |
| Earlier option after refresh | `6dd145418b099513fb4f9c3b3576448a` | 2 | 1 |
| FAQ after Reset | `c154d6ab8299fe5434895aeed65472c0` | 2 | 1 |

All four traces had one root each. All 11 generations included the system context, history sent to the model, five tool definitions, usage and cost. All seven executed tools matched the call IDs in the conversation. The first three turns shared a session. Reset created another session, and the final generation and root arrived without another chat request.

The offline gateway comparison covers eight earlier turns, an input over 32,000 characters, repeat executions and full schemas. LangChain adds streaming indices and empty tool metadata and omits the assistant display name. The comparison normalizes only these differences. Separate checks cover tool choice, concurrent sessions, cancellation during retry backoff, disabled capture, failed delivery and redaction.

Vercel preview verification and the deployment revision are pending. Keep the ticket open until the hosted trace check passes.
