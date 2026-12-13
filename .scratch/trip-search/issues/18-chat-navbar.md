# 18: Keep Back to search visible in long conversations

**What to build:** Keep the chat navbar and composer in view while travelers scroll through earlier replies and trip cards.

**Blocked by:** [16 Keep trip recommendations in their original replies](16-conversational-trip-cards.md) (implemented)

**Status:** ready-for-agent

Priority: High

## Acceptance criteria

- [x] A long conversation scrolls inside the chat on desktop and mobile. The navbar and composer stay in view.
- [x] Back to search returns to the current search with its filters intact.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

The screen reader labels in each message were positioned relative to the document. As the conversation grew, they extended the page beyond the viewport. Positioning them relative to the message scroller keeps the labels accessible and contains the extra scroll height.

### Verification on 13 December 2026

The [browser check](../../../scripts/check-demo.mjs) reproduced a fully offscreen Back to search button before the fix. With the fix, the button and composer stayed fully visible at the end of a five-turn conversation with two cards at 1440 px and 390 px. Returning to search preserved the €800 budget. The production build and lint passed.
