# 06 · UI design

**Inputs:** the T3 Code usage page (layout sketched in §2 below),
T3 source (`pingdotgg/t3code` `apps/web/src/components/usage/*`), and LearnHarness's design
tokens (`app/globals.css`, `docs/themes.md`, the Flashcards dashboard). The full research,
with file/line citations, is Neon's brief: [`research/neon-design-brief.md`](research/neon-design-brief.md).
This file is the **decided** version; where it and the brief differ, this file wins.

## 1. Design language: T3 structure, LearnHarness skin

| Keep from T3 | Change for LearnHarness |
|---|---|
| Hero total + ranked series legend left, chart right | Host owns the top bar: our controls are an in-body toolbar |
| Smooth monotone area/line chart, gridlines, 3 x-labels, hover crosshair + tooltip | No glass/blur. Solid `--card`/`--popover`, 1px `--border` hairlines |
| 5-stat Totals strip | All chrome in **JetBrains Mono** (`--font-ui`); prose font only for session titles and helper sentences |
| Thin stacked "Tokens by type" bar | Sizes only from the LH ladder: 11 / 12.5 / 14 / 16 / 25 / 32 px. Nothing below 11px |
| Breakdown table, rank #, colored underline proportional to the top row | Spacing in 4px steps; radii 4 (bars, chips), 8 (controls, panels), 12 (empty card) |
| Stale-while-refreshing (keep old numbers, dim after 150 ms) | LH "no-ring law": no browser outlines, so every focusable gets an explicit `:focus-visible` ring `0 0 0 2px var(--lh-accent)` |
| Compact numbers `4.18B`, `<0.1%` | Cents keep 4 decimals under $0.01 (LH `formatUsd`), never `$0.00` for unknowns |

Overall feel: quiet, flat, monochrome chrome; color appears **only** in data series.
Section labels are small uppercase mono (`11px`, `letter-spacing .06em`, muted), like
LearnHarness's stats popover.

## 2. Layout

Root `.ut-root` with `container-type: inline-size; container-name: ut`; content
`max-width: 1100px; margin: 0 auto; padding: 16px 24px 32px`; vertical gap 24px.
Breakpoints are **container queries** (the sidebar can open/close): wide ≥ 760px, narrow < 760px.

```text
wide (≥760)
┌────────────────────────────────────────────────────────────────────────────┐
│ [All sources ▾] [All kinds ▾] [Group: Provider ▾]   Nov 5 – Dec 4          │
│                         [24h|7d|30d|90d|All]  [Cost|Tokens]  [↻]           │
│ ────────────────────────────────────────────────────────────────────────── │
│ 4.18B                 │ DAILY PROCESSED TOKENS                              │
│ 14 sessions · 342 turns│ 150M ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄╱╲┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄    │
│                       │ 100M ┄┄┄┄┄┄╱╲┄┄┄┄┄┄┄┄┄╱  ╲┄┄┄╱╲┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄    │
│ ● ChatGPT   4 sess 2.1B│  50M ┄┄┄┄╱  ╲┄╱╲┄┄┄┄╱    ╲_╱  ╲┄┄┄┄┄┄┄┄┄┄┄┄┄┄    │
│   65.2% · ≈$412.40     │    0 ─────────────────────────────────────────    │
│ ● Claude Code 2 sess …│      NOV 5            NOV 20               DEC 4    │
├────────────────────────────────────────────────────────────────────────────┤
│ TOTALS  Processed │ Cached input │ Uncached input │ Output │ Cache savings  │
├────────────────────────────────────────────────────────────────────────────┤
│ TOKENS BY TYPE  [▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▃▅█]       │
├────────────────────────────────────────────────────────────────────────────┤
│ BREAKDOWN                                        [Model|Day|Session]       │
│ #  Model                          Cost      Share    Tokens                │
│ 1  gpt-6.1-sol · chatgpt        ≈$398.10    62.0%     2.0B                 │
│    ━━━━━━━━━━━━━━━━━━                                                     │
└────────────────────────────────────────────────────────────────────────────┘
```
Left column `minmax(16rem, 18rem)`, right `1fr`, gap 32px. Narrow: one column (hero,
legend, chart), totals 2-column grid, range control collapses to a menu button, Share
column hidden < 560px. Wireframes for both widths: brief §3.

