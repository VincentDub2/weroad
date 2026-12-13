# 17: Show inputs, outputs and error descriptions in Langfuse

**What to build:** Make it possible to follow one chat turn from the traveler question through model calls and tools to the displayed answer or failure.

**Blocked by:** [13 Trace agent turns when Langfuse is configured](13-optional-langfuse.md) (implemented)

**Status:** ready-for-agent

Priority: High

## Acceptance criteria

- [x] Offer opt-in content tracing for the turn, model and tools. Correlate each `showTrips` call with its exact search result and selected trips.
- [x] Explain failed generations, interrupted turns and rejected tools. Keep diagnostic details off the client.
- [x] Preserve default metadata-only tracing, mask common sensitive values in detailed mode and verify export with synthetic turns.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification on 13 December 2026

- Two synthetic turns used a scripted gateway and the configured Langfuse project. Readback confirmed all 12 observations had inputs and outputs. In both traces, `showTrips` referenced the same result set, trip and departure as the search and reply.
- A simulated HTTP 429 after card display appeared on the failed generation and turn with its description. Both retained the tool results. The successful turn also recorded the final answer.
- The [route tests](../../../src/app/api/chat/route.test.ts) cover the default privacy settings, masked content, HTTP errors, limits and rejected tools. All 98 tests and 40 offline evaluation trials passed.
