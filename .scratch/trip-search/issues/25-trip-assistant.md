# 25 — Consolidate the trip assistant before the benchmark

**Status:** ready-for-agent

**Blocked by:** None

Give the application and evaluations one agent entry point and one prompt. Keep the existing behavior for every search-backed turn, including FAQ questions. Isolate this refactor in its own commit before measuring the [baseline](../evaluation-campaign.md).

## Acceptance criteria

- [x] Move the runtime and its tests to a flat `src/lib/agent/`. Keep FAQ retrieval and its tests in `src/lib/faq/`. Rename the shared turn, response and UI entry points.
- [x] Require a validated current search on chat POSTs. Reject missing context with HTTP 400. Provide search context in all valid callers, including smoke tests. Keep the same tools available for every turn.
- [x] Group the existing instructions under identity and behavior, search and refinements, FAQs, grounding and activity verification, and presentation. Preserve wording, markers and tool schemas. Append current search, resolved dates and activity checks separately.
- [x] Update imports, scripts, tests, documentation and both evaluation prompt revisions. Preserve historical reports, model settings, tracing, judge rubric and offline scenarios.
- [x] Verify prompt content, sourced and unsupported FAQs, mixed turns, search updates and streaming. Run lint, type checking, tests, offline evaluations and the production build.
- [x] After the refactor, rerun the three live pilot cases, check their reports and traces, then complete the 12-case baseline with Luna. Keep raw executions separate from judging. Record any execution blockers separately from agent failures.

## Comments

No prompt tuning, tool changes or automated comparison framework. Keep any necessary benchmark dataset or runner work separate from the structural commit.

The original 68 instruction sentences match after regrouping. Lint, type checking, 138 tests, 40 offline trials (80 steps) and the production build passed. The offline prompt revision is `4c2bc8941c46`.

The [benchmark follow-up](26-live-benchmark.md) records the pilot review and full 12-case run against this refactor.
