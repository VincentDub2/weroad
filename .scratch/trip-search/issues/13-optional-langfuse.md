# 13: Trace agent turns when Langfuse is configured

**What to build:** Let developers inspect a conversation in Langfuse while keeping every search and chat feature usable with tracing disabled.

**Blocked by:** [05 Refine the current search through streaming chat](05-chat-refinements.md)

**Status:** ready-for-agent

Priority: High

Target: Day 4

## Acceptance criteria

- [x] With tracing configured, group turns by session and capture tool calls, latency, model and token usage. Report cost when available. Keep secrets and sensitive traveler data out of traces.
- [x] Verify the same search and follow-up with tracing absent and with a simulated export failure. Neither case blocks, changes or duplicates search updates.
- [x] Make the trace link available to the developer panel when present. Document optional setup and verify the local agent runs without Langfuse.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification on 13 December 2026

- [Configuration and privacy](../../../README.md#optional-langfuse-tracing) cover optional keys, the project ID for private links, session reset and best-effort delivery.
- A production server sent two scripted turns to Langfuse. Readback confirmed one session, two private traces, four model generations with synthetic usage, two search updates and no traveler inputs. Numeric cost was checked with a local fixture. No live gateway calls were made.
- The [route tests](../../../src/app/api/chat/route.test.ts) exercise all four tools and compare the two turns with tracing off, stalled and failing. The same filters and results streamed once per turn. A loopback receiver also returned HTTP 503 to the production server.
- [Browser checks](../../../docs/demo-checks.md#inspect-a-search-turn) at 1440 px and 390 px confirmed that a refresh retains the session, Reset changes it and the panel works without Langfuse.

### [Ticket 16](16-conversational-trip-cards.md) follow-up

Cover the fifth tool, `showTrips`, with the same metadata-only tracing.

### [Ticket 17](17-langfuse-trace-details.md) follow-up

Keep the metadata-only default and allow developers to enable detailed tracing for test conversations.
