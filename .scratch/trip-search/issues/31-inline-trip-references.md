# 31 — Present validated trips inline using search references

**Status:** ready-for-agent

**Blocked by:** [30 Dynamic search context](30-dynamic-search-context.md), implemented and benchmarked.

Let the assistant place a card next to its explanation by copying a short reference such as `[trip:r1]`. The application owns the card, the departure and all eligibility checks. Ticket 30 used eight presentation calls for eleven cards. A missing `[TRIP]` marker also replaced a useful clarification with an FAQ fallback.

## Acceptance criteria

- [x] Remove the `[TRIP]` classification requirement, `showTrips` and model-facing `resultSetId`. Stream ordinary replies and tool-free clarifications. Limit edits to the minimal prompt to the presentation protocol. Preserve FAQ retrieval, citation validation, source links, unsupported answers and mixed replies.
- [x] Return short, turn-specific references for the top three exact matches from both `searchTrips` and successful `updateSearchFilters` calls. Bind each reference on the server to the exact search, trip, featured departure and evidence. Keep alternatives, activity candidates and details ineligible. Only `updateSearchFilters` persists changes. Hypothetical results may be shown without saving them.
- [x] Resolve only explicit references from this turn. Accept up to three distinct trips from one result set in mention order. Preserve existing status, dates, party size, budget and mandatory activity checks. Recheck seats for the current party. Never substitute a different departure or infer a card from prose.
- [x] Reuse the [answer parser](../../../src/lib/agent/answer.ts), streaming events and [catalog card renderer](../../../src/app/catalog/catalog-browser.tsx). Handle split tokens and interrupted replies. Strip invalid, stale, duplicate and incomplete references without losing surrounding text. Missing or invalid references never trigger automatic cards or another model call.
- [x] Keep card positions and snapshots through refresh, manual edits and interruption. Recheck historical availability when opening a card. Preserve the actual display order and departure IDs in conversation memory and summaries so “the second one” works. Keep references out of visible text.
- [x] Adapt fixtures, diagnostics, reports, documentation and tests. Cover text-only answers, mixed FAQ replies, two searches for the same trip, invalid references, a party increase, ordered inline cards, follow-ups and desktop/mobile rendering. Keep the existing inventory checks.

## Experiment

Run the [same 12 scenarios](../../../docs/local-evaluations.md#run-the-full-benchmark) in a new directory against the ticket 30 control `eval-results/context-30`. Keep the model, judge, rubric, catalog, dynamic context, activity checks and limits fixed. Inspect actual replies, inline order, omissions, tool calls, filters and Langfuse traces. Compare quality, inventory violations, card presentation, generations, latency, token usage and cost. Separate interrupted runs from matched completed turns. Keep raw results and reports local.

## Comments

Keep the change within this ticket. Reuse existing validation and storage. No new presentation tool, automatic fallback, retry, general rich-text framework or unrelated prompt tuning.

Implemented on `experiment/31-inline-trip-references` with ticket 30 as the working baseline. The protocol is the only change to the main prompt. Saved card order lives on the matching search message so the assistant’s prior prose stays clean. Older saved conversations can still display historical tool diagnostics.

Lint, type checking, 153 tests, 40 offline trials, the production build and 16 desktop and mobile checks passed. Both live runs used the ticket 30 dataset, model, Luna judge and limits. See the local report at `eval-results/inline-31-memory/comparison.md`.

The revised run had 3 passes, 5 partials, 3 failures and 1 interruption. It displayed 14 cards with zero structured inventory violations. The model delivered the requested set on four of seven reviewed turns, compared with five on ticket 30. A final parser fix hides two bare references observed on the last hypothetical turn. Replaying all 23 recorded turns preserved cards and citations. The reports retain the original outputs.
