# 29 — Simplify activity evidence and mandatory search changes

**Status:** ready-for-agent

**Blocked by:** None. Ticket 28 established the minimal prompt baseline.

Let the assistant decide which experiences are mandatory and which passages support them. Let the application resolve the passages, update requirements and preserve existing reviews. In the minimal run, five searches combined incompatible arguments and seven activity updates were rejected. A valid quote could still fail because the requirement was missing.

## Acceptance criteria

- [x] Accept multiple supporting references for the same trip and activity. Validate every reference, save the first selected passage per trip and activity, and reject contradictory reviews without applying any changes.
- [x] Extract a read-only `findActivityEvidence` tool from [searchTrips](../../../src/lib/agent/trip-tools.ts). Search the whole catalog independently of the current filters. Return candidate passages with short references. Keep `searchTrips` for available trips and hypothetical filter changes. Evidence lookup alone cannot update filters or produce displayable cards.
- [x] Let the model select evidence it has seen by reference. Resolve each reference to the original trip, source and verbatim text in the application. Reject unknown, stale or mismatched references. Preserve the ability to inspect ambiguous details, distinguish unsupported from unchecked candidates and report incomplete coverage.
- [x] Keep `updateSearchFilters` as the only persistent write. Support `addActivities` and `removeActivities` without requiring a replacement list. Allow adding a requirement with its evidence in one call and attaching further reviews to an active requirement. Preserve unrelated filters and evidence. Removing a requirement drops its checks.
- [x] Reuse [CurrentSearch](https://github.com/VincentDub2/weroad/blob/97073e8eb602c0845a740b39be1f833cb41f4a5c/src/app/catalog/current-search.ts), [ActivityChecks](https://github.com/VincentDub2/weroad/blob/97073e8eb602c0845a740b39be1f833cb41f4a5c/src/app/catalog/activity-checks.ts) and [existing evidence validation](https://github.com/VincentDub2/weroad/blob/97073e8eb602c0845a740b39be1f833cb41f4a5c/src/lib/agent/activity-evidence.ts). Persist resolved evidence. A trip qualifies only with support for every mandatory activity and an eligible departure.
- [x] Distinguish invalid references, inactive requirements and conflicting changes. Identify what failed and how to retry. A rejected update leaves the saved search intact. Keep the existing event and storage formats.
- [x] Adapt affected tool registrations, fixtures and tests. Cover adding a class, requiring snorkeling too, dropping kayaking, manual budget changes, invalid references, incomplete reviews and read-only exploration. Check that tentative hiking can still produce ordinary trip cards.

## Experiment

Use ticket 28's unchanged minimal prompt from `experiment/28-minimal-prompt` (revision `16475aeac523`). Verify the revision before running. Leave `showTrips`, result set IDs, dynamic context, model settings and the judge unchanged. Use the existing [12-case benchmark](../../../docs/local-evaluations.md#run-the-full-benchmark) with a fresh run name. Compare with `minimal-28` using transcripts, traces, filters, evidence, rejected calls, cards, interruptions, tokens, cost and latency. Review the results before ticket 30.

## Comments

No prompt tuning, new evaluation framework or changes to the card selection protocol in this experiment.

Implemented on `experiment/29-activity-tools`. Lint, type checking, 148 tests, 40 offline trials, the production build and 16 desktop and mobile demo checks passed.

The local run `eval-results/activity-29/comparison.md` compares the 12 conversations with `minimal-28`. Luna recorded 6 passes, 2 partials and 3 failures. One conversation hit the model call limit. The saved class reviews included two unsupported matches despite correct cards. Ten of 12 tool rejections involved multiple passages for one trip. Review these findings before starting ticket 30.

After review, the application now accepts several supporting passages for the same trip and activity. Replaying all ten affected submissions accepted nine. The remaining one also marked the same trip unsupported and was correctly rejected.

The four affected live scenarios completed all 12 turns in `eval-results/activity-29-refs`. Duplicate-reference rejections fell from ten to zero. Three other calls failed validation and recovered. Luna scored one pass, two partials and one failure. The hypothetical PASS overlooked an early removal of kayaking. Semantic verification remains open. All 149 tests, 40 offline trials, 16 browser checks, lint, type checking and the production build passed.
