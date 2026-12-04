import type { Report, ReportSeries } from "../../core/types.ts";
import { noPriceTitle } from "../text.ts";
import {
	formatAxisTick,
	formatTokens,
	formatTooltipDate,
	formatUsd,
	formatUsdAxis,
} from "../../core/format.ts";
import { clear, el, on, svgEl } from "../dom.ts";
import {
	buildAreaPath,
	buildCurvePath,
	niceScale,
	pickXTickIndices,
	seriesColorVar,
	type Point2D,
} from "./chart-math.ts";

const VIEW_W = 960;
const VIEW_H = 260;
const PLOT_TOP = 10;
const PLOT_BOTTOM = 258;
const PLOT_SPAN = PLOT_BOTTOM - PLOT_TOP;

export interface ChartProps {
	report: Report;
	mutedKeys: ReadonlySet<string>;
	extraWide: boolean;
	hasActiveFilters: boolean;
	onResetFilters: () => void;
}

function chartTitle(report: Report): string {
	const unit =
		report.bucket === "hour" ? "Hourly" : report.bucket === "week" ? "Weekly" : "Daily";
	if (report.query.metric === "cost") {
		return report.total.approxCost ? `${unit} cost (API-equivalent)` : `${unit} cost`;
	}
	return `${unit} processed tokens`;
}

