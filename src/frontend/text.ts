import type { Report } from "../core/types.ts";

/** Tooltip for a "—" cost. With API-equivalent off, subscription models are hidden, not unpriced. */
export function noPriceTitle(report: Report, plural = false): string {
	return report.settings.showApiEquivalent
		? plural ? "No price for these models" : "No price for this model"
		: "No API price, or subscription cost hidden (Show API-equivalent cost is off in Settings)";
}
