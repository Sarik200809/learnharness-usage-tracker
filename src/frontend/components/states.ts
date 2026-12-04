import type {
	PluginButtonProps,
	PluginFrontendContext,
	PluginWidgetHandle,
} from "learnharness-plugin-api";
import { clear, el } from "../dom.ts";

/** Shape-matched static skeleton (no shimmer). */
export function renderSkeleton(container: HTMLElement): void {
	clear(container);

	const heroCol = el(
		"div",
		{ className: "ut-hero-col" },
		el("div", { className: "ut-skel ut-skel-hero" }),
		el("div", { className: "ut-skel ut-skel-sub" }),
		el(
			"div",
			{ className: "ut-skel-legend" },
			el("div", { className: "ut-skel ut-skel-row" }),
			el("div", { className: "ut-skel ut-skel-row" }),
			el("div", { className: "ut-skel ut-skel-row" }),
		),
	);

	const chartCol = el(
		"div",
		{ className: "ut-skel-chart-col" },
		el("div", { className: "ut-skel ut-skel-label" }),
		el("div", { className: "ut-skel ut-skel-chart" }),
	);

	const totals = el(
		"div",
		{ className: "ut-totals-grid" },
		...Array.from({ length: 5 }, () => el("div", { className: "ut-skel ut-skel-stat" })),
	);

	const bar = el("div", { className: "ut-skel ut-skel-bar" });

	const table = el(
		"div",
		{ className: "ut-skel-table" },
		...Array.from({ length: 4 }, () => el("div", { className: "ut-skel ut-skel-trow" })),
	);

	container.appendChild(
		el(
			"div",
			{ className: "ut-skeleton", attrs: { "aria-busy": "true", "aria-label": "Loading usage data" } },
			el("div", { className: "ut-hero-grid" }, heroCol, chartCol),
			totals,
			bar,
			table,
		),
	);
}

/** Empty state when there is no usage recorded at all. */
export function renderEmptyEver(container: HTMLElement): void {
	clear(container);
	container.appendChild(
		el(
			"div",
			{ className: "ut-empty-card" },
			el("h2", { className: "ut-empty-title", text: "No usage recorded yet" }),
			el("p", {
				className: "ut-empty-desc",
				text: "Start a teaching or practice session and your token and API-equivalent cost activity will appear here.",
			}),
		),
	);
}

export interface ErrorBannerHandle {
	dispose(): void;
}

/** Inline error banner with host Retry button. */
export function renderErrorBanner(
	ctx: PluginFrontendContext,
	container: HTMLElement,
	message: string,
	onRetry: () => void,
	signal: AbortSignal,
): ErrorBannerHandle {
	clear(container);
	const actionSlot = el("span", { className: "ut-error-action" });
	const banner = el(
		"div",
		{ className: "ut-error-banner", role: "alert" },
		el("span", { className: "ut-error-msg", text: message }),
		actionSlot,
	);
	container.appendChild(banner);

	const btn: PluginWidgetHandle<PluginButtonProps> = ctx.ui.mountButton(
		actionSlot,
		{
			label: "Retry",
			variant: "outline",
			size: "sm",
			onClick: onRetry,
		},
		{ signal },
	);

	return {
		dispose() {
			btn.dispose();
			clear(container);
		},
	};
}