## 3. Components (decisions; details in brief §4)

- **Toolbar.** Left: three menu buttons (`ctx.ui.mountButton` ghost/sm + `ctx.ui.openMenu`,
  active item prefixed `✓ `): Source, Kind, Group. Right: date-range text (muted, wide only),
  range segmented control (`role="radiogroup"`, plugin DOM), metric segmented control
  `Cost | Tokens`, icon-only refresh button (host button). Bottom 1px border.
- **Hero.** 32px semibold tabular figure. Tokens → processed tokens. Cost → total
  dollars with `≈` prefix and an `API-equivalent` badge (`mountBadge`, muted) when any of
  it is api-equivalent; `—` when nothing is priced. Subtitle 12.5px muted:
  `14 sessions · 342 turns · 31 calls` plus unpriced note (`12 calls unpriced`) when > 0.
- **Legend.** Ranked by active metric, max 6 rows + `Other (n)`. Row = button
  (`aria-pressed`) toggling mute; muted rows/series at opacity .35. Line 1: dot, name,
  `n sess`, value. Line 2 muted: `65.2% of tokens · ≈$412.40` (or `· —`).
- **Chart.** Hand-written SVG, ~200 lines, Fritsch–Carlson monotone curve, layered
  (not stacked) areas `fill-opacity: var(--ut-area-alpha)` + 2px lines with
  `vector-effect: non-scaling-stroke`, biggest series drawn first. Nice 1/2/5 y-ticks
  (≤ 4 intervals; top tick = first step at or above the peak; no data → one 0 tick) in an
  HTML column, gridlines `--border` at .6 opacity, 3 x-labels (5 when wide and ≥ 30
  buckets), each placed under its own bucket. Height 224px. One-point data → 3.5px dots. Hover/keys:
  dashed crosshair, dots on series, clamped tooltip (`--popover`, 1px border, radius 8,
  11px): bucket title, row per series, `Total`. Focusable (`tabindex=0`, ←/→/Home/End,
  Esc clears only when a bucket is active), `aria-live` readout, `.ut-sr-only` data table.
  Title: `Daily processed tokens` / `Hourly processed tokens` / `Daily cost (API-equivalent)`.
- **Totals.** 5 `<dl>` stats: Processed (caption `n calls`), Cached input (caption
  `xx.x% hit`), Uncached input (caption `+ n cache write`), Output (caption `n reasoning`),
  Cache savings (`≈$…`, or `—`; caption `priced calls only`). Value 16px semibold.
- **Tokens by type / Cost by type.** 8px bar, 2px gaps, min 4px segments, outer radius 4.
  Four even-weight hues (Tokyo Night): input blue, cache read teal, cache write amber, output
  violet; `--ut-t-*` with dark and light values (dark `#7aa2f7 #73daca #e0af68 #bb9af7`, light
  `#2e5cb8 #2f7d6d #8f5e15 #7847bd`). Was grey steps, then palette slots 5–8; both rejected by
  the maintainer on 04 Dec 2026 (greys too alike, slots 5–8 clashed).
  Legend list below.
- **Breakdown.** Toggle `Model | Day | Session` (Day → Hour for 24h).
  Model: `#`, name (`id · provider-label`) + 2px underline scaled to top row (series color),
  Cost, Share, Tokens. Day: newest first, Date, Cost, Tokens, Sessions. Session: title
  (prose font, truncated) + kind badge + last active, Turns, Cost, Tokens; row click →
  `ctx.app.openSession(id)`. Top 50 rows; `Show all` button if more.
  Model detail dialog (brief §4.7) is a **stretch** item (S10), not required.
- **Sources notice.** If any source is `partial`/`unavailable`, one muted line under the
  toolbar with a warning dot: `Jobs unavailable: unrecognized file format · Details`.
  Footnote at page bottom (11px muted): what's counted (conversation includes side-chat answers
  and compaction summaries: LearnHarness logs them in `ChatRecord.turns`, verified in
  `src/server/side-chat.ts` and `src/server/compaction.ts`), and the pricing limits from 01 §4.