export function renderChart(
	container: HTMLElement,
	props: ChartProps,
	signal: AbortSignal,
): void {
	clear(container);

	const { report, mutedKeys, extraWide, hasActiveFilters, onResetFilters } = props;
	const isCost = report.query.metric === "cost";
	const buckets = report.buckets;
	const visibleSeries: ReportSeries[] = report.series.filter((s) => !mutedKeys.has(s.key));

	// Compute peak across visible series (non-stacked layered areas).
	let maxVal = 0;
	for (const b of buckets) {
		for (const s of visibleSeries) {
			const v = finite(b.values[s.key]);
			if (v > maxVal) maxVal = v;
		}
	}

	const scale = niceScale(maxVal, 4, isCost ? 0.01 : 1);
	const toY = (v: number): number => {
		if (scale.max <= 0 || v <= 0) return PLOT_BOTTOM;
		const ratio = Math.min(1, v / scale.max);
		return PLOT_BOTTOM - ratio * PLOT_SPAN;
	};
	const toX = (i: number): number => {
		if (buckets.length <= 1) return VIEW_W / 2;
		return (i / (buckets.length - 1)) * VIEW_W;
	};

	const title = chartTitle(report);
	const titleEl = el("div", { className: "ut-chart-title", text: title });

	// Y-axis HTML column
	const yAxis = el("div", { className: "ut-chart-yaxis", attrs: { "aria-hidden": "true" } });
	for (const tick of scale.ticks) {
		const yPct = (toY(tick) / VIEW_H) * 100;
		yAxis.appendChild(
			el("span", {
				className: "ut-chart-ytick",
				text: isCost ? formatUsdAxis(tick) : formatTokens(tick),
				style: `top:${yPct.toFixed(3)}%`,
			}),
		);
	}

	// SVG plot
	const svg = svgEl("svg", {
		class: "ut-chart-svg",
		viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
		preserveAspectRatio: "none",
		"aria-hidden": "true",
	});

	// Horizontal gridlines
	for (const tick of scale.ticks) {
		const y = toY(tick);
		svg.appendChild(
			svgEl("line", {
				x1: 0,
				x2: VIEW_W,
				y1: y,
				y2: y,
				class: tick === 0 ? "ut-chart-grid ut-chart-grid-base" : "ut-chart-grid",
				"vector-effect": "non-scaling-stroke",
			}),
		);
	}

	// Precompute points per visible series (largest first so smaller series paint on top).
	const seriesPoints = new Map<string, Point2D[]>();
	const singlePointMarkers: { xPct: number; yPct: number; color: string }[] = [];

	for (const s of visibleSeries) {
		const color = seriesColorVar(s.colorIndex);
		const pts: Point2D[] = [];
		let nonZeroCount = 0;
		let lastNonZeroIdx = -1;

		for (let i = 0; i < buckets.length; i++) {
			const v = finite(buckets[i]!.values[s.key]);
			if (v > 0) {
				nonZeroCount++;
				lastNonZeroIdx = i;
			}
			pts.push({ x: toX(i), y: toY(v) });
		}
		seriesPoints.set(s.key, pts);

		if (pts.length >= 2 && nonZeroCount > 0) {
			svg.appendChild(
				svgEl("path", {
					d: buildAreaPath(pts, PLOT_BOTTOM),
					fill: color,
					class: "ut-chart-area",
				}),
			);
			svg.appendChild(
				svgEl("path", {
					d: buildCurvePath(pts),
					fill: "none",
					stroke: color,
					class: "ut-chart-line",
					"vector-effect": "non-scaling-stroke",
				}),
			);
		}

		// Show a crisp circular marker when data has only 1 bucket or 1 non-zero bucket.
		if (nonZeroCount === 1 && lastNonZeroIdx >= 0) {
			const p = pts[lastNonZeroIdx]!;
			singlePointMarkers.push({
				xPct: (p.x / VIEW_W) * 100,
				yPct: (p.y / VIEW_H) * 100,
				color,
			});
		}
	}

	const stage = el("div", {
		className: "ut-chart-stage",
		role: "group",
		tabIndex: 0,
		attrs: {
			"aria-roledescription": "interactive chart",
			"aria-label": `${title}. Use left and right arrow keys to inspect buckets.`,
		},
	});
	stage.dataset.focusKey = "chart-stage";
	stage.appendChild(svg);

	// Static single-point dots (HTML so they stay circular regardless of aspect ratio)
	for (const m of singlePointMarkers) {
		stage.appendChild(
			el("span", {
				className: "ut-chart-static-dot",
				style: `left:${m.xPct.toFixed(3)}%;top:${m.yPct.toFixed(3)}%;background:${m.color}`,
				attrs: { "aria-hidden": "true" },
			}),
		);
	}

	// Empty-range overlay when there is no activity in this window
	const isZeroRange = maxVal === 0;
	// Cost mode with usage but no visible price (e.g. subscriptions with API-equivalent off):
	// there IS activity, it just can't be priced, and resetting filters won't change that.
	const unpricedOnly = isCost && visibleSeries.some((s) => s.tokens > 0);
	if (isZeroRange) {
		const emptyBox = el(
			"div",
			{ className: "ut-chart-empty" },
			el("span", {
				className: "ut-chart-empty-text",
				text:
					visibleSeries.length === 0 && report.series.length > 0
						? "All series muted"
						: unpricedOnly
							? report.settings.showApiEquivalent
								? "No priced usage in this range"
								: "Subscription cost hidden: turn on Show API-equivalent cost in Settings"
							: "No activity in this range",
			}),
		);
		if (hasActiveFilters && !unpricedOnly) {
			const resetBtn = el("button", {
				className: "ut-link-btn",
				type: "button",
				text: "Reset filters",
			});
			on(resetBtn, "click", onResetFilters, signal);
			emptyBox.appendChild(resetBtn);
		}
		stage.appendChild(emptyBox);
	}

	// Dynamic hover overlay (crosshair + intersection dots + tooltip) — never re-renders SVG paths!
	const crosshair = el("div", {
		className: "ut-chart-crosshair",
		attrs: { "aria-hidden": "true" },
	});
	const dotsLayer = el("div", {
		className: "ut-chart-dots",
		attrs: { "aria-hidden": "true" },
	});
	const tooltip = el("div", {
		className: "ut-chart-tooltip",
		role: "status",
		attrs: { "aria-hidden": "true" },
	});
	const liveRegion = el("div", {
		className: "ut-sr-only",
		attrs: { "aria-live": "polite", "aria-atomic": "true" },
	});

	stage.append(crosshair, dotsLayer, tooltip, liveRegion);

	// Hover / keyboard interaction state
	let activeIdx: number | null = null;

	const clearActive = (): void => {
		activeIdx = null;
		crosshair.classList.remove("ut-visible");
		tooltip.classList.remove("ut-visible");
		tooltip.setAttribute("aria-hidden", "true");
		clear(dotsLayer);
	};

	const showBucket = (idx: number, announce: boolean): void => {
		if (buckets.length === 0) return;
		const clamped = Math.max(0, Math.min(buckets.length - 1, idx));
		activeIdx = clamped;
		const bucket = buckets[clamped]!;
		const x = toX(clamped);
		const xPct = (x / VIEW_W) * 100;

		crosshair.style.left = `${xPct.toFixed(3)}%`;
		crosshair.classList.add("ut-visible");

		// Dots on active non-zero series
		clear(dotsLayer);
		let highestY = PLOT_BOTTOM;
		let visibleTotal = 0;

		const rows: HTMLElement[] = [];
		const spokenParts: string[] = [];

		for (const s of visibleSeries) {
			const val = finite(bucket.values[s.key]);
			visibleTotal += val;
			const color = seriesColorVar(s.colorIndex);
			if (val > 0) {
				const py = toY(val);
				if (py < highestY) highestY = py;
				dotsLayer.appendChild(
					el("span", {
						className: "ut-chart-dot",
						style: `left:${xPct.toFixed(3)}%;top:${((py / VIEW_H) * 100).toFixed(3)}%;background:${color}`,
					}),
				);
			}

			const formatted = isCost
				? s.costUsd === null && val === 0
					? "—"
					: formatUsd(val, { approx: s.approxCost })
				: formatTokens(val);

			rows.push(
				el(
					"div",
					{ className: "ut-tip-row" },
					el(
						"span",
						{ className: "ut-tip-label" },
						el("span", { className: "ut-dot", style: `background:${color}` }),
						el("span", { className: "ut-tip-name", text: s.label }),
					),
					el("span", { className: "ut-tip-val", text: formatted }),
				),
			);

			if (val > 0) {
				spokenParts.push(`${s.label} ${formatted}`);
			}
		}

		const dateTitle = formatTooltipDate(bucket.start, report.bucket);
		const totalFormatted = isCost ? visibleCostTotal(visibleSeries, visibleTotal) : formatTokens(visibleTotal);

		clear(tooltip);
		tooltip.appendChild(el("div", { className: "ut-tip-head", text: dateTitle }));
		for (const r of rows) tooltip.appendChild(r);
		if (visibleSeries.length > 1) {
			tooltip.appendChild(
				el(
					"div",
					{ className: "ut-tip-row ut-tip-total" },
					el("span", { text: "Total" }),
					el("span", { className: "ut-tip-val", text: totalFormatted }),
				),
			);
		}

		tooltip.classList.add("ut-visible");
		tooltip.setAttribute("aria-hidden", "false");

		// Clamp tooltip cleanly inside stage bounds
		const stageW = stage.clientWidth || 1;
		const stageH = stage.clientHeight || 1;
		const tipW = tooltip.offsetWidth || 160;
		const tipH = tooltip.offsetHeight || 80;
		const anchorX = (xPct / 100) * stageW;
		const anchorY = (highestY / VIEW_H) * stageH;
		const gap = 12;

		let leftPx = anchorX + gap;
		if (leftPx + tipW > stageW - 6) {
			leftPx = anchorX - tipW - gap;
		}
		leftPx = Math.max(6, Math.min(stageW - tipW - 6, leftPx));

		let topPx = anchorY - tipH / 2;
		topPx = Math.max(6, Math.min(stageH - tipH - 6, topPx));

		tooltip.style.setProperty("--ut-tip-x", `${Math.round(leftPx)}px`);
		tooltip.style.setProperty("--ut-tip-y", `${Math.round(topPx)}px`);

		if (announce) {
			const summary =
				spokenParts.length > 0
					? `${dateTitle}: ${spokenParts.join(", ")}. Total ${totalFormatted}.`
					: `${dateTitle}: ${totalFormatted}.`;
			liveRegion.textContent = summary;
		}
	};

	// LearnHarness blocks native Tab traversal, so clicking the chart is how it gets focus for ←/→/Esc.
	on(stage, "pointerdown", () => stage.focus({ preventScroll: true }), signal);

	on(
		stage,
		"pointermove",
		(ev) => {
			if (buckets.length === 0) return;
			const rect = stage.getBoundingClientRect();
			if (rect.width <= 0) return;
			const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
			const idx = buckets.length === 1 ? 0 : Math.round(ratio * (buckets.length - 1));
			if (idx !== activeIdx) {
				showBucket(idx, false);
			}
		},
		signal,
	);

	on(stage, "pointerleave", () => clearActive(), signal);

	on(
		stage,
		"keydown",
		(ev) => {
			if (buckets.length === 0) return;
			if (ev.key === "ArrowLeft") {
				ev.preventDefault();
				const next = activeIdx === null ? buckets.length - 1 : Math.max(0, activeIdx - 1);
				showBucket(next, true);
			} else if (ev.key === "ArrowRight") {
				ev.preventDefault();
				const next = activeIdx === null ? 0 : Math.min(buckets.length - 1, activeIdx + 1);
				showBucket(next, true);
			} else if (ev.key === "Home") {
				ev.preventDefault();
				showBucket(0, true);
			} else if (ev.key === "End") {
				ev.preventDefault();
				showBucket(buckets.length - 1, true);
			} else if (ev.key === "Escape" && activeIdx !== null) {
				// Host one-Escape rule: only consume Escape when a bucket is active.
				ev.preventDefault();
				ev.stopPropagation();
				clearActive();
				liveRegion.textContent = "";
			}
		},
		signal,
	);

	on(stage, "blur", () => clearActive(), signal);

	const plotRow = el("div", { className: "ut-chart-plot" }, yAxis, stage);

	// X-axis labels
	// Each label sits under its own bucket (edge labels align inward so they stay inside).
	const xTrack = el("div", { className: "ut-chart-xtrack" });
	const xAxis = el("div", { className: "ut-chart-xaxis", attrs: { "aria-hidden": "true" } }, xTrack);
	for (const idx of pickXTickIndices(buckets.length, extraWide)) {
		const b = buckets[idx]!;
		const pct = (toX(idx) / VIEW_W) * 100;
		const align = buckets.length > 1 && pct <= 0.5 ? " ut-chart-xtick-start" : buckets.length > 1 && pct >= 99.5 ? " ut-chart-xtick-end" : "";
		xTrack.appendChild(
			el("span", {
				className: `ut-chart-xtick${align}`,
				style: `left:${pct.toFixed(3)}%`,
				text: formatAxisTick(b.start, report.bucket),
			}),
		);
	}

	// Accessible visually-hidden data table for screen readers
	const srTable = buildSrTable(report, visibleSeries, title);

	const wrap = el("div", { className: "ut-chart" }, titleEl, plotRow, xAxis, srTable);
	container.appendChild(wrap);
}

