import type { Report } from "../../core/types.ts";
import { noPriceTitle } from "../text.ts";
import {
	formatCount,
	formatPercent,
	formatTokens,
	formatUsd,
} from "../../core/format.ts";
import { clear, el } from "../dom.ts";

interface StatSpec {
	label: string;
	value: string;
	caption?: string;
	title?: string;
}

export function renderTotals(container: HTMLElement, report: Report): void {
	clear(container);

	const { totals, total } = report;

	const stats: StatSpec[] = [
		{
			label: "Processed",
			value: formatTokens(totals.processed),
			caption: formatCount(total.calls, "call"),
		},
		{
			label: "Cached input",
			value: formatTokens(totals.cachedInput),
			caption:
				totals.cacheHitRate !== null
					? `${formatPercent(totals.cacheHitRate)} hit`
					: undefined,
		},
		{
			label: "Uncached input",
			value: formatTokens(totals.uncachedInput),
			caption:
				totals.cacheWrite > 0
					? `+ ${formatTokens(totals.cacheWrite)} cache write`
					: undefined,
		},
		{
			label: "Output",
			value: formatTokens(totals.output),
			caption:
				totals.reasoning !== null && totals.reasoning > 0
					? `${formatTokens(totals.reasoning)} reasoning`
					: undefined,
		},
		{
			label: "Cache savings",
			value: formatUsd(totals.cacheSavingsUsd, { approx: total.approxCost }),
			caption:
				totals.cacheSavingsUsd === null
					? report.settings.showApiEquivalent ? "no priced cache reads" : "no price or cost hidden"
					: total.unpricedEvents > 0 || total.approxCost
						? "priced calls only"
						: undefined,
			title:
				totals.cacheSavingsUsd === null
					? report.settings.showApiEquivalent
						? "No priced models with cache reads in this range"
						: noPriceTitle(report, true)
					: undefined,
		},
	];

	const dl = el("dl", { className: "ut-totals-grid" });
	for (const stat of stats) {
		const item = el(
			"div",
			{ className: "ut-stat" },
			el("dt", { className: "ut-stat-label", text: stat.label }),
			el("dd", { className: "ut-stat-val", text: stat.value, title: stat.title }),
			stat.caption ? el("dd", { className: "ut-stat-cap", text: stat.caption }) : null,
		);
		dl.appendChild(item);
	}

	const section = el(
		"div",
		{ className: "ut-section" },
		el("h2", { className: "ut-section-heading", text: "Totals" }),
		dl,
	);
	container.appendChild(section);
}
