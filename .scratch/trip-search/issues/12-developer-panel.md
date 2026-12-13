# 12: Inspect a search turn during the demo

**What to build:** Let the presenter expand a compact developer panel without leaving the conversation or depending on Langfuse.

**Blocked by:** [06 Explore compromises in conversation](06-chat-alternatives.md)

**Status:** ready-for-agent

Priority: High

Target: Day 4

## Acceptance criteria

- [x] Show the current hard and soft constraints, tool names, result counts, reasons for exclusions and timing from actual application events.
- [x] Check a mixed FAQ and refinement turn and a zero-result case. Show which search changed and which was exploratory. Never show credentials or private model reasoning.
- [x] Keep the panel collapsed for ordinary use. It works with no tracing configuration and can link to an available trace.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification on 13 December 2026

- [Demo instructions](../../../docs/demo-checks.md#inspect-a-search-turn) cover the collapsed panel, turn selection, current constraints, tool timings and first-failure counts. A successful update publishes its results and exclusions together. Exploratory calls leave the current search intact.
- A mixed February refinement and flights question reported the applied change and FAQ lookup. At €800, the exact Bali search excluded 490 departures by query, five by sales status, four by dates and one by budget. The separate €129 compromise left those counts unchanged.
- The [production browser check](../../../scripts/check-demo.mjs) passed in Chromium at 1440 px and 390 px. The panel also passed at 320 px. Checks covered manual edits, conversation history, draft retention, refresh, reset, interrupted replies and trace link validation.
- All 71 automated tests, 40 offline evaluation trials, lint, type checking and the production build passed. No live model or tracing service was used. The optional trace event used a fixture. [Ticket 13](13-optional-langfuse.md) covers real trace export.

### [Ticket 16](16-conversational-trip-cards.md) follow-up

Distinguish trips shown by `showTrips` from trips found or applied.
