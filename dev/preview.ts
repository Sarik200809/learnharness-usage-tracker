import type {
	PluginBadgeProps,
	PluginButtonProps,
	PluginDialogProps,
	PluginFrontendContext,
	PluginMenuProps,
	PluginNotification,
	PluginSettingsRow,
	PluginSettingsSchema,
	PluginView,
	PluginWidgetHandle,
	PluginWidgetOptions,
} from "learnharness-plugin-api";
import type {
	Price,
	PricesUpdate,
	ReportQuery,
	Settings,
} from "../src/core/types.ts";
import { activate } from "../src/frontend/main.ts";
import { DEFAULT_SETTINGS } from "../src/frontend/api.ts";
import {
	buildFixturePrices,
	buildFixtureReport,
	FIXTURE_OPTIONS,
	type FixtureId,
} from "./fixtures.ts";
import { applyTheme, PREVIEW_THEMES } from "./themes.ts";

// ── Minimal fake LearnHarness host UI widgets ────────────────────────────────────────────

interface ActiveMenu {
	anchor: HTMLElement;
	el: HTMLElement;
	onClose?: () => void | Promise<void>;
	cleanup: () => void;
}

function createFakeUi(): PluginFrontendContext["ui"] {
	let openMenuState: ActiveMenu | null = null;

	const closeCurrentMenu = (notify: boolean): void => {
		if (!openMenuState) return;
		const cur = openMenuState;
		openMenuState = null;
		cur.cleanup();
		cur.el.remove();
		if (notify && cur.onClose) void cur.onClose();
	};

	const inertHandle = <T,>(): PluginWidgetHandle<T> => ({
		update() {},
		dispose() {},
	});

	return {
		mountButton(
			container: HTMLElement,
			initial: PluginButtonProps,
			options: PluginWidgetOptions,
		): PluginWidgetHandle<PluginButtonProps> {
			if (options.signal.aborted) return inertHandle();
			let props = { ...initial };
			const btn = document.createElement("button");
			btn.type = "button";

			const sync = (): void => {
				btn.className = `lh-btn lh-btn-${props.variant ?? "default"} lh-btn-${props.size ?? "default"}`;
				btn.disabled = Boolean(props.disabled);
				btn.title = props.title ?? "";
				btn.setAttribute("aria-label", props.label);
				btn.replaceChildren();
				if (props.icon) {
					const iconWrap = document.createElement("span");
					iconWrap.className = "lh-btn-icon";
					iconWrap.setAttribute("aria-hidden", "true");
					// Trusted static plugin SVG
					iconWrap.innerHTML = props.icon;
					btn.appendChild(iconWrap);
				}
				if (!props.iconOnly) {
					const span = document.createElement("span");
					span.textContent = props.label;
					btn.appendChild(span);
				}
			};

			btn.addEventListener(
				"click",
				() => {
					if (!btn.disabled) void props.onClick();
				},
				{ signal: options.signal },
			);

			sync();
			container.replaceChildren(btn);

			const dispose = (): void => {
				btn.remove();
			};
			options.signal.addEventListener("abort", dispose, { once: true });

			return {
				update(patch) {
					props = { ...props, ...patch };
					sync();
				},
				dispose,
			};
		},

		mountBadge(
			container: HTMLElement,
			initial: PluginBadgeProps,
			options: PluginWidgetOptions,
		): PluginWidgetHandle<PluginBadgeProps> {
			if (options.signal.aborted) return inertHandle();
			let props = { ...initial };
			const span = document.createElement("span");
			span.className = "lh-badge";

			const sync = (): void => {
				span.textContent = props.text;
				if (props.color) {
					span.style.color = props.color;
					span.style.background = `color-mix(in oklab, ${props.color} 15%, transparent)`;
				} else {
					span.style.color = "";
					span.style.background = "";
				}
			};
			sync();
			container.replaceChildren(span);

			const dispose = (): void => span.remove();
			options.signal.addEventListener("abort", dispose, { once: true });
			return {
				update(patch) {
					props = { ...props, ...patch };
					sync();
				},
				dispose,
			};
		},

		openMenu(
			anchor: HTMLElement,
			initial: PluginMenuProps,
			options: PluginWidgetOptions,
		): PluginWidgetHandle<PluginMenuProps> {
			if (options.signal.aborted) return inertHandle();
			// Toggle closed if same anchor
			if (openMenuState && openMenuState.anchor === anchor) {
				closeCurrentMenu(true);
				return inertHandle();
			}
			closeCurrentMenu(true);

			let props = { ...initial };
			const menu = document.createElement("div");
			menu.className = "lh-menu";
			menu.setAttribute("role", "menu");
			if (props.label) menu.setAttribute("aria-label", props.label);

			const renderItems = (): void => {
				menu.replaceChildren();
				for (const item of props.items) {
					const btn = document.createElement("button");
					btn.type = "button";
					btn.className = "lh-menu-item";
					btn.setAttribute("role", "menuitem");
					btn.textContent = item.label;
					btn.disabled = Boolean(item.disabled);
					btn.addEventListener("click", () => {
						closeCurrentMenu(false);
						void item.onSelect();
					});
					menu.appendChild(btn);
				}
			};
			renderItems();

			const rect = anchor.getBoundingClientRect();
			menu.style.left = `${Math.max(8, Math.round(rect.left))}px`;
			menu.style.top = `${Math.round(rect.bottom + 4)}px`;
			document.body.appendChild(menu);

			const menuAc = new AbortController();
			const onPointerDown = (ev: MouseEvent): void => {
				if (menu.contains(ev.target as Node) || anchor.contains(ev.target as Node)) return;
				closeCurrentMenu(true);
			};
			const onKeyDown = (ev: KeyboardEvent): void => {
				if (ev.key === "Escape") {
					ev.preventDefault();
					closeCurrentMenu(true);
					anchor.querySelector("button")?.focus();
				}
			};
			setTimeout(() => {
				if (!menuAc.signal.aborted) {
					window.addEventListener("mousedown", onPointerDown, { signal: menuAc.signal });
					window.addEventListener("keydown", onKeyDown, { signal: menuAc.signal });
				}
			}, 0);

			const entry: ActiveMenu = {
				anchor,
				el: menu,
				onClose: props.onClose,
				cleanup: () => menuAc.abort(),
			};
			openMenuState = entry;

			const dispose = (): void => {
				if (openMenuState === entry) {
					closeCurrentMenu(false);
				}
			};
			options.signal.addEventListener("abort", dispose, { once: true });

			return {
				update(patch) {
					props = { ...props, ...patch };
					entry.onClose = props.onClose;
					renderItems();
				},
				dispose,
			};
		},

		openDialog(
			initial: PluginDialogProps,
			options: PluginWidgetOptions,
		): PluginWidgetHandle<PluginDialogProps> {
			if (options.signal.aborted) return inertHandle();
			const backdrop = document.createElement("div");
			backdrop.className = "lh-dialog-backdrop";
			const card = document.createElement("div");
			card.className = "lh-dialog";
			card.setAttribute("role", "dialog");
			card.setAttribute("aria-modal", "true");
			card.setAttribute("aria-label", initial.title);

			const closeBtn = document.createElement("button");
			closeBtn.type = "button";
			closeBtn.className = "lh-dialog-close";
			closeBtn.textContent = "✕";
			closeBtn.setAttribute("aria-label", "Close dialog");

			const contentHost = document.createElement("div");
			card.append(closeBtn, contentHost);
			backdrop.appendChild(card);
			document.body.appendChild(backdrop);

			const dialogAc = new AbortController();
			if (initial.content instanceof HTMLElement) {
				contentHost.appendChild(initial.content);
			} else {
				void initial.content(contentHost, dialogAc.signal);
			}

			const close = (notify: boolean): void => {
				dialogAc.abort();
				backdrop.remove();
				if (notify && initial.onClose) void initial.onClose();
			};
			closeBtn.addEventListener("click", () => close(true), { signal: dialogAc.signal });
			backdrop.addEventListener(
				"mousedown",
				(ev) => {
					if (ev.target === backdrop) close(true);
				},
				{ signal: dialogAc.signal },
			);
			window.addEventListener(
				"keydown",
				(ev) => {
					if (ev.key === "Escape") {
						ev.preventDefault();
						close(true);
					}
				},
				{ signal: dialogAc.signal },
			);
			options.signal.addEventListener("abort", () => close(false), { once: true });

			return {
				update() {},
				dispose: () => close(false),
			};
		},

		mountSettingsRows(
			container: HTMLElement,
			initial: PluginSettingsSchema,
			options: PluginWidgetOptions,
		): PluginWidgetHandle<PluginSettingsSchema> {
			if (options.signal.aborted) return inertHandle();
			let schema = initial;
			const wrap = document.createElement("div");
			wrap.className = "lh-settings-rows";

			const render = (): void => {
				wrap.replaceChildren();
				for (const row of schema.rows) {
					wrap.appendChild(renderFakeSettingsRow(row));
				}
			};
			render();
			container.replaceChildren(wrap);

			const dispose = (): void => wrap.remove();
			options.signal.addEventListener("abort", dispose, { once: true });

			return {
				update(patch) {
					if (patch.rows) schema = { rows: patch.rows };
					render();
				},
				dispose,
			};
		},

		// Unused in this plugin, stubbed cleanly to satisfy PluginUi interface
		mountModelPicker: () => inertHandle(),
		mountThinkingPicker: () => inertHandle(),
		mountKnowledgePicker: () => inertHandle(),
		mountComposer: () => inertHandle(),
		mountDictation: () => ({
			...inertHandle(),
			toggle() {},
			async finish() {},
			cancel() {},
		}),
		mountStandardComposer: () => inertHandle(),
		mountMarkdown: () => inertHandle(),
		mountTree: () => inertHandle(),
		mountWorkerResult: () => inertHandle(),
		openSurface: () => inertHandle(),
	};
}

