# 26 — Run the twelve-conversation baseline

**Status:** ready-for-agent

**Blocked by:** [25 Trip assistant](25-trip-assistant.md) structural commit and pilot

Use the [campaign](../evaluation-campaign.md) and the existing live recorder. Keep these changes separate from the assistant refactor.

## Acceptance criteria

- [x] Include the three pilot cases and nine planned cases. Apply manual edits between questions and record the results visible after them.
- [x] Reuse the production turn, limits, Langfuse export, inventory checks, Luna rubric and independent judging command. Keep goals and facts out of the agent's input.
- [x] Save private raw JSON, linked conversation reports and a summary. Verify traces and report incomplete attempts separately. Keep the assistant unchanged.

## Comments

Pilot on f2a2b09 had two partial verdicts and one timeout. All six attempted turns matched Langfuse. The cooking class requirement was missing from saved filters in the Bali journey despite a matching trip. Review filter state alongside the judge.

The full baseline ran on the same assistant commit and prompt (4c2bc8941c46) with the evaluation patch present. Dataset ffd3a04ae06a and rubric 1800fed2b4a9. Luna returned four passes, five partials and two failures. One conversation hit the model-call limit and received no judgment. Langfuse matched 22 attempted turns, 75 generations and 60 tool calls. No structured inventory violations. Raw execution hashes were unchanged after judging. The 11 paid judge calls and agent turns totaled $0.040185. Review individual cases before relying on aggregate scores.

The two failures involved missing zero-result recovery and a reply that reused a cleared budget. Activity evidence updates repeatedly failed source validation in the interrupted conversation. The judge overlooked a missing saved class requirement in the Bali journey and penalized asking about date flexibility even though the window stayed unchanged. No agent changes followed these findings.

Lint, type checking, 139 tests, all 40 offline trials and the production build passed. See the [run instructions](../../../docs/local-evaluations.md#run-the-full-benchmark). Traces and detailed reports stay private.
