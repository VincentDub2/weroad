# 04: Recover from zero results on the search page

**What to build:** Show travelers the closest available alternatives and the change each would require while preserving the original search.

**Blocked by:** [03 Search the catalog with text, dates and budget](03-current-search.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 2

## Acceptance criteria

- [x] Use a shared calculation that returns alternatives separately from exact matches. On zero exact matches, offer a concrete price or date difference directly on the page.
- [x] Preserve the current search until the traveler accepts the compromise. On acceptance change only the agreed constraint and refresh results.
- [x] Never reduce party size or relax availability. When no eligible alternative exists, suggest a useful constraint to reconsider without fabricating a departure.

## Tests to deliver

- [x] Add keyless tests for Bali in February 2027 at €800. Show the €929 option with a €129 gap. Dismissing preserves €800 and accepting brings that departure into the exact matches.
- [x] Test a date compromise and a case with no departure large enough for the party. Check that unavailable options never appear and manual edits make zero model calls.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

Implemented and verified locally on 13 December 2026.

- Shared search returns the closest eligible departure for each active constraint that can recover the search on its own. Budget alternatives use the smallest increase in the selected budget scope. Date alternatives use the smallest total extension of the active range.
- All 35 offline tests passed on Node.js 24, including five alternative tests. Type checking, lint and the production build passed.
- Keyless Chromium journeys against the production build passed at 1440 px and 320 px. At €800 for Bali in February 2027, dismissing the €929 offer preserved the €800 cap. Accepting it showed the 3–10 February departure as an exact match.
- At €900, accepting the offer to start the date range 12 days earlier showed the 20–27 January departure and preserved the budget. At €1,600 for two travelers, the €1,858 whole-party offer and acceptance button fit at both viewport widths. A party of 100 received the insufficient-seat message with or without a search term.
- The browser recorded zero chat API requests during filter edits, dismissal and acceptance. Closed, waiting-list, already-started and undersized departures were excluded in the offline search tests.
