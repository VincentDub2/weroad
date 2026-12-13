# 05: Refine the current search through streaming chat

**What to build:** Let travelers enter chat from the results page, ask follow-up questions and see validated filter updates alongside streamed text.

**Blocked by:** [02 Stream a sourced FAQ answer through Qwen](02-stream-faq.md), [03 Search the catalog with text, dates and budget](03-current-search.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 2

## Acceptance criteria

- [ ] Connect the agent from ticket 02 to the current search from ticket 03. Open chat from a visible invitation with the page’s text, dates, budget and party size. For an open-ended request, offer two or three ideas when possible and ask one follow-up.
- [ ] Keep `searchFaqs`. Add `searchTrips` for read-only exploration, `getTripDetails` for evidence and available departures, and `updateSearchFilters` to validate a requested change and rerun search. The agent chooses tools directly. No intent classifier is needed.
- [ ] Apply filters and cards together on a successful `search_updated` event while the reply streams. Follow the [streaming decision](../../../docs/adr/0001-stream-search-updates.md). Leave omitted filters intact and remove explicitly cleared filters.
- [ ] Preserve the conversation and current search across same-tab refreshes with `sessionStorage`. Manual edits override older messages without a model call. Reset clears the search and conversation.

## Tests to deliver

- [ ] Add a streamed turn fixture starting with Bali, January 2027 and €1,000. Ask to change to February and answer a flights question together. Verify the date change, unchanged cap and destination, €929 result and FAQ source.
- [ ] Check that hypothetical searches, FAQ-only messages, partial arguments and failed validation leave the search unchanged. Interrupt before a successful update and verify the previous filters and cards survive. Interrupt after success and verify the new filters and cards survive. Show an interruption notice in both cases.
- [ ] Remove a budget manually and confirm it stays removed on the next turn. Reload the tab and then reset. Check both the visible search and the conversation after each step.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
