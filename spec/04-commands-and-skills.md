# 04 · Commands and skills

## A. In-app commands (what the user can trigger)

| Action id | Name | Placement | Shortcut | Does |
|---|---|---|---|---|
| `open-usage` | Open usage | `sidebar` | scope `"app"`, unbound (Q3: no default shortcut) | `ctx.app.openView("usage")` |
| `refresh-usage` | Refresh | `top-bar` on view `usage` | scope `{views:["usage"]}`, unbound | Force rebuild of dirty sources, re-render |

Inside the page (plugin-owned controls, not host actions):
- Range segmented control: `24h · 7d · 30d · 90d · All`.
- Metric segmented control: `Cost · Tokens`.
- Group dropdown (`openMenu`): Provider / Model / Source.
- Source dropdown (`openMenu`): All / Conversation / Extraction / Jobs / Plugins.
- Kind dropdown (`openMenu`): All kinds / Teaching / Practice.
- Legend rows: click to mute/unmute a series.
- Breakdown toggle: Model / Day / Session.
- Keyboard inside the page: `←/→` on a focused segmented control moves the selection;
  chart is focusable, `←/→` moves the hover bucket, `Esc` clears it (must follow the host
  one-Escape rule: only handle Escape when our chart has focus and a bucket is active).

## B. Developer commands (`package.json` scripts)

| Command | Does |
|---|---|
| `npm run sdk` | Copy the skill's `types/` into `.sdk/` (one-off, before `npm install`) |
| `npm install` | esbuild, typescript, @types/node, SDK peers (pi-ai, pi-agent-core, typebox) for typecheck |
| `npm run build` | Clean + bundle into `dist/` (`main.js`, `backend.cjs`, `styles.css`, `manifest.json`, `README.md`, `LICENSE`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `node --test` on `tests/**/*.test.ts` (Node 26 runs TypeScript natively) |
| `npm run preview` | Build `dev/preview.js`; then `npm run serve` and open `http://127.0.0.1:4317/dev/preview.html` |
| `npm run serve` | Static server on `127.0.0.1:4317` for the preview (`node dev/serve.mjs --live` adds the real backend) |
| `npm run check` | typecheck + test + build + size budget check (N3) |
| `npm run package` | Build, then zip `usage-tracker/dist/` into `release/` |

After `npm run build`: LearnHarness → Settings → Community plugins → Refresh (first
time), enable **Usage**. For code changes to an already-loaded plugin: restart
LearnHarness (no hot reload).

## C. Skills to load

| Skill | When |
|---|---|
| `learnharness-plugins` (the authoring skill's `SKILL.md`) | Always, before touching plugin code |
| `dataviz` | Before writing chart/legend/color code |
| `playwright-cli` | Screenshots and video for review (05) |
| `hallmark` | Not used: this is a page inside an existing design system, not a new site |
| `codespaces` | Not needed: the build is tiny (esbuild), safe to run locally |
