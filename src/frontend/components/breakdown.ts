import { noPriceTitle } from "../text.ts";
import type {
	PluginBadgeProps,
	PluginFrontendContext,
	PluginWidgetHandle,
} from "learnharness-plugin-api";
import type { BreakdownId, BreakdownRow, Report } from "../../core/types.ts";
import {
	formatInt,
	formatPercent,
	formatSessionDate,
	formatTableDate,
	formatTokens,
	formatUsd,
} from "../../core/format.ts";
import { clear, el, on } from "../dom.ts";
import { seriesColorVar } from "./chart-math.ts";
import { renderSegmented, type SegmentedOption } from "./segmented.ts";

/** Most rows the backend returns (page.ts MAX_LIMIT). */
const MAX_ROWS = 1000;

export interface BreakdownCallbacks {
	onChangeTab: (tab: BreakdownId) => void;
	onOpenSession: (sessionId: string) => void;
	onShowAll: () => void;
	onResetFilters: () => void;
}

export interface BreakdownController {
	render(report: Report, hasActiveFilters: boolean): void;
	dispose(): void;
}

export function createBreakdown(
	ctx: PluginFrontendContext,
	container: HTMLElement,
	callbacks: BreakdownCallbacks,
	signal: AbortSignal,
): BreakdownController {
	let renderAc: AbortController | null = null;
	let badgeHandles: PluginWidgetHandle<PluginBadgeProps>[] = [];

	const disposeChildren = (): void => {
		renderAc?.abort();
		renderAc = null;
		for (const h of badgeHandles) h.dispose();
		badgeHandles = [];
	};

	signal.addEventListener("abort", disposeChildren, { once: true });

	return {
		render(report: Report, hasActiveFilters: boolean) {
			disposeChildren();
			clear(container);

			renderAc = new AbortController();
			const localSignal = renderAc.signal;

			const tab = report.query.breakdown;
			const dayLabel = report.bucket === "hour" ? "Hour" : report.bucket === "week" ? "Week" : "Day";
			const options: SegmentedOption<BreakdownId>[] = [
				{ value: "model", label: "Model" },
				{ value: "day", label: dayLabel },
				{ value: "session", label: "Session" },
			];

			const header = el(
				"div",
				{ className: "ut-breakdown-head" },
				el("h2", { className: "ut-section-heading", text: "Breakdown" }),
				renderSegmented(
					{
						label: "Breakdown view",
						options,
						value: tab,
						onChange: callbacks.onChangeTab,
					},
					localSignal,
				).el,
			);

			const section = el("div", { className: "ut-section" }, header);

			if (report.breakdown.length === 0) {
				const empty = el(
					"div",
					{ className: "ut-table-empty" },
					el("span", { text: "No activity matches the current filters." }),
				);
				if (hasActiveFilters) {
					const btn = el("button", {
						className: "ut-link-btn",
						type: "button",
						text: "Reset filters",
					});
					on(btn, "click", callbacks.onResetFilters, localSignal);
					empty.appendChild(btn);
				}
				section.appendChild(empty);
				container.appendChild(section);
				return;
			}

			const tableWrap = el("div", {
				className: "ut-table-wrap",
				tabIndex: 0,
				attrs: { "aria-label": "Breakdown table" },
			});

			let table: HTMLElement;
			if (tab === "model") {
				table = buildModelTable(report);
			} else if (tab === "day") {
				table = buildDayTable(report);
			} else {
				table = buildSessionTable(ctx, report, callbacks.onOpenSession, localSignal, badgeHandles);
			}

			tableWrap.appendChild(table);
			section.appendChild(tableWrap);

			if (report.breakdownTotal > report.breakdown.length && report.breakdown.length >= MAX_ROWS) {
				// The backend sends at most MAX_ROWS rows: say so instead of a button that can't do more.
				section.appendChild(el("div", { className: "ut-table-footer ut-muted", text: `Showing top ${formatInt(MAX_ROWS)} of ${formatInt(report.breakdownTotal)}` }));
			} else if (report.breakdownTotal > report.breakdown.length) {
				const showAll = el("button", {
					className: "ut-show-all-btn",
					type: "button",
					text: `Show all (${formatInt(report.breakdownTotal)})`,
				});
				on(showAll, "click", callbacks.onShowAll, localSignal);
				section.appendChild(el("div", { className: "ut-table-footer" }, showAll));
			}

			container.appendChild(section);
		},
		dispose() {
			disposeChildren();
		},
	};
}

