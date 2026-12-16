# 11: Publish a usage-limited Vercel demo

**What to build:** Provide a reviewable English demo with the configured model and simulated catalog, with bounded usage.

**Blocked by:** [08 Compare trips without losing the conversation](08-trip-comparison.md), [09 Measure search quality and agent behavior locally](09-local-evaluations.md)

**Status:** ready-for-agent

**Resolution** — Completed on 15 December 2026.

Priority: High

Target: Day 4

## Acceptance criteria

- [x] Verify that the production build serves the actual app, that model credentials stay server-side and that per-turn caps and a deployment usage limit are active.
- [x] Exercise search, a streamed refinement and zero-result recovery on the deployed URL. Check missing or unavailable model access leaves ordinary search usable.
- [x] Record the working URL and limitations in the run instructions. Check the link from a reviewer’s perspective.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### [Ticket 16](16-conversational-trip-cards.md) follow-up

The [hosted check](../../../docs/demo-checks.md#hosted-demo) verified the [public demo](https://weroad-delta.vercel.app/), a live budget change, refresh, model switch and return to search. With chat disabled in the browser, accepting the €129 increase restored the February Bali trip at both widths.

The server uses the [per-turn limits](../../../README.md#enable-chat). Vercel confirmed an active, non-renewing $5 budget on the API key used for the live turns. The public check found no credentials in the sampled client responses.
