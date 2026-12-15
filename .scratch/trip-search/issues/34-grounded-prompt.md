# 34 — Test a grounded revision of the minimal system prompt

**Status:** ready-for-agent

**Blocked by:** [32 FAQ references](32-faq-references.md) and [33 Markdown replies](33-chat-markdown.md), integrated into main by [PR #35](https://github.com/VincentDub2/weroad/pull/35).

Determine whether concise instructions improve the traveler’s results without spelling out tool workflows. Keep the existing agent architecture frozen.

## Acceptance criteria

- [x] Limit the implementation diff to [the main prompt](../../../src/lib/agent/prompt.ts). Keep the tools, dynamic context, streaming, UI, evaluation suites, model, limits and judge unchanged.
- [ ] Respect absent filters, manual edits, tentative preferences and hypothetical changes. Explain only supported causes of empty results and identify all material compromises.
- [ ] Assess each mandatory activity independently and distinguish direct support from related mentions. Qualify incomplete evidence. Stop unproductive searches and provide useful partial results.
- [ ] Require supported facts and uncertainty about missing evidence, including policy follow-ups. Make card selection reliable without repeating tool descriptions or adding execution steps.
- [x] Run a fresh ticket 32 control and one candidate trial for each of the 12 trip and 7 FAQ conversations. Preserve raw runs, trace IDs, judge decisions and reports. Compare actual answers, calls, saved filters, accepted evidence, displayed departures and sources with the traveler’s goal.
- [x] Compare quality, interruptions, inventory violations, token usage, cost and latency on equivalent work. Flag disagreements with Luna. Do not tune again before reviewing the results.

## Experiment

Use Qwen `alibaba/qwen4-35b-a3b` and Luna `openai/gpt-6-luna`. Use the [existing suite commands](../../../docs/local-evaluations.md) for a maximum of 64 traveler turns and 38 judge calls across the two versions. Expected spend is roughly $0.08–$0.12. Judge each completed conversation once. Preserve interruptions and compare matched completed turns separately. A single trial per case provides directional evidence.

## Comments

Ticket 28 exposed fabricated filters, premature conclusions and activity overreach. Tickets 29–31 showed weak activity evidence, saved false negatives, repeated searches, speculative causes and missing cards. Ticket 32 exposed unsupported policy claims and uncited follow-ups. Keep procedural details in the existing tools. Both search tools already explain trip marker syntax. The limit of three distinct cards from one search is enforced by the server and is absent from both tool descriptions.

## Results · 15 December 2026

The experiment is complete on `experiment/34-grounded-prompt`. The open criteria above mark behaviors that still failed. Main at `d5add8c` contains tickets 30–33 and uses the ticket 32 prompt. Only the system prompt changed for the candidate. Control hash `9011413b0239`, candidate `5c6ca00fc0cb`.

The local comparison at `eval-results/prompt-34-benchmark/comparison.md` links all four suites and the paired reports. Across 19 cases, Luna gave the control 2 passes, 8 partials and 9 failures. The candidate had 8 passes, 7 partials, 3 failures and one interruption. The interrupted conversation reached the time limit while checking kayaking after a budget change. No structured inventory violations appeared. All 63 attempted turns have Langfuse traces. Known spend including 37 judge calls was at least $0.0784. The last interrupted generation has no usage total.

Hiking discovery improved and the cleared cap stayed unset, though the answer still referred to €900. Requested trip displays improved from 3/7 to 4/7 overall, but neither requested Bali card appeared for the candidate. A cooking-class PASS concealed a saved Madagascar false positive. A hypothetical change removed kayaking before acceptance. Keep the candidate separate pending review.

Lint, type checking, 154 tests, 40 offline trials, production build and 18 browser checks passed. Verified raw execution hashes after judging.

## Follow-up · Trip references

Ticket 34 (`5c6ca00fc0cb`) is the experimental baseline. Its original presentation sentence was “Use the exact reference for each trip and departure from this turn.” A local snapshot and patch are in `eval-results/prompt-34-control-cards/`. The candidate (`d0915dec04fb`) changed just this sentence to show the literal marker and specify copying the tool’s ref instead of the trip ID. The judge rubric was revised independently to inspect visible cards and saved activity reviews.

The paired report is at `eval-results/prompt-34-refs/comparison.md`. Ten conversations ran once each. The same revised Luna rubric judged the original JSON and new recordings. It caught the original missing Bali cards and unsupported Madagascar match but missed an unapplied October date range in the new run.

The candidate displayed 14 cards versus 9. Complete requested displays fell from 5/8 to 4/8. All 19 new Langfuse traces agreed with the recorded outcomes, with zero inventory violations. No other agent instructions or runtime logic changed. Keep the two versions separate for review.

## Final presentation experiment · Complete references

Keep the simpler contract. Starting from the original ticket 34 prompt, the trip and FAQ tools now return complete markers. A single shared instruction asks the agent to copy each reference. The server still validates the original internal keys. Activity evidence, streaming, memory and inventory checks are unchanged.

The paired comparison is in `eval-results/prompt-34-copy-cards/comparison.md`. The 10 presentation and 7 FAQ scenarios share 2 mixed cases. We ran 15 distinct conversations covering 25 turns, using the same Qwen model and revised Luna judge. Complete markers produced 14 cards from 16 attempts, up from 9 of 18. Requested displays stayed at 5/8 and supported FAQ links at 5/6. January Bali recovered while the cheapest hypothetical lost its card. All 25 new traces matched the recordings, with no inventory violations or interruptions. Incremental spend was $0.02833. Single trials give directional evidence.

Close presentation work here. The next priorities are distinguishing a class from a cooking mention, preserving independent activity evidence and keeping exploratory changes temporary. The cooking-class run still saved Madagascar. The hypothetical run saved only Costa Rica for the class and removed kayaking before acceptance.

Lint, type checking, 154 tests, 40 offline trials, production build and 18 browser checks passed.
