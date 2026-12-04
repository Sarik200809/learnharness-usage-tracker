import type { Report } from "../../core/types.ts";
import { formatPercent, formatTokens, formatUsd } from "../../core/format.ts";
import { clear, el } from "../dom.ts";

interface TypeSegment {
	key: string;
	label: string;
	value: number;
	toneClass: string;
	extraNote?: string;
}

export function renderTypeBar(container: HTMLElement, report: Report): void {
	clear(container);

	const isCost = report.query.metric === "cost";
	const { totals, total } = report;

	let segments: TypeSegment[];
	let heading: string;

	if (isCost) {
		if (!totals.costByType) return;
		const c = totals.costByType;
		const sum = c.input + c.cacheRead + c.cacheWrite + c.output;
		if (sum <= 0) return;
		heading = "Cost by type";
		segments = [
			{ key: "input", label: "Input", value: c.input, toneClass: "ut-tone-input" },
			{ key: "cacheRead", label: "Cache read", value: c.cacheRead, toneClass: "ut-tone-cache-read" },
			{ key: "cacheWrite", label: "Cache write", value: c.cacheWrite, toneClass: "ut-tone-cache-write" },
			{ key: "output", label: "Output", value: c.output, toneClass: "ut-tone-output" },
		];
	} else {
		if (totals.processed <= 0) return;
		heading = "Tokens by type";
		const reasoningNote =
			totals.reasoning !== null && totals.reasoning > 0
				? ` (of which ${formatTokens(totals.reasoning)} reasoning)`
				: undefined;
		segments = [
			{ key: "input", label: "Input", value: totals.uncachedInput, toneClass: "ut-tone-input" },
			{ key: "cacheRead", label: "Cache read", value: totals.cachedInput, toneClass: "ut-tone-cache-read" },
			{ key: "cacheWrite", label: "Cache write", value: totals.cacheWrite, toneClass: "ut-tone-cache-write" },
			{
				key: "output",
				label: "Output",
				value: totals.output,
				toneClass: "ut-tone-output",
				extraNote: reasoningNote,
			},
		];
	}

	const sum = segments.reduce((acc, seg) => acc + seg.value, 0);
	if (sum <= 0) return;

	const fmtVal = (v: number): string =>
		isCost ? formatUsd(v, { approx: total.approxCost }) : formatTokens(v);

	const track = el("div", {
		className: "ut-typebar-track",
		attrs: { "aria-hidden": "true" },
	});

	for (const seg of segments) {
		if (seg.value <= 0) continue;
		const share = seg.value / sum;
		const tip = `${seg.label}: ${fmtVal(seg.value)} (${formatPercent(share)})${seg.extraNote ?? ""}`;
		track.appendChild(
			el("div", {
				className: `ut-typebar-seg ${seg.toneClass}`,
				style: `flex:${seg.value} 1 0`,
				title: tip,
			}),
		);
	}

	const legend = el("ul", {
		className: "ut-typebar-legend",
		attrs: { "aria-label": heading },
	});

	for (const seg of segments) {
		if (seg.value <= 0) continue;
		const share = seg.value / sum;
		const formatted = fmtVal(seg.value);
		const tip = `${seg.label}: ${formatted} (${formatPercent(share)})${seg.extraNote ?? ""}`;
		legend.appendChild(
			el(
				"li",
				{ className: "ut-typebar-item", title: tip },
				el("span", {
					className: `ut-typebar-swatch ${seg.toneClass}`,
					attrs: { "aria-hidden": "true" },
				}),
				el("span", { className: "ut-typebar-label", text: seg.label }),
				el("span", { className: "ut-typebar-val", text: formatted }),
				el("span", { className: "ut-sr-only", text: ` (${formatPercent(share)})` }),
			),
		);
	}

	const section = el(
		"div",
		{ className: "ut-section" },
		el("h2", { className: "ut-section-heading", text: heading }),
		track,
		legend,
	);
	container.appendChild(section);
}
