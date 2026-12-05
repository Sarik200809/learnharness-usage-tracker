# Developing the Usage plugin

How the plugin is put together and how to work on it. For what it does from a user's point
of view, see the [README](../README.md). For the LearnHarness plugin API itself, see the
authoring skill (**Settings → Community plugins → Download authoring skill**): its
`SKILL.md`, `docs/plugin-authoring.md` and `docs/plugin-api/`.

This guide is the short version. The original plan, with the reasoning behind each
decision, is in [`spec/`](../spec/00-overview.md); current status is in [`state.md`](../state.md).

## Setup

```sh
npm run sdk -- "<authoring skill>/types"   # once: copy the type-only SDK into .sdk/
npm install                                 # once: build/typecheck tools only
npm run check                               # typecheck + tests + build + size budget
```

`npm run sdk` also reads the path from `LEARNHARNESS_SDK` if you don't pass one.

Work directly in `<plugins-directory>/usage-tracker/` (the directory is shown in
**Settings → Community plugins**). `npm run build` writes straight into `dist/`, which is what
LearnHarness loads. After a build, **restart LearnHarness**: Refresh only discovers new
packages, it doesn't reload code that's already running.

| Command | What it does |
|---|---|
| `npm run check` | typecheck + tests (also under three time zones) + build + size check. Must pass before a PR |
| `npm test` | unit tests (`node --test`, TypeScript run directly by Node) |
| `npm run build` | bundle `src/` into `dist/` |
| `npm run package` | build, then zip `usage-tracker/dist/` into `release/` for a GitHub release |
| `npm run preview` | build `dev/preview.js` for the fixture page |
| `npm run serve` | serve the plugin folder on `127.0.0.1:4317` for the preview page |
| `node dev/serve.mjs --live` | same, plus the real backend reading your LearnHarness data (read-only) |
| `node dev/inspect.mjs [range]` | print the report built from your real data, read-only |

`dev/inspect.mjs` and `--live` read `~/.config/LearnHarness/data` by default; set `LH_DATA` to
point them elsewhere. In live mode the backend's own files go to a temp folder.

## Rules

- **Never call models.** No `ctx.inference.stream/complete`, agents or workers. Only
  `ctx.inference.catalog()` (for prices).
- **Read-only on LearnHarness data.** Write only under the plugin's own `data/`
  (`ctx.dataDirectory`), never `usage.jsonl`, `agents/` or `tasks/` in there.
- **One network request:** OpenRouter's public model list, only while *Live prices* is on.
  Nothing about the user is sent.
- Type-only imports from `learnharness-plugin-api`. No private host imports, no React, no
  runtime dependencies. Never put data into `innerHTML`.
- TypeScript **erasable syntax only** (Node runs the sources directly): no enums,
  namespaces or parameter properties.
- CSS classes start with `.ut-`. Colors come from host tokens or the `--ut-*` variables below.
- **No personal data in the repo.** Fixtures, screenshots and tests use made-up data only.
  Never commit anything from a real `~/.config/LearnHarness/data`.

## Architecture

```
LearnHarness host
  │ ctx.learning (sessions, graph files)   ctx.events (turn-settled, …)
  ▼
backend/ (Node, CommonJS bundle)
  store.ts ── sources/learning.ts, sources/files.ts → UsageEvent[] (cached per item)
  price-resolver.ts + online-prices.ts → price per model
  index.ts ── handlers ── core/report.ts (pure) → Report
  │ ctx.call / "usage-changed" notifications
  ▼
frontend/ (browser, ES module bundle)
  main.ts → page.ts (dashboard) + settings.ts (settings page)
```

- `src/core/` is pure logic with no clock, file system or host access. Everything it needs
  comes in as arguments, so it is fully unit-tested.
- `src/core/types.ts` is the contract between backend and frontend. Backend, frontend, the
  dev preview and tests all depend on it.
- The backend does the heavy work (reading files, pricing, aggregating); the frontend only
  draws the `Report` it gets back.

### File layout

| Path | Contents |
|---|---|
| `src/core/` | types, token sums, time buckets, cost math, report building, formatting, validation |
| `src/backend/index.ts` | `activate()`: handlers, live sync, settings/prices storage |
| `src/backend/store.ts` | `EventStore`: turns host records into `UsageEvent`s and caches them |
| `src/backend/sources/` | readers for each data source |
| `src/backend/price-resolver.ts` | price lookup order (below) |
| `src/backend/online-prices.ts` | OpenRouter fetch, parse and cache |
| `src/backend/prices.snapshot.json` | bundled fallback prices with a date |
| `src/backend/aliases.default.json` | subscription model → API model used for its estimate |
| `src/frontend/` | view, settings page, components (chart, legend, breakdown, …) |
| `dev/` | fixture preview page, fake data, theme presets, inspect tool |
| `tests/` | unit tests |
| `scripts/` | build, size check, SDK copy, release zip |

