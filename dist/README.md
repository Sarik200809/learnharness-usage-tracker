# Usage — LearnHarness plugin

**See where your tokens go.** A dashboard of the models LearnHarness uses for you: tokens,
sessions and what it would all cost, by day, provider, model and session.

![Usage dashboard: total tokens, daily chart, token types and model breakdown](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-tokens-dark.png)

| Switch to cost | Hover any day for the numbers |
|---|---|
| ![Cost view](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-cost-dark.png) | ![Chart tooltip with each provider's tokens for one day](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-hover-dark.png) |
| **Follows your theme, light or dark** | **See and override model prices** |
| ![Light theme](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-tokens-light.png) | ![Model prices](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/settings-prices-dark.png) |
| **Choose what opens first** | **Fits narrow windows** |
| ![Settings](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/settings-dark.png) | ![Narrow window](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-narrow-dark.png) |

<sub>All screenshots use made-up sample data.</sub>

## What you can do

- **Track tokens or cost over time:** past 24 hours, 7, 30 or 90 days, or all time.
- **Compare providers and models.** Group the chart by provider, model or source, and click a
  name in the legend to hide or show it.
- **Find what used the most.** Break usage down by model, day or session, and click a session
  to open it.
- **See how much caching helps:** cached and uncached input, output, hit rate and estimated
  savings.
- **Filter** by teaching or practice, or by source: conversations, graph extraction,
  background jobs and other plugins.
- **Put a price on subscriptions.** ChatGPT, Claude Code and Copilot usage gets an estimate of
  what it would cost on the paid API, marked `≈`. OpenRouter calls use the charge OpenRouter
  reported, when LearnHarness saved one.
- **Watch it live.** The page refreshes after each turn while it's open.

## Private and free to run

- **Read-only.** It never changes your LearnHarness data.
- **Never calls a model**, so it costs nothing to run.
- **One network request.** With **Live prices** on (default), it downloads OpenRouter's public
  price list about once a day. No key, and nothing about you or your usage is sent. Turn it off
  in Settings to stay fully offline.

## Install

1. In LearnHarness (0.8.0 or newer), open **Settings → Community plugins → Browse**.
2. Find **Usage** (by Sarik) and click **Install**.
3. Turn **Usage** on, then open it from the sidebar.

**Updating:** in LearnHarness 0.9.0 or newer, click **Update now** or turn on **Automatic
updates** for Usage, then restart LearnHarness. Your settings and price overrides are kept.

Installing from a ZIP or git, or switching a hand-installed copy to the catalog:
[`docs/install.md`](https://github.com/Sarik200809/learnharness-usage-tracker/blob/main/docs/install.md).

## What is counted

| Source | From |
|---|---|
| Conversation | Every entry in a session's usage log (`ChatRecord.turns`): teaching/practice turns, side-chat answers and compaction summaries (LearnHarness logs all three there) |
| Graph extraction | Extractor + auditor stages of each run, chats and imported notes |
| Background jobs | `jobs/*.json` (research, PDF, visuals, demos…) |
| Plugins | Other plugins' `data/usage.jsonl` |

If a file format changes in an app update, that source is shown as *unavailable* instead
of breaking the page.

**Processed tokens** = fresh input + cache reads + cache writes + output (reasoning is part
of output), the same definition T3 Code uses.

## Cost

Subscription models (ChatGPT plan, Claude Code, Copilot, Grok) have no per-token price,
so the page shows an **API-equivalent** estimate, marked `≈`: what the same tokens would cost
on the matching API model. Prices come from, in order: your overrides (Settings → Model
prices), the LearnHarness model catalog, **live prices from OpenRouter**, then a dated
snapshot bundled in `src/backend/prices.snapshot.json`.
**OpenRouter** calls use the charge OpenRouter actually reported (LearnHarness saves it on
each chat message), since one model can be served by many providers at different prices.
OpenRouter calls without a saved charge, such as graph extraction, are estimated at the rate
your billed calls of the same model came out to.
Models with no price show `—`, never `$0`. Limits: no long-context/tiered pricing, the
1-hour cache-write premium is ignored, and old jobs that only stored totals are approximate.
Turn **Show API-equivalent cost** off in Settings to follow LearnHarness's own rule
(subscriptions have no dollar cost).

## Credits

Inspired by T3 Code's Usage page.

## Develop

```sh
npm run sdk -- "<authoring skill>/types"   # once (Settings → Community plugins → Download authoring skill)
npm install                                 # once: build/typecheck tools only
npm run check                               # typecheck + tests + build into dist/ + size budget
```

Architecture, data sources, pricing details and the preview page are in
[`docs/development.md`](https://github.com/Sarik200809/learnharness-usage-tracker/blob/main/docs/development.md); the full plan and decisions are in
[`spec/`](https://github.com/Sarik200809/learnharness-usage-tracker/blob/main/spec/00-overview.md) and progress in [`state.md`](https://github.com/Sarik200809/learnharness-usage-tracker/blob/main/state.md). Coding agents: start with
[`AGENTS.md`](https://github.com/Sarik200809/learnharness-usage-tracker/blob/main/AGENTS.md).

## License

[AGPL-3.0](https://github.com/Sarik200809/learnharness-usage-tracker/blob/main/LICENSE)
