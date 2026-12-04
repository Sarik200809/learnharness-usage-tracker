import type {
	PluginButtonProps,
	PluginFrontendContext,
	PluginMenuItem,
	PluginWidgetHandle,
} from "learnharness-plugin-api";
import type {
	GroupId,
	KindFilter,
	MetricId,
	RangeId,
	Report,
	ReportQuery,
	SourceId,
} from "../../core/types.ts";
import { SOURCE_IDS } from "../../core/types.ts";
import { formatRangeLabel, sourceLabel } from "../../core/format.ts";
import { clear, el, REFRESH_ICON } from "../dom.ts";
import { renderSegmented, type SegmentedOption } from "./segmented.ts";

const RANGE_OPTIONS: readonly SegmentedOption<RangeId>[] = [
	{ value: "24h", label: "24h", title: "Past 24 hours" },
	{ value: "7d", label: "7d", title: "Past 7 days" },
	{ value: "30d", label: "30d", title: "Past 30 days" },
	{ value: "90d", label: "90d", title: "Past 90 days" },
	{ value: "all", label: "All", title: "All time" },
];

const METRIC_OPTIONS: readonly SegmentedOption<MetricId>[] = [
	{ value: "cost", label: "Cost", title: "API-equivalent cost (USD)" },
	{ value: "tokens", label: "Tokens", title: "Processed tokens" },
];

const KIND_LABELS: Readonly<Record<KindFilter, string>> = {
	all: "All kinds",
	teach: "Teaching",
	practice: "Practice",
};

const GROUP_LABELS: Readonly<Record<GroupId, string>> = {
	provider: "Provider",
	model: "Model",
	source: "Source",
};

export interface ToolbarCallbacks {
	onRange: (range: RangeId) => void;
	onMetric: (metric: MetricId) => void;
	onGroup: (group: GroupId) => void;
	onSources: (sources: SourceId[]) => void;
	onKind: (kind: KindFilter) => void;
	onRefresh: () => void;
}

export interface ToolbarState {
	query: ReportQuery;
	report: Report | null;
	loading: boolean;
}

export interface ToolbarController {
	update(state: ToolbarState): void;
	dispose(): void;
}

function sourceButtonLabel(sources: readonly SourceId[]): string {
	if (sources.length === 0 || sources.length === SOURCE_IDS.length) return "All sources ▾";
	if (sources.length === 1) return `${sourceLabel(sources[0]!)} ▾`;
	return `${sources.length} sources ▾`;
}

function rangeShortLabel(range: RangeId): string {
	const found = RANGE_OPTIONS.find((o) => o.value === range);
	return `${found ? found.label : range} ▾`;
}