function buildModelTable(report: Report): HTMLElement {
	const isCost = report.query.metric === "cost";
	const rows = report.breakdown;

	let peakMetric = 0;
	for (const r of rows) {
		const v = isCost ? (r.costUsd ?? 0) : r.tokens;
		if (v > peakMetric) peakMetric = v;
	}

	const thead = el(
		"thead",
		null,
		el(
			"tr",
			null,
			el("th", { className: "ut-col-rank", text: "#", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-main", text: "Model", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num", text: "Cost", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num ut-col-share", text: "Share", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num", text: "Tokens", attrs: { scope: "col" } }),
		),
	);

	const tbody = el("tbody");
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i]!;
		const color = seriesColorVar(row.colorIndex);
		const metricVal = isCost ? (row.costUsd ?? 0) : row.tokens;
		const barPct = peakMetric > 0 && metricVal > 0 ? Math.max(2, (metricVal / peakMetric) * 100) : 0;

		const labelText = row.sub ? `${row.label} · ${row.sub}` : row.label;
		const nameCell = el(
			"td",
			{ className: "ut-col-main" },
			el(
				"div",
				{ className: "ut-model-cell" },
				el(
					"div",
					{ className: "ut-model-line" },
					el("span", {
						className: "ut-dot",
						style: `background:${color}`,
						attrs: { "aria-hidden": "true" },
					}),
					el("span", { className: "ut-model-name", text: labelText, title: labelText }),
				),
				barPct > 0
					? el(
							"div",
							{ className: "ut-model-bar-track", attrs: { "aria-hidden": "true" } },
							el("div", {
								className: "ut-model-bar-fill",
								style: `width:${barPct.toFixed(1)}%;background:${color}`,
							}),
						)
					: null,
			),
		);

		const costText = formatUsd(row.costUsd, { approx: row.approxCost });
		const shareText = isCost && row.costUsd === null ? "—" : formatPercent(row.share);

		tbody.appendChild(
			el(
				"tr",
				{ className: "ut-tr" },
				el("td", { className: "ut-col-rank", text: String(i + 1) }),
				nameCell,
				el("td", {
					className: "ut-col-num",
					text: costText,
					title: row.costUsd === null ? noPriceTitle(report) : undefined,
				}),
				el("td", { className: "ut-col-num ut-col-share ut-muted", text: shareText }),
				el("td", { className: "ut-col-num", text: formatTokens(row.tokens) }),
			),
		);
	}

	return el("table", { className: "ut-table" }, thead, tbody);
}

