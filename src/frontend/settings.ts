import type {
	PluginFrontendContext,
	PluginSettingsRow,
	PluginSettingsSchema,
	PluginWidgetHandle,
} from "learnharness-plugin-api";
import type {
	BreakdownId,
	GroupId,
	MetricId,
	OnlinePriceStatus,
	Price,
	PriceRow,
	PricesPayload,
	RangeId,
	Settings,
} from "../core/types.ts";
import { formatCount, formatTokens, prettyModel } from "../core/format.ts";
import { MAX_PRICE_PER_M } from "../core/pricing.ts";
import {
	fetchPrices,
	fetchSettings,
	refreshOnlinePrices,
	updatePrices,
	updateSettings,
	type SettingsResponse,
} from "./api.ts";
import { clear, el, on } from "./dom.ts";

// docs/development.md (UI rules): the main settings hold the defaults and two toggles; model prices live on
// their own sub-page ("Model prices ›") because almost nobody needs to touch them.

function buildSettingsSchema(
	settings: Settings,
	readOnly: boolean,
	onSave: (patch: Partial<Settings>) => Promise<void>,
): PluginSettingsSchema {
	const rows: PluginSettingsRow[] = [
		{
			type: "dropdown",
			key: "defaultRange",
			label: "Default time range",
			description: "Initial window when opening the Usage view.",
			value: settings.defaultRange,
			disabled: readOnly,
			options: [
				{ value: "24h", label: "Past 24 hours" },
				{ value: "7d", label: "Past 7 days" },
				{ value: "30d", label: "Past 30 days" },
				{ value: "90d", label: "Past 90 days" },
				{ value: "all", label: "All time" },
			],
			onChange: (val) => onSave({ defaultRange: val as RangeId }),
		},
		{
			type: "dropdown",
			key: "defaultMetric",
			label: "Default metric",
			description: "Show processed tokens or API-equivalent cost first.",
			value: settings.defaultMetric,
			disabled: readOnly,
			options: [
				{ value: "tokens", label: "Tokens" },
				{ value: "cost", label: "Cost" },
			],
			onChange: (val) => onSave({ defaultMetric: val as MetricId }),
		},
		{
			type: "dropdown",
			key: "defaultGroup",
			label: "Default series grouping",
			description: "How the legend and chart group series by default.",
			value: settings.defaultGroup,
			disabled: readOnly,
			options: [
				{ value: "provider", label: "Provider" },
				{ value: "model", label: "Model" },
				{ value: "source", label: "Source" },
			],
			onChange: (val) => onSave({ defaultGroup: val as GroupId }),
		},
		{
			type: "dropdown",
			key: "defaultBreakdown",
			label: "Default breakdown tab",
			description: "Initial table tab at the bottom of the dashboard.",
			value: settings.defaultBreakdown,
			disabled: readOnly,
			options: [
				{ value: "model", label: "Model" },
				{ value: "day", label: "Day" },
				{ value: "session", label: "Session" },
			],
			onChange: (val) => onSave({ defaultBreakdown: val as BreakdownId }),
		},
		{
			type: "toggle",
			key: "showApiEquivalent",
			label: "Show API-equivalent cost",
			description: "Estimate what subscription usage (ChatGPT, Claude Code) would cost on the paid API.",
			value: settings.showApiEquivalent,
			disabled: readOnly,
			onChange: (val) => onSave({ showApiEquivalent: val }),
		},
		{
			type: "toggle",
			key: "onlinePrices",
			label: "Live prices",
			description: "Download OpenRouter's public price list once a day. Nothing about you is sent.",
			value: settings.onlinePrices,
			disabled: readOnly,
			onChange: (val) => onSave({ onlinePrices: val }),
		},
	];
	return { rows };
}

/** "2 min ago", "3 h ago", "2 days ago". */
export function timeAgo(at: number, now = Date.now()): string {
	const s = Math.max(0, Math.round((now - at) / 1000));
	if (s < 60) return "just now";
	const m = Math.round(s / 60);
	if (m < 60) return `${m} min ago`;
	const h = Math.round(m / 60);
	if (h < 48) return `${h} h ago`;
	return `${Math.round(h / 24)} days ago`;
}

/** USD per 1M tokens: at least 2 decimals, up to 4 ("$2.00", "$0.125", "$0.0375"). */
export function formatRate(n: number): string {
	const fixed = n.toFixed(4).replace(/0{1,2}$/, "");
	return `$${fixed}`;
}