export function mountToolbar(
	ctx: PluginFrontendContext,
	container: HTMLElement,
	initialState: ToolbarState,
	callbacks: ToolbarCallbacks,
	signal: AbortSignal,
): ToolbarController {
	let current = initialState;

	// Anchor menus on the real <button> so Escape returns focus to it, not to the wrapper.
	const anchor = (slot: HTMLElement): HTMLElement => slot.querySelector("button") ?? slot;

	const bar = el("div", { className: "ut-toolbar" });
	const left = el("div", { className: "ut-toolbar-left" });
	const right = el("div", { className: "ut-toolbar-right" });

	const sourceSlot = el("span", { className: "ut-toolbar-menu-slot" });
	const kindSlot = el("span", { className: "ut-toolbar-menu-slot" });
	const groupSlot = el("span", { className: "ut-toolbar-menu-slot" });
	left.append(sourceSlot, kindSlot, groupSlot);

	const rangeText = el("span", { className: "ut-toolbar-dates" });
	const rangeSegSlot = el("div", { className: "ut-toolbar-range-wide" });
	const rangeMenuSlot = el("span", { className: "ut-toolbar-range-narrow" });
	const metricSegSlot = el("div", { className: "ut-toolbar-metric" });
	const refreshSlot = el("span", { className: "ut-toolbar-refresh" });
	right.append(rangeText, rangeSegSlot, rangeMenuSlot, metricSegSlot, refreshSlot);

	bar.append(left, right);
	container.replaceChildren(bar);

	const openSourceMenu = (): void => {
		const active = current.query.sources;
		const isAll = active.length === 0 || active.length === SOURCE_IDS.length;
		const items: PluginMenuItem[] = [
			{
				key: "all",
				label: `${isAll ? "✓ " : "  "}All sources`,
				onSelect: () => callbacks.onSources([]),
			},
			...SOURCE_IDS.map((id): PluginMenuItem => {
				const selected = !isAll && active.length === 1 && active[0] === id;
				return {
					key: id,
					label: `${selected ? "✓ " : "  "}${sourceLabel(id)}`,
					onSelect: () => callbacks.onSources([id]),
				};
			}),
		];
		ctx.ui.openMenu(anchor(sourceSlot), { items, label: "Filter by source", preferredSide: "down" }, { signal });
	};

	const openKindMenu = (): void => {
		const kinds: KindFilter[] = ["all", "teach", "practice"];
		const items: PluginMenuItem[] = kinds.map((k) => ({
			key: k,
			label: `${current.query.kind === k ? "✓ " : "  "}${KIND_LABELS[k]}`,
			onSelect: () => callbacks.onKind(k),
		}));
		ctx.ui.openMenu(anchor(kindSlot), { items, label: "Filter by session kind", preferredSide: "down" }, { signal });
	};

	const openGroupMenu = (): void => {
		const groups: GroupId[] = ["provider", "model", "source"];
		const items: PluginMenuItem[] = groups.map((g) => ({
			key: g,
			label: `${current.query.groupBy === g ? "✓ " : "  "}${GROUP_LABELS[g]}`,
			onSelect: () => callbacks.onGroup(g),
		}));
		ctx.ui.openMenu(anchor(groupSlot), { items, label: "Group series by", preferredSide: "down" }, { signal });
	};

	const openRangeMenu = (): void => {
		const items: PluginMenuItem[] = RANGE_OPTIONS.map((opt) => ({
			key: opt.value,
			label: `${current.query.range === opt.value ? "✓ " : "  "}${opt.title ?? opt.label}`,
			onSelect: () => callbacks.onRange(opt.value),
		}));
		ctx.ui.openMenu(anchor(rangeMenuSlot), { items, label: "Time range", preferredSide: "down" }, { signal });
	};

	const handles: PluginWidgetHandle<PluginButtonProps>[] = [];
	const sourceBtn = ctx.ui.mountButton(
		sourceSlot,
		{
			label: sourceButtonLabel(current.query.sources),
			variant: "ghost",
			size: "sm",
			onClick: openSourceMenu,
		},
		{ signal },
	);
	const kindBtn = ctx.ui.mountButton(
		kindSlot,
		{
			label: `${KIND_LABELS[current.query.kind]} ▾`,
			variant: "ghost",
			size: "sm",
			onClick: openKindMenu,
		},
		{ signal },
	);
	const groupBtn = ctx.ui.mountButton(
		groupSlot,
		{
			label: `Group: ${GROUP_LABELS[current.query.groupBy]} ▾`,
			variant: "ghost",
			size: "sm",
			onClick: openGroupMenu,
		},
		{ signal },
	);
	const rangeMenuBtn = ctx.ui.mountButton(
		rangeMenuSlot,
		{
			label: rangeShortLabel(current.query.range),
			variant: "ghost",
			size: "sm",
			onClick: openRangeMenu,
		},
		{ signal },
	);
	const refreshBtn = ctx.ui.mountButton(
		refreshSlot,
		{
			label: "Refresh usage",
			icon: REFRESH_ICON,
			iconOnly: true,
			variant: "ghost",
			size: "icon-sm",
			title: "Refresh usage",
			disabled: current.loading,
			onClick: () => callbacks.onRefresh(),
		},
		{ signal },
	);
	handles.push(sourceBtn, kindBtn, groupBtn, rangeMenuBtn, refreshBtn);

	// Created once and updated with set(), so a focused radio keeps focus across syncs.
	const rangeSeg = renderSegmented(
		{ label: "Time range", options: RANGE_OPTIONS, value: current.query.range, onChange: callbacks.onRange },
		signal,
	);
	rangeSegSlot.appendChild(rangeSeg.el);
	const metricSeg = renderSegmented(
		{ label: "Metric", options: METRIC_OPTIONS, value: current.query.metric, onChange: callbacks.onMetric },
		signal,
	);
	metricSegSlot.appendChild(metricSeg.el);

	const sync = (): void => {
		sourceBtn.update({ label: sourceButtonLabel(current.query.sources) });
		const pluginOnly =
			current.query.sources.length === 1 && current.query.sources[0] === "plugin";
		kindBtn.update({
			label: `${KIND_LABELS[current.query.kind]} ▾`,
			disabled: pluginOnly,
		});
		groupBtn.update({ label: `Group: ${GROUP_LABELS[current.query.groupBy]} ▾` });
		rangeMenuBtn.update({ label: rangeShortLabel(current.query.range) });
		refreshBtn.update({ disabled: current.loading });
		refreshSlot.classList.toggle("ut-spinning", current.loading);

		if (current.report && current.report.hasAnyUsage) {
			rangeText.textContent = formatRangeLabel(
				current.report.rangeStart,
				current.report.rangeEnd,
				current.query.range,
			);
		} else {
			rangeText.textContent = "";
		}

		rangeSeg.set(current.query.range);
		metricSeg.set(current.query.metric);
	};

	sync();

	return {
		update(next: ToolbarState) {
			current = next;
			sync();
		},
		dispose() {
			for (const h of handles) h.dispose();
		},
	};
}
