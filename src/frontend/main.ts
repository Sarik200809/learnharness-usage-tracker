import type { PluginFrontendContext } from "learnharness-plugin-api";
import { triggerRefresh } from "./api.ts";
import { REFRESH_ICON, USAGE_ICON } from "./dom.ts";
import { mountUsagePage, type UsagePageController } from "./page.ts";
import { mountSettingsPage } from "./settings.ts";

export function activate(ctx: PluginFrontendContext): () => void {
	const mountedPages = new Set<UsagePageController>();

	const reloadMounted = (): void => {
		for (const page of mountedPages) {
			page.reload(false);
		}
	};

	const unregView = ctx.registerView({
		id: "usage",
		name: "Usage",
		mount(container, signal) {
			const page = mountUsagePage(ctx, container, signal, () => {
				mountedPages.delete(page);
			});
			mountedPages.add(page);
			return () => {
				mountedPages.delete(page);
				page.dispose();
			};
		},
	});

	const unregOpenAction = ctx.registerAction({
		id: "open-usage",
		name: "Open usage",
		icon: USAGE_ICON,
		shortcut: { scope: "app" },
		run() {
			ctx.app.openView("usage");
		},
	});

	const unplaceSidebar = ctx.placeAction({
		id: "usage-sidebar",
		actionId: "open-usage",
		location: "sidebar",
	});

	const unregRefreshAction = ctx.registerAction({
		id: "refresh-usage",
		name: "Refresh",
		icon: REFRESH_ICON,
		shortcut: { scope: { views: ["usage"] } },
		async run() {
			await triggerRefresh(ctx);
			reloadMounted();
		},
	});

	const unplaceTopBar = ctx.placeAction({
		id: "usage-top-bar-refresh",
		actionId: "refresh-usage",
		location: "top-bar",
		views: ["usage"],
	});

	// Open settings pages also hear "usage-changed" (e.g. live prices finished downloading).
	const settingsWatchers = new Set<() => void>();
	const unregSettings = ctx.registerSettings((container, signal) =>
		mountSettingsPage(ctx, container, signal, reloadMounted, (fn) => {
			settingsWatchers.add(fn);
			return () => settingsWatchers.delete(fn);
		}),
	);

	const unsubNotification = ctx.onNotification((event) => {
		if (event.topic !== "usage-changed") return;
		for (const page of mountedPages) {
			page.notifyChanged();
		}
		for (const fn of settingsWatchers) fn();
	});

	const unsubResync = ctx.onResync(() => {
		reloadMounted();
		for (const fn of settingsWatchers) fn();
	});

	return () => {
		unsubResync();
		unsubNotification();
		unregSettings();
		unplaceTopBar();
		unregRefreshAction();
		unplaceSidebar();
		unregOpenAction();
		unregView();
		for (const page of Array.from(mountedPages)) {
			page.dispose();
		}
		mountedPages.clear();
	};
}
