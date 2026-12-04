import { noPriceTitle } from "../text.ts";
import type {
	PluginBadgeProps,
	PluginFrontendContext,
	PluginWidgetHandle,
} from "learnharness-plugin-api";
import type { Report } from "../../core/types.ts";
import {
	formatCount,
	formatInt,
	formatRangeLabel,
	formatTokens,
	formatUsd,
} from "../../core/format.ts";
import { clear, el } from "../dom.ts";

export interface HeroController {
	render(report: Report): void;
	dispose(): void;
}

export function createHero(
	ctx: PluginFrontendContext,
	container: HTMLElement,
	signal: AbortSignal,
): HeroController {
	let badgeHandle: PluginWidgetHandle<PluginBadgeProps> | null = null;

	const disposeBadge = (): void => {
		badgeHandle?.dispose();
		badgeHandle = null;
	};

	return {
		render(report: Report) {
			disposeBadge();
			clear(container);

			const isCost = report.query.metric === "cost";
			const { total } = report;

			const primaryText = isCost
				? formatUsd(total.costUsd, { approx: total.approxCost })
				: formatTokens(total.tokens);

			const valueEl = el("div", {
				className: "ut-hero-value",
				text: primaryText,
				title: isCost && total.costUsd === null ? noPriceTitle(report, true) : undefined,
			});

			const headline = el("div", { className: "ut-hero-headline" }, valueEl);

			if (isCost && total.approxCost && total.costUsd !== null) {
				const badgeHost = el("span", { className: "ut-hero-badge" });
				headline.appendChild(badgeHost);
				badgeHandle = ctx.ui.mountBadge(
					badgeHost,
					{ text: "API-equivalent" },
					{ signal },
				);
			}

			const parts: string[] = [
				formatCount(total.sessions, "session"),
				formatCount(total.turns, "turn"),
				formatCount(total.calls, "call"),
			];

			const sub = el("div", { className: "ut-hero-sub" });
			parts.forEach((part, idx) => {
				// The "·" sits inside the next no-wrap span, so a line never ends on a dangling dot.
				if (idx > 0) sub.appendChild(document.createTextNode(" "));
				sub.appendChild(el("span", { className: "ut-nowrap", text: idx > 0 ? `· ${part}` : part }));
			});

			// docs/development.md (UI rules): note unpriced usage in both metrics, so a Tokens view doesn't hide it.
			// With API-equivalent off, most "unpriced" events are subscriptions whose cost is just
			// hidden by choice: say so in a neutral tone instead of a warning.
			if (total.unpricedEvents > 0) {
				const hidden = !report.settings.showApiEquivalent;
				sub.appendChild(document.createTextNode(" "));
				sub.appendChild(
					el("span", {
						className: hidden ? "ut-nowrap" : "ut-hero-unpriced ut-nowrap",
						text: `· ${hidden ? formatCount(total.unpricedEvents, "event", "events") + " with cost hidden" : formatCount(total.unpricedEvents, "unpriced event")}`,
						title: noPriceTitle(report, true),
					}),
				);
			}

			const rangeStr = formatRangeLabel(report.rangeStart, report.rangeEnd, report.query.range);
			if (rangeStr) {
				sub.appendChild(document.createTextNode(" "));
				sub.appendChild(
					el("span", {
						className: "ut-hero-range ut-nowrap",
						text: `· ${rangeStr}`,
					}),
				);
			}

			const wrap = el("div", { className: "ut-hero" }, headline, sub);
			container.appendChild(wrap);
		},
		dispose() {
			disposeBadge();
		},
	};
}
