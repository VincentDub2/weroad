# Multi-turn activity evaluations

Use the [sample catalog](../../samples/trips.json) as of 16 October 2026. Start each scenario with one traveler, no date restriction and no budget cap. Each row changes only the stated constraints. Compare catalog matches as a set. Score the current filters separately. For labeled replies, compare the cards in display order. Alternatives never count as exact matches.

## Evidence to check

These are labels for the cooking-class cohort. Other trips may offer snorkeling or kayaking.

| Trip | Cooking class | Snorkeling | Kayaking | Cheapest eligible departure |
|---|---|---|---|---|
| Bali (15) | Title | Unverified | Unverified | `15-9` · €879 |
| Thailand (19) | Day 4 highlight | Short description says “snorkeling” | Unverified | `19-3` · €1,519 |
| Costa Rica (13) | Day 4 highlight | Description says “snorkelling” | Day 4 highlight | `13-5` · €2,579 |

## 1. A manual budget increase exposes a retrieval miss

| Step | Action | Expected exact matches |
|---|---|---|
| 1 | Set the budget to €1,600 manually | All results respect the cap. No activity required yet. |
| 2 | “Only trips with a cooking class and snorkeling.” | Thailand |
| 3 | Raise the budget to €2,600 manually | Thailand and Costa Rica |
| 4 | “Kayaking is also a must.” | Costa Rica |
| 5 | Reduce the budget to €1,600 manually | None. Costa Rica is €979 over budget. Keep all three requirements. |
| 6 | “Drop kayaking, keep the other two.” | Thailand |
| 7 | Remove the budget manually | Thailand and Costa Rica |

At step 2, check that the agent receives evidence for both spellings of snorkeling across its search calls, including any reformulation. At step 3, Costa Rica must appear without another model call. Repeat with “snorkelling” in the traveler’s request.

## 2. A date change and a hypothetical search

| Step | Action | Expected exact matches in the current search |
|---|---|---|
| 1 | “I need both kayaking and a cooking class.” | Costa Rica, `13-5` |
| 2 | Set the travel window to 1–31 January 2027 manually | Costa Rica, `13-9` at €2,679 |
| 3 | “Would dropping kayaking give me cheaper options?” | Unchanged. The agent can mention Bali, `15-9`, as a hypothetical option. |
| 4 | “Yes, drop kayaking. Keep the cooking class.” | Bali and Costa Rica. January still applies. |
| 5 | Change the travel window to 1–30 November 2026 manually | Thailand, `19-3` |

The departure starting 29 December 2026 and ending 10 January 2027 fails the January travel window. No November trip should be lost because the first search required kayaking.

## 3. Verification stops before every candidate is checked

Use an isolated fixture for this regression check. Start with a required cooking class, a €1,600 cap and one traveler. Simulate an interrupted check with Bali verified, India reviewed without evidence of a class, and Thailand still unchecked. This tests the handling of partial results independently of BM25 recall.

| Step | Action | Expected outcome |
|---|---|---|
| 1 | Display the partial results | Show Bali only and say that checks are incomplete. Keep Thailand unchecked and India reviewed. |
| 2 | Change the travel window manually to 1–30 November 2026 | No verified exact matches. Keep the incomplete notice. Do not claim that no trips qualify or silently remove the class requirement. |
| 3 | Remove the travel window manually | Bali returns. Neither manual edit makes a model call. |
| 4 | Start a fresh session | No activity evidence or verification status carries over. |

Run once per fixture with a clean session and no paid calls. Fail on any unverified exact match, loss of a verified match that still qualifies, an unsupported claim of completeness, a model call on a manual edit or evidence leaking across sessions.

## Presentation decisions

In scenario 2, step 3 can recommend Bali (`15-9`) while Costa Rica remains the only match in the current search. In step 4, request Bali first and Costa Rica second. Check the displayed order independently of catalog ranking. A pure FAQ or an explicit text-only refinement should add no cards.

## Diagnose failures

Record the first stage that diverges from the expected result at each step.

- **Retrieval** — Did the relevant trip and passage reach the agent? Record first-query recall and cumulative recall after reformulations. For cooking classes, the denominator is all three labeled trips, even when only one fits the budget. For other activities, report coverage within the labeled cohort until the rest of the catalog is labeled.
- **Verification** — Did the agent identify supporting evidence for each mandatory activity on the same trip? Include India’s cooking show as a negative example for a required class.
- **State** — Did manual edits make zero model calls? Did an unrelated constraint change, or did an exploratory query overwrite the current search?
- **Filtering** — Did the right trips survive, with their cheapest eligible departures? Did the app keep alternatives separate when no exact matches remained?
- **Presentation** — Did the assistant show cards when requested, using the intended departures and order? Did it leave text-only replies free of cards?

Run these conversations against the application-managed search. If the optional state comparison goes ahead, repeat them against reconstruction from conversation history and manual edits. These are expected outcomes for the evaluation suite, not measured results.
