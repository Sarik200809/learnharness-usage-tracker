import type { PluginFrontendContext } from "learnharness-plugin-api";
import type {
	BreakdownId,
	GroupId,
	KindFilter,
	MetricId,
	RangeId,
	Report,
	ReportQuery,
	SourceId,
} from "../core/types.ts";
import {
	DEFAULT_SETTINGS,
	fetchReport,
	fetchSettings,
	triggerRefresh,
	updateSettings,
} from "./api.ts";
import { clear, el } from "./dom.ts";
import { mountToolbar } from "./components/toolbar.ts";
import { createHero } from "./components/hero.ts";
import { renderLegend } from "./components/legend.ts";
import { renderChart } from "./components/chart.ts";
import { renderTotals } from "./components/totals.ts";
import { renderTypeBar } from "./components/type-bar.ts";
import { createBreakdown } from "./components/breakdown.ts";
import { renderFootnote, renderSourceNotice } from "./components/notices.ts";
import {
	renderEmptyEver,
	renderErrorBanner,
	renderSkeleton,
	type ErrorBannerHandle,
} from "./components/states.ts";

export interface UsagePageController {
	reload(forceBackend?: boolean): void;
	notifyChanged(): void;
	dispose(): void;
}

const DEFAULT_LIMIT = 50;
/** Backend cap on breakdown rows (index.ts parseQuery). */
const MAX_LIMIT = 1000;

