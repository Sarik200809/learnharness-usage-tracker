# Usage — LearnHarness plugin

A dashboard of LearnHarness's **own** model usage: processed tokens, sessions and
API-equivalent cost by day, provider, model and session. Inspired by T3 Code's Usage page,
styled with LearnHarness's theme tokens.

![Usage page with sample data](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-tokens-dark.png)

<sub>Screenshot uses made-up sample data (`showcase` fixture in `dev/fixtures.ts`).</sub>

- **Read-only.** It reads saved sessions, graph-extraction runs, background jobs and other
  plugins' `usage.jsonl`. It never changes LearnHarness data and **never calls a model**,
  so it costs nothing to run.
- **Live.** The page refreshes after each turn while it is open.
- **One network request.** With **Live prices** on (default), the backend downloads
  OpenRouter's public price list (`openrouter.ai/api/v1/models`) about once a day. No key,
  and nothing about you or your usage is sent. Turn it off in Settings to stay fully offline.

## Install

### From the community catalog (recommended)

Needs LearnHarness **0.8.0** or newer.

1. Open **Settings → Community plugins** and turn community plugins on if you haven't.
2. Click **Browse**, find **Usage** (by Sarik) and click **Install**. LearnHarness downloads
   this repository's release ZIP and checks it against the catalog's checksum.
3. Plugins install switched off: enable **Usage**, then open it from the sidebar.

**Updating:** when a new version is in the catalog, Browse shows **Update** on Usage.
Disable Usage, click **Update**, restart LearnHarness, then enable it again. Your settings
and price overrides (`usage-tracker/data/`) are kept. A new version reaches the catalog once
its maintainer lists the release, so it can show up there a little after it appears on
GitHub.

**Already installed by hand?** The catalog only installs over an empty spot and only
updates copies it installed itself. To switch: close LearnHarness, move
`<plugins directory>/usage-tracker/data/` somewhere safe, delete the `usage-tracker` folder,
start LearnHarness and install from Browse, then put `data/` back (with Usage disabled) and
restart before enabling it.

### By hand

1. Download `usage-tracker-<version>.zip` from the latest
   [release](https://github.com/Sarik200809/learnharness-usage-tracker/releases/latest).
2. In LearnHarness, open **Settings → Community plugins** and copy the plugins directory path.
3. Extract the zip into that directory. You should end up with
   `<plugins directory>/usage-tracker/dist/manifest.json`.
4. Click **Refresh**, enable **Usage**, and open it from the sidebar.

No Node or npm needed. Or clone it straight into the plugins directory (the built `dist/` is
committed, so there's no build step):

```sh
git clone https://github.com/Sarik200809/learnharness-usage-tracker.git "<plugins directory>/usage-tracker"
```

To update a copy installed by hand, replace the `usage-tracker/dist/` folder (or
`git pull`), then restart LearnHarness. Keep `usage-tracker/data/`.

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

## Screenshots

All screenshots use made-up sample data.

| | |
|---|---|
| ![Cost view](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-cost-dark.png) | ![Chart tooltip](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-hover-dark.png) |
| ![Light theme](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-tokens-light.png) | ![Model prices](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/settings-prices-dark.png) |
| ![Settings](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/settings-dark.png) | ![Narrow window (top of the page)](https://raw.githubusercontent.com/Sarik200809/learnharness-usage-tracker/main/docs/screenshots/usage-narrow-dark.png) |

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
