# 32 — Cite FAQ articles with inline references

**Status:** ready-for-agent

**Blocked by:** [31 Inline trip references](31-inline-trip-references.md)

Travelers should receive a natural answer to a policy question, including when they also ask for a trip. A citation links to an article retrieved for this turn. It cannot certify every claim in the answer.

## Acceptance criteria

- [x] Return a short reference such as `f1` from `searchFaqs`. Keep the title, body and destination available to the model. The server owns the source URL.
- [x] Accept `[faq:f1]` anywhere using the existing streaming parser, including across chunks. Resolve only current-turn FAQ results and emit distinct sources through the existing links. Keep trip validation, placement and search state independent.
- [x] Stream ordinary text immediately. Remove the initial citation requirement, mixed-answer marker, exact-title and verbatim fallbacks. Missing, invalid or incomplete citations must not replace the answer, invent a source, trigger a retry or suppress a valid card.
- [x] Preserve the visible answer in conversation memory. Keep the existing UI. Change only FAQ instructions so the agent uses retrieved evidence, cites it and expresses uncertainty when evidence is insufficient.
- [x] Verify streamed text, source links, invalid references, mixed replies and follow-up history through the existing agent and chat tests. Update existing fixtures and docs.

## Targeted evaluation

Run one live trial per case on ticket 31 and on this change. Use the existing model, Luna judge, limits, Langfuse tracing and reports. Keep raw results local. No full benchmark.

| Conversation | Expected outcome |
|---|---|
| Flights included | Return international flights are excluded. Link FAQ 1. |
| Japan power plugs | Explain types A and B. Link Japan FAQ 39. |
| Helicopter in a booking | Acknowledge insufficient information without inventing policy. |
| Change Bali to February and answer about flights | Apply February, preserve other filters and cite FAQ 1. |
| Show Bali and answer about teleportation | Show an eligible Bali card and acknowledge uncertainty. |
| Flight inclusion and group coordination | Explain both topics with FAQs 1 and 6. |
| Follow-up on flights | Interpret the follow-up in context. Cite FAQ 6 from fresh evidence. |

Review factual support, citations, malformed references, correct search changes, cards and latency. Record limitations of the judge and any cases where the model skips retrieval.

## Comments

Keep the two validation paths independent. No generic registry, rendering framework or unrelated prompt tuning.

Implemented on `experiment/32-faq-references` after the separate commits for tickets 30 and 31. The targeted suite runs with `npm run eval:faq -- <run-name>` and the existing judge command. See the [evaluation instructions](../../../docs/local-evaluations.md#check-faq-answers-and-citations).

Both versions scored 3 passes, 2 partials and 2 failures. The February refinement and flight answer improved from FAIL to PASS. The helicopter answer regressed from PASS to FAIL. Expected link coverage rose from 4/6 to 5/6 supported turns. All 16 traces were checked. The local comparison is in `eval-results/faq-32/comparison.md`.

Lint, type checking, 154 tests, 40 offline trials, the production build and 16 browser checks passed. Post-run display cleanup was verified by replaying the eight revised outputs. No additional live campaign was run.
