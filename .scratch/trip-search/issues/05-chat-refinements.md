# 05: Refine the current search through streaming chat

**What to build:** Let travelers enter chat from the results page, ask follow-up questions and see validated filter updates alongside streamed text.

**Blocked by:** [02 Stream a sourced FAQ answer through Qwen](02-stream-faq.md), [03 Search the catalog with text, dates and budget](03-current-search.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 2

## Acceptance criteria

- [x] Connect the agent from ticket 02 to the current search from ticket 03. Open chat from a visible invitation with the page’s text, dates, budget and party size. For an open-ended request, offer two or three ideas when possible and ask one follow-up.
- [x] Keep `searchFaqs`. Add `searchTrips` for read-only exploration, `getTripDetails` for evidence and available departures, and `updateSearchFilters` to validate a requested change and rerun search. The agent chooses tools directly. No intent classifier is needed.
- [x] Apply filters and cards together on a successful `search_updated` event while the reply streams. Follow the [streaming decision](../../../docs/adr/0001-stream-search-updates.md). Leave omitted filters intact and remove explicitly cleared filters.
- [x] Preserve the conversation and current search across same-tab refreshes with `sessionStorage`. Manual edits override older messages without a model call. Reset clears the search and conversation.

## Tests to deliver

- [x] Add a streamed turn fixture starting with Bali, January 2027 and €1,000. Ask to change to February and answer a flights question together. Verify the date change, unchanged cap and destination, €929 result and FAQ source.
- [x] Check that hypothetical searches, FAQ-only messages, partial arguments and failed validation leave the search unchanged. Interrupt before a successful update and verify the previous filters and cards survive. Interrupt after success and verify the new filters and cards survive. Show an interruption notice in both cases.
- [x] Remove a budget manually and confirm it stays removed on the next turn. Reload the tab and then reset. Check both the visible search and the conversation after each step.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Implementation and verification

- The results page opens a chat beside the catalog on desktop and above the results on mobile. Chat sends the current filters and recent conversation with each turn. The same-tab session retains filters, messages, FAQ links and the draft. A manual filter edit cancels the active reply before recalculating results locally.
- The gateway fixtures covered Bali under €1,000 in January, a streamed change to 1–28 February with the 3–10 February €929 departure, and a linked answer about international flights. The stream published the complete search update before the reply text.
- The route tests also covered read-only exploration and details, FAQ-only turns, incomplete tool JSON, invalid ranges, invalid party size, omitted fields, explicit budget removal, unsupported FAQs in mixed turns, clarification and provider failures before and after a search update.
- Chromium at 1440 × 900 and 320 × 640 exercised both interruption timings in development and production against the Next.js route and a deterministic local provider. The January filters and cards survived the first failure. The February filters and €929 card survived the second. Both failures displayed an interruption notice. The browser journey also checked that a manual edit discarded an in-flight reply, that removing the cap made no chat request and persisted through the next turn, and that refresh restored the current search, conversation, FAQ link and draft. Reset cleared the session across another refresh.
- The production browser check without a model key displayed the setup instructions and still let travelers search Bali and open its available departures on desktop and mobile.
- Node.js 24.22.3 passed 16 chat route tests and all 43 tests. Type checking, ESLint, the production build and `git diff --check` passed. Live Qwen behavior was outside this fixture run.

### [Ticket 16](16-conversational-trip-cards.md) follow-up

Keep applied filters and catalog results together. Only `trips_shown` adds cards to a reply.