function renderFakeSettingsRow(row: PluginSettingsRow): HTMLElement {
	const item = document.createElement("div");
	item.className = "lh-settings-row";

	const info = document.createElement("div");
	info.className = "lh-settings-info";
	const lbl = document.createElement("div");
	lbl.className = "lh-settings-label";
	lbl.textContent = row.label;
	info.appendChild(lbl);
	if (row.description) {
		const desc = document.createElement("div");
		desc.className = "lh-settings-desc";
		desc.textContent = row.description;
		info.appendChild(desc);
	}

	const ctrl = document.createElement("div");
	ctrl.className = "lh-settings-ctrl";

	if (row.type === "dropdown") {
		const select = document.createElement("select");
		select.className = "lh-select";
		select.disabled = Boolean(row.disabled);
		for (const opt of row.options) {
			const o = document.createElement("option");
			o.value = opt.value;
			o.textContent = opt.label;
			o.selected = opt.value === row.value;
			select.appendChild(o);
		}
		select.addEventListener("change", () => {
			void row.onChange(select.value);
		});
		ctrl.appendChild(select);
	} else if (row.type === "toggle") {
		const input = document.createElement("input");
		input.type = "checkbox";
		input.className = "lh-toggle";
		input.checked = row.value;
		input.disabled = Boolean(row.disabled);
		input.addEventListener("change", () => {
			void row.onChange(input.checked);
		});
		ctrl.appendChild(input);
	}

	item.append(info, ctrl);
	return item;
}

