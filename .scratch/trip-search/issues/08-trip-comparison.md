# 08: Compare trips without losing the conversation

**What to build:** Start with cards in chat and let travelers open comparison on demand. Use the approved interaction from the local branch `prototype/chat-comparison` at `f80b7e7` as a reference.

**Blocked by:** [05 Refine the current search through streaming chat](05-chat-refinements.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 3

## Acceptance criteria

- [x] Show the engine’s first three matches inline, or fewer if fewer qualify. The assistant explains them. Comparison includes all matches in the same order.
- [x] Use a side panel on desktop and a full-screen list on mobile. Compare trips and Back to chat preserve the current search, conversation and unsent message.
- [x] Opening a card in either view shows eligible departures and the outbound trip link. Manual filter edits carry across both views.

## Tests to deliver

- [x] Run a reproducible desktop and mobile journey with more than three matches. Type a draft, open comparison, edit a filter and return to chat. Confirm the draft and conversation survive, cards reflect the edit and no model call was made for it.
- [x] Check one match and zero matches. Verify that only eligible departures appear in either view. Record results for development and production builds. Manual browser checks are acceptable in V1.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification

Ran [the browser journey](08-comparison-browser.mjs) against both `next dev` and `next start` with Node.js 24.22.3 and Playwright Chromium. Both modes passed at 1440 × 900 desktop and 320 × 640 emulated mobile.

- The streamed €1,500 refinement showed the first three of 30 ordered matches inline and all 30 in comparison. A manual €500 edit recalculated to 11 matches in comparison and updated the three inline cards. Returning to chat and refreshing the tab preserved the conversation, filters and draft. Reset cleared them.
- Desktop kept chat beside comparison. Mobile opened a full-screen list with an **Edit filters** disclosure. **Back to chat** returned focus to **Compare trips** on both.
- Opening a multi-departure trip from each view showed only the eligible departure IDs in the expected order, selected the cheapest by default, supported choosing another departure and showed the original trip link.
- The February 2027 Bali search under €1,000 showed the sole eligible 3–10 February departure in both views. Lowering the cap to €800 showed zero matching cards and the separate €129-over-budget alternative in both views. The date picker worked from comparison.
- Each desktop and mobile run made one chat POST and two fixture gateway calls for the streamed refinement. The view switches and manual edits added zero model calls. A separate mobile production check confirmed browsing and comparison worked with an empty gateway key.
- `npm test` passed all 48 tests. `npm run lint`, `npm run typecheck` and `npm run build` passed. The fixture verifies app behavior and streamed tool results. Live model wording and physical mobile devices were outside the run.

### Run it again

In the application worktree with dependencies installed and Node.js 24, start development with the local gateway address. The browser script starts and stops that gateway on port 13108.

```sh
export AI_GATEWAY_API_KEY=ticket08-fixture
export AI_GATEWAY_BASE_URL=http://127.0.0.1:13108/v1
export AI_GATEWAY_MODEL=fixture
npm run dev -- --port 3108
```

In a second terminal at the worktree root, install Playwright outside the app and run the journey.

```sh
ticket08_playwright="$(mktemp -d)"
npm install --prefix "$ticket08_playwright" playwright
"$ticket08_playwright/node_modules/.bin/playwright" install chromium
NODE_PATH="$ticket08_playwright/node_modules" node .scratch/trip-search/issues/08-comparison-browser.mjs
```

For production, stop development and run `npm run build` followed by `npm run start -- --port 3108` with the same fixture environment. Repeat the browser command.

### [Ticket 16](16-conversational-trip-cards.md) follow-up

The comparison layout and its browser script are historical. The current demo checks cards in their original replies.