## Messages

Frontend → backend calls (`ctx.call(name, input)`):

| Handler | Input | Returns |
|---|---|---|
| `report` | `ReportQuery` (range, metric, groupBy, sources, kind, breakdown, limit) | `Report` |
| `refresh` | — | `{ revision }` after dropping all caches |
| `settings.get` | — | `Settings` plus `readOnly` |
| `settings.set` | partial `Settings` | merged `Settings` |
| `prices.get` | — | `PricesPayload` (one row per model seen, plus live-price status) |
| `prices.set` | `{ overrides?, aliases? }` (null removes) | `PricesPayload` |
| `prices.refreshOnline` | — | `PricesPayload` after fetching OpenRouter now |

Inputs are validated in the backend and bad ones throw a readable `Error`. `settings.set` and
`prices.set` run one at a time so two quick saves can't overwrite each other.

Backend → frontend: the `usage-changed` notification (`{ hint }`). Open pages reload their
data when they get it, and also on `onResync`.

## Data

Each source becomes `UsageEvent`s (see `types.ts`): a model, a time, and one or more calls
with token counts.

| Source | Read from | API |
|---|---|---|
| Conversation | `ChatRecord.turns` of every session: teaching/practice turns, side-chat answers, compaction summaries; provider-billed costs from `ChatRecord.messages` | public (`ctx.learning`) |
| Graph extraction | extractor and auditor stages of each run, for chats and imported notes | public, plus `sources.json` |
| Background jobs | `jobs/*.json` | files, shape-checked |
| Plugins | other plugins' `data/usage.jsonl` (host-priced lines keep the host's cost) | files, shape-checked |

Files outside the public API are shape-checked (`core/validate.ts`). If a format changes in
an app update, that source shows as *unavailable* instead of breaking the page. Symlinks out
of the learning-data folder are never followed.

Derived numbers:

- **Processed tokens** = fresh input + cache reads + cache writes + output (reasoning is part
  of output). Same definition as T3 Code.
- A token field missing on every call stays "not reported"; otherwise a missing field counts as 0.
- Time buckets are in **local time**: hours for 24h, days for 7d/30d/90d, weeks (Monday
  start) for long "all" spans. DST days are 23 or 25 hours long, never dropped or doubled.
  Tests run under several time zones for this reason.
- Charts show the top series and fold the rest into "Other".

## Pricing

Subscription models (ChatGPT plan, Claude Code, Copilot, Grok) have no per-token price, so
they get an **API-equivalent** estimate, marked `≈`. Lookup, first hit wins:

1. **Override** from Settings → Model prices (exact key, else any route of the same product:
   `openai-chatgpt:x` and `chatgpt:x` are one model).
2. **LearnHarness catalog** (`ctx.inference.catalog()`, cached 60 s). For subscription models
   an all-zero catalog price means "included in the plan" and is skipped.
3. **Live price** from OpenRouter (API models only, when *Live prices* is on).
4. **Bundled snapshot** (API models only).
5. Otherwise the same chain for the model's **alias target** (subscription model → its API
   model, from `aliases.default.json` plus user edits).

For `openrouter:*` models, step 3 (live) is tried before step 2: the catalog ships with the
app and can show a stale or discounted single-provider rate.

**Provider-billed cost.** For OpenRouter calls pi-ai saves the real charge on the chat message
(`usage.cost.total` with `totalFromProvider: true`, in `ChatRecord.messages`). The store joins
each turn step to its message by model and the four token counts and stores it as
`CallTokens.costUsd`; such a call costs exactly that. Per model, billed ÷ estimated over calls
with both (3 or more) gives a **billed ratio** that scales the estimate of that model's calls
with no billed cost (extraction runs, jobs, older turns). Details in
[`spec/01-data-and-sync.md`](../spec/01-data-and-sync.md) §4.

No price → `—` in the UI, never `$0`. The origin of every price (override, catalog, online,
alias, snapshot, recorded, none) is shown on the prices page.

**OpenRouter prices** (`online-prices.ts`): a plain GET of
`https://openrouter.ai/api/v1/models`, no key. Model ids are matched as `vendor/<letters and
digits only>` (so `claude-opus-5-5` matches `claude-opus-5.5`), with a few provider renames
(`xai` → `x-ai`, `mistral` → `mistralai`, `meta` → `meta-llama`). Variant ids (`:free`, …),
"varies" (-1), empty and all-zero prices are skipped. Fetched in the background at most once
a day (retry after an hour on failure, 20 s timeout) and saved to
`data/cache/online-prices-v1.json`, so restarts and offline use keep the last copy.

Limits: no long-context/tiered pricing, the 1-hour cache-write premium is ignored, and old
jobs that only stored totals are approximate.