// ── Bootstrap Preview App ────────────────────────────────────────────────────────────────

const params = new URLSearchParams(window.location.search);
let currentFixture: FixtureId =
	(FIXTURE_OPTIONS.find((f) => f.id === params.get("fixture"))?.id as FixtureId | undefined) ??
	"showcase";
let currentThemeId =
	PREVIEW_THEMES.find((t) => t.id === params.get("theme"))?.id ?? PREVIEW_THEMES[0]!.id;
let currentWidth = params.get("width") ?? "1100";
let currentViewMode: "usage" | "settings" =
	params.get("view") === "settings" ? "settings" : "usage";

let settingsState: Settings = { ...DEFAULT_SETTINGS };
const priceOverrides: Record<string, Price | null> = {};
let revision = 1;

const notifListeners = new Set<(n: PluginNotification) => void>();
const resyncListeners = new Set<() => void>();
let registeredView: PluginView | null = null;
let registeredSettingsMount: PluginView["mount"] | null = null;

const toastEl = document.getElementById("preview-toast")!;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(msg: string): void {
	toastEl.textContent = msg;
	toastEl.classList.add("visible");
	if (toastTimer) clearTimeout(toastTimer);
	toastTimer = setTimeout(() => toastEl.classList.remove("visible"), 2600);
}