function buildDayTable(report: Report): HTMLElement {
	const unitLabel =
		report.bucket === "hour" ? "Hour" : report.bucket === "week" ? "Week" : "Date";

	const thead = el(
		"thead",
		null,
		el(
			"tr",
			null,
			el("th", { className: "ut-col-main", text: unitLabel, attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num", text: "Cost", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num", text: "Tokens", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num ut-col-share", text: "Sessions", attrs: { scope: "col" } }),
		),
	);

	const tbody = el("tbody");
	for (const row of report.breakdown) {
		const primaryDate =
			row.at !== undefined ? formatTableDate(row.at, report.bucket) : row.label;
		const dateCell = el(
			"td",
			{ className: "ut-col-main" },
			el("span", { className: "ut-day-primary", text: primaryDate }),
			row.sub ? el("span", { className: "ut-day-sub", text: ` · ${row.sub}` }) : null,
		);

		tbody.appendChild(
			el(
				"tr",
				{ className: "ut-tr" },
				dateCell,
				el("td", {
					className: "ut-col-num",
					text: formatUsd(row.costUsd, { approx: row.approxCost }),
					title: row.costUsd === null ? noPriceTitle(report, true) : undefined,
				}),
				el("td", { className: "ut-col-num", text: formatTokens(row.tokens) }),
				el("td", {
					className: "ut-col-num ut-col-share ut-muted",
					text: row.sessions !== undefined ? formatInt(row.sessions) : "—",
				}),
			),
		);
	}

	return el("table", { className: "ut-table" }, thead, tbody);
}

function buildSessionTable(
	ctx: PluginFrontendContext,
	report: Report,
	onOpenSession: (sessionId: string) => void,
	signal: AbortSignal,
	badgeHandles: PluginWidgetHandle<PluginBadgeProps>[],
): HTMLElement {
	const thead = el(
		"thead",
		null,
		el(
			"tr",
			null,
			el("th", { className: "ut-col-main", text: "Session", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num ut-col-share", text: "Turns", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num", text: "Cost", attrs: { scope: "col" } }),
			el("th", { className: "ut-col-num", text: "Tokens", attrs: { scope: "col" } }),
		),
	);

	const tbody = el("tbody");
	const nowMs = report.generatedAt || Date.now();

	for (const row of report.breakdown) {
		const tr = renderSessionRow(ctx, report, row, nowMs, onOpenSession, signal, badgeHandles);
		tbody.appendChild(tr);
	}

	return el("table", { className: "ut-table" }, thead, tbody);
}

function renderSessionRow(
	ctx: PluginFrontendContext,
	report: Report,
	row: BreakdownRow,
	nowMs: number,
	onOpenSession: (sessionId: string) => void,
	signal: AbortSignal,
	badgeHandles: PluginWidgetHandle<PluginBadgeProps>[],
): HTMLElement {
	const titleText = row.label || "Untitled session";
	const titleNode = row.sessionId
		? el("button", {
				className: "ut-session-btn",
				type: "button",
				text: titleText,
				title: `Open session: ${titleText}`,
			})
		: el("span", { className: "ut-session-title", text: titleText, title: titleText });

	if (row.sessionId && titleNode instanceof HTMLButtonElement) {
		const id = row.sessionId;
		on(titleNode, "click", () => onOpenSession(id), signal);
	}

	const meta = el("div", { className: "ut-session-meta" });
	if (row.sessionKind) {
		const badgeHost = el("span", { className: "ut-session-badge" });
		meta.appendChild(badgeHost);
		badgeHandles.push(
			ctx.ui.mountBadge(
				badgeHost,
				{ text: row.sessionKind === "practice" ? "Practice" : "Teaching" },
				{ signal },
			),
		);
	}
	if (row.at !== undefined) {
		meta.appendChild(
			el("span", { className: "ut-session-date", text: formatSessionDate(row.at, nowMs) }),
		);
	}

	const sessionCell = el(
		"td",
		{ className: "ut-col-main" },
		el("div", { className: "ut-session-cell" }, titleNode, meta),
	);

	const tr = el(
		"tr",
		{ className: row.sessionId ? "ut-tr ut-tr-clickable" : "ut-tr" },
		sessionCell,
		el("td", { className: "ut-col-num ut-col-share ut-muted", text: formatInt(row.turns) }),
		el("td", {
			className: "ut-col-num",
			text: formatUsd(row.costUsd, { approx: row.approxCost }),
			title: row.costUsd === null ? noPriceTitle(report, true) : undefined,
		}),
		el("td", { className: "ut-col-num", text: formatTokens(row.tokens) }),
	);

	if (row.sessionId) {
		const id = row.sessionId;
		on(
			tr,
			"click",
			(ev) => {
				// Avoid double-triggering if the inner button handled it.
				if (ev.target instanceof Element && ev.target.closest("button")) return;
				onOpenSession(id);
			},
			signal,
		);
	}

	return tr;
}