## Caching and live sync

- `EventStore` caches events per item and only rebuilds what changed: session `updatedAt`
  plus the chat file's mtime/size, other files' mtime/size. One rebuild runs at a time.
  Toolbar refreshes within 5 s reuse the last scan.
- The cache is saved to `data/cache/events-v1.json` so a restart doesn't re-read everything.
- Host events (`turn-settled`, `record-changed`, `compaction-changed`, `jobs-changed`, …) mark
  the store dirty and send `usage-changed`, debounced by 1.5 s.

## Plugin data

Everything lives under `ctx.dataDirectory` (`<plugins-directory>/usage-tracker/data/`), written
atomically (temp file → fsync → rename):

| File | Contents |
|---|---|
| `settings.json` | defaults for range/metric/grouping/breakdown, API-equivalent and live-price toggles |
| `prices.json` | price overrides and alias edits |
| `cache/events-v1.json` | event cache (safe to delete) |
| `cache/online-prices-v1.json` | last OpenRouter price list (safe to delete) |

Files carry a `version`. A file from a newer plugin version is loaded read-only instead of
being overwritten.

## UI rules

- Use LearnHarness's theme tokens (`--background`, `--foreground`, `--muted-foreground`,
  `--border`, `--font-ui`, …) so every preset theme works. `dev/themes.ts` has all presets for
  checking.
- Plugin colors are CSS variables on `.ut-root`, with a light-mode set under `.light .ut-root`:
  - `--ut-s1` … `--ut-s8`, `--ut-s-other`: series palette for charts and legends. Providers
    have pinned slots (`core/providers.ts`).
  - `--ut-t-input`, `--ut-t-cache-read`, `--ut-t-cache-write`, `--ut-t-output`: token types
    (Tokyo Night colors).
- Every interactive control gets an explicit `:focus-visible` ring.
- Font sizes: 11px small text, 12.5px body, 32px hero number.
- Layout adapts with container queries on `.ut-root` (container name `ut`), not the window width.
- Settings rows use `ctx.ui.mountSettingsRows` where possible; the Model prices sub-page is
  custom DOM built with `textContent`, never `innerHTML`.

## Preview without LearnHarness

```sh
npm run preview && npm run serve
# open http://127.0.0.1:4317/dev/preview.html
```

URL parameters: `fixture=` (`showcase`, `two-subscriptions`, … from `dev/fixtures.ts`),
`theme=` (a preset from `dev/themes.ts`), `width=`, `view=settings`, `bare=1` (no frame, for
screenshots), `live=1` (with `--live`).

README screenshots are taken from the `showcase` fixture and saved in `docs/screenshots/`.

## Releasing

Users install and update through LearnHarness's **community catalog** (0.8.0+:
Settings → Community plugins → Browse). The catalog feed, `https://learnharness.ai/community-plugins.json`,
is kept by the LearnHarness website maintainer. It pins every release by version, tag, ZIP
name and SHA-256, and the app offers **Update** only after a new entry is listed. So a
release is two steps: publish it on GitHub, then ask for the catalog entry.

1. Bump `version` in `manifest.json`, `package.json` and `package-lock.json`, and add a
   `## <version>` section to `CHANGELOG.md` (it becomes the release notes). Keep
   `minAppVersion` unless the plugin needs a newer app: the catalog entry must match it.
2. `npm run check`, commit (including the rebuilt `dist/`, which is committed so a plain clone
   installs without a build) and merge to `main`.
3. On an up-to-date, clean `main`: `npm run release -- --dry-run`, then `npm run release`.
   It re-runs the check, builds the ZIP (`usage-tracker/dist/…` layout, fixed timestamps so
   the same build gives the same bytes), tags `v<version>`, creates the GitHub release with
   the ZIP, checks GitHub's digest against the local SHA-256, and prints the catalog entry
   (also saved to `release/catalog-entry-<version>.json`).
4. Send that entry to the catalog maintainer (LearnHarness issue or Discord) so the new
   version is listed.

Never replace or re-upload a published ZIP: its checksum is pinned in the catalog, and a
changed file makes installs fail. Fix a bad release with a new version instead.

Catalog rules that matter here (LearnHarness `docs/plugin-authoring.md`,
`src/core/community-catalog.ts`): the tag is `<version>` or `v<version>`; the asset is a
plain ZIP up to 16 MiB with files at the root or under `usage-tracker/dist/`; the manifest's
`id`, `version`, `apiVersion` and `minAppVersion` must equal the entry's; the README is read
from the tag's commit, so screenshot links must be repository-relative PNG/JPEG files.

The build turns relative links in `dist/README.md` into absolute GitHub links (from
`repository` in `package.json`), so the README inside the zip still shows its screenshots.
