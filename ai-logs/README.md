# AI workflow

## From plan to verification

We adapted [Matt Pocock’s AI Hero skills](https://aihero.dev/skills) to turn the [WeRoad brief](../docs/project-requirements.md) into small, testable changes.

```mermaid
flowchart LR
  A[Requirements] --> B[Spec] --> C[Tickets] --> D[Implement] --> E[Verify]
  E -->|Fix and retest| D
```

| Skills | How we used them |
| --- | --- |
| [grill-with-docs](../.agents/skills/grill-with-docs/SKILL.md) · [prototype](../.agents/skills/prototype/SKILL.md) | We defined what counts as an [available departure](../GLOSSARY.md) and compared two clickable search layouts. |
| [to-spec](../.agents/skills/to-spec/SKILL.md) | We reviewed the [specification](../.scratch/trip-search/spec.md) against the brief and agreed on user stories and acceptance checks. |
| [to-tickets](../.agents/skills/to-tickets/SKILL.md) | We reviewed the [first 15 tickets](03.md#1-proposed-implementation-tickets) together, identifying dependencies and tests for each. |
| [implement](../.agents/skills/implement/SKILL.md) · [tdd](../.agents/skills/tdd/SKILL.md) | We started with [availability and FAQ answers](05.md) in parallel and used tests to guide implementation. |
| [code-review](../.agents/skills/code-review/SKILL.md) · [agent-evals](../.agents/skills/agent-evals/SKILL.md) | We checked requirements and code quality separately, replayed [browser journeys](../docs/demo-checks.md) and [compared live replies](../docs/local-evaluations.md#final-model-comparison) for quality, cost and latency. |

## Conversation logs

| Session | What to look for |
| --- | --- |
| [01 · Stack and setup](01.md) | Comparing Python and TypeScript, setting up Next.js and LangChain, and importing skills. |
| [02 · Agent configuration](02.md) | How we configured the [local issue tracker](../docs/agents/issue-tracker.md), [triage labels](../docs/agents/triage-labels.md) and [domain docs](../docs/agents/domain.md). |
| [03 · Trip search design](03.md) | How the design interview and a scripted prototype informed [trip comparison](../.scratch/trip-search/issues/08-trip-comparison.md), [streaming updates](../docs/adr/0001-stream-search-updates.md) and the [implementation tickets](../.scratch/trip-search/spec.md#implementation-tickets). |
| [04 · Requirements](04.md) | Moving the brief and preparing the first workflow logs. |
| [05 · First implementation](05.md) | Parallel work on availability and FAQ answers, review feedback and the date picker. |
| [06 · Verification](06.md) | Evaluations, deployment, tracing and experiments with state and spelling. |
| [07 · Conversation design](07.md) | Inline cards, tool limits, tracing, checkpoints and summarization. |
| [08 · Evaluation and agent design](08.md) | Building the benchmark, testing a shorter prompt, simplifying keyword search and [comparing the two Qwen models](08.md#benchmark-failures-and-model-comparison). |
| [09 · Chat experience](09.md) | Keeping the input in place while chat loads, [suggesting editable questions](09.md#showing-search-criteria-and-editable-suggestions), rendering Markdown and checking a Tailwind error. |
| [10 · Final review and submission](10.md) | Checking the hiring brief, protecting the public demo, comparing models and documenting the development workflow. |

The conversations retain their original wording and historical decisions. We shortened machine paths, repaired links and removed email addresses, private links and identifiers. Three screenshots showing browser tabs or trace details are omitted. For the current setup, see [AGENTS.md](../AGENTS.md), the [skills](../.agents/skills/) and the [lockfile](../skills-lock.json).

## Implementation history

The [tickets](../.scratch/trip-search/issues/) record checks and remaining gaps. Use `git show <commit>` to inspect a change.

| Decision | Implementation | Evidence |
| --- | --- | --- |
| Separate read-only exploration from accepted changes | `6fdc05b` and `b16e4ab` | [Streaming decision](../docs/adr/0001-stream-search-updates.md) and [compromise checks](../.scratch/trip-search/issues/06-chat-alternatives.md) |
| Keep evidence across manual edits | `f3f71f6` | [Activity verification](../.scratch/trip-search/issues/07-activity-evidence.md) |
| Compare trips without losing the conversation | `fd7282f` | [Comparison checks](../.scratch/trip-search/issues/08-trip-comparison.md) |
| Measure retrieval before tuning | `624e08a` | [Evaluation baseline](../docs/local-evaluations.md) and [demo replay](../docs/demo-checks.md) |

The [assistant prompt](../src/lib/agent/prompt.ts) and [tool definitions](../src/lib/agent/trip-tools.ts) describe the application agent. The [gateway settings](../src/lib/agent/gateway.ts) read credentials from the environment.
