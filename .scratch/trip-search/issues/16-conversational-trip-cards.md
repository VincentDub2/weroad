# 16: Keep trip recommendations in their original replies

**What to build:** Give travelers a dedicated conversation that starts from their current search. Let the assistant recommend trips inline. When travelers change their plans, they can still scroll back and open an earlier recommendation.

**Blocked by:** [05 Chat refinements](05-chat-refinements.md) and [08 Trip comparison](08-trip-comparison.md) (both implemented)

**Status:** ready-for-agent

Priority: Core

## Acceptance criteria

- [x] Keep filters, all current results and zero-result alternatives on the search page. Open chat without filters, starter chips, **Current search matches** or comparison controls.
- [x] **Back to search** shows the latest filters and results. Switching views preserves the conversation and draft. A manual edit affects the next turn without calling the model.
- [x] Only `showTrips` adds cards. Opening chat, answering an FAQ, checking activity evidence or applying a filter never adds cards automatically.
- [x] Allow the assistant to show one to three distinct trips in its chosen order, once per reply. A hypothetical search can produce cards without changing the current search. Only a successful `updateSearchFilters` can change it from chat.
- [x] Return a distinct `resultSetId` for every regular search and successful filter update. Require `showTrips({ resultSetId, tripIds })` to select from that exact set during the same turn. Reject stale references and IDs from another set. Never infer the departure from the trip ID or the last search.
- [x] Preserve earlier cards, prices, dates and evidence across refinements and same-tab refresh. Resolve “the second one” using the order in the relevant reply.
- [x] Open a past card even if the latest search excludes that trip. Use its original context and recheck availability. If the departure is unavailable, explain this and keep it out of the selectable options.
- [x] Explain the closest available alternatives when nothing fits. Keep the traveler’s constraints until they accept a change.

## Implementation plan

1. Keep the existing hook. Leave pure transitions in [search-session.ts](../../../src/app/catalog/search-session.ts) for reuse by evaluations. Extract storage helpers into `search-session-storage.ts` and keep React state, request identity, cancellation and timing in `use-search-session.ts`. Preserve the existing hook interface where possible.
2. Extend the saved turn schema with optional compact recommendations. Store trip and departure references, the displayed facts, relevant evidence and original criteria. Reuse catalog data for static details. Send only ordered references with recent chat history. Keep older sessions readable.
3. Keep memory updates immediate. Batch draft and text changes with one pending write of the latest session. Save applied filters and recommendations promptly. Flush on finish, interruption and `pagehide`. Cancel pending writes before reset. Preserve validation, interrupted-turn recovery and in-memory operation when storage fails.
4. Add `showTrips` to [trip-tools.ts](../../../src/lib/agent/trip-tools.ts). Reuse the per-turn closure to associate selections with a specific validated search result set. Reject unknown IDs, duplicates, unverified candidates and ineligible departures. Build cards from catalog results. Emit `trips_shown` for the active turn and leave `search_updated` independent.
5. Update the agent prompt and tool reporting. Use `session.open` in [CatalogBrowser](../../../src/app/catalog/catalog-browser.tsx) to switch views. Render cards inside the corresponding turn in [TripAssistant](../../../src/components/trip-assistant.tsx). Reuse the trip card and departure picker. Remove obsolete comparison state and styles.

Keep the refactor limited to these changes. Defer Zustand, new routes, a second store and any broader persistence work.

## Evaluation criteria

Report three outcomes separately. A correct catalog search can still lead to an incorrect reply.

| Area | Observable check |
|---|---|
| Search and retrieval | Check candidate recall, evidence, eligible departures, ordering and alternatives against catalog labels. |
| Search state management | Check the current filters and accepted updates after each turn. Explorations and presentations leave them unchanged. |
| Presentation decisions | Check actual `trips_shown` events. Expect no cards for a pure FAQ or an explicit text-only request. For recommendations, verify the selected departure IDs in display order. |