const activationAc = new AbortController();

const fakeCtx: PluginFrontendContext = {
	manifest: {
		apiVersion: 1,
		id: "usage-tracker",
		name: "Usage",
		version: "0.1.0",
		minAppVersion: "0.7.0",
	},
	signal: activationAc.signal,
	cleanup() {},
	registerView(view) {
		registeredView = view;
		return () => {
			registeredView = null;
		};
	},
	registerAction() {
		return () => {};
	},
	placeAction() {
		return () => {};
	},
	refreshActions() {},
	registerSubmissionInterceptor() {
		return () => {};
	},
	refreshSubmissions() {},
	registerSettings(arg: unknown): any {
		if (typeof arg === "function") {
			registeredSettingsMount = arg as PluginView["mount"];
			return () => {
				registeredSettingsMount = null;
			};
		}
		return { update() {}, dispose() {} };
	},
	ui: createFakeUi(),
	registerCodeBlock() {
		return () => {};
	},
	registerToolRenderer() {
		return () => {};
	},
	registerQuestionRenderer() {
		return () => {};
	},
	registerProblemRenderer() {
		return () => {};
	},
	async call<T = unknown>(operation: string, input?: unknown): Promise<T> {
		// ?live=1: route to the REAL backend running inside `node dev/serve.mjs --live`.
		if (params.get("live") === "1") {
			const res = await fetch(`/call/${encodeURIComponent(operation)}`, { method: "POST", body: JSON.stringify(input ?? {}) });
			const body = (await res.json()) as { ok: boolean; value?: unknown; error?: string };
			if (!body.ok) throw new Error(body.error ?? "Backend call failed");
			return body.value as T;
		}
		if (operation === "report") {
			if (currentFixture === "error") {
				throw new Error("Simulated backend error: unable to read learning data directory.");
			}
			const q = input as ReportQuery;
			return buildFixtureReport(currentFixture, q, settingsState, priceOverrides, revision) as T;
		}
		if (operation === "refresh") {
			revision += 1;
			return { revision } as T;
		}
		if (operation === "settings.get") {
			return { ...settingsState, readOnly: false } as T;
		}
		if (operation === "settings.set") {
			const patch = (input ?? {}) as Partial<Settings>;
			settingsState = { ...settingsState, ...patch };
			return { ...settingsState } as T;
		}
		if (operation === "prices.get") {
			return buildFixturePrices(currentFixture, priceOverrides, settingsState.onlinePrices) as T;
		}
		if (operation === "prices.refreshOnline") {
			await new Promise((r) => setTimeout(r, 600));
			return buildFixturePrices(currentFixture, priceOverrides, settingsState.onlinePrices) as T;
		}
		if (operation === "prices.set") {
			const upd = (input ?? {}) as PricesUpdate;
			if (upd.overrides) {
				for (const [k, v] of Object.entries(upd.overrides)) {
					if (v === null) delete priceOverrides[k];
					else priceOverrides[k] = v;
				}
			}
			return buildFixturePrices(currentFixture, priceOverrides, settingsState.onlinePrices) as T;
		}
		throw new Error(`Unknown operation: ${operation}`);
	},
	documents: {
		async toMarkdown() {
			throw new Error("Not implemented in preview");
		},
	},
	onNotification(listener) {
		notifListeners.add(listener);
		return () => notifListeners.delete(listener);
	},
	onAppEvent() {
		return () => {};
	},
	onResync(listener) {
		resyncListeners.add(listener);
		return () => resyncListeners.delete(listener);
	},
	app: {
		pathname: () => "/plugins/usage-tracker/usage",
		openSession(id: string) {
			showToast(`ctx.app.openSession("${id}")`);
		},
		openHome() {
			showToast("ctx.app.openHome()");
		},
		openView() {
			setViewMode("usage");
		},
		openSettings() {
			setViewMode("settings");
		},
	},
};

