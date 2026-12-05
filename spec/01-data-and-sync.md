# 01 · Data and sync

Where usage comes from, how it becomes one list of events, how it is priced, cached
and kept live. All reading happens in the **backend** (Node). The frontend only gets
finished reports.

## 1. Sources

| Source id | Where | API status | Record → events |
|---|---|---|---|
| `conversation` | `ctx.learning.listSessions()` + `getSession(id).turns[]` (`TurnUsage`) | Public | One event per turn. `steps[]` are its calls. |
| `extraction` | `getSession(id).extractions[]` (`ExtractionRunUsage`) and `ctx.learning.readGraphFile("sources.json")[].extractions` (`NotesSource`) | Public | Two events per run: `extractor` stage and `auditor` stage (each has its own model and steps). Stage with 0 steps → no event. |
| `job` | `<ctx.learning.directory>/jobs/*.json` (`JobRecord`, has `usage: JobUsage`, `chatId`, `createdAt`, `updatedAt`) | **Not public** (D3) | One event per job with `usage`. Calls = `usage.calls` if `calls.length === usage.steps`, else one aggregate pseudo-call flagged `aggregate: true`. |
| `plugin` | `<ctx.learning.directory>/plugins/*/data/usage.jsonl`, one JSON per line `{timestamp: ISO string, model:{provider,id}, usage:{input,output,cacheRead,cacheWrite,totalTokens,cost:{input,output,cacheRead,cacheWrite,total}}}` | **Not public** (D3) | One event per line; `recordedCostUsd = usage.cost.total`. Plugin id = folder name. Our own folder is skipped (we make no calls anyway). |

Observed on a real install (4 Dec 2026): all four sources present (sessions, extraction
runs, jobs, one plugin usage file). Subscription model ids look like `chatgpt:<model>`,
`openai-chatgpt:<model>` (same models, two provider ids) and `claude-code:opus|sonnet|haiku`.

Core plugin data lives in `<learning data>/core-plugin-data/<id>/`; also scan
`core-plugin-data/*/usage.jsonl` *(verify the file exists there for core plugins)*.

### Shape checks (D3)
Each non-public source has a validator. A record that fails is skipped and counted.
If **every** record of a source fails, the source status is `unavailable` with a short
reason. A missing folder (e.g. no jobs ever ran) is normal: status `ok` with 0 records. Statuses are part of every report
(`sources: {id, status: "ok"|"partial"|"unavailable", skipped, reason?}[]`) and the UI
shows them (06 §Sources).

Never follow symlinks out of the learning-data directory. Never write there.

## 2. Normalized event

```ts
type SourceId = "conversation" | "extraction" | "job" | "plugin";

interface CallTokens {            // same meaning as host CallUsage
  input?: number;                 // fresh input; cache buckets are disjoint
  output?: number;                // includes reasoning
  cacheRead?: number;
  cacheWrite?: number;
  cacheWrite1h?: number;          // subset of cacheWrite
  reasoning?: number;             // subset of output, display only
  costUsd?: number;               // provider-billed USD for this call (OpenRouter), from the
                                  // chat message's usage.cost.total when totalFromProvider
}

interface UsageEvent {
  key: string;                    // stable, unique: "conv:<chatId>:<turnId>",
                                  // "extr:<chatId|src:<path>>:<startedAt>:<stage>",
                                  // "job:<jobId>", "plug:<pluginId>:<lineNo>:<timestamp>"
  at: number;                     // epoch ms (turn.at / run.at / job.updatedAt / line.timestamp)
  source: SourceId;
  model: string;                  // "provider:id" exactly as recorded
  calls: CallTokens[];            // ≥ 1
  aggregate?: boolean;            // calls[] is a sum, not per-call (old jobs)
  sessionId?: string;             // conversation, extraction (chat), job (chatId)
  pluginId?: string;              // plugin
  stage?: "extractor" | "auditor";
  recordedCostUsd?: number;       // plugin lines carry a host-computed cost
}
```

`undefined` means "not reported". Sums follow the host rule (`sumSteps`): a bucket is
`undefined` only when **every** call left it undefined; otherwise missing counts as 0.

## 3. Derived numbers

