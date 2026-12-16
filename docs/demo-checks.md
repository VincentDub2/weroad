# Verify the hiring demo

## Submission checklist

Checked on 15 December 2026 against application commit `a78e846`.

- [x] [Clean checkout](../README.md#run-locally), development startup, lint, type checking and production build
- [x] Automated tests **147/147**, isolated PostgreSQL checks **17/17**
- [x] [Four hiring requirements](project-requirements.md#requirements) in Chromium, **9/9 desktop** and **9/9 mobile emulation**
- [x] [Public access and usage protection](#hosted-demo)
- [x] [Architecture decisions](choices.md), [evaluation results and limitations](local-evaluations.md)
- [x] [AI conversations](../ai-logs/README.md), screenshots and submission files reviewed for sensitive information
- [x] [Live coding rehearsal](#rehearse-a-small-ranking-change) in an isolated copy

## Scripted browser results

The [browser check](../scripts/check-demo.mjs) uses a local production build with scripted model replies, real streaming and real tools at 1440 × 900 and 390 × 664.

| Requirement | Observed at both widths |
| --- | --- |
| Start from current search | The first request carried Bali, January 2027, one traveler and €1,000. |
| Refine over several turns | February cost €929. Both months’ cards and a draft survived refresh. |
| Exclude unavailable departures | For four travelers in Thailand, only `19-3` qualified. Sold-out, closed and three-seat departures were excluded. |
| Recover from zero results | Bali at €800 exposed a €129 gap. The next request retained €800. |

## Hosted demo

The [public app](https://weroad-delta.vercel.app/) opened without sign-in. Max lowered the February Bali cap to €800. After a refresh, 35B accepted the requested increase to €929 but omitted the card. **Back to search** showed the departure. With chat disabled, the page recovered the same trip at both widths.

The [gateway key budget](https://vercel.com/docs/ai-gateway/observability-and-spend/budgets) is **$5 once**, shared with any local runs using that key. Requests already in flight can exceed the allowance. Once exhausted, model calls stop and manual search remains available.

## Reproduce the checks

After [setup](../README.md#run-locally), stop the dev server and leave port 3110 free. Install Playwright outside the project.

```sh
npm run build
browser_dir=$(mktemp -d)
npm install --prefix "$browser_dir" playwright@1.58.2
"$browser_dir/node_modules/.bin/playwright" install chromium
NODE_PATH="$browser_dir/node_modules" node --import tsx scripts/check-demo.mjs
```

## Switch models in one conversation

1. Set the [January Bali filters](../README.md#try-a-search). Ask Max for the cheapest departure.
2. Type “What was its price?” and switch to 35B between replies. The draft stays. Send it and check for €879.
3. Switch back to Max and ask for the departure date. Expect 20 January 2027.

## Inspect a search turn

Open **Developer panel → Inspect turn**. Ask “Switch to February 2027. Are flights included?” Check the saved date change and read-only FAQ lookup. Set €800 manually, then ask “What if I spent more?” The temporary search should preserve the cap.

## Conversation memory and New chat

| Action | Expected behavior |
| --- | --- |
| Refresh in the same tab | Session storage restores filters, cards and selected model. A conversation ID and HttpOnly cookie identify the server thread. |
| Reach 6,000 estimated history tokens | The selected model summarizes older history and retains about 2,000 recent tokens. [Measured overhead](local-evaluations.md#conversation-memory) |
| **New chat** | Delete the previous thread, keep filters and return to Max. **Retry cleanup** retries failed deletion. |
| **Reset** | Also clear the search. Closing a tab alone leaves stored checkpoints behind. |

### PostgreSQL and Vercel

Keep [configuration](../.env.example) server-side. Locally, `CHAT_CHECKPOINTER=auto` uses process memory without `DATABASE_URL`. After a restart, choose **New chat** if needed. Vercel Preview and Production require PostgreSQL for chat.

1. Configure separate databases or Neon branches and gateway credentials per environment. For Neon, use a pooled `DATABASE_URL` and direct `DATABASE_URL_UNPOOLED` for setup, both with `sslmode=verify-full`.
2. Run `npm run chat:setup` per database before traffic and after schema upgrades. Restart or redeploy. Run `npm run test:postgres` only against a test database.

## Optional Langfuse tracing

Set `LANGFUSE_BASE_URL` (HTTPS), `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`. Add `LANGFUSE_PROJECT_ID` for **Open trace**. Restart the server. Check the selected model and shared session ID across turns.

Only set `LANGFUSE_CAPTURE_CONTENT=true` for synthetic conversations. **chat-model → Raw → Input** includes history, tool results and schemas. Masking can miss personal data.

## Rehearse a small ranking change

In an isolated copy, test two equal-price departures in [browse.test.ts](../src/app/catalog/browse.test.ts). Give the later one more seats. Expect it to win in cheapest mode only.

Run `node --import tsx --test src/app/catalog/browse.test.ts`. In the [comparator](../src/app/catalog/browse.ts), change `price || date` to `price || b.seatsLeft - a.seatsLeft || date` and rerun. The submitted app keeps the original earliest-date tie-break.
