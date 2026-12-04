/**
 * Live model prices from OpenRouter's public model list (docs/development.md: Pricing).
 *
 * One plain GET of https://openrouter.ai/api/v1/models, no key, nothing about the user sent.
 * Fetched at most once a day in the background (never blocks a report), kept in
 * data/cache/online-prices-v1.json so restarts and offline use the last copy.
 */
import type { Price } from "../core/types.ts";
import { isValidPrice, MAX_PRICE_PER_M } from "../core/pricing.ts";
import { readJson, writeJsonAtomic } from "./files.ts";

export const ONLINE_SOURCE_URL = "https://openrouter.ai/api/v1/models";
export const ONLINE_SOURCE_NAME = "OpenRouter";
const FRESH_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 20 * 1024 * 1024;

/** LearnHarness provider → OpenRouter vendor prefix. Others are tried as-is. */
const VENDOR: Record<string, string> = {
	xai: "x-ai",
	mistral: "mistralai",
	meta: "meta-llama",
};

/** "claude-opus-5-5" and "claude-opus-5.5" are the same model: compare letters and digits only. */
export function normalizeId(id: string): string {
	return id.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** "provider:id" (LearnHarness) → lookup key "vendor/normid", or null when it can't be mapped. */
export function onlineKey(model: string): string | null {
	const colon = model.indexOf(":");
	if (colon <= 0) return null;
	const provider = model.slice(0, colon);
	const id = model.slice(colon + 1);
	if (provider === "openrouter") {
		// OpenRouter models already carry "vendor/model".
		const slash = id.indexOf("/");
		if (slash <= 0) return null;
		return `${id.slice(0, slash).toLowerCase()}/${normalizeId(id.slice(slash + 1))}`;
	}
	const vendor = Object.hasOwn(VENDOR, provider) ? VENDOR[provider]! : provider;
	return `${vendor.toLowerCase()}/${normalizeId(id)}`;
}

const perMillion = (v: unknown): number | null => {
	const n = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : Number.NaN;
	if (!Number.isFinite(n) || n < 0) return null; // OpenRouter uses -1 for "varies"
	const m = Math.round(n * 1e6 * 1e6) / 1e6;
	return m <= MAX_PRICE_PER_M ? m : null;
};

/** OpenRouter /models JSON → key → Price (USD per 1M tokens). Variants like ":free" are skipped. */
export function parseOpenRouterModels(raw: unknown): Map<string, Price> {
	const out = new Map<string, Price>();
	const data = raw && typeof raw === "object" ? (raw as { data?: unknown }).data : undefined;
	if (!Array.isArray(data)) throw new Error("Unexpected price list format.");
	for (const m of data) {
		if (!m || typeof m !== "object") continue;
		const { id, pricing } = m as { id?: unknown; pricing?: Record<string, unknown> };
		if (typeof id !== "string" || id.includes(":") || !pricing || typeof pricing !== "object") continue;
		const slash = id.indexOf("/");
		if (slash <= 0) continue;
		const input = perMillion(pricing.prompt);
		const output = perMillion(pricing.completion);
		if (input === null || output === null || (input === 0 && output === 0)) continue;
		const price: Price = {
			input,
			output,
			cacheRead: perMillion(pricing.input_cache_read) ?? input,
			cacheWrite: perMillion(pricing.input_cache_write) ?? input,
		};
		const key = `${id.slice(0, slash).toLowerCase()}/${normalizeId(id.slice(slash + 1))}`;
		if (!out.has(key)) out.set(key, price);
	}
	if (out.size === 0) throw new Error("Price list had no usable models.");
	return out;
}

export interface OnlineStatus {
	/** ms epoch of the copy in use, or null when there is none yet. */
	fetchedAt: number | null;
	models: number;
	/** Last fetch error, if the last attempt failed. */
	error: string | null;
	fetching: boolean;
}

export type FetchLike = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface OnlinePricesOptions {
	file: string;
	signal: AbortSignal;
	fetch?: FetchLike;
	now?: () => number;
	/** Called when a fetch settles, success or failure, so open pages can update their status. */
	onUpdate?: () => void;
}

export class OnlinePrices {
	private readonly opts: OnlinePricesOptions;
	private prices: Map<string, Price> = new Map();
	private fetchedAt: number | null = null;
	private loaded: Promise<void> | null = null;
	private inflight: Promise<void> | null = null;
	private lastAttempt = 0;
	private error: string | null = null;
	/** The saved file was written by a newer plugin version: use the network, never overwrite it. */
	private fileReadOnly = false;

	constructor(opts: OnlinePricesOptions) {
		this.opts = opts;
	}

	private now(): number {
		return (this.opts.now ?? Date.now)();
	}

	/** Load the saved copy once. A missing or bad file just means "no copy yet". */
	load(): Promise<void> {
		this.loaded ??= (async () => {
			const raw = await readJson(this.opts.file);
			if (!raw || typeof raw !== "object") return;
			const o = raw as { version?: unknown; fetchedAt?: unknown; prices?: unknown };
			if (typeof o.version === "number" && o.version > 1) { this.fileReadOnly = true; return; }
			if (o.version !== 1 || typeof o.fetchedAt !== "number" || !o.prices || typeof o.prices !== "object") return;
			const map = new Map<string, Price>();
			for (const [k, v] of Object.entries(o.prices as Record<string, unknown>)) {
				const p = v as Partial<Price> | null;
				if (isValidPrice(p)) map.set(k, p);
			}
			if (map.size === 0) return;
			if (this.fetchedAt !== null && this.fetchedAt >= o.fetchedAt) return; // a fetch already won
			this.prices = map;
			this.fetchedAt = o.fetchedAt;
		})();
		return this.loaded;
	}

	lookup(model: string): Price | undefined {
		const key = onlineKey(model);
		return key ? this.prices.get(key) : undefined;
	}

	status(): OnlineStatus {
		return { fetchedAt: this.fetchedAt, models: this.prices.size, error: this.error, fetching: this.inflight !== null };
	}

	/** Start a background fetch if the copy is older than a day (and the last try wasn't in the past hour). */
	maybeRefresh(): void {
		if (this.inflight || this.opts.signal.aborted) return;
		const now = this.now();
		const stale = this.fetchedAt === null || now - this.fetchedAt >= FRESH_MS;
		if (!stale || now - this.lastAttempt < RETRY_MS) return;
		void this.refresh().catch(() => {});
	}

	/** Fetch now (the settings page's "Update now"). Joins a fetch already running. */
	refresh(): Promise<void> {
		// onUpdate runs after inflight is cleared, so listeners see fetching: false.
		this.inflight ??= this.doFetch().finally(() => {
			this.inflight = null;
			if (!this.opts.signal.aborted) this.opts.onUpdate?.();
		});
		return this.inflight;
	}

	private async doFetch(): Promise<void> {
		this.lastAttempt = this.now();
		const fetchImpl = this.opts.fetch ?? (globalThis.fetch as unknown as FetchLike | undefined);
		try {
			if (!fetchImpl) throw new Error("No network access in this runtime.");
			const signal = AbortSignal.any([this.opts.signal, AbortSignal.timeout(TIMEOUT_MS)]);
			const res = await fetchImpl(ONLINE_SOURCE_URL, { signal, headers: { accept: "application/json" } });
			if (!res.ok) throw new Error(`${ONLINE_SOURCE_NAME} answered HTTP ${res.status}.`);
			const text = await res.text();
			if (text.length > MAX_BYTES) throw new Error("Price list is unexpectedly large.");
			const prices = parseOpenRouterModels(JSON.parse(text));
			const fetchedAt = this.now();
			if (this.opts.signal.aborted) return;
			this.prices = prices;
			this.fetchedAt = fetchedAt;
			this.error = null;
			if (!this.fileReadOnly) await writeJsonAtomic(this.opts.file, { version: 1, source: ONLINE_SOURCE_URL, fetchedAt, prices: Object.fromEntries(prices) }).catch(() => {});
		} catch (error) {
			if (this.opts.signal.aborted) return;
			const name = error instanceof Error ? error.name : "";
			this.error = name === "TimeoutError" || name === "AbortError"
				? `${ONLINE_SOURCE_NAME} didn't answer in time.`
				: error instanceof SyntaxError ? "Price list wasn't valid JSON."
				: error instanceof TypeError ? `Couldn't reach ${ONLINE_SOURCE_NAME} (offline?).`
				: error instanceof Error ? error.message : String(error);
			throw error;
		}
	}
}
