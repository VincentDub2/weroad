# 30 — Keep the assistant’s search context explicit and current

**Status:** ready-for-agent

**Blocked by:** [29 Activity tools and benchmark review](29-activity-tools.md)

Show the assistant the effective search on every model call. In the baseline and minimal runs, a manually cleared €900 cap resurfaced in the reply. A separate trace kept January in the system context after the application had switched to February.

## Acceptance criteria

- [x] Build a compact model-facing view from the existing search and activity checks. Represent absent filters explicitly, including no budget and no mandatory activities. Preserve the reference date, effective travel dates, date mode, party size and budget scope. Keep the stored search and request formats unchanged.
- [x] Include the full number of exact matching trips using the same availability, text and activity rules as the search page. Exclude alternatives and count beyond the three-trip preview. Distinguish incomplete activity verification from a completed search with zero matches.
- [x] Refresh the dynamic portion of [the agent context](../../../src/lib/agent/agent.ts) before each model generation. Start with current application state, including manual edits. Reflect every successful update in the next call. Hypothetical searches, card selections and rejected updates leave the authoritative context unchanged.
- [x] Test the actual messages sent to the model after clearing a cap, switching January to February within a turn and exploring a hypothetical change. Verify counts for zero results, more than three matches and partial activity verification.

## Experiment

Keep ticket 29's reviewed tools, static prompt, model settings, dataset and judge fixed. Run the same [12 scenarios](../../../docs/local-evaluations.md#run-the-full-benchmark) in a new directory. Compare against the ticket 29 run, especially manual budget clearing, conflicting constraints and date refinements. Check Langfuse inputs alongside traveler replies and saved filters. Report quality, token usage, latency and cost.

## Comments

Limit this experiment to the dynamic context. Reuse the current search logic and existing benchmark. Keep the static instructions, tool schemas, card behavior and alternative-ranking logic unchanged.

Implemented on `experiment/30-dynamic-search-context` from the merged ticket 29 branch. All 151 tests, 40 offline trials, 16 browser checks, lint, type checking and the production build passed.

The local report at `eval-results/context-30/comparison.md` compares the 12 scenarios with the original ticket 29 run and the latest result for each case. The agent received the correct search in all 66 main model requests across 23 traces. Luna returned 4 passes, 4 partials and 3 failures. The snorkeling conversation timed out. No tool calls were rejected and no structured inventory violations were detected.

After a manual budget clear, the agent kept the saved cap unset but still treated €900 as binding in its answer. Activity verification and clarification handling remain separate review items. The static prompt, tools, presentation protocol and judge are unchanged.