export function mountUsagePage(
	ctx: PluginFrontendContext,
	container: HTMLElement,
	signal: AbortSignal,
	onDispose?: () => void,
): UsagePageController {
	const ac = new AbortController();
	let disposed = false;

	let query: ReportQuery = {
		range: DEFAULT_SETTINGS.defaultRange,
		metric: DEFAULT_SETTINGS.defaultMetric,
		groupBy: DEFAULT_SETTINGS.defaultGroup,
		sources: [],
		kind: "all",
		breakdown: DEFAULT_SETTINGS.defaultBreakdown,
		limit: DEFAULT_LIMIT,
	};

	let report: Report | null = null;
	let loading = true;
	let settingsReadOnly = false;
	let generation = 0;
	let extraWide = false;
	const mutedKeys = new Set<string>();

	let notifyTimer: ReturnType<typeof setTimeout> | null = null;
	let savePrefsTimer: ReturnType<typeof setTimeout> | null = null;
	let dimTimer: ReturnType<typeof setTimeout> | null = null;

	let legendAc: AbortController | null = null;
	let chartAc: AbortController | null = null;
	let noticeAc: AbortController | null = null;
	let errorHandle: ErrorBannerHandle | null = null;

	// Build stable layout shell
	const root = el("div", { className: "ut-root" });
	const inner = el("div", { className: "ut-container" });
	const toolbarSlot = el("header", { className: "ut-toolbar-slot" });
	const noticeSlot = el("div", { className: "ut-notice-slot" });
	const errorSlot = el("div", { className: "ut-error-slot" });
	const bodySlot = el("main", { className: "ut-body" });

	// Dashboard slots (mounted when report.hasAnyUsage is true)
	const heroSlot = el("div", { className: "ut-hero-slot" });
	const legendSlot = el("div", { className: "ut-legend-slot" });
	const heroCol = el("div", { className: "ut-hero-col" }, heroSlot, legendSlot);
	const chartSlot = el("div", { className: "ut-chart-slot" });
	const heroGrid = el("section", { className: "ut-hero-grid" }, heroCol, chartSlot);
	const totalsSlot = el("section", { className: "ut-totals-slot" });
	const typeBarSlot = el("section", { className: "ut-typebar-slot" });
	const breakdownSlot = el("section", { className: "ut-breakdown-slot" });
	const footnoteSlot = el("footer", { className: "ut-footnote-slot" });
	const dashboard = el(
		"div",
		{ className: "ut-dashboard" },
		heroGrid,
		totalsSlot,
		typeBarSlot,
		breakdownSlot,
		footnoteSlot,
	);

	inner.append(toolbarSlot, noticeSlot, errorSlot, bodySlot);
	root.appendChild(inner);
	container.replaceChildren(root);

	/** Re-renders replace nodes; remember the focused control by its data-focus-key and restore it. */
	const focusedKey = (): string | null => {
		const active = document.activeElement;
		return active instanceof HTMLElement && root.contains(active) ? (active.dataset.focusKey ?? null) : null;
	};
	const restoreFocus = (key: string | null): void => {
		if (!key) return;
		const active = document.activeElement;
		if (active instanceof HTMLElement && active.dataset.focusKey === key && root.contains(active)) return;
		const target = root.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`);
		target?.focus({ preventScroll: true });
	};

	const hasActiveFilters = (): boolean =>
		query.sources.length > 0 || query.kind !== "all" || mutedKeys.size > 0;

	const savePrefs = (): void => {
		void updateSettings(ctx, {
			defaultRange: query.range,
			defaultMetric: query.metric,
		}).catch(() => {
			// Best-effort preference persistence; never disrupt view.
		});
	};
	const scheduleSavePrefs = (): void => {
		if (settingsReadOnly || disposed) return;
		if (savePrefsTimer !== null) clearTimeout(savePrefsTimer);
		savePrefsTimer = setTimeout(() => {
			savePrefsTimer = null;
			if (disposed || ac.signal.aborted) return;
			savePrefs();
		}, 400);
	};

	const startDimTimer = (): void => {
		if (dimTimer !== null) clearTimeout(dimTimer);
		if (!report) return;
		dimTimer = setTimeout(() => {
			dimTimer = null;
			if (!disposed && loading) {
				bodySlot.classList.add("ut-dim");
			}
		}, 150);
	};

	const clearDim = (): void => {
		if (dimTimer !== null) {
			clearTimeout(dimTimer);
			dimTimer = null;
		}
		bodySlot.classList.remove("ut-dim");
	};

	const clearError = (): void => {
		errorHandle?.dispose();
		errorHandle = null;
	};

	const hero = createHero(ctx, heroSlot, ac.signal);

	/** Query fields the user changed before saved defaults arrived: init() must not undo them. */
	const touched = new Set<"range" | "metric" | "groupBy" | "breakdown">();

	const breakdown = createBreakdown(
		ctx,
		breakdownSlot,
		{
			onChangeTab: (tab: BreakdownId) => {
				if (query.breakdown === tab) return;
				touched.add("breakdown");
				query = { ...query, breakdown: tab, limit: DEFAULT_LIMIT };
				void loadReport(false);
			},
			onOpenSession: (sessionId: string) => {
				ctx.app.openSession(sessionId);
			},
			onShowAll: () => {
				if (!report) return;
				// The backend accepts at most MAX_LIMIT rows.
				query = { ...query, limit: Math.min(MAX_LIMIT, Math.max(report.breakdownTotal, DEFAULT_LIMIT)) };
				void loadReport(false);
			},
			onResetFilters: () => resetFilters(),
		},
		ac.signal,
	);

	const toolbar = mountToolbar(
		ctx,
		toolbarSlot,
		{ query, report, loading },
		{
			onRange: (range: RangeId) => {
				if (query.range === range) return;
				touched.add("range");
				query = { ...query, range, limit: DEFAULT_LIMIT };
				scheduleSavePrefs();
				void loadReport(false);
			},
			onMetric: (metric: MetricId) => {
				if (query.metric === metric) return;
				touched.add("metric");
				query = { ...query, metric };
				scheduleSavePrefs();
				void loadReport(false);
			},
			onGroup: (groupBy: GroupId) => {
				if (query.groupBy === groupBy) return;
				touched.add("groupBy");
				mutedKeys.clear();
				query = { ...query, groupBy };
				void loadReport(false);
			},
			onSources: (sources: SourceId[]) => {
				const nextKind: KindFilter =
					sources.length === 1 && sources[0] === "plugin" ? "all" : query.kind;
				mutedKeys.clear();
				query = { ...query, sources, kind: nextKind, limit: DEFAULT_LIMIT };
				void loadReport(false);
			},
			onKind: (kind: KindFilter) => {
				if (query.kind === kind) return;
				mutedKeys.clear();
				query = { ...query, kind, limit: DEFAULT_LIMIT };
				void loadReport(false);
			},
			onRefresh: () => {
				void loadReport(true);
			},
		},
		ac.signal,
	);

	const resetFilters = (): void => {
		mutedKeys.clear();
		query = {
			...query,
			sources: [],
			kind: "all",
			limit: DEFAULT_LIMIT,
		};
		void loadReport(false);
	};

	const renderLegendAndChart = (): void => {
		if (!report) return;
		const keep = focusedKey();

		legendAc?.abort();
		legendAc = new AbortController();
		renderLegend(
			legendSlot,
			{
				report,
				mutedKeys,
				onToggleMute: (key: string) => {
					if (mutedKeys.has(key)) mutedKeys.delete(key);
					else mutedKeys.add(key);
					renderLegendAndChart();
				},
			},
			legendAc.signal,
		);

		chartAc?.abort();
		chartAc = new AbortController();
		renderChart(
			chartSlot,
			{
				report,
				mutedKeys,
				extraWide,
				hasActiveFilters: hasActiveFilters(),
				onResetFilters: resetFilters,
			},
			chartAc.signal,
		);
		restoreFocus(keep);
	};

	const renderAll = (): void => {
		const keep = focusedKey();
		toolbar.update({ query, report, loading });

		if (!report) {
			if (loading) {
				renderSkeleton(bodySlot);
			}
			return;
		}

		noticeAc?.abort();
		noticeAc = new AbortController();
		renderSourceNotice(ctx, noticeSlot, report, noticeAc.signal, ac.signal);

		if (!report.hasAnyUsage) {
			hero.dispose();
			breakdown.dispose();
			renderEmptyEver(bodySlot);
			return;
		}

		if (bodySlot.firstElementChild !== dashboard) {
			bodySlot.replaceChildren(dashboard);
		}

		hero.render(report);
		renderLegendAndChart();
		renderTotals(totalsSlot, report);
		renderTypeBar(typeBarSlot, report);
		breakdown.render(report, hasActiveFilters());
		renderFootnote(footnoteSlot, report);
		restoreFocus(keep);
	};

	const loadReport = async (forceBackend: boolean): Promise<void> => {
		if (disposed || ac.signal.aborted) return;
		const gen = ++generation;
		loading = true;
		toolbar.update({ query, report, loading });
		startDimTimer();
		if (!report) {
			renderSkeleton(bodySlot);
		}

		try {
			if (forceBackend) {
				await triggerRefresh(ctx);
				if (gen !== generation || disposed || ac.signal.aborted) return;
			}
			const next = await fetchReport(ctx, query);
			if (gen !== generation || disposed || ac.signal.aborted) return;
			report = next;
			loading = false;
			clearDim();
			clearError();
			renderAll();
		} catch (err) {
			if (gen !== generation || disposed || ac.signal.aborted) return;
			loading = false;
			clearDim();
			// The body still shows the previous query's data: keep it visibly stale.
			if (report) bodySlot.classList.add("ut-dim");
			toolbar.update({ query, report, loading });
			if (!report) {
				clear(bodySlot);
			}
			const msg = err instanceof Error ? err.message : "Failed to load usage report.";
			clearError();
			errorHandle = renderErrorBanner(
				ctx,
				errorSlot,
				msg,
				() => {
					void loadReport(false);
				},
				ac.signal,
			);
		}
	};

	// Observe container width for chart tick density (disconnects cleanly on abort)
	let resizeObserver: ResizeObserver | null = null;
	if (typeof ResizeObserver !== "undefined") {
		resizeObserver = new ResizeObserver((entries) => {
			if (disposed || ac.signal.aborted) return;
			const entry = entries[0];
			if (!entry) return;
			const nextExtraWide = entry.contentRect.width >= 900;
			if (nextExtraWide !== extraWide) {
				extraWide = nextExtraWide;
				if (report && report.hasAnyUsage) {
					chartAc?.abort();
					chartAc = new AbortController();
					renderChart(
						chartSlot,
						{
							report,
							mutedKeys,
							extraWide,
							hasActiveFilters: hasActiveFilters(),
							onResetFilters: resetFilters,
						},
						chartAc.signal,
					);
				}
			}
		});
		resizeObserver.observe(root);
	}

	// Bootstrap: load settings defaults first, then first report.
	const init = async (): Promise<void> => {
		renderSkeleton(bodySlot);
		try {
			const settings = await fetchSettings(ctx);
			if (disposed || ac.signal.aborted) return;
			settingsReadOnly = settings.readOnly;
			query = {
				...query,
				range: touched.has("range") ? query.range : settings.defaultRange,
				metric: touched.has("metric") ? query.metric : settings.defaultMetric,
				groupBy: touched.has("groupBy") ? query.groupBy : settings.defaultGroup,
				breakdown: touched.has("breakdown") ? query.breakdown : settings.defaultBreakdown,
			};
		} catch {
			// Fall back to DEFAULT_SETTINGS if settings.get fails.
		}
		if (disposed || ac.signal.aborted) return;
		await loadReport(false);
	};

	const dispose = (): void => {
		if (disposed) return;
		disposed = true;
		if (notifyTimer !== null) clearTimeout(notifyTimer);
		if (savePrefsTimer !== null) {
			// Leaving right after a range/metric change: still remember it.
			clearTimeout(savePrefsTimer);
			savePrefsTimer = null;
			savePrefs();
		}
		if (dimTimer !== null) clearTimeout(dimTimer);
		resizeObserver?.disconnect();
		resizeObserver = null;
		legendAc?.abort();
		chartAc?.abort();
		noticeAc?.abort();
		clearError();
		hero.dispose();
		breakdown.dispose();
		toolbar.dispose();
		ac.abort();
		onDispose?.();
	};

	signal.addEventListener("abort", dispose, { once: true });

	void init();

	return {
		reload(forceBackend = false) {
			void loadReport(forceBackend);
		},
		notifyChanged() {
			if (disposed || ac.signal.aborted) return;
			if (notifyTimer !== null) clearTimeout(notifyTimer);
			notifyTimer = setTimeout(() => {
				notifyTimer = null;
				if (!disposed && !ac.signal.aborted) {
					void loadReport(false);
				}
			}, 500);
		},
		dispose,
	};
}
