import type { Report } from "../../core/types.ts";
import { noPriceTitle } from "../text.ts";
import { formatInt, formatPercent, formatTokens, formatUsd } from "../../core/format.ts";
import { clear, el, on } from "../dom.ts";
import { seriesColorVar } from "./chart-math.ts";

export interface LegendProps {
	report: Report;
	mutedKeys: ReadonlySet<string>;
	onToggleMute: (key: string) => void;
}

export function renderLegend(
	container: HTMLElement,
	props: LegendProps,
	signal: AbortSignal,
): void {
	clear(container);
	const { report, mutedKeys, onToggleMute } = props;
	if (report.series.length === 0) return;

	const isCost = report.query.metric === "cost";
	const list = el("div", {
		className: "ut-legend",
		role: "list",
		attrs: { "aria-label": "Series breakdown" },
	});

	for (const s of report.series) {
		const isMuted = mutedKeys.has(s.key);
		const color = seriesColorVar(s.colorIndex);
		const primary = isCost
			? formatUsd(s.costUsd, { approx: s.approxCost })
			: formatTokens(s.tokens);

		const countText =
			s.sessions > 0
				? `${formatInt(s.sessions)} sess`
				: `${formatInt(s.calls)} ${s.calls === 1 ? "call" : "calls"}`;

		let detailText: string;
		let detailTitle: string | undefined;
		if (isCost) {
			if (s.costUsd !== null) {
				detailText = `${formatPercent(s.share)} of cost · ${formatTokens(s.tokens)} tokens`;
			} else {
				detailText = `${report.settings.showApiEquivalent ? "Unpriced" : "Cost hidden"} · ${formatTokens(s.tokens)} tokens`;
				detailTitle = noPriceTitle(report);
			}
		} else {
			const costPart = formatUsd(s.costUsd, { approx: s.approxCost });
			detailText = `${formatPercent(s.share)} of tokens · ${costPart}`;
			if (s.costUsd === null) detailTitle = noPriceTitle(report);
		}

		const dot = el("span", {
			className: "ut-dot",
			style: `background:${color}`,
			attrs: { "aria-hidden": "true" },
		});
		const name = el("span", { className: "ut-legend-name", text: s.label, title: s.label });
		const count = el("span", { className: "ut-legend-count", text: countText });
		const left = el("span", { className: "ut-legend-left" }, dot, name, count);
		const val = el("span", {
			className: "ut-legend-val",
			text: primary,
			title: isCost && s.costUsd === null ? noPriceTitle(report) : undefined,
		});

		const row1 = el("span", { className: "ut-legend-top" }, left, val);
		const row2 = el("span", {
			className: "ut-legend-sub",
			text: detailText,
			title: detailTitle,
		});

		const btn = el(
			"button",
			{
				className: isMuted ? "ut-legend-row ut-legend-muted" : "ut-legend-row",
				type: "button",
				attrs: {
					"aria-pressed": isMuted ? "false" : "true",
					"aria-label": `${s.label}: ${primary}, ${detailText}. Click to ${isMuted ? "show" : "hide"} on chart.`,
				},
			},
			row1,
			row2,
		);

		btn.dataset.focusKey = `legend:${s.key}`;
		on(btn, "click", () => onToggleMute(s.key), signal);
		list.appendChild(el("div", { className: "ut-legend-item", role: "listitem" }, btn));
	}

	container.appendChild(list);
}
