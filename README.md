# WeRoad trip finder

**[Try the live demo](https://weroad-delta.vercel.app/)** · [Architecture](docs/choices.md) · [Benchmark](docs/local-evaluations.md#final-model-comparison) · [AI workflow](ai-logs/README.md) · [Submission checklist](docs/demo-checks.md#submission-checklist)

Search 50 trips, refine the same filters in chat and compare departures with enough seats for everyone. Prices and availability are simulated.

[![Desktop search with dates, group size, budget and available trips](docs/images/search.png)](docs/images/search.png)

**From a cooking class in Bali to a specific departure** · [Chat](docs/images/chat.png) · [Mobile](docs/images/mobile.png)

<p>
  <a href="docs/images/chat.png"><img src="docs/images/chat.png" width="69%" alt="Qwen4 Max recommends Bali on 20–27 January for €879 and explains the day four cooking class"></a><a href="docs/images/mobile.png"><img src="docs/images/mobile.png" width="30%" alt="Mobile departure picker with three January options and €879 selected"></a>
</p>

## Try a search

Keep the reference date at **16 October 2026**. Use sample questions only. Public chat has a [limited budget](docs/demo-checks.md#hosted-demo). Manual search works independently.

| Action | What to check |
| --- | --- |
| Search Bali, 1–31 January 2027, one traveler, €1,000 | The cheapest departure is 20–27 January at €879. |
| Open chat and ask “Which trip includes a cooking class? Show me the best deal.” | The itinerary includes a class on day four. |
| “Change to February 2027.” | The cheapest option moves to 3–10 February at €929. |
| “Lower my cap to €800.” | No exact match. The alternative costs €129 more. The cap stays at €800. |

If chat omits a card, choose **Back to search → View departures** to check available dates.

## How it works

```mermaid
flowchart LR
  A["Page filters"] --> B["Shared search rules"]
  A --> C["Chat + history"]
  C -->|Explore| B
  C -->|Validated change| A
  B --> D["Eligible departures"]
```

Next.js runs the same availability checks in the browser and on the server. The agent can explore a different budget without saving it. [See how the architecture evolved](docs/choices.md#architecture-evolution).

## Why Qwen4 Max

Max passed **five more conversations** and kept Bali when the traveler changed months. It cost **$0.42 more across 25 turns** and added **2.70 seconds to the median response time**. Switch to 35B between replies to compare them in one thread.

[![Max vs 35B in 13 conversations each. Passes 8 vs 3, cost $0.4325 vs $0.0142, median 8.58 vs 5.88 seconds, p90 28.02 vs 10.61 seconds.](docs/images/model-comparison.svg)](docs/local-evaluations.md#final-model-comparison)

[Read the failure cases, scoring method and rerun instructions](docs/local-evaluations.md).

## Run locally

With Node.js 24, run the following commands and open [localhost:3000](http://localhost:3000).

```sh
npm ci
npm run dev
```

### Enable chat

Set `AI_GATEWAY_API_KEY` in an untracked `.env.local` and restart. Chat sends questions, history and filters to the model provider and can incur charges. The default limits per turn are 10 model calls, 20 tool calls and 60 seconds. [Example settings](.env.example) · [Memory and PostgreSQL](docs/demo-checks.md#conversation-memory-and-new-chat)

### Optional Langfuse tracing

[Configure server-side tracing](docs/demo-checks.md#optional-langfuse-tracing) only if needed. Use synthetic data for content capture.

## Verify the app

Stop the development server first. These checks need no credentials.

```sh
npm run lint
npm run typecheck
npm test
npm run eval
npm run build && npm start
```

[Hiring brief](docs/project-requirements.md) · [Implementation tickets](.scratch/trip-search/spec.md#implementation-tickets) · [Agent instructions](AGENTS.md) · [Skills](.agents/skills/) · [Assistant prompt](src/lib/agent/prompt.ts)
