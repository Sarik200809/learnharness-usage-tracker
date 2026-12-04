/**
 * Shape checks for files outside the public API and for our own settings.
 * Each returns null when the input is not usable; callers skip and count it.
 */
import { fromCallUsage, tokenCount } from "./tokens.ts";
import type { CallTokens, Settings, UsageEvent } from "./types.ts";
import { isValidPrice } from "./pricing.ts";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const MODEL_RE = /^[^\s:]+:\S+$/;

function time(v: unknown): number | null {
	if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
	if (typeof v !== "string") return null;
	const t = Date.parse(v);
	return Number.isFinite(t) ? t : null;
}

const hasTokens = (c: CallTokens): boolean => c.input !== undefined || c.output !== undefined || c.cacheRead !== undefined || c.cacheWrite !== undefined;

/** data/jobs/<id>.json → one event, or null. */
export function jobToEvent(raw: unknown): UsageEvent | null {
	if (!isObj(raw) || !isStr(raw.id) || !isObj(raw.usage)) return null;
	const u = raw.usage;
	if (!isStr(u.model) || !MODEL_RE.test(u.model)) return null;
	const steps = typeof u.steps === "number" && Number.isInteger(u.steps) && u.steps >= 0 ? u.steps : null;
	if (steps === null || steps === 0) return null;
	const at = time(raw.updatedAt) ?? time(raw.createdAt);
	if (at === null) return null;
	let calls: CallTokens[];
	let aggregate = false;
	if (Array.isArray(u.calls) && u.calls.length === steps && u.calls.every(isObj)) {
		calls = (u.calls as Record<string, unknown>[]).map(fromCallUsage);
	} else {
		calls = [fromCallUsage(u)];
		aggregate = steps > 1;
	}
	if (!calls.some(hasTokens)) return null;
	const ev: UsageEvent = { key: `job:${raw.id}`, at, source: "job", model: u.model, calls };
	if (aggregate) { ev.aggregate = true; ev.callCount = steps; }
	if (isStr(raw.chatId)) ev.sessionId = raw.chatId;
	return ev;
}

/** One line of a plugin's data/usage.jsonl → one event, or null. */
export function pluginLineToEvent(raw: unknown, pluginId: string, lineNo: number): UsageEvent | null {
	if (!isObj(raw) || !isObj(raw.model) || !isObj(raw.usage)) return null;
	const provider = raw.model.provider;
	const id = raw.model.id;
	if (!isStr(provider) || !isStr(id)) return null;
	const at = time(raw.timestamp);
	if (at === null) return null;
	const u = raw.usage;
	const call: CallTokens = {};
	const input = tokenCount(u.input); if (input !== undefined) call.input = input;
	const output = tokenCount(u.output); if (output !== undefined) call.output = output;
	const cacheRead = tokenCount(u.cacheRead); if (cacheRead !== undefined) call.cacheRead = cacheRead;
	const cacheWrite = tokenCount(u.cacheWrite); if (cacheWrite !== undefined) call.cacheWrite = cacheWrite;
	if (!hasTokens(call)) return null;
	const ev: UsageEvent = { key: `plug:${pluginId}:${lineNo}:${at}`, at, source: "plugin", model: `${provider}:${id}`, calls: [call], pluginId };
	const total = isObj(u.cost) ? tokenCount(u.cost.total) : tokenCount(u.cost);
	if (total !== undefined && total > 0) {
		ev.recordedCostUsd = total;
		if (isObj(u.cost)) {
			const c = u.cost;
			const input = tokenCount(c.input), output = tokenCount(c.output), cacheRead = tokenCount(c.cacheRead), cacheWrite = tokenCount(c.cacheWrite);
			if (input !== undefined && output !== undefined && cacheRead !== undefined && cacheWrite !== undefined) {
				ev.recordedCostByType = { input, output, cacheRead, cacheWrite };
			}
		}
	}
	return ev;
}

export const DEFAULT_SETTINGS: Settings = {
	version: 1,
	defaultRange: "30d",
	defaultMetric: "tokens",
	defaultGroup: "provider",
	defaultBreakdown: "model",
	showApiEquivalent: true,
	onlinePrices: true,
};

const RANGES = new Set(["24h", "7d", "30d", "90d", "all"]);
const METRICS = new Set(["tokens", "cost"]);
const GROUPS = new Set(["provider", "model", "source"]);
const BREAKDOWNS = new Set(["model", "day", "session"]);

/** Merge a partial update into settings; throws a readable Error on a bad value. */
export function mergeSettings(base: Settings, patch: unknown): Settings {
	if (!isObj(patch)) throw new Error("Settings must be an object.");
	const out: Settings = { ...base };
	for (const [k, v] of Object.entries(patch)) {
		switch (k) {
			case "defaultRange": if (!RANGES.has(v as string)) throw new Error(`Unknown range: ${String(v)}`); out.defaultRange = v as Settings["defaultRange"]; break;
			case "defaultMetric": if (!METRICS.has(v as string)) throw new Error(`Unknown metric: ${String(v)}`); out.defaultMetric = v as Settings["defaultMetric"]; break;
			case "defaultGroup": if (!GROUPS.has(v as string)) throw new Error(`Unknown grouping: ${String(v)}`); out.defaultGroup = v as Settings["defaultGroup"]; break;
			case "defaultBreakdown": if (!BREAKDOWNS.has(v as string)) throw new Error(`Unknown breakdown: ${String(v)}`); out.defaultBreakdown = v as Settings["defaultBreakdown"]; break;
			case "showApiEquivalent": if (typeof v !== "boolean") throw new Error("showApiEquivalent must be true or false."); out.showApiEquivalent = v; break;
			case "onlinePrices": if (typeof v !== "boolean") throw new Error("onlinePrices must be true or false."); out.onlinePrices = v; break;
			case "version": break;
			default: throw new Error(`Unknown setting: ${k}`);
		}
	}
	return out;
}

/** Settings file → settings; `readOnly` when written by a newer version. */
export function parseSettingsFile(raw: unknown): { settings: Settings; readOnly: boolean } {
	if (!isObj(raw)) return { settings: { ...DEFAULT_SETTINGS }, readOnly: false };
	if (typeof raw.version === "number" && raw.version > 1) return { settings: { ...DEFAULT_SETTINGS }, readOnly: true };
	const { version: _v, ...rest } = raw;
	const patch: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(rest)) {
		try { mergeSettings(DEFAULT_SETTINGS, { [k]: v }); patch[k] = v; } catch { /* drop one bad field, keep the rest */ }
	}
	return { settings: mergeSettings(DEFAULT_SETTINGS, patch), readOnly: false };
}

export { isValidPrice, isObj, MODEL_RE };
