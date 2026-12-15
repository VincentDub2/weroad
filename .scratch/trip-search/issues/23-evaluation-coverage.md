# 23 — Validate the grader and plan the live baseline

**Status:** ready-for-human

**Blocked by:** [09 Local evaluations](09-local-evaluations.md), [16 Conversational cards](16-conversational-trip-cards.md)

Keep the production assistant unchanged while measuring the [brief](../../../docs/project-requirements.md). Use the [evaluation plan](../evaluation-campaign.md) for the pilot and review its reports before the full run.

- [x] Separate keyword search from exact destination checks. Preserve inventory and activity checks.
- [x] Validate each card against the intended search even without an ordered card label. Allow only the labeled departure's hypothetical changes.
- [x] Exercise valid and invalid outcomes through the grader and replay, then rerun the offline checks.
- [x] Audit the scenarios and propose coverage, grading, cost and trace review.
- [x] Narrow the plan to three pilot conversations, one judge call per conversation, raw JSON, Markdown reports and a global summary.
- [x] Run the three cases with real model calls and trace IDs. Save the private JSON independently of judging.
- [x] Judge each conversation once with a configurable model. Generate Markdown reports and a summary.
- [ ] Review the disputed verdict before expanding the benchmark.

## Comments

On 14 December 2026 the three initial regression tests failed on the previous grader. After the fix, all four new tests passed, including a separate control for dropping keyword or activity filters. Lint, type checking, 134 tests and 40 offline trials passed. No live calls or trace exports.

On 15 December 2026 the pilot was revised to cover Bali recovery, conflicting dates and budget, and cooking class evidence. Reuse the live runner and Langfuse integration. Leave comparison to Codex reading the reports. No comparison command or dedicated skill is planned.

Pilot completed on 15 December 2026 using [the separate commands](../../../docs/local-evaluations.md#run-and-judge-the-three-conversation-pilot). Seven traveler turns matched all seven retrieved Langfuse replies, with 29 model generations and 21 tool calls. The agent cost $0.010523 and the three GPT-4.1 mini judge calls cost $0.008365. All three raw judge verdicts were PASS. Review identified an unsupported Madagascar class match and an inaccurate description of the Bali card history. Preserve those verdicts for calibration. No full benchmark ran.

Lint, type checking, 137 tests and 40 offline trials passed. The raw execution files had identical SHA-256 hashes before and after the judge ran.

The default judge is now `openai/gpt-6-luna`, configurable with `EVAL_JUDGE_MODEL`. Rejudging the same three raw files with the same rubric cost $0.003571. Luna passed both Bali conversations and failed the cooking-class case. It flagged Madagascar's unsupported match, the omission of Costa Rica in the visible reply and the mismatch between four reported trips and three listed. The trip agent did not run again.
