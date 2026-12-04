import type { PluginFrontendContext } from "learnharness-plugin-api";
import type {
	PricesPayload,
	PricesUpdate,
	Report,
	ReportQuery,
	Settings,
} from "../core/types.ts";

export type SettingsResponse = Settings & { readOnly: boolean };

export const DEFAULT_SETTINGS: Settings = {
	version: 1,
	defaultRange: "30d",
	defaultMetric: "tokens",
	defaultGroup: "provider",
	defaultBreakdown: "model",
	showApiEquivalent: true,
	onlinePrices: true,
};

export function fetchReport(ctx: PluginFrontendContext, query: ReportQuery): Promise<Report> {
	return ctx.call<Report>("report", query);
}

export function triggerRefresh(ctx: PluginFrontendContext): Promise<{ revision: number }> {
	return ctx.call<{ revision: number }>("refresh", {});
}

export function fetchSettings(ctx: PluginFrontendContext): Promise<SettingsResponse> {
	return ctx.call<SettingsResponse>("settings.get", {});
}

export function updateSettings(
	ctx: PluginFrontendContext,
	patch: Partial<Settings>,
): Promise<Settings> {
	return ctx.call<Settings>("settings.set", patch);
}

export function fetchPrices(ctx: PluginFrontendContext): Promise<PricesPayload> {
	return ctx.call<PricesPayload>("prices.get", {});
}

export function updatePrices(
	ctx: PluginFrontendContext,
	update: PricesUpdate,
): Promise<PricesPayload> {
	return ctx.call<PricesPayload>("prices.set", update);
}

/** Fetch live prices now; resolves with the updated price table. */
export function refreshOnlinePrices(ctx: PluginFrontendContext): Promise<PricesPayload> {
	return ctx.call<PricesPayload>("prices.refreshOnline", {});
}
