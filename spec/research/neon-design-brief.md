# Usage Plugin (`usage-tracker`) — Design Brief

Design specification for a LearnHarness community plugin (`id: "usage-tracker"`) that brings a T3 Code–inspired AI usage dashboard into LearnHarness as a native-feeling plugin view (`ctx.registerView`). All plugin UI renders as plain DOM + inline SVG inside the view body container (no React, no private host imports, zero third-party chart libraries).

---

## 1. What to Take from T3 Code

Based on the reference screenshot and `pingdotgg/t3code` source:

- **Top control bar & responsive collapse** (`apps/web/src/components/usage/UsagePage.tsx:382-522`): Filter menus on the left, subtle formatted date-range readout (`Sep 6 to Dec 4`) on wide screens, right-aligned period segmented toggle (`Past 24h`, `7 days`, `30 days`, `90 days` — `usageShortcuts.ts:13-18`), metric segmented toggle (`Cost`, `Tokens`), and an icon-only refresh button. Below wide breakpoints (`@4xl`), segmented groups collapse into compact dropdown triggers so the header stays single-row.
- **Asymmetric two-column hero + time-series split** (`UsagePage.tsx:690-840`): Left column (`18rem`) pairs a large tabular hero figure + session count with a ranked list of series rows (color dot, name + session count, right-aligned primary value, muted secondary line with `% share · secondary metric`). Right column (`1fr`) holds the chart title (`Daily processed tokens` / `Hourly cost`) and layered multi-series area/line plot.
- **Range & bucket math** (`packages/shared/src/usageFormat.ts:153-195,296-345`):
  - `Past 24h` switches resolution to `"hour"` with 24 rolling 1-hour UTC ISO buckets ending at the current minute (`floor(now / 60_000)`), DST-safe via IANA `timeZone` (`formatHourShort` appends short zone name on fall-back repeated hours).
  - `7d / 30d / 90d` use civil calendar days (`YYYY-MM-DD`) computed in UTC from the viewer's local `untilDay` (`dayOfMonth - (days - 1)`) so DST transitions never drop or duplicate days.
- **Layered monotone area/line chart** (`apps/web/src/components/usage/UsageProviderChart.tsx:78-232,314-543`):
  - Fritsch–Carlson monotone cubic Hermite tangents (`monotoneTangents` + `smoothCurve`) — smooth curves with zero overshoot below `0` or above peaks.
  - Non-stacked layered series (each anchored to baseline `0`, `fillOpacity: 0.12`, `strokeWidth: 2` with `vector-effect="non-scaling-stroke"`), sorted largest-total-first so smaller series paint on top.
  - Nice Y-axis scale (`1 / 2 / 5 × 10^n`, 4 intervals, `minStep` of `1` for tokens and `0.01` for USD) with horizontal gridlines; 3 X-axis labels (first, middle, last bucket).
  - Pointer hover maps `localX / bounds.width` to the nearest bucket index, draws a vertical hairline crosshair, and clamps a floating tooltip inside the plot via CSS variables (`--usage-tooltip-left/top`) updated on `mousemove` and `ResizeObserver`.
- **Totals strip** (`UsagePage.tsx:842-873`): 5-column horizontal stat strip (`grid-cols-2 md:grid-cols-5`) showing `Processed tokens`, `Cached input`, `Uncached input`, `Output`, and `Cache savings` (with a 6th optional or swapped slot for `Reasoning` — see §4).
- **Stacked horizontal share bar** (`UsageShareBar.tsx:12-70`, `usageBreakdown.ts:58-100`): Thin `8px` segmented bar with `2px` gaps, `min-width: 4px` per non-zero segment, pill outer ends, hover tooltips, and an inline wrap legend below carrying color swatch + label + value. Monochrome stepped inks (`color-mix(in oklab, var(--foreground) P%, var(--background))`) keep it visually distinct from provider colors.
- **Breakdown table** (`UsagePage.tsx:905-1104`): Header with segmented `Model | Day` (or `Hour` in 24h mode) toggle. Model view shows `#`, model name with a proportional colored underline bar (`max-width: 12rem`, `height: 2px`, scaled to peak row), `Cost`, `Share`, `Tokens`; clicking a row opens a model detail dialog (`UsageModelDialog.tsx:36-85` — cost, tokens, $/1M effective rate, cache hit %, per-model chart & share bar).
- **Stale-while-refreshing & empty/loading states** (`UsagePage.tsx:122-138,552-563,1126-1128,1407-1488`): First load shows a shape-matched skeleton; subsequent refreshes keep prior data visible while dimming figures (`opacity: 0.4` after `150ms` delay) so fast local reads never flicker.

---

## 2. What to Change to Fit LearnHarness

LearnHarness's visual language (`app/globals.css`, `docs/themes.md`, `plugins/flashcards/src/styles.css`) is quieter, monospace-first for chrome, and flatter than T3's glass/rounded-xl aesthetic:

