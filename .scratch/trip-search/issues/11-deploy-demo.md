# 11: Publish a usage-limited Vercel demo

**What to build:** Provide a reviewable English demo with the configured model and simulated catalog, with bounded usage.

**Blocked by:** [08 Compare trips without losing the conversation](08-trip-comparison.md), [09 Measure search quality and agent behavior locally](09-local-evaluations.md)

**Status:** ready-for-agent

Priority: High

Target: Day 4

## Acceptance criteria

- [ ] Verify that the production build serves the actual app, that model credentials stay server-side and that per-turn caps and a deployment usage limit are active.
- [ ] Exercise search, a streamed refinement and zero-result recovery on the deployed URL. Check missing or unavailable model access leaves ordinary search usable.
- [ ] Record the working URL and limitations in the run instructions. Check the link from a reviewer’s perspective.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### [Ticket 16](16-conversational-trip-cards.md) follow-up

Check the revised chat and return to search on the deployed build.