Use the chat endpoint to check result selection, the evaluation runner to separate failures and the browser demo to check rendering and session storage.

## Tests to deliver

- [x] Exercise a text-only FAQ, a refinement without cards and a read-only recommendation. Search January and February for Bali in one turn. Select January after searching February and expect `15-9` (€879), then repeat with February and expect `15-10` (€929). Reject invalid selections without changing the search or adding cards.
- [x] Verify that a burst of draft edits or text deltas causes fewer writes than updates. Check the latest saved content after completion and page exit. Interrupt after a successful update, reload, then reset with a pending write. Confirm no cleared data returns.
- [x] Update [the browser demo](../../../scripts/check-demo.mjs) for desktop and mobile. Start with Bali in January 2027 under €1,000. Ask “Change to February 2027 and show me a trip.” Check the €929 card and type a draft. Return to search, verify February and lower the cap to €800. Verify the €129 gap, unchanged earlier card, working details and draft after reopening and refreshing chat.
- [x] Extend the existing evaluations to check displayed recommendations separately from current results. Run tests, lint, type checks, the production build and offline evaluations. Update the demo instructions and [ADR 0001](../../../docs/adr/0001-stream-search-updates.md) to explain why exploration and filter changes no longer display cards automatically.

[Back to the implementation plan](../spec.md#implementation-plan-for-conversational-trip-cards)

## Comments

This replaces the layout from ticket 08. Its browser checks document the previous behavior. Keep the shared search, availability rules, activity checks and streaming recovery.

### Impact on existing tickets

- 05 and 08 change how trips appear. Keep streaming search updates, remove automatic cards and retire the comparison journey.
- 09 and 10 gain separate presentation checks and a revised demo. Use the same journey for the pending deployment check in 11.
- 12 reports `showTrips`. The existing tool tracing in 13 should record the count without recording card content.
- 14 reuses three revised conversation scripts. The state labels stay the same, but the live inputs change.
- 01–04, 06–07 and 15 keep their search, FAQ, availability, evidence and experiment requirements. A read-only answer can now add cards while preserving the original search and earlier replies.

### Verification on 13 December 2026

- [Endpoint tests](../../../src/app/api/chat/route.test.ts) selected each month from the same two Bali searches. Rejected selections included stale references, mismatched and duplicate IDs, repeated display and too few seats after a party change.
- [Storage checks](../../../src/app/catalog/search-session-storage.test.ts) covered batching, interruption recovery and reset. The browser restored a draft after a reload and kept both original departures after the budget changed.
- All 85 tests, lint, type checks and the production build passed. The [offline suite](../../../docs/local-evaluations.md) passed 40 trials with no release blockers. Search and retrieval passed 80/80 steps, search state management 71/71 and presentation decisions 10/10 labeled replies. The separate scripted state experiment passed 15/15 decisions for each strategy.
- The [production browser check](../../../docs/demo-checks.md) passed all eight runs across desktop and emulated mobile Chromium. It used a local scripted gateway and an empty-key configuration. Live model decisions, external trace export, physical devices and deployment were outside this run.

### Follow-up on missing hiking cards

The “Help me” → “maybe hiking” replay reproduced a priced shortlist with no cards when the scripted model skipped `showTrips`. The original fix recovered cards from the priced list. [Ticket 19](19-native-execution-middleware.md) removed this fallback because it hid missed presentation decisions. The [streaming decision](../../../docs/adr/0001-stream-search-updates.md#require-explicit-card-selection) now requires an explicit tool call.

The [endpoint regression](../../../src/app/api/chat/route.test.ts) verified departures `20-5`, `39-8` and `1-10`. Desktop and mobile Chromium showed Peru, Ecuador and Italy in order with the original “Nature” search and two travelers intact. All 87 tests, 40 offline trials and 10 browser checks passed. The original live trace was unavailable, so the exact cause in that session remains unconfirmed.
