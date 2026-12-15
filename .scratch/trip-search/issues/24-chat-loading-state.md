# 24 — Keep the chat input in place while checking availability

**Status:** ready-for-agent

**Blocked by:** None

When a traveler selects **Refine your search in chat**, the input appears at the bottom of the panel. It jumps toward the center when the welcome text appears. Reserve the final layout immediately and use the shadcn/ui Skeleton component to show progress during slower availability checks.

## Acceptance criteria

- [x] The chat header appears immediately. **Back to search** works while the check is pending and preserves the current search.
- [x] In an empty chat, reserve space for the welcome title and subtitle from the first render. Keep the input in its final position on desktop and mobile.
- [x] Show skeletons in the reserved space only if the check is still pending after 150 ms. Faster checks finish without flashing placeholders.
- [x] Keep the loading status accessible to screen readers. Disable typing and sending until chat is available.
- [x] When the check succeeds, replace the placeholders with the welcome text without moving the input. If chat is unavailable or the request fails, clear the placeholders and show the existing message.
- [x] Reopening a conversation keeps its messages, trip cards and draft visible throughout the check. Skip the welcome skeletons in conversations with messages.

## Verification

In the [browser check](../../../scripts/check-demo.mjs), hold the response to `GET /api/chat` at desktop and mobile widths. Compare the input’s vertical position before the skeletons appear, while they are visible and after releasing a successful response. Also cover a fast response, an unavailable or failed check, and closing and reopening chat during a pending check.

## Comments

On 15 December 2026, a local Playwright check with a delayed availability response reproduced an upward shift of 282.5 px at 1280 × 844 and 254.5 px at 390 × 844. The relevant component is [TripAssistant](../../../src/components/trip-assistant.tsx).

### Verification on 15 December 2026

The input stayed at 444.5 px from the top on desktop and 472.5 px on mobile at the two sizes above. Its position stayed the same before, during and after the skeletons appeared. Playwright found no placeholders at 149 ms and both at 150 ms. Fast responses, unavailable chat, failed requests, interrupted checks and reopening a conversation with a draft and trip cards passed on both viewports in the demo suite.

The production build, lint, type checking and all 130 unit tests passed.
