# 08: Compare trips without losing the conversation

**What to build:** Start with cards in chat and let travelers open comparison on demand. Use the approved interaction from the local branch `prototype/chat-comparison` at `f80b7e7` as a reference.

**Blocked by:** [05 Refine the current search through streaming chat](05-chat-refinements.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 3

## Acceptance criteria

- [ ] Show the engine’s first three matches inline, or fewer if fewer qualify. The assistant explains them. Comparison includes all matches in the same order.
- [ ] Use a side panel on desktop and a full-screen list on mobile. Compare trips and Back to chat preserve the current search, conversation and unsent message.
- [ ] Opening a card in either view shows eligible departures and the outbound trip link. Manual filter edits carry across both views.

## Tests to deliver

- [ ] Run a reproducible desktop and mobile journey with more than three matches. Type a draft, open comparison, edit a filter and return to chat. Confirm the draft and conversation survive, cards reflect the edit and no model call was made for it.
- [ ] Check one match and zero matches. Verify that only eligible departures appear in either view. Record results for development and production builds. Manual browser checks are acceptable in V1.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