/** Where a row's price comes from, in words. */
export function originText(row: PriceRow, online: OnlinePriceStatus, snapshotDate: string): string {
	const via = row.resolved.via ? `, priced as ${prettyModel(row.resolved.via)}` : "";
	switch (row.resolved.origin) {
		case "override":
			return `Your override${via}`;
		case "catalog":
			return "LearnHarness model list";
		case "alias":
			return `LearnHarness model list${via}`;
		case "online":
			return `${online.source}, live${via}`;
		case "snapshot":
			return `Bundled prices, ${snapshotDate}${via}`;
		case "recorded":
			return "Recorded by the plugin";
		case "none":
			return "No price found";
	}
}

/** Billed-cost note for a price row, or "" when none of its calls were billed by the provider. */
export function billedText(row: PriceRow): string {
	if (row.billedShare <= 0) return "";
	// "all" only when every call was billed; otherwise never round up to 100%.
	if (row.billedShare >= 1) return "all calls billed by provider";
	const pct = row.billedShare < 0.01 ? "<1%" : `${Math.min(99, Math.round(row.billedShare * 100))}%`;
	const ratio = row.resolved.billedRatio;
	const scaled = ratio !== undefined && row.billedShare < 1 ? `; other calls estimated at ×${ratio < 10 ? ratio.toFixed(2) : ratio.toFixed(1)} this price` : "";
	return `${pct} of calls billed by provider${scaled}`;
}

function onlineLine(online: OnlinePriceStatus): string {
	if (!online.enabled) return "Live prices are off. Using LearnHarness's model list and the bundled prices.";
	if (online.fetching) return `Updating from ${online.source}…`;
	if (online.error && online.fetchedAt === null) return `Couldn't get live prices: ${online.error} Using the bundled prices.`;
	if (online.fetchedAt === null) return `Live prices from ${online.source} will download shortly.`;
	const base = `Live prices from ${online.source}, updated ${timeAgo(online.fetchedAt)}.`;
	return online.error ? `${base} Last update failed: ${online.error}` : base;
}

function parsePriceField(raw: string): number | null {
	const trimmed = raw.trim();
	if (trimmed === "") return null;
	const n = Number(trimmed);
	if (!Number.isFinite(n) || n < 0 || n > MAX_PRICE_PER_M) return null;
	return n;
}

const FIELDS: readonly { key: keyof Price; label: string }[] = [
	{ key: "input", label: "Input" },
	{ key: "output", label: "Output" },
	{ key: "cacheRead", label: "Cache read" },
	{ key: "cacheWrite", label: "Cache write" },
];