activate(fakeCtx);

// ── Preview Harness Controls ─────────────────────────────────────────────────────────────

const frameEl = document.getElementById("preview-frame")!;
const mountEl = document.getElementById("preview-mount")!;
const hostTitleEl = document.getElementById("preview-host-title")!;
const fixtureSelect = document.getElementById("sel-fixture") as HTMLSelectElement;
const themeSelect = document.getElementById("sel-theme") as HTMLSelectElement;
const widthSelect = document.getElementById("sel-width") as HTMLSelectElement;
const viewSelect = document.getElementById("sel-view") as HTMLSelectElement;

for (const f of FIXTURE_OPTIONS) {
	const opt = document.createElement("option");
	opt.value = f.id;
	opt.textContent = f.label;
	opt.selected = f.id === currentFixture;
	fixtureSelect.appendChild(opt);
}

for (const t of PREVIEW_THEMES) {
	const opt = document.createElement("option");
	opt.value = t.id;
	opt.textContent = `${t.name} (${t.mode})`;
	opt.selected = t.id === currentThemeId;
	themeSelect.appendChild(opt);
}

widthSelect.value = currentWidth;
viewSelect.value = currentViewMode;

let mountAc: AbortController | null = null;
let mountCleanup: (() => void | Promise<void>) | void;

function mountActiveView(): void {
	mountAc?.abort();
	if (typeof mountCleanup === "function") void mountCleanup();
	mountAc = new AbortController();
	mountEl.replaceChildren();

	if (currentViewMode === "settings") {
		hostTitleEl.textContent = "Settings · Usage";
		mountEl.style.padding = "20px 24px";
		if (registeredSettingsMount) {
			const res = registeredSettingsMount(mountEl, mountAc.signal);
			if (typeof res === "function") mountCleanup = res;
		}
	} else {
		hostTitleEl.textContent = "Usage";
		mountEl.style.padding = "0";
		if (registeredView) {
			const res = registeredView.mount(mountEl, mountAc.signal);
			if (typeof res === "function") mountCleanup = res;
		}
	}
}

function setTheme(id: string): void {
	const found = PREVIEW_THEMES.find((t) => t.id === id) ?? PREVIEW_THEMES[0]!;
	currentThemeId = found.id;
	applyTheme(found);
}

function setWidth(w: string): void {
	currentWidth = w;
	if (w === "full") {
		frameEl.style.maxWidth = "none";
		frameEl.style.width = "100%";
	} else {
		frameEl.style.maxWidth = `${w}px`;
		frameEl.style.width = `${w}px`;
	}
}

function setViewMode(mode: "usage" | "settings"): void {
	currentViewMode = mode;
	viewSelect.value = mode;
	mountActiveView();
}

fixtureSelect.addEventListener("change", () => {
	currentFixture = fixtureSelect.value as FixtureId;
	// Re-mount cleanly so empty/error/range state transitions cleanly
	mountActiveView();
});

themeSelect.addEventListener("change", () => setTheme(themeSelect.value));
widthSelect.addEventListener("change", () => setWidth(widthSelect.value));
viewSelect.addEventListener("change", () => setViewMode(viewSelect.value as "usage" | "settings"));

// Hide preview bar when ?bare=1 is passed (handy for clean screenshots!)
if (params.get("bare") === "1") {
	document.getElementById("preview-bar")?.remove();
	frameEl.classList.add("bare");
}

setTheme(currentThemeId);
setWidth(currentWidth);
mountActiveView();
