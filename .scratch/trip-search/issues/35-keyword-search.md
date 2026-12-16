# 35 — Search the catalog by keyword and keep semantic requirements in chat

**Status:** ready-for-agent

**Blocked by:** [34 Grounded prompt](34-grounded-prompt.md), merged in PR #36.

A traveler can keep a cooking-class requirement in chat across date and budget changes, preview dropping kayaking, and see eligible recommendations without changing the catalog's standard filters by accident.

## Acceptance criteria

- [x] Expose only searchTrips, updateSearchFilters, getTripDetails and searchFaqs. Share the search implementation and changes/keywords input. Only explicit standard filter updates change the page.
- [x] Retrieve BM25 evidence independently per keyword, grouped by trip. Rank compact candidates, support cheapest eligible choices and distinguish keyword hits from verified claims. Preserve availability, party size and inline references.
- [x] Remove activity review state, API plumbing, UI controls and evidence submission. Keep current filters authoritative and preserve commitments, preferences, corrections and hypothetical changes through conversation summaries.
- [x] Verify on the agreed interfaces — catalog search, streamed chat and manual filter edits, conversation memory including summarization, and outcome evaluations covering semantic zero results and cheapest selection.
- [x] Update fixtures, judge guidance and docs. Freeze the implementation before running the final live trip and FAQ evaluations with Langfuse and Luna. Review actual results and disclose limitations.

## Comments

Use existing catalog, state, retrieval, availability, presentation and evaluation code. No new index, agent, storage or verification framework.

### Verification on 15 December 2026

The four tools share the catalog and turn-scoped references. Both searches accept standard filter changes and independent keywords. The server limits previews to six keyword candidates or three standard trips and keeps the existing three-card limit. Only the update tool persists page filters. Interpreting a traveler's intent and checking the meaning of an excerpt remain model decisions.

Lint, type checking, 145 tests, 40 offline trials (79 steps), the state and spelling experiments, the production build and 18 Chromium checks passed. The implementation was frozen before live execution.

The [final comparison](../../../docs/local-evaluations.md#final-model-comparison) includes both models. Luna judged Qwen4 35B on 13 trip conversations (3 pass, 2 partial, 8 fail) and 7 FAQ conversations (4 pass, 1 partial, 2 fail). A separate forced-summary run passed with Costa Rica, hypothetical Bali, then Costa Rica after a manual January edit. All 19 displayed cards were eligible.

The checks above record implementation and verification work. Live behavior remains imperfect. The agent invented hiking departures without searching, misclassified cooking experiences and missed Thailand at €399 over budget. It also cleared Bali without authorization, quoted a manually cleared cap and missed requested cards despite choosing the right cheapest trip. The architecture remains frozen. No prompt or tool fixes were applied after the evaluation.