export function mountSettingsPage(
	ctx: PluginFrontendContext,
	container: HTMLElement,
	signal: AbortSignal,
	onChanged?: () => void,
	watchChanges?: (fn: () => void) => () => void,
): () => void {
	const ac = new AbortController();
	const abort = (): void => ac.abort();
	signal.addEventListener("abort", abort, { once: true });

	let rowsHandle: PluginWidgetHandle<PluginSettingsSchema> | null = null;
	let viewAc: AbortController | null = null;
	let currentSettings: SettingsResponse | null = null;
	let currentPrices: PricesPayload | null = null;
	let view: "main" | "prices" = "main";
	/** Model whose override editor is open on the prices page. */
	let editing: string | null = null;
	/** Unsaved typing in the open editor, so a re-render keeps it. */
	let draft: Partial<Record<keyof Price, string>> = {};
	let rowError: { model: string; text: string } | null = null;
	/** Bumped whenever currentPrices is replaced, so a slower, older reload can't win. */
	let pricesGen = 0;
	/** A reload was skipped because an editor was open; catch up when it closes. */
	let pricesStale = false;
	const setPrices = (p: PricesPayload): void => {
		pricesGen++;
		currentPrices = p;
	};

	const root = el("div", { className: "ut-root ut-settings-root" });
	const bannerSlot = el("div", { className: "ut-settings-banner-slot" });
	const mainSlot = el("div", { className: "ut-settings-main" });
	const rowsSlot = el("div", { className: "ut-settings-rows-slot" });
	const navSlot = el("div", { className: "ut-settings-nav-slot" });
	const pricesSlot = el("div", { className: "ut-settings-prices", attrs: { hidden: true } });
	const statusEl = el("div", { className: "ut-sr-only", attrs: { "aria-live": "polite" } });
	mainSlot.append(rowsSlot, navSlot);
	root.append(bannerSlot, mainSlot, pricesSlot, statusEl);
	container.replaceChildren(root);
	ac.signal.addEventListener("abort", () => viewAc?.abort(), { once: true });

	const renderBanner = (text: string, isError: boolean): void => {
		clear(bannerSlot);
		if (!text) return;
		bannerSlot.appendChild(
			el("div", { className: isError ? "ut-error-banner" : "ut-settings-readonly", role: isError ? "alert" : "status", text }),
		);
	};

	const focusKey = (key: string): void => {
		root.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
	};

	const reloadPrices = async (): Promise<void> => {
		const gen = pricesGen;
		const prices = await fetchPrices(ctx);
		// Skip if a newer answer arrived meanwhile or the user opened an override editor.
		if (ac.signal.aborted || gen !== pricesGen) return;
		if (editing !== null) { pricesStale = true; return; }
		setPrices(prices);
		render();
	};
	/** Call after an editor closes without saving: apply any update that arrived meanwhile. */
	const catchUp = (): void => {
		if (!pricesStale || editing !== null) return;
		pricesStale = false;
		void reloadPrices().catch(() => {});
	};

	const handleSaveSettings = async (patch: Partial<Settings>): Promise<void> => {
		if (!currentSettings || currentSettings.readOnly) return;
		const saved = await updateSettings(ctx, patch);
		if (ac.signal.aborted) return;
		currentSettings = { ...saved, readOnly: false };
		rowsHandle?.update(buildSettingsSchema(currentSettings, false, handleSaveSettings));
		onChanged?.();
		// Live prices on/off changes where prices come from: refresh the summary row.
		if ("onlinePrices" in patch) void reloadPrices().catch(() => {});
	};

	const show = (next: "main" | "prices", focus?: string): void => {
		view = next;
		editing = null;
		draft = {};
		rowError = null;
		render();
		if (focus) focusKey(focus);
		else root.scrollIntoView({ block: "start" });
		catchUp();
	};

	// ── Main page: the "Model prices ›" row ──────────────────────────────────────────────

	const renderNav = (s: AbortSignal): void => {
		clear(navSlot);
		const p = currentPrices;
		const overrides = p ? p.rows.filter((r) => r.override !== null).length : 0;
		const unpriced = p ? p.rows.filter((r) => r.resolved.origin === "none").length : 0;
		const parts: string[] = [];
		if (p) {
			parts.push(formatCount(p.rows.length, "model"));
			if (overrides) parts.push(formatCount(overrides, "override"));
			if (unpriced) parts.push(`${unpriced} without a price`);
			parts.push(
				!p.online.enabled ? "bundled prices"
					: p.online.fetchedAt !== null ? `live, updated ${timeAgo(p.online.fetchedAt)}`
					: p.online.error ? "live prices unavailable, using bundled"
					: "live prices downloading",
			);
		}
		const btn = el(
			"button",
			{ className: "ut-settings-nav", type: "button", attrs: { "aria-label": "Model prices: view or override" } },
			el(
				"span",
				{ className: "ut-settings-nav-text" },
				el("span", { className: "ut-settings-nav-label", text: "Model prices" }),
				el("span", { className: "ut-settings-nav-desc", text: p ? parts.join(" · ") : "Loading…" }),
			),
			el("span", { className: "ut-settings-nav-chevron", text: "›", attrs: { "aria-hidden": "true" } }),
		);
		btn.dataset.focusKey = "nav:prices";
		on(btn, "click", () => {
			show("prices", "prices:back");
			if (currentPrices?.online.fetching) void reloadPrices().catch(() => {});
		}, s);
		navSlot.appendChild(btn);
	};

	// ── Prices sub-page ──────────────────────────────────────────────────────────────────

	const saveOverride = async (row: PriceRow, value: Price | null, busy: (b: boolean) => void): Promise<void> => {
		rowError = null;
		busy(true);
		try {
			const next = await updatePrices(ctx, { overrides: { [row.model]: value } });
			if (ac.signal.aborted) return;
			setPrices(next);
			pricesStale = false;
			if (editing === row.model) {
				editing = null;
				draft = {};
			}
			statusEl.textContent = value ? `Saved override for ${row.label}.` : `Removed override for ${row.label}.`;
			render();
			focusKey(`price:${row.model}:edit`);
			onChanged?.();
		} catch (err) {
			if (ac.signal.aborted) return;
			rowError = { model: row.model, text: err instanceof Error ? err.message : "Couldn't save the price." };
			busy(false);
			render();
		}
	};

	const renderEditor = (row: PriceRow, readOnly: boolean, s: AbortSignal): HTMLElement => {
		const start = row.override ?? row.resolved.price;
		const inputs = FIELDS.map(({ key, label }) => {
			const input = el("input", {
				className: "ut-price-input",
				type: "number",
				min: "0",
				step: "any",
				value: draft[key] ?? (start ? String(start[key]) : ""),
				placeholder: "0",
				disabled: readOnly,
				attrs: { "aria-label": `${label} price per 1M tokens for ${row.label}` },
			});
			input.dataset.focusKey = `price:${row.model}:${key}`;
			on(input, "input", () => { draft = { ...draft, [key]: input.value }; }, s);
			return { key, label, input };
		});
		const save = el("button", { className: "ut-btn-sm", type: "button", text: "Save override", disabled: readOnly });
		const cancel = el("button", { className: "ut-btn-sm ut-btn-ghost", type: "button", text: "Cancel" });
		const remove = row.override
			? el("button", { className: "ut-btn-sm ut-btn-ghost ut-btn-danger", type: "button", text: "Remove override", disabled: readOnly })
			: null;
		save.dataset.focusKey = `price:${row.model}:save`;
		cancel.dataset.focusKey = `price:${row.model}:cancel`;
		if (remove) remove.dataset.focusKey = `price:${row.model}:remove`;
		const busy = (b: boolean): void => {
			for (const f of inputs) f.input.disabled = readOnly || b;
			save.disabled = readOnly || b;
			cancel.disabled = b;
			if (remove) remove.disabled = readOnly || b;
		};
		on(save, "click", () => {
			const vals = inputs.map((f) => parsePriceField(f.input.value));
			if (vals.some((v) => v === null)) {
				rowError = { model: row.model, text: "Enter a number from 0 to 1,000,000 for all four prices." };
				render();
				return;
			}
			const [input, output, cacheRead, cacheWrite] = vals as number[];
			void saveOverride(row, { input: input!, output: output!, cacheRead: cacheRead!, cacheWrite: cacheWrite! }, busy);
		}, s);
		on(cancel, "click", () => {
			editing = null;
			draft = {};
			rowError = null;
			render();
			focusKey(`price:${row.model}:edit`);
			catchUp();
		}, s);
		if (remove) on(remove, "click", () => void saveOverride(row, null, busy), s);

		return el(
			"div",
			{ className: "ut-price-editor" },
			el(
				"div",
				{ className: "ut-price-editor-grid" },
				...inputs.map((f) => el("label", { className: "ut-price-field" }, el("span", { text: f.label }), f.input)),
			),
			rowError?.model === row.model ? el("div", { className: "ut-price-err", role: "alert", text: rowError.text }) : null,
			el("div", { className: "ut-price-editor-actions" }, save, cancel, remove),
		);
	};

	const renderPrices = (s: AbortSignal): void => {
		clear(pricesSlot);
		const p = currentPrices;
		const readOnly = currentSettings?.readOnly ?? false;

		const back = el("button", { className: "ut-btn-sm ut-btn-ghost ut-settings-back", type: "button", text: "‹ Settings" });
		back.dataset.focusKey = "prices:back";
		on(back, "click", () => show("main", "nav:prices"), s);

		pricesSlot.append(
			back,
			el(
				"div",
				{ className: "ut-prices-head" },
				el("h3", { className: "ut-prices-title", text: "Model prices" }),
				el("p", {
					className: "ut-prices-intro",
					text: "USD per 1M tokens. Prices are found automatically: LearnHarness's model list first (live prices first for OpenRouter models), then live OpenRouter prices, then the prices bundled with the plugin. Calls OpenRouter reported a charge for use that charge instead. Override a price only if it's wrong.",
				}),
			),
		);
		if (!p) return;

		const onlineText = el("span", { text: onlineLine(p.online) });
		const updateBtn = p.online.enabled
			? el("button", { className: "ut-btn-sm ut-btn-ghost", type: "button", text: p.online.fetching ? "Updating…" : "Update now", disabled: p.online.fetching })
			: null;
		if (updateBtn) {
			updateBtn.dataset.focusKey = "prices:update";
			on(updateBtn, "click", async () => {
				updateBtn.disabled = true;
				updateBtn.textContent = "Updating…";
				try {
					setPrices(await refreshOnlinePrices(ctx));
					if (ac.signal.aborted || !currentPrices) return;
					statusEl.textContent = currentPrices.online.error ? `Update failed: ${currentPrices.online.error}` : "Live prices updated.";
					render();
					focusKey("prices:update");
					onChanged?.();
				} catch (err) {
					if (ac.signal.aborted) return;
					const msg = err instanceof Error ? err.message : "Update failed.";
					statusEl.textContent = msg;
					onlineText.textContent = `Update failed: ${msg}`;
					updateBtn.disabled = false;
					updateBtn.textContent = "Update now";
				}
			}, s);
		}
		pricesSlot.appendChild(
			el(
				"div",
				{ className: p.online.error ? "ut-prices-online ut-prices-online-warn" : "ut-prices-online" },
				onlineText,
				updateBtn,
			),
		);

		if (p.rows.length === 0) {
			pricesSlot.appendChild(el("p", { className: "ut-settings-empty", text: "No models used yet. They show up here after your first session." }));
			return;
		}

		const list = el("ul", { className: "ut-price-list" });
		for (const row of p.rows) {
			const price = row.resolved.price;
			const isEditing = editing === row.model;
			const editBtn = el("button", {
				className: "ut-btn-sm ut-btn-ghost",
				type: "button",
				text: row.override ? "Edit override" : "Override",
				disabled: readOnly,
				attrs: { "aria-expanded": isEditing, "aria-label": `${row.override ? "Edit override" : "Override"} for ${row.label}` },
			});
			editBtn.dataset.focusKey = `price:${row.model}:edit`;
			on(editBtn, "click", () => {
				editing = isEditing ? null : row.model;
				draft = {};
				rowError = null;
				render();
				focusKey(editing ? `price:${row.model}:input` : `price:${row.model}:edit`);
				catchUp();
			}, s);

			const rates = price
				? el(
						"dl",
						{ className: "ut-price-rates" },
						...FIELDS.flatMap(({ key, label }) => [
							el("dt", { text: label }),
							el("dd", { text: formatRate(price[key]) }),
						]),
					)
				: el("div", {
						className: "ut-price-none",
						text: row.billedShare >= 1
							? "No price needed: every call has the provider's billed cost."
							: row.billedShare > 0
								? "Billed calls show their real cost; the rest show — until it has a price."
								: "Cost shows as — until it has a price.",
					});

			list.appendChild(
				el(
					"li",
					{ className: "ut-price-item" },
					el(
						"div",
						{ className: "ut-price-item-head" },
						el(
							"div",
							{ className: "ut-price-id" },
							el("div", { className: "ut-price-model", text: prettyModel(row.model), title: row.model }),
							el("div", {
								className: row.resolved.origin === "none" && row.billedShare < 1 ? "ut-price-origin ut-status-warn" : "ut-price-origin",
								text: [originText(row, p.online, p.snapshotDate), `${formatTokens(row.tokens)} tokens`, billedText(row)].filter(Boolean).join(" · "),
							}),
						),
						editBtn,
					),
					rates,
					isEditing ? renderEditor(row, readOnly, s) : null,
				),
			);
		}
		pricesSlot.appendChild(list);
	};

	const render = (): void => {
		// Keep keyboard focus on the same control across a rebuild (host blocks native Tab).
		const active = document.activeElement;
		const kept = active instanceof HTMLElement && root.contains(active) ? active.dataset.focusKey : undefined;
		viewAc?.abort();
		viewAc = new AbortController();
		mainSlot.hidden = view !== "main";
		pricesSlot.hidden = view !== "prices";
		if (view === "main") renderNav(viewAc.signal);
		else renderPrices(viewAc.signal);
		if (kept) focusKey(kept);
	};

	const load = async (): Promise<void> => {
		rowsSlot.replaceChildren(el("div", { className: "ut-settings-loading", text: "Loading settings…" }));
		try {
			const [settings, prices] = await Promise.all([fetchSettings(ctx), fetchPrices(ctx)]);
			if (ac.signal.aborted) return;
			currentSettings = settings;
			setPrices(prices);
			renderBanner(
				settings.readOnly ? "Settings file uses a newer version than this plugin supports. Editing is disabled to protect your data." : "",
				false,
			);
			clear(rowsSlot);
			rowsHandle?.dispose();
			rowsHandle = ctx.ui.mountSettingsRows(
				rowsSlot,
				buildSettingsSchema(settings, settings.readOnly, handleSaveSettings),
				{ signal: ac.signal },
			);
			render();
		} catch (err) {
			if (ac.signal.aborted) return;
			clear(rowsSlot);
			renderBanner(err instanceof Error ? err.message : "Failed to load settings.", true);
		}
	};

	void load();
	// Backend changed something (live prices arrived, another window saved): refresh the price
	// data, unless an override editor is open; don't yank the form away from the user.
	const unwatch = watchChanges?.(() => {
		if (!currentPrices) return;
		if (editing !== null) { pricesStale = true; return; }
		void reloadPrices().catch(() => {});
	});
	ac.signal.addEventListener("abort", () => unwatch?.(), { once: true });

	return () => {
		ac.abort();
		viewAc?.abort();
		rowsHandle?.dispose();
		rowsHandle = null;
	};
}