| Aspect | T3 Code | LearnHarness Adaptation (`usage-tracker`) |
|---|---|---|
| **Top bar ownership** | Page renders its own modal header + breadcrumb `<h1>Usage</h1>` | Host owns the top bar, title, and settings gear (`docs/plugin-authoring.md:246`). Plugin renders a compact **in-body filter/control bar** at the top of its scrollable viewport, matching `.fc-library` (`max-width: 1100px; margin: 0 auto; padding: 16px`). |
| **Typography** | UI sans throughout; `text-4xl`, `text-3xs` | Inherit LearnHarness's `--font-ui` / `--font-mono` (JetBrains Mono) for all chrome, labels, controls, axes, and tables (`app/globals.css:123-125,187`). Use `--font-prose` (Source Sans 3) only for session titles and multi-sentence empty/error helper copy. Snap every size to the LH modular ladder (`11px`, `12.5px`, `14px`, `16px`, `25px`, `32px` — `globals.css:136-149`); never use sub-11px text (`11px` is the mono legibility floor). |
| **Surfaces & chrome** | `surface-glass` translucent tooltip, borderless open sections | Solid `var(--card)` / `var(--popover)` surfaces with `1px solid var(--border)` hairlines (matching `StatsBar` popover in `components/stats-bar.tsx:141` and `.fc-chart` in `flashcards/src/styles.css:56`), subtle `box-shadow` only on floating chart tooltip. No backdrop blur. |
| **Spacing & radii** | Mixed Tailwind steps, `rounded-xl` | Strict `4px` spacing rhythm (`4 / 8 / 12 / 16 / 20 / 24px`) and LH radii ladder (`4px` controls/bars, `8px` panels/buttons/segmented tracks, `12px` popovers/cards — `globals.css:151-155`). |
| **"Limits" tab** | 3rd metric tab (`Cost \| Tokens \| Limits`) polling provider quotas | **Drop `Limits` from the metric toggle** (no LearnHarness plugin API exposes external provider rate limits). Keep the top metric toggle a crisp 2-way **`Cost \| Tokens`** switch, and instead add a **`Sessions`** tab to the Breakdown table (`Model \| Day/Hour \| Session`) where each session row links directly to the chat via `ctx.app.openSession(id)`. *(Why not a 3rd "Sessions" metric tab? Session counts don't cleanly drive "Tokens by type" or per-model pricing, whereas a Breakdown tab gives immediate session-level drill-down without distorting the hero/chart semantics.)* |
| **Filter dimensions** | `Environments` + `Providers` (coding harnesses) | Replace with LearnHarness's real dimensions: **Scope/Channel** (`All sources`, `Conversation`, `Extraction`, `Plugins`*(verify)*), **Session kind** (`All kinds`, `Teaching`, `Practice`), and **Provider** (`All providers` + discovered providers from records/catalog). |
| **Series grouping** | Fixed 8 coding harnesses (`PROVIDER_ORDER`) | Dynamic series derived from active filter — defaults to **Provider** (`anthropic`, `openai`, `google`, `openrouter`, `claude-code`, etc.) with an optional **Group by** selector (`Provider` / `Channel` / `Session kind`) inside the filter bar. |
| **Model naming** | Raw `model.model` + vendor SVG icon | Reuse LH's `prettyModel(qualifiedId, true)` convention (`components/usage-format.ts:35-39` → `claude-sonnet-4 · anthropic`) with a clean color dot (no bundled third-party brand icon SVGs needed). |
| **Honest pricing** | Shows `$0.00` for free models, `Unpriced` in table | Enforce LearnHarness's `StatsBar` rule (`components/stats-bar.tsx:36,92-97`): **never show `$0.00` for unpriced or subscription/CLI calls**. Display `planCostLabel` semantics (`$12.40 + CLI`, `Subscription`, or `—`). |
| **Focus affordances** | Relies partly on Tailwind ring utilities | LearnHarness enforces the **no-ring law** (`globals.css:28-31`: `*:focus, *:focus-visible { outline: none; }`). Every interactive plugin control must declare an explicit `:focus-visible` style (`box-shadow: 0 0 0 2px var(--lh-accent)` or accent border). |

---

## 3. Proposed Page Layout

### Wide Layout (`~1100px` max-width container inside host view body)

```text
┌─ Host Top Bar (owned by LearnHarness: [≡] Usage ──────────────────── [⚙] ) ───────┐
├─ Plugin View Body (max-width: 1100px, padding: 16px 24px, gap: 24px) ─────────────┤
│                                                                                   │
│  [All sources ▾] [All kinds ▾] [All providers ▾]   Sep 6 – Dec 4                  │
│                            [24h | 7d | 30d | 90d]  [Cost | Tokens]  [↻]           │
│  ───────────────────────────────────────────────────────────────────────────────  │
│                                                                                   │
│  4.18B                          Daily processed tokens                            │
│  48 sessions · 312 turns        200M ───────────────────────────────────────────  │
│                                 150M ──────────────────────────/\───────────────  │
│  ● anthropic  29 sess    1.80B  100M ────────────/\───────────/  \──/\──────────  │
│    55.9% of tokens · $42.18      50M ─────/\────/  \/\───/\──/    \/  \─/\──────  │
│                                    0 ────/──\──/──────\_/──\/──────────/──\─────  │
│  ● google     14 sess    1.07B       SEP 6             OCT 21              DEC 4  │
│    31.7% of tokens · $11.40                                                       │
│                                                                                   │
│  ● claude-code 5 sess     410M                                                    │
│    12.4% of tokens · CLI                                                          │
│                                                                                   │
│  TOTALS                                                                           │
│  ┌──────────────┬──────────────┬──────────────┬──────────────┬─────────────────┐  │
│  │ Processed    │ Cached input │ Uncached in  │ Output       │ Cache savings   │  │
│  │ 4.18B        │ 2.89B        │ 248M         │ 82.4M        │ $68.12          │  │
│  │              │ 92.1% hit    │              │ 31.2M reason │ excl. CLI/unpr. │  │
│  └──────────────┴──────────────┴──────────────┴──────────────┴─────────────────┘  │
│                                                                                   │
│  TOKENS BY TYPE                                                                   │
│  [██░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░▓▓██]            │
│  ■ Input 248M   ■ Cache read 2.89B   ■ Cache write 41.2M   ■ Output 82.4M         │
│                                                                                   │
│  BREAKDOWN                                            [Model | Day | Session]     │
│  #   Model                                     Cost        Share       Tokens     │
│  ───────────────────────────────────────────────────────────────────────────────  │
│  1   ● claude-sonnet-4 · anthropic            $34.20       56.0%        1.42B     │
│        ━━━━━━━━━━━━━━━━━━━━━━                                                     │
│  2   ● gemini-2.5-pro · google                $11.40       31.7%        1.07B     │
│        ━━━━━━━━━━━━━━                                                             │
│  3   ● opus · claude-code                        CLI       12.4%         410M     │
│        ━━━━━━                                                                     │
└───────────────────────────────────────────────────────────────────────────────────┘
```

### Narrow Layout (`~600px` container width)

```text
┌─ Plugin View Body (padding: 12px, gap: 20px) ────────┐
│ [Sources ▾] [Kinds ▾] [Providers ▾]                  │
│ [30d ▾] [Cost | Tokens]                          [↻] │
│ ──────────────────────────────────────────────────── │
│ 4.18B                                                │
│ 48 sessions · 312 turns · Sep 6 – Dec 4              │
│                                                      │
│ ● anthropic  29 sess                           1.80B │
│   55.9% of tokens · $42.18                           │
│ ● google     14 sess                           1.07B │
│   31.7% of tokens · $11.40                           │
│ ● claude-code 5 sess                            410M │
│   12.4% of tokens · CLI                              │
│                                                      │
│ Daily processed tokens                               │
│ 200M ──────────────────────────────────────────────  │
│ 100M ──────────/\─────────────/\───────────────────  │
│    0 ─────────/──\───────────/──\──────────────────  │
│      SEP 6            OCT 21                 DEC 4   │
│                                                      │
│ TOTALS (2-col grid)                                  │
│ Processed     Cached input                           │
│ 4.18B         2.89B (92.1% hit)                      │
│ Uncached in   Output                                 │
│ 248M          82.4M (31.2M reason)                   │
│ Cache savings                                        │
│ $68.12                                               │
│                                                      │
│ TOKENS BY TYPE                                       │
│ [██░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░▓▓██]   │
│ ■ Input 248M  ■ Cache read 2.89B                     │
│ ■ Cache write 41.2M  ■ Output 82.4M                  │
│                                                      │
│ BREAKDOWN                   [Model | Day | Session]  │
│ #  Model                              Cost   Tokens  │
│ ───────────────────────────────────────────────────  │
│ 1  ● claude-sonnet-4 · anthropic    $34.20    1.42B  │
│      ━━━━━━━━━━━━                                    │
│ 2  ● gemini-2.5-pro · google        $11.40    1.07B  │
│      ━━━━━━━━                                        │
└──────────────────────────────────────────────────────┘
```

*(Note: Use CSS container queries `@container ut-page (min-width: 760px)` rather than `@media` so the view adapts cleanly whether the LearnHarness sidebar is open or collapsed.)*

---

## 4. Component Specs

### 4.1 Header Controls (In-Body Toolbar)
- Single flex-wrap bar separated from the hero by a `1px solid var(--border)` bottom rule (`padding-bottom: 12px`).
- **Left cluster (Filters):** Three compact host-mounted `ctx.ui.mountButton(..., { variant: "ghost", size: "sm" })` triggers opening `ctx.ui.openMenu(anchor, { items, label, preferredSide: "down" })`:
  1. **Source / Channel**: `All sources` (default), `Conversation` (`ChatRecord.turns`), `Extraction` (`ChatRecord.extractions` — `extractor` + `auditor` stages), `Plugins` (if plugin usage logs are readable *(verify)*).
  2. **Session kind**: `All kinds`, `Teaching`, `Practice` (`ChatRecord.kind ?? "teach"`). Disabled/hidden if Source = `Plugins`.
  3. **Provider**: `All providers` plus every provider prefix seen in the selected window; also offers a **Group by** section (`Provider`, `Channel`, `Session kind`) or a 4th compact menu if user prefers.
  - Because `PluginMenuItem` (`docs/plugin-api/plugin-ui.md:535-540`) is single-select (`{ key, label, onSelect, disabled? }`) without checkbox items, prefix the active item label with `✓ ` (e.g. `✓ All providers`) and keep each filter single-select (or toggleable via legend clicks for multi-series mute — see §4.3).
- **Right cluster (Window, Metric, Refresh):**
  - **Date-range label** (`11px`, `var(--muted-foreground)`): visible at container width `>= 980px` (`Sep 6 – Dec 4` or `Dec 3, 1:00 PM – Dec 4, 1:00 PM`); moves into the hero subtitle on narrow widths.
  - **Time-range segmented control**: Plain DOM `role="radiogroup"` (`aria-label="Time range"`), background `var(--card)`, `1px solid var(--border)`, `border-radius: 8px`, `padding: 2px`. Options: `24h`, `7d`, `30d`, `90d` (full tooltips `Past 24 hours`, etc.). Active segment: `background: var(--accent); color: var(--foreground)`. Collapses into a single `ctx.ui.mountButton` + `ctx.ui.openMenu` below `760px`.
  - **Metric segmented control**: `role="radiogroup"` (`aria-label="Metric"`): `Cost | Tokens`. Always stays visible as a 2-way toggle.
  - **Refresh button**: `ctx.ui.mountButton(..., { label: "Refresh usage", icon: <14px refresh svg>, iconOnly: true, variant: "ghost", size: "icon-sm" })`. Disables and spins SVG while fetching (`@media (prefers-reduced-motion: reduce)` suppresses spin).
- Persist selected window, metric, and filters in plugin state or `localStorage` (`ut:prefs:v1`).

### 4.2 Hero Total
- **Primary figure**: `32px` (`--text-3xl`), `font-weight: 600`, `font-variant-numeric: tabular-nums`, `line-height: 1.15`, `color: var(--foreground)`.
  - `Tokens` mode: total processed tokens (`uncachedInput + cacheRead + cacheWrite + output`; note `reasoningTokens` is already a subset of `outputTokens` per `docs/plugin-api/contracts-chat.md:89`).
  - `Cost` mode: `planCostLabel` output (e.g. `$53.58`, `$53.58 + CLI`, `Subscription`, or `—`).
- **Subtitle line**: `12.5px` (`--text-sm`), `var(--muted-foreground)`, `tabular-nums`:
  - `48 sessions · 312 turns` (plus `· API estimate` in `Cost` mode when priced records > 0).
  - If unpriced/subscription records exist in `Cost` mode, append an inline muted pill via `ctx.ui.mountBadge` (e.g. `12% unpriced` or `+ CLI`), with `title` / expandable disclosure explaining which calls lack USD pricing.

### 4.3 Series Legend
- Vertical list below hero (`gap: 12px`), ranked descending by active metric (matching `rankProvidersByMetric` in `usageProviders.ts:73-86`). Cap visible rows at 6; collapse any tail into a single `Other (N)` bucket so the left column never balloons.
- Each row is a clickable `<button type="button">` (`aria-pressed`) that toggles highlighting/muting that series on the chart (click to isolate/mute, click again to restore — giving multi-provider filtering without needing checkbox menus!).
- Row structure:
  - **Line 1** (`flex justify-between items-baseline gap-3`): `8px` solid circle swatch (`border-radius: 9999px`) + series name (`14px`, `color: var(--foreground)`, truncated) + session/call count (`11px`, `var(--muted-foreground)`, `tabular-nums`) on left; primary metric value (`14px`, `font-weight: 600`, `tabular-nums`) on right.
  - **Line 2** (`11px`, `var(--muted-foreground)`, `padding-left: 16px`, `tabular-nums`):
    - `Tokens` mode: `55.9% of tokens · $42.18` (or `· CLI` / `· —`).
    - `Cost` mode: `56.0% of cost · 1.80B tokens` (or `Unpriced · 410M tokens`).
- Muted series dims to `opacity: 0.35` in both legend and SVG chart.

### 4.4 Multi-Series Area/Line Chart (Hand-Written Inline SVG)
- **Implementation**: Zero external libraries. ~180 lines of vanilla JS mirroring `UsageProviderChart.tsx` (`monotoneTangents`, `smoothCurve`, `curvePath`, `areaPath`, `niceScale`). Runs in <1ms on a 2-core laptop for 90 buckets × 6 series.
- **Geometry**:
  - Plot height `224px` (`14rem`), `viewBox="0 0 960 260"`, `preserveAspectRatio="none"`, `PLOT_TOP = 10`.
  - **Y-axis**: Separate `56px` left HTML column (`11px`, `var(--muted-foreground)`, `tabular-nums`), labels positioned at `(toY(tick) / 260) * 100%` (`translateY(-50%)`). 4 nice intervals (`1 / 2 / 5 × 10^n`), `minStep = 1` (tokens) or `0.01` (USD).
  - **Gridlines**: Horizontal `<line>` per Y tick, `stroke: var(--border)`, `stroke-opacity: 0.6`, `stroke-width: 1`, `vector-effect="non-scaling-stroke"`.
  - **Series paths**: Drawn largest-total-first. Area `<path>` uses `fill: var(--ut-series-N); fill-opacity: 0.14` (light themes: `0.10` to avoid muddying pastel backgrounds); line `<path>` uses `fill: none; stroke: var(--ut-series-N); stroke-width: 2; vector-effect: non-scaling-stroke`.
  - **Single-point / sparse edge case**: If `periods.length === 1` or only one non-zero bucket exists, draw a `3.5px` dot marker on the active bucket(s) so data is visible even without a multi-point curve.
  - **X-axis**: HTML flex row aligned under plot (`padding-left: 64px`), `11px`, `var(--muted-foreground)`, uppercase, showing 3 ticks: `periods[0]`, `periods[floor(len / 2)]`, `periods[len - 1]` (plus optional 2 intermediate ticks when container `>= 900px` and `windowDays >= 30`).
- **Hover Tooltip & Crosshair**:
  - Vertical hairline `<line>` (`stroke: var(--muted-foreground)`, `stroke-dasharray: 2 2`, `vector-effect="non-scaling-stroke"`) + small `3px` dots where the hairline intersects non-zero series.
  - Floating HTML tooltip (`background: var(--popover)`, `border: 1px solid var(--border)`, `border-radius: 8px`, `padding: 8px 10px`, `font-size: 11px`, `box-shadow: 0 4px 16px color-mix(in oklab, black 28%, transparent)`), clamped inside plot bounds using `offsetWidth/offsetHeight` and CSS custom properties `--ut-tip-x/y`.
  - Tooltip content: bucket header (`Oct 21` or `2 PM yesterday`), one row per active series (color dot, name, right-aligned formatted value; shows `—` for unpriced series in Cost mode), bottom hairline divider + `Total` row.
- **Keyboard Access**:
  - Make the plot container `tabindex="0"`, `role="group"`, `aria-roledescription="interactive chart"`, `aria-label="Daily processed tokens chart. Use left and right arrow keys to inspect buckets."`
  - `ArrowLeft` / `ArrowRight` steps the active bucket index (`Home`/`End` jumps to first/last; `Escape` clears), moving the crosshair, showing the tooltip anchored near the crosshair, and updating a polite `aria-live="polite"` status node with the bucket summary (`"Oct 21: anthropic 42.1M, google 18.4M, total 60.5M"`).
  - Include a visually hidden (`.ut-sr-only`) HTML `<table>` containing every bucket's exact figures for screen-reader table navigation (matching `UsageProviderChart.tsx:547-590`).

### 4.5 Totals Row
- Section heading: `Totals` (`11px`, uppercase, `letter-spacing: 0.06em`, `var(--muted-foreground)` — matching `StatsBar`'s popover section headings in `components/stats-bar.tsx:143`).
- `grid-template-columns: repeat(5, minmax(0, 1fr))` (`repeat(2, minmax(0, 1fr))` below `760px`), `gap: 16px`, framed in a subtle card or top/bottom border rhythm.
- 5 `<dl>` stat items (label `11px` muted, primary value `16px` `--text-lg` semibold `tabular-nums`, optional 3rd micro-caption `11px` muted):
  1. **Processed tokens**: total tokens (caption: `N calls` across all steps).
  2. **Cached input**: `cacheReadTokens` (caption: `XX.X% cache hit` when input > 0, using `cacheRead / (input + cacheRead + cacheWrite)` matching `usageBreakdown.ts:45-48`).
  3. **Uncached input**: `inputTokens` (caption: `+ X cache write` if `cacheWriteTokens > 0`).
  4. **Output**: `outputTokens` (caption: `X reasoning` when `reasoningTokens > 0`, surfacing LearnHarness's `CallUsage.reasoningTokens` cleanly without crowding into a 6th column).
  5. **Cache savings**: estimated USD saved by cache reads (`cacheReadTokens * (price.input - price.cacheRead) / 1e6`) — shows `—` if no priced cache-read records exist (caption: `priced calls only` if unpriced/CLI records were excluded).

### 4.6 Tokens / Cost by Type Bar
- Hidden when `totalTokens === 0` (or when `Cost` mode has zero priced dollars).
- Heading switches with metric: `Tokens by type` vs `Cost by type`.
- Bar track: `height: 8px`, `display: flex`, `gap: 2px`, outer corners `border-radius: 4px`, each non-zero segment `min-width: 4px`, `flex: <value> 1 0`.
- Segments:
  - `Tokens` mode: `Input`, `Cache read`, `Cache write`, `Output` (if `reasoningTokens > 0`, optionally split `Output (text)` + `Reasoning`, or keep 4 segments matching T3 and note reasoning in the `Output` tooltip).
  - `Cost` mode: `Input`, `Cache read`, `Cache write`, `Output` (using `ModelCatalogEntry.cost` rates; omit `Speed` bar since LearnHarness records don't track fast/ultrafast tiers).
- Monochrome stepped fills (see §5) + wrap `<ul>` legend below with `8px × 8px` rounded-xs (`2px`) swatches, muted label, foreground tabular value, and native hover tooltip showing `Label · Value · Share%`.

### 4.7 Breakdown Table (`Model | Day/Hour | Session`)
- Header row: `BREAKDOWN` label on left + 3-way segmented toggle on right: `Model | Day | Session` (middle label becomes `Hour` in `Past 24h` mode).
- Clean horizontal rules (`1px solid var(--border)` under `<thead>`, `color-mix(in oklab, var(--border) 50%, transparent)` between rows), row hover `background: var(--accent)`, `font-size: 12.5px` (`--text-sm`), right-aligned `tabular-nums` numeric columns.
- **Model tab** (default):
  - Columns: `#`, `Model` (`prettyModel(id, true)` + series color dot + proportional `2px` underline bar scaled to peak row, `max-width: 192px`), `Cost`, `Share` (hidden `< 560px`), `Tokens`.
  - Sorted descending by active metric (`Tokens` or `Cost`; unpriced/subscription models sort after priced models by tokens in `Cost` mode).
  - Clicking a model row opens `ctx.ui.openDialog({ title, content })` showing a compact model detail view: 4 summary metrics (`Cost`, `Tokens`, `Effective $/1M`, `Cache hit %`), a single-series inline SVG chart for that model, and its `Tokens by type` share bar.
- **Day / Hour tab**:
  - Wrapped in a keyboard-focusable horizontal scroll container (`overflow-x: auto; tabindex="0"`).
  - Columns: `Day` (or `Hour`, reverse chronological — newest first, matching `UsagePage.tsx:670-672`), one column per active series (capped at 5 + `Other`), `Total` (cost or tokens matching active metric), and secondary metric (`Tokens` or `Cost`).
- **Session tab** (LearnHarness-native addition):
  - Columns: `Session` (title in `--font-prose` `14px` truncated + muted `teach`/`practice` badge via `ctx.ui.mountBadge` + last-active date), `Turns`, `Cost`, `Tokens`.
  - Sorted descending by active metric (with option to sort by recent date). Clicking a session row calls `ctx.app.openSession(sessionId)` to open that session directly.

### 4.8 Empty, Loading, Error, and Unpriced / Subscription States
- **Loading (initial)**: Shape-matched static/pulse skeleton blocks (`background: var(--card); border-radius: 4px`) mirroring hero + 3 legend rows + `224px` chart box + 5 totals + `8px` share bar + 4 table rows. Respects `prefers-reduced-motion: reduce` (no shimmer animation).
- **Refreshing (warm)**: Keep rendered numbers/SVG in place and apply `.ut-loading-dim { opacity: 0.4; transition: opacity 150ms ease 150ms; }` so fast (<150ms) local recalculations never flash.
- **Empty (no data at all)**: Centered card (`var(--card)`, `1px solid var(--border)`, `border-radius: 12px`, `padding: 32px`): heading `No usage recorded yet` + short `--font-prose` note (`Start a teaching or practice session and your token and cost activity will appear here.`).
- **Empty (window/filter has zero matches)**: Keep header controls + hero (`0` / `—`, `0 sessions`), flat zero-line chart with subtle centered caption `No activity in this window`, hide `Tokens by type`, and render a single centered table row `No activity matches the current filters` with a `Reset filters` ghost button.
- **Error state**: Inline banner (`border: 1px solid color-mix(in oklab, var(--lh-error) 45%, var(--border))`, `background: color-mix(in oklab, var(--lh-error) 10%, transparent)`, `color: var(--lh-error)`) showing the error message plus a `Retry` button (`ctx.ui.mountButton`). Partial corruption (e.g. a malformed session file or missing `steps` fields) degrades gracefully: skip bad records and display a subtle `var(--lh-warning)` coverage notice above the hero (mirroring T3's `UsageCoverageNotice`).
- **Unpriced / Subscription / CLI state**:
  - Detection: Match `ModelCatalogEntry.cost === null` (`contracts-models.md:192`) and known subscription/CLI provider prefixes (`claude-code:`, ChatGPT/Codex subscription routes *(verify exact provider IDs in LH core)*).
  - Presentation: Never format missing prices as `$0.00`. Show `CLI` for `claude-code:*`, `Subscription` for subscription-billed providers, and `—` (with `title="Model has no price in host catalog"`) for unknown/unpriced models.
  - Mixed totals follow `planCostLabel` (`components/usage-format.ts:11-14`): e.g. `$18.42 + CLI`, and Cost-mode share percentages compute over priced cost only (`Share` cell shows `—` for unpriced rows in Cost mode, while still showing real token `%` in Tokens mode).

---

## 5. Color System for Series (Dark & Light Themes)

LearnHarness ships 11 presets — 7 dark (`Default`, `Catppuccin Frappé/Macchiato/Mocha`, `Rosé Pine`, `Gruvbox Dark`, `NvChad Onedark`) and 4 light (`Catppuccin Latte`, `Rosé Pine Dawn`, `Ivory`, `Pastel`) — plus custom JSON themes, and marks light themes with `<html class="light">` (`app/globals.css:105`, `src/core/themes.ts:144-206`).

### Dual-Mode Categorical Palette (8 Slots + Overflow)
Every slot below was contrast-checked against **both** `--background` and `--card` (`surface`) across all 11 built-in themes. Every dark hex clears **>= 3.56:1** on the lightest dark surface (`Catppuccin Frappé #414559`) and **>= 6.94:1** on `Default #141414`; every light hex clears **>= 4.34:1** on the darkest light surface (`Pastel #e8e6dc`) and **>= 4.81:1** on `Catppuccin Latte #eff1f5` (exceeding WCAG 1.4.11 non-text 3:1 across all 11 themes and WCAG AA text 4.5:1 on almost every light theme).

```css
.ut-root {
  --ut-s1: #eb886a; /* terracotta  — anthropic / claude-code */
  --ut-s2: #62b0de; /* sky         — openai / openai-codex */
  --ut-s3: #a894f2; /* violet      — google / google-vertex */
  --ut-s4: #4dc4a5; /* teal        — openrouter */
  --ut-s5: #e5a93c; /* amber       — xai / groq / mistral */
  --ut-s6: #ed7b9c; /* rose        — deepseek / fireworks */
  --ut-s7: #88c45e; /* sage        — ollama / local */
  --ut-s8: #82aaff; /* periwinkle  — extra / custom */
  --ut-s-other: var(--muted-foreground, #8d8d8d);
  --ut-area-alpha: 0.14;
}

.light .ut-root {
  --ut-s1: #b54122; /* min CR 4.48 (Pastel) / 4.96 (Latte) */
  --ut-s2: #216794; /* min CR 4.89 / 5.41 */
  --ut-s3: #5e46bf; /* min CR 5.41 / 5.98 */
  --ut-s4: #19755f; /* min CR 4.47 / 4.95 */
  --ut-s5: #965d04; /* min CR 4.34 / 4.81 */
  --ut-s6: #b02d56; /* min CR 5.00 / 5.53 */
  --ut-s7: #447320; /* min CR 4.51 / 4.99 */
  --ut-s8: #3258bf; /* min CR 5.11 / 5.66 */
  --ut-area-alpha: 0.10;
}
```

- **Assignment rule**: Pin familiar providers to stable slots (`anthropic` → `--ut-s1`, `openai` → `--ut-s2`, `google` → `--ut-s3`, `openrouter` → `--ut-s4`, `claude-code` → `--ut-s5` when `anthropic` is also present, else `--ut-s1`); assign any other provider deterministically from remaining unused slots in alphabetical order, overflowing to `--ut-s-other` beyond 8. When grouped by **Channel**, map `Conversation` → `--ut-s1`, `Extraction` → `--ut-s3`, `Plugins` → `--ut-s4`; when grouped by **Session kind**, `Teaching` → `--ut-s2`, `Practice` → `--ut-s4`.
- **Tokens/Cost-by-Type monochrome scale** (inherits every theme automatically via `oklab` mixing, matching `usageBreakdown.ts:58-67`):
  - `Cache read`: `color-mix(in oklab, var(--foreground) 26%, var(--background))`
  - `Input`: `color-mix(in oklab, var(--foreground) 54%, var(--background))`
  - `Cache write`: `color-mix(in oklab, var(--foreground) 74%, var(--background))`
  - `Output`: `var(--foreground)`
- **Chrome & status tokens**: Never hardcode neutrals. Always bind `var(--background)`, `var(--card)`, `var(--popover)`, `var(--border)`, `var(--foreground)`, `var(--muted-foreground)`, `var(--accent)`, `var(--lh-accent)`, `var(--lh-error)`, `var(--lh-warning)`, `var(--lh-success)` with safe dark fallbacks (matching `flashcards/src/styles.css`).

---

## 6. Number & Date Formatting Rules

Blend LearnHarness's precision for small session-level numbers with T3 Code's compact readability for multi-million aggregate dashboards:

| Value type | Rule | Examples | Source / Rationale |
|---|---|---|---|
| **Tokens (aggregates, hero, chart Y-axis, table)** | **Adopt T3's 3-significant-digit compact formatter** (`packages/shared/src/usageFormat.ts:94-112`): `< 1,000` integer with commas; `>= 1,000` scale by `K / M / B / T` with `>= 100` → 0 decimals, `>= 10` → 1 decimal, `< 10` → 2 decimals, strip trailing `.0+`, re-scale if rounding hits `1000`. | `842`, `38.4K`, `1.24M`, `76.4M`, `4.18B` | LH's `formatTokens` (`components/usage-format.ts:17-21`) stops at `M` (`1200M` instead of `1.2B`) and uses lowercase `k`. T3's `K/M/B/T` with 3 sig figs avoids cramped `1000M` labels and distinguishes `4.18B` vs `3.25B` in hero totals. |
| **USD (totals, hero, chart, model rows)** | **Hybrid of LH + T3**: `>= $1` → `Intl.NumberFormat` 2 decimals with grouping (`$1,248.04`, `$42.18`); `0 < v < $0.01` → 4 decimals (`$0.0042`) following LH's `formatUsd` (`usage-format.ts:7-9`); `$0.01 <= v < $1` → 2 decimals (`$0.48`) in dashboard tables/axes, 4 decimals in per-session/per-model detail dialogs. | `$0.0042`, `$0.48`, `$42.18`, `$5,312.64` | LearnHarness learning sessions often spend cents (`$0.0035`); pure 2-decimal T3 formatting would round those to `$0.00` and look broken. |
| **Missing / subscription USD** | Follow LH's `planCostLabel` (`usage-format.ts:11-14`): never `$0.00` when unpriced. | `CLI`, `Subscription`, `$14.20 + CLI`, `—` | Matches `StatsBar` honesty contract. |
| **Percentages (shares & cache hit)** | Adopt T3's `formatPercent` (`usageFormat.ts:114-122`): 1 decimal, clamp `<0.1%` for tiny non-zero shares and `>99.9%` for near-100% shares so non-zero never reads `0.0%` and partial never reads `100.0%`. | `<0.1%`, `40.4%`, `>99.9%` | Prevents misleading rounding in breakdown tables. |
| **Counts (sessions, turns, calls)** | `Intl.NumberFormat` integer (`1,240 sessions`), pluralized cleanly (`1 session` / `2 sessions`). | `1 session`, `48 sessions` | Matches T3 `formatCount`. |
| **Dates & hours** | Civil `YYYY-MM-DD` keys in user's local IANA timezone (`formatDayShort`: `Sep 6`; `formatHourShort`: `2 PM` or `14:00` per locale, appending short TZ on DST fall-back repeat; tooltip in 24h mode: `2 PM today` / `9 PM yesterday`). | `SEP 6` (axis), `Oct 21` (table), `2 PM today` (tooltip) | DST-safe; matches `t3-usageFormat.ts:124-294` and `flashcards/src/dashboard.js:17-27`. |

---

## 7. Accessibility Notes

- **Explicit `:focus-visible` everywhere**: Because `app/globals.css:28-31` sets `outline: none` globally, every button, segmented tab, legend toggle, table row button, horizontal scroller, and interactive chart root must declare `.ut-root :is(button, [tabindex="0"]):focus-visible { box-shadow: 0 0 0 2px var(--lh-accent); }` (host-mounted `ctx.ui.mountButton` already manages its own focus ring).
- **Color is never the sole channel**: Every series pairs its color dot/line with a text label in the legend and tooltip; Breakdown Model rows pair the colored bar with model + provider text; unpriced/CLI states use explicit text (`CLI`, `Subscription`, `—`), never color tint alone.
- **Screen-reader parity for visuals**:
  - Chart `<svg>` carries `aria-hidden="true"`, paired with keyboard bucket stepping (`ArrowLeft`/`ArrowRight`/`Home`/`End` + `aria-live="polite"` readout) AND an `.ut-sr-only` data `<table>` with `<caption>`, `<th scope="col">`, and `<th scope="row">`.
  - Tokens-by-type stacked bar carries `aria-hidden="true"`; its `<ul aria-label="Tokens by type">` legend exposes every segment label, formatted value, and `.ut-sr-only` percentage (`UsageShareBar.tsx:54-67`).
- **Reduced motion**: Wrap refresh spinner rotation and skeleton shimmer (if any) in `@media (prefers-reduced-motion: no-preference)`.
- **Overlay & Escape discipline**: Use `ctx.ui.openMenu` and `ctx.ui.openDialog` for dropdowns and the model detail modal so Escape, outside-click dismissal, and focus restoration automatically obey LearnHarness's host interaction contract (`docs/dialog-overlay-contract.md`). Chart tooltip Escape handling must check that no host dialog/menu is open first.

---

## 8. Open Questions / Risks for the Human

1. **Reading other plugins' `data/usage.jsonl` *(verify)***: `docs/plugin-authoring.md:602-603` notes plugin inference appends to each plugin's `data/usage.jsonl`, while `ctx.learning` only provides `listSessions()`, `getSession(id)`, `graph()`, and `readGraphFile()`. Should `usage-tracker`'s Node backend scan `<learningData>/plugins/*/data/usage.jsonl` and `<learningData>/core-plugin-data/*/data/usage.jsonl` directly from `ctx.learning.directory` (and what is the exact JSONL line schema?), or scope v1 strictly to `ChatRecord.turns` + `ChatRecord.extractions`?
2. **Side-chat & compaction usage *(verify)***: `ChatRecord.sideChats` (`contracts-chat.md:693-705`) records `model` and `at`, not `CallUsage` steps. Are side-chat and compaction calls logged inside `ChatRecord.turns`, stored elsewhere, or unrecorded? If unrecorded, add a one-line footnote in the coverage notice so totals don't look unexpectedly low.
3. **Subscription / CLI provider list *(verify)***: `components/stats-bar.tsx:4,95-96` references `CLAUDE_CODE_PROVIDER`, `subscriptionLabel`, and `subscriptionLabels` from internal `@/src/core`. Confirm the exact provider ID prefixes (e.g. `claude-code`, `openai-codex`, etc.) that should label as `CLI` / `Subscription` instead of generic `—` (unpriced).
4. **Performance at large history sizes**: Reading every session JSON via `ctx.learning.getSession(id)` on each open could be slow on a slow machine if a learner has hundreds of large sessions (each containing `messages` and base64 `imageSnapshots`). Recommend caching per-session extracted usage summaries keyed by `ChatSummary.updatedAt` in `ctx.dataDirectory` so incremental refreshes only parse changed sessions.
5. **Custom price overrides**: T3 offers a "Model prices" override dialog (`UsagePriceOverrides`) for unpriced models. Deferring price overrides to v2 keeps v1 focused and read-only, or should v1 expose a minimal JSON/table override in plugin Settings (`registerSettings`)?
6. **Live updates while view is open**: Should the dashboard auto-refresh on `ctx.onAppEvent` (`turn-settled`) with a debounce, or stay pull-on-mount + manual refresh button to avoid background CPU spikes during study?