| Name | Formula |
|---|---|
| Processed tokens | `input + cacheRead + cacheWrite + output` (T3's definition; reasoning is inside output) |
| Uncached input | `input` |
| Cached input | `cacheRead` |
| Cache write | `cacheWrite` |
| Output | `output` (reasoning shown as "of which reasoning" in tooltip) |
| Sessions | distinct `sessionId` among events in range (events without one don't count) |
| Calls | `calls.length` (aggregate events count `job.usage.steps`) |
| Share | series value ÷ total for the active metric, in range |

## 4. Pricing (Cost metric)

Prices are USD per 1M tokens: `{input, output, cacheRead, cacheWrite}`.

**Resolution for a model string `provider:id`, first hit wins:**
1. User override in `data/prices.json` for the exact `provider:id` (or the merged
   product id, e.g. `chatgpt:x` also covers `openai-chatgpt:x`).
2. Host catalog (`ctx.inference.catalog()`): entry with same `provider` and `id` and
   non-null `cost` (an all-zero cost on a subscription model is ignored).
   **Exception (05 Dec 2026):** for `openrouter:*` models the live price (step 3) is tried
   before the catalog. The catalog is the list shipped with the app and can be stale or show
   one provider's discounted rate (seen: `deepseek/deepseek-v4.1-flash` output $0.2028 in the
   catalog vs $0.48 on OpenRouter's list).
3. **Live prices** (setting `onlinePrices`, on by default, added 04 Dec 2026 at the maintainer's
   request): OpenRouter's public model list `https://openrouter.ai/api/v1/models`, one GET
   with no key and nothing about the user, fetched in the background at most once a day
   (retry after 1 h on failure, 20 s timeout), saved to `data/cache/online-prices-v1.json`.
   Ids match on letters+digits (`claude-opus-5-5` = `claude-opus-5.5`); `:variant` ids are
   skipped. Not used for subscription providers directly (they have no API listing).
4. Bundled snapshot `src/backend/prices.snapshot.json` (API models only).
5. Alias map (bundled `src/backend/aliases.default.json` plus user edits saved in the `aliases`
   field of `data/prices.json`):
   `provider:id` → API model `provider:id`, then steps 1–4 for the target.
6. Otherwise **unpriced**.

A price for a subscription model (see below), whether found directly or through the alias
in step 5, is tagged `basis: "api-equivalent"`; a price for a real API model from steps 1–4
is `basis: "api"`.

**Subscription providers** (from host `prices.ts`): `chatgpt`, `openai-chatgpt`
*(verify: host only checks `chatgpt:` prefix + native subscriptions)*, `claude-code`,
`github-copilot-subscription`, `xai-subscription`. The list is a constant in
`src/core/providers.ts` with display labels (ChatGPT, Claude Code, GitHub Copilot, Grok).

**Per call cost:** `(input·p.input + output·p.output + cacheRead·p.cacheRead + cacheWrite·p.cacheWrite) / 1e6`,
missing buckets as 0. An event's cost is the sum of its calls. Aggregate (old job) events
are priced from the sum and counted in `approximateEvents` (tiered models can't be priced
exactly); the footnote says how many. The `≈` marker (`approxCost`) is only for
API-equivalent prices.

**Plugin lines** with `recordedCostUsd > 0` use that number (`basis: "api"`), the host
already priced them.

**Provider-billed calls (05 Dec 2026).** OpenRouter serves one model through many providers at
different rates, so no single listed price matches the bill. pi-ai replaces a call's
`usage.cost.total` with OpenRouter's reported charge and sets `totalFromProvider: true`; the
host keeps that on the assistant message in `ChatRecord.messages` (public), not in `turns`.
- Join: each turn step is matched to an assistant message with the same `provider:model` and
  the same four token counts; messages are used once each, in transcript order. Matched steps
  get `costUsd`. If a key has a different number of messages than steps the match is
  ambiguous and those steps stay estimated. The one exception: more messages than steps (an
  aborted call saved but never logged) when all their costs are equal. Fewer messages than
  steps (older unbilled turns, a compacted transcript) never matches. Unmatched steps (older chats, compacted transcripts, side chats) stay estimates.
  Only `total` is used: the per-type parts next to it are still catalog estimates.
- Cost: a call with `costUsd` costs exactly that (a billed `$0` is `$0`). Its split by token
  type follows the price's proportions so "Cost by type" still adds up; if any billed amount
  in an event can't be split (no price, or zero tokens) the event has no split at all. An event with billed calls plus calls that have no price counts as
  unpriced (`incomplete`).
- **Billed ratio:** per model, `Σ billed ÷ Σ price estimate` over calls that have both (needs
  `MIN_BILLED_CALLS` = 3, `basis: "api"` only, never for a user override, fitted over all
  events so it doesn't change with the range). Calls whose own ratio is over 5× away from the
  median are dropped first (the 3-call minimum is checked again after that), and a
  non-zero result is clamped to 0.1–10 (one model's OpenRouter prices span about 9×); all-$0
  bills give exactly 0. Calls of that model without a billed cost (extraction runs, jobs, older turns)
  are estimated at price × ratio and counted in `adjustedEvents`.
- Report: `total.billedUsd` (null when nothing billed) and `total.adjustedEvents` feed the
  footnote (Cost view only); price rows carry `billedShare` (aggregate jobs count all their
  calls) and `resolved.billedRatio`.
- The event cache is version 2 (`data/cache/events-v1.json` keeps its name); v1 files are
  ignored and rebuilt.

**Cache savings:** `cacheRead · (p.input − p.cacheRead) / 1e6` per call, priced events only.

**Known limits** (shown in a footnote, 06): no tiered/long-context pricing, the 1-hour
cache-write premium is ignored, catalog prices are "last known", alias targets are
estimates.

When setting `showApiEquivalent` is off, `api-equivalent` amounts are hidden and those
events count as "Subscription" (LearnHarness's own rule).

## 5. Report (backend → frontend)

**The authoritative shapes are in `src/core/types.ts`** (it adds `total.turns`,
`totals.costByType`, `totals.cacheHitRate`, per-row `approxCost`, `hasAnyUsage`, `settings`).
The sketch below is the original outline. Shares are 0 when the metric total is 0 (never NaN);
in the Cost metric a series with `costUsd: null` has share 0 and is shown as `—`.

```ts
interface ReportQuery {
  range: "24h" | "7d" | "30d" | "90d" | "all";
  metric: "tokens" | "cost";
  groupBy: "provider" | "model" | "source";
  sources: SourceId[];            // empty = all
  kind: "all" | "teach" | "practice"; // session kind filter; events without a session pass only "all"
  breakdown: "model" | "day" | "session";
}
// Muting a series (legend click) is client-side only: the frontend hides it from the
// chart; totals and table stay unchanged.
interface Report {
  generatedAt: number; rangeStart: number; rangeEnd: number;
  bucket: "hour" | "day" | "week";
  total: { tokens: number; costUsd: number | null; sessions: number; calls: number;
           unpricedEvents: number; subscriptionEvents: number; approximate: boolean };
  series: { key: string; label: string; colorIndex: number; tokens: number;
            costUsd: number | null; sessions: number; share: number }[];  // sorted desc
  buckets: { start: number; values: Record<string, number> }[];           // per series key
  totals: { processed: number; cachedInput: number; uncachedInput: number;
            cacheWrite: number; output: number; reasoning: number | null; cacheSavingsUsd: number | null };
  breakdown: { key: string; label: string; sub?: string; costUsd: number | null;
               share: number; tokens: number; sessionId?: string }[];      // top 50
  sources: SourceStatus[];
  basis: "api" | "api-equivalent" | "mixed" | "none";
}
```

Ranges end at "now". 24h → 24 hourly buckets, the last one being the current (partial)
hour; 7d/30d/90d → exactly 7/30/90 daily buckets at local midnight, the last one being
today (partial) (the backend runs on the same machine, so Node local time = user time);
`all` → daily if span ≤ 120 days, else weekly (week start: Q1). Empty buckets are
present with 0 so the chart has no gaps.

`colorIndex` is stable per series key across ranges: `assignColors()` in `src/core/providers.ts`
is the single source of truth (pinned slots from 06 §4 first, then hash with collision
stepping), computed over all keys in the data, not just the current range.

## 6. Caching

- **Event cache in memory**, per source item:
  - sessions: key `chatId`, valid while `updatedAt` plus the chat file's size and mtime are
    unchanged (extraction runs append without moving `updatedAt`).
  - notes sources: whole `sources.json` result, keyed by file mtime+size.
  - jobs: per file, keyed by mtime+size.
  - plugin usage: per file, keyed by size; if it grew, parse only new bytes (append-only).
- **Persisted cache** `data/cache/events-v1.json` (atomic write: temp file + rename),
  written at most every 10 s after a change, so a restart doesn't re-read every session
  (`getSession` loads full records including image data). Schema-versioned; a newer or
  broken file is ignored and rebuilt, never "fixed".
- Reports are not cached on disk; one report is computed from cached events in memory
  (target < 50 ms for ~10k events).

## 7. Live sync

Backend `ctx.events.on` listens for:

| Host event | Action |
|---|---|
| `turn-settled {chatId}` | mark session `chatId` dirty |
| `record-changed {chatId}` | mark session dirty |
| `side-chats-changed {chatId}` | mark session dirty (side-chat answers live in its turns) |
| `compaction-changed {chatId, running}` | when `running` is false, mark session dirty |
| `activity-changed` | recheck (extraction runs finish here; the file stamp catches them) |
| `subscriptions-changed` | drop the cached host catalog |
| `chats-changed` | re-list sessions (new/deleted) |
| `jobs-changed {chatId}` | mark jobs dirty |
| `sources-changed` | mark notes sources dirty |
| `plugins-changed` | re-scan plugin usage files |

After a change: debounce 1.5 s, then `ctx.events.emit("usage-changed", {hint})` (`hint` is a
counter; the frontend ignores it and just reloads).
`settings.set` and `prices.set` emit `usage-changed` immediately, so an open page picks up
new prices without a manual refresh.
The frontend, **only while the view is mounted**, re-requests the report on
`usage-changed` (debounced 500 ms) and on `onResync`. Plugin usage files have no host
event: they are re-checked (stat only) when a report is requested. No timers poll in
the background. Hidden views don't fetch.

Deleted sessions disappear from reports on the next `chats-changed` (history is not
kept by this plugin: it mirrors what LearnHarness still has).
