# AI workflow

These sessions record the prompts, options explored and decisions behind the [trip search plan](../.scratch/trip-search/spec.md). For the original acceptance criteria, see the [hiring brief](../docs/project-requirements.md).

| Session | What to look for |
| --- | --- |
| [01 · Stack and setup](01.md) | Comparing Python and TypeScript, setting up Next.js and LangChain, and importing skills. |
| [02 · Agent configuration](02.md) | How we configured the [local issue tracker](../docs/agents/issue-tracker.md), [triage labels](../docs/agents/triage-labels.md) and [domain docs](../docs/agents/domain.md). |
| [03 · Trip search design](03.md) | How the design interview and a scripted prototype informed [trip comparison](../.scratch/trip-search/issues/08-trip-comparison.md), [streaming updates](../docs/adr/0001-stream-search-updates.md) and the [implementation tickets](../.scratch/trip-search/spec.md#implementation-tickets). |

The sessions capture the skills available at the time. For the current setup, see [AGENTS.md](../AGENTS.md), the [skill files](../.agents/skills/) and the [lockfile](../skills-lock.json).

We shortened local machine paths and updated repository links for publication.

## From plan to verification

The [implementation workflow](../.agents/skills/implement/SKILL.md) starts from a ticket and runs checks at the agreed test boundaries. The [review prompts](../.agents/skills/code-review/SKILL.md) separate standards from specification coverage. Each ticket records the checks and remaining gaps. To inspect the changes locally, run `git log --oneline --no-merges` and then `git show` with a commit ID.

| Decision | Implementation | Evidence |
| --- | --- | --- |
| Separate read-only exploration from accepted changes | `6fdc05b` and `b16e4ab` | [Streaming decision](../docs/adr/0001-stream-search-updates.md) and [compromise checks](../.scratch/trip-search/issues/06-chat-alternatives.md) |
| Keep evidence across manual edits | `f3f71f6` | [Activity verification](../.scratch/trip-search/issues/07-activity-evidence.md) |
| Compare trips without losing the conversation | `fd7282f` | [Comparison checks](../.scratch/trip-search/issues/08-trip-comparison.md) |
| Measure retrieval before tuning | `624e08a` | [Evaluation baseline](../docs/local-evaluations.md) and [demo replay](../docs/demo-checks.md) |

The [assistant prompt](../src/lib/agent/prompt.ts) and [tool definitions](../src/lib/agent/trip-tools.ts) describe the application agent. The [gateway settings](../src/lib/agent/gateway.ts) read credentials from the environment.
