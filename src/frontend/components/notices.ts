import type { PluginFrontendContext } from "learnharness-plugin-api";
import type { Report, SourceStatus } from "../../core/types.ts";
import { formatInt, formatUsd, sourceLabel } from "../../core/format.ts";
import { clear, el, on } from "../dom.ts";

export function renderSourceNotice(
	ctx: PluginFrontendContext,
	container: HTMLElement,
	report: Report,
	signal: AbortSignal,
	/** Lives as long as the page, so a reload doesn't close an open dialog. */
	dialogSignal: AbortSignal = signal,
): void {
	clear(container);

	const issues = report.sources.filter((s) => s.status !== "ok");
	if (issues.length === 0) return;

	const first = issues[0]!;
	let summary: string;
	if (issues.length === 1) {
		const stateText = first.status === "unavailable" ? "unavailable" : "partial";
		const reasonPart = first.reason ? `: ${first.reason}` : "";
		summary = `${sourceLabel(first.id)} ${stateText}${reasonPart}`;
	} else {
		const names = issues.map((s) => `${sourceLabel(s.id)} (${s.status})`).join(", ");
		summary = `Some usage sources are incomplete: ${names}`;
	}

	const detailsBtn = el("button", {
		className: "ut-link-btn",
		type: "button",
		text: "Details",
	});

	on(
		detailsBtn,
		"click",
		() => {
			ctx.ui.openDialog(
				{
					title: "Usage sources status",
					content: buildSourcesDialog(report.sources),
				},
				{ signal: dialogSignal },
			);
		},
		signal,
	);

	const bar = el(
		"div",
		{ className: "ut-notice", role: "status" },
		el("span", { className: "ut-notice-dot", attrs: { "aria-hidden": "true" } }),
		el("span", { className: "ut-notice-text", text: summary }),
		el("span", { className: "ut-notice-sep", text: "·", attrs: { "aria-hidden": "true" } }),
		detailsBtn,
	);
	container.appendChild(bar);
}

function buildSourcesDialog(sources: readonly SourceStatus[]): HTMLElement {
	const list = el("div", { className: "ut-dialog-body" });
	list.appendChild(el("h3", { className: "ut-dialog-title", text: "Usage sources" }));
	list.appendChild(
		el("p", {
			className: "ut-dialog-desc",
			text: "LearnHarness records are read locally and read-only. Skipped records failed shape validation.",
		}),
	);

	const table = el(
		"table",
		{ className: "ut-table" },
		el(
			"thead",
			null,
			el(
				"tr",
				null,
				el("th", { text: "Source", attrs: { scope: "col" } }),
				el("th", { text: "Status", attrs: { scope: "col" } }),
				el("th", { className: "ut-col-num", text: "Records", attrs: { scope: "col" } }),
				el("th", { className: "ut-col-num", text: "Skipped", attrs: { scope: "col" } }),
			),
		),
		el(
			"tbody",
			null,
			...sources.map((s) =>
				el(
					"tr",
					{ className: "ut-tr" },
					el(
						"td",
						null,
						el("div", { text: sourceLabel(s.id) }),
						s.reason ? el("div", { className: "ut-dialog-reason", text: s.reason }) : null,
					),
					el("td", {
						className:
							s.status === "ok"
								? "ut-status-ok"
								: s.status === "partial"
									? "ut-status-warn"
									: "ut-status-err",
						text: s.status,
					}),
					el("td", { className: "ut-col-num", text: formatInt(s.records) }),
					el("td", { className: "ut-col-num", text: formatInt(s.skipped) }),
				),
			),
		),
	);

	list.appendChild(table);
	return list;
}

/** Footnote sentences (exported for tests). */
export function footnoteParts(report: Report): string[] {
	const parts: string[] = [
		"Counts everything LearnHarness logs with token counts: conversation turns (including side-chat answers and compaction summaries), graph extraction runs, background jobs and other plugins' model calls.",
	];
	const costShown = report.query.metric === "cost" || report.total.approxCost;
	if (costShown) {
		parts.push(
			`${report.total.approxCost ? "Costs marked ≈ are API-equivalent estimates. " : ""}Prices come from your overrides, the LearnHarness model list, live OpenRouter prices or a bundled snapshot; tiered long-context rates and 1-hour cache-write premiums are not modeled.`,
		);
	}
	const { billedUsd, costUsd, unpricedEvents } = report.total;
	if (costShown && billedUsd !== null) {
		const allBilled = costUsd !== null && costUsd - billedUsd <= 1e-9;
		// With API-equivalent off, "unpriced" is mostly subscriptions hidden by choice (hero says so).
		const missing = unpricedEvents > 0 && report.settings.showApiEquivalent ? ", and calls with no price aren't included" : "";
		parts.push(
			allBilled
				? `All of the cost is what the provider billed (OpenRouter reports the real charge per call)${missing}.`
				: `${formatUsd(billedUsd)} of the cost is what the provider billed (OpenRouter reports the real charge per call); the rest is estimated from prices${missing}.`,
		);
	}
	if (costShown && report.total.adjustedEvents > 0) {
		parts.push(
			`${formatInt(report.total.adjustedEvents)} ${report.total.adjustedEvents === 1 ? "record without a billed cost was" : "records without a billed cost were"} estimated at the rate the provider billed for the same model.`,
		);
	}
	if (report.total.approximateEvents > 0) {
		parts.push(
			`${formatInt(report.total.approximateEvents)} aggregate job ${report.total.approximateEvents === 1 ? "record was" : "records were"} priced from summed totals.`,
		);
	}

	return parts;
}

export function renderFootnote(container: HTMLElement, report: Report): void {
	clear(container);
	container.appendChild(el("p", { className: "ut-footnote", text: footnoteParts(report).join(" ") }));
}
