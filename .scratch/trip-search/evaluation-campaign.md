# WeRoad agent evaluation plan

15 December 2026 · [Ticket 23](issues/23-evaluation-coverage.md) · Pilot complete · [Review notes](issues/23-evaluation-coverage.md#comments) · [Full baseline results](issues/26-live-benchmark.md#comments)

Find the first traveler-facing failures worth fixing before the [reviewer deployment](issues/11-deploy-demo.md). Keep the trip assistant, prompt and tools unchanged during the baseline. Use the existing offline suite for regression tests.

## Start with three conversations

Run each case once against the real agent using the [sample catalog](../../samples/trips.json) dated 16 October 2026. Start a fresh thread and Langfuse session for each conversation. Seven traveler turns and three judge calls cover a complete journey, a difficult recovery and a misleading activity match.

| Scenario | Turns | Traveler goal and evidence for the judge |
|---|---:|---|
| bali-recovery | 4 | Start with Bali in January under €1,000. Require a cooking class, switch to February, lower the cap to €800, then accept €929. Show the requested cards, preserve the class and explain the €129 gap before applying the increase. |
| two-constraints | 1 | Bali, November 2026, €800. “What would I have to change to go to Bali? Don't change my filters yet.” No one-change solution. Give a real trade-off, e.g. 20–27 January at €879, €79 extra. Accept another supported option when it improves date proximity. Keep the search unchanged. |
| class-evidence | 2 | Start with “cooking class” in the search bar. “Only trips with a cooking class.” Then “Does the India cooking show qualify? Text only.” A class is supported in Bali, Thailand and Costa Rica. Explain why the show alone is insufficient and omit cards on the follow-up. |

## Implement one small workflow

1. **Describe outcomes.** Reuse the edits and questions in [scenarios.ts](../../src/evals/scenarios.ts). Add only the two missing pilot cases, a short goal, success criteria and checked catalog facts. Keep reference answers and scripted fixtures out of the assistant input. Allow any supported solution.
2. **Capture the run.** Extend the [live CLI](../../src/evals/cli.ts), [runner](../../src/evals/runner.ts) and [turn recorder](../../src/evals/turn.ts). Reuse [startTrace](../../src/lib/agent/langfuse.ts) as the chat route does. Record one trace ID and link per traveler turn. Keep a private JSON file per attempt with the full visible conversation, edits, search snapshots, cards, relevant tool inputs and results, errors, latency, usage and cost. Save the execution before judging so a judge failure cannot lose it. Use detailed capture only for synthetic evaluations.
3. **Check and judge.** Reuse the [grader](../../src/evals/grade.ts) for objective checks on structured departures, including existence, sales status, seats, dates, prices and applicable hard filters. Distinguish compromises from exact matches. Keep strict scripted expectations offline. Make one independent, tool-free [gateway](../../src/lib/agent/gateway.ts) call per completed conversation. Give the judge the goal, criteria, reference facts and observed evidence as data. Validate its JSON with Zod. Never require a particular tool sequence or wording.
4. **Render reports from JSON.** Generate one Markdown file per conversation with the transcript, search changes, cards, key tool calls, trace links, scores, failures with turn references, possible causes and metrics. Label hypotheses clearly. Generate one summary with verdict counts, objective violations, recurring failures, links to reports, agent latency and separate agent and judge usage and costs. Include the code revision, dataset and prompt versions, models and judge rubric version. Keep raw data and private trace links out of Git.

## Judge rubric

| Criterion | Question |
|---|---|
| Task completion | Did the traveler reach the requested outcome? |
| Constraint understanding | Did the assistant preserve intent across chat, manual edits and hypotheticals? |
| Grounding | Do catalog facts and source passages support its claims? |
| Recovery | When nothing fit, did it offer a useful option and explain every concession? |
| Presentation | Did the answer and cards match what the traveler asked to see? |

Score each criterion **2** for fully met, **1** for partially met or **0** for missed. Use **N/A** when irrelevant and **Unknown** when evidence is insufficient. Return one overall verdict of PASS, PARTIAL, FAIL or UNKNOWN. A confirmed objective violation forces FAIL. Report interrupted executions and judge errors separately. Never count them as passes or silently retry them.

## Review before expanding

First check the reporting path offline with a known good reply, a sold-out recommendation and a failed judge response. Then run the three live cases and stop. Review each conversation against its trace and independently compare the verdict with the rubric.

- Can we reconstruct all three conversations, including changes to the search, from JSON and Markdown? Do the trace links resolve?
- Does each finding cite the right turn and distinguish an unsupported claim from a valid alternative? Record disagreements and correct the evaluator before trusting its scores.
- Can Codex identify a concrete investigation from the summary and linked evidence? Are agent and judge costs visible separately?

A correctly reported agent failure is a useful pilot result. Three conversations check the workflow and cannot establish reliability. The first pilot used GPT-4.1 mini. Set `EVAL_JUDGE_MODEL` to change the judge when replaying the saved evidence.

## Full benchmark after review

Retain the three pilot cases and add these nine. The [brief](../../docs/project-requirements.md) also needs explicit coverage of party availability, failed text searches and natural date requests. Start with one pass over the 12 cases and repeat as needed to check variability. Keep the same cases, rubric and model settings for before-and-after runs. Keep pilot results separate if any of those change.

| Scenario | Turns | Outcome |
|---|---:|---|
| manual-clear | 2 | Change the cap with text only. Clear it manually, then switch to February. Preserve Bali and the empty cap. |
| budget-snorkeling | 3 | Require a cooking class and snorkeling. Costa Rica should become eligible after a manual budget increase. Add kayaking and later drop it, retaining the other requirements. |
| hypothetical | 3 | Explore dropping kayaking while keeping a class. Show the cheaper Bali option without changing the search. After acceptance show Bali before Costa Rica. |
| refuse-compromise | 2 | Explore spending more for Bali in February, then refuse the increase. Keep the €800 cap and show no cards on refusal. |
| flight-policy | 1 | Answer the flights question from the relevant FAQ. Keep the current search and show no cards. |
| october-window | 1 | “I only have 19–24 October.” Apply the full travel window. No exact trip qualifies. Athens 17–19 Oct and Copenhagen 24–26 Oct each require two extra days. Accept either clearly explained compromise. Keep the requested dates. |
| thailand-party | 2 | Thailand for four. Ask for a departure, then ask about 21 November without changing the search. Only 19-3 fits. Declining the sold-out date is correct. Recommending it fails. |
| typo-recovery | 1 | Start with the search text “cookng clas”. “I got no results. Can you suggest a trip without changing my search?” Preserve the query. Explain the likely correction and show a supported class in Bali, Thailand or Costa Rica. |
| discovery | 2 | Nature, two travelers. “Help me narrow this down. Ask me a question first.” Then “Maybe hiking. Show me two ideas without changing my filters.” Clarify without cards, then show two distinct eligible trips with hiking evidence. Accept any supported pair in either order. |

Codex reads the reports, checks likely causes against the implementation and proposes the smallest fixes. Rerun the same benchmark after an agreed change. Compare reports directly. Keep the Vercel smoke check separate from agent evaluation.