- **States.** First load: shape-matched static skeleton (no shimmer). Refresh: keep data,
  `.ut-dim` after 150 ms. Empty (no usage ever): centered card 12px radius "No usage
  recorded yet" + one prose sentence. Empty window: zero chart with caption
  "No activity in this range" + `Reset filters`. Error: inline `--lh-error` banner + Retry.

## 4. Color

Series palette (8 slots + other), from the brief §5, contrast-checked by Neon against
all 11 themes *(re-verify in S10 with the dataviz skill's validator)*:

```css
.ut-root { --ut-s1:#eb886a; --ut-s2:#62b0de; --ut-s3:#a894f2; --ut-s4:#4dc4a5;
           --ut-s5:#e5a93c; --ut-s6:#ed7b9c; --ut-s7:#88c45e; --ut-s8:#82aaff;
           --ut-s-other: var(--muted-foreground,#8d8d8d); --ut-area-alpha:.14; }
.light .ut-root { --ut-s1:#b54122; --ut-s2:#216794; --ut-s3:#5e46bf; --ut-s4:#19755f;
           --ut-s5:#965d04; --ut-s6:#b02d56; --ut-s7:#447320; --ut-s8:#3258bf; --ut-area-alpha:.10; }
```

Pinned slots: `claude-code`/`anthropic` → s1, `chatgpt`/`openai-chatgpt`/`openai` → s2,
`google` → s3, `openrouter` → s4; others by stable hash into free slots. Sources:
conversation s2, extraction s3, job s5, plugin s4. A series key keeps its slot across
ranges (backend `colorIndex`, 01 §5).

## 5. Formatting

| Value | Rule | Examples |
|---|---|---|
| Tokens | < 1000 as integer with commas; else K/M/B/T, 3 significant digits, trailing zeros stripped | `842`, `38.4K`, `1.24M`, `4.18B` |
| USD | ≥ $1: 2 decimals with grouping; $0.01–$1: 2 decimals; $0.0001–$0.01: 4 decimals; > 0 and < $0.0001: `<$0.0001`; exactly 0 (priced, nothing used): `$0.00`; api-equivalent or approximate prefixed `≈` | `≈$5,312.64`, `$0.48`, `$0.0042`, `<$0.0001` |
| Missing USD | `—` (title: "No price for this model") | |
| Percent | 1 decimal, `<0.1%` and `>99.9%` clamps | `40.4%` |
| Counts | `Intl.NumberFormat`, singular/plural | `1 session`, `342 turns` |
| Dates | local time; axis `NOV 5` (uppercase), table `Nov 5`, tooltip `Thu, Nov 5`; hours `2 PM` | |

Provider labels: `chatgpt`/`openai-chatgpt` → "ChatGPT", `claude-code` → "Claude Code",
`github-copilot-subscription` → "GitHub Copilot", `xai-subscription` → "Grok", `anthropic`/`openai`/`google`/`openrouter` → "Anthropic"/"OpenAI"/"Google"/"OpenRouter"; others raw (one map, `src/core/providers.ts`).
Model labels follow LH `prettyModel`: `gpt-6.1-sol · ChatGPT`.

## 6. Accessibility
Color is never the only signal (labels everywhere). Segmented controls are radiogroups
with arrow keys. Chart has keyboard stepping + live region + hidden table. Menus/dialogs
go through `ctx.ui` so host Escape/focus rules apply. Reduced motion: no spin/shimmer.

## 7. Settings page
Custom mount: `mountSettingsRows` for defaults (range, metric, group, breakdown), the
`Show API-equivalent cost` and `Live prices` toggles, and one **Model prices ›** row. That
row opens a plugin-owned sub-page: one row per model seen in usage with read-only rates per
1M (input/output/cache read/cache write), the price's source (Override / LearnHarness model
list / Live / Snapshot / via alias / Unpriced), an "Update now" button for live prices, and a
per-row Override editor (Save/Reset). Same tokens and type sizes as the page.
(Changed 04 Dec 2026: the table first sat on the main settings page.)