function buildSrTable(
	report: Report,
	visibleSeries: readonly ReportSeries[],
	caption: string,
): HTMLElement {
	const isCost = report.query.metric === "cost";
	const theadRow = el(
		"tr",
		null,
		el("th", { text: "Bucket", attrs: { scope: "col" } }),
		...visibleSeries.map((s) => el("th", { text: s.label, attrs: { scope: "col" } })),
		el("th", { text: "Total", attrs: { scope: "col" } }),
	);
	const tbody = el("tbody");
	for (const b of report.buckets) {
		let sum = 0;
		const cells: HTMLElement[] = [];
		for (const s of visibleSeries) {
			const v = finite(b.values[s.key]);
			sum += v;
			cells.push(
				el("td", {
					text: isCost ? (s.costUsd === null ? "—" : formatUsd(v, { approx: s.approxCost })) : formatTokens(v),
				}),
			);
		}
		tbody.appendChild(
			el(
				"tr",
				null,
				el("th", {
					text: formatTooltipDate(b.start, report.bucket),
					attrs: { scope: "row" },
				}),
				...cells,
				el("td", {
					text: isCost ? visibleCostTotal(visibleSeries, sum) : formatTokens(sum),
				}),
			),
		);
	}

	return el(
		"table",
		{ className: "ut-sr-only" },
		el("caption", { text: caption }),
		el("thead", null, theadRow),
		tbody,
	);
}

/** Cost-mode total of the visible series: null when none of them is priced (shown as "—", never $0). */
function visibleCostTotal(visibleSeries: readonly ReportSeries[], sum: number): string {
	const priced = visibleSeries.filter((s) => s.costUsd !== null);
	if (priced.length === 0) return "—";
	return formatUsd(sum, { approx: priced.some((s) => s.approxCost) });
}

/** Bucket values come from the backend as finite numbers; anything else draws as 0. */
function finite(v: number | undefined): number {
	return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
