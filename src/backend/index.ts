/**
 * Backend entry (docs/development.md: Architecture). Reads usage, never calls models, writes only under data/.
 */
import type { PluginBackendContext } from "learnharness-plugin-api";
import path from "node:path";
import { buildReport, callCount } from "../core/report.ts";
import { canonicalModel, providerLabel, modelIdOf, providerOf } from "../core/providers.ts";
import { isValidPrice, mergeSettings, isObj } from "../core/validate.ts";
import { withBilledRatios } from "../core/pricing.ts";
import { sumCalls, processed } from "../core/tokens.ts";
import { SOURCE_IDS, type Price, type PricesPayload, type PricesUpdate, type ReportQuery, type Settings } from "../core/types.ts";
import { PluginStorage } from "./files.ts";
import { DEFAULT_ALIASES, SNAPSHOT_DATE, aliasTarget, makeResolver, type CatalogModel } from "./price-resolver.ts";
import { ONLINE_SOURCE_NAME, OnlinePrices, type FetchLike } from "./online-prices.ts";
import { EventStore, type LearningLike } from "./store.ts";

const CATALOG_TTL_MS = 60_000;
const NOTIFY_DEBOUNCE_MS = 1_500;

const RANGES = new Set(["24h", "7d", "30d", "90d", "all"]);
const METRICS = new Set(["tokens", "cost"]);
const GROUPS = new Set(["provider", "model", "source"]);
const KINDS = new Set(["all", "teach", "practice"]);
const BREAKDOWNS = new Set(["model", "day", "session"]);

/** Validate a report query from the frontend; throws a readable Error. */
export function parseQuery(input: unknown, settings: Settings): ReportQuery {
	const q = isObj(input) ? input : {};
	const pick = <T extends string>(v: unknown, allowed: Set<string>, fallback: T, name: string): T => {
		if (v === undefined) return fallback;
		if (typeof v !== "string" || !allowed.has(v)) throw new Error(`Invalid ${name}: ${String(v)}`);
		return v as T;
	};
	const sources = q.sources === undefined ? [] : q.sources;
	if (!Array.isArray(sources) || !sources.every((s) => (SOURCE_IDS as readonly unknown[]).includes(s))) throw new Error("Invalid sources filter.");
	const limit = q.limit === undefined ? undefined : q.limit;
	if (limit !== undefined && (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 1000)) throw new Error("Invalid limit.");
	const query: ReportQuery = {
		range: pick(q.range, RANGES, settings.defaultRange, "range"),
		metric: pick(q.metric, METRICS, settings.defaultMetric, "metric"),
		groupBy: pick(q.groupBy, GROUPS, settings.defaultGroup, "grouping"),
		sources: [...new Set(sources as ReportQuery["sources"])],
		kind: pick(q.kind, KINDS, "all", "kind"),
		breakdown: pick(q.breakdown, BREAKDOWNS, settings.defaultBreakdown, "breakdown"),
	};
	if (limit !== undefined) query.limit = limit;
	return query;
}

/** `deps` is for tests and the dev preview only; LearnHarness calls activate(ctx). */
export function activate(ctx: PluginBackendContext, deps: { fetch?: FetchLike } = {}): void {
	const storage = new PluginStorage(ctx.dataDirectory);
	const learning = ctx.learning as unknown as LearningLike;
	const store = new EventStore({
		learning,
		cacheFile: storage.cacheFile,
		ownPluginDir: path.dirname(ctx.dataDirectory),
		signal: ctx.signal,
		// Toolbar clicks within 5 s reuse the last scan; host events mark it dirty first.
		freshMs: 5_000,
	});

	let catalog: { at: number; models: CatalogModel[] } | null = null;
	async function catalogModels(): Promise<CatalogModel[]> {
		if (catalog && Date.now() - catalog.at < CATALOG_TTL_MS) return catalog.models;
		try {
			const res = await ctx.inference.catalog();
			catalog = { at: Date.now(), models: res.models.map((m) => ({ provider: m.provider, id: m.id, cost: m.cost })) };
		} catch {
			catalog = { at: Date.now(), models: [] }; // prices then come from overrides/snapshot only
		}
		return catalog.models;
	}

	// Live prices: loaded from the saved copy, refreshed in the background at most daily.
	const online = new OnlinePrices({
		file: path.join(storage.dir, "cache", "online-prices-v1.json"),
		signal: ctx.signal,
		fetch: deps.fetch,
		onUpdate: () => notify(true),
	});

	async function resolver(settings: Settings) {
		const [prices, models] = await Promise.all([storage.loadPrices(), catalogModels(), online.load()]);
		const aliases: Record<string, string> = { ...DEFAULT_ALIASES };
		for (const [k, v] of Object.entries(prices.aliases)) { if (v === null) delete aliases[k]; else aliases[k] = v; }
		if (settings.onlinePrices) online.maybeRefresh();
		const priceOf = makeResolver({
			overrides: prices.overrides, aliases, catalog: models,
			online: settings.onlinePrices ? (m) => online.lookup(m) : undefined,
		});
		return { priceOf, prices, aliases };
	}

	// ---- live sync ----
	let notifyTimer: ReturnType<typeof setTimeout> | null = null;
	let hint = 0;
	const notify = (immediate = false) => {
		hint++;
		if (notifyTimer) clearTimeout(notifyTimer);
		const fire = () => { notifyTimer = null; if (!ctx.signal.aborted) ctx.events.emit("usage-changed", { hint }); };
		if (immediate) fire(); else notifyTimer = setTimeout(fire, NOTIFY_DEBOUNCE_MS);
	};
	const off = ctx.events.on((event) => {
		store.markDirty();
		switch (event.type) {
			case "turn-settled":
			case "record-changed":
			case "side-chats-changed": // side-chat answers are stored in the chat's turns
				store.markSession(event.chatId);
				notify();
				break;
			case "compaction-changed":
				if (!event.running) { store.markSession(event.chatId); notify(); }
				break;
			// Extraction runs finish after turn-settled and only announce activity-changed;
			// the chat-file stamp in the store picks up what they appended.
			case "activity-changed":
			case "jobs-changed":
			case "chats-changed":
			case "sources-changed":
			case "plugins-changed":
				notify();
				break;
			case "subscriptions-changed":
				catalog = null;
				notify();
				break;
			default:
				break;
		}
	});

	// ---- handlers ----
	ctx.handle("report", async (input) => {
		const { settings } = await storage.loadSettings();
		const query = parseQuery(input, settings);
		const [snap, { priceOf }] = await Promise.all([store.get(), resolver(settings)]);
		return buildReport({
			events: snap.events, sessions: snap.sessions, query, priceOf, settings,
			sources: snap.sources, now: Date.now(), revision: snap.revision, providerLabel,
		});
	});

	ctx.handle("refresh", async () => {
		store.invalidateAll();
		catalog = null;
		const snap = await store.get();
		return { revision: snap.revision };
	});

	ctx.handle("settings.get", async () => {
		const { settings, readOnly } = await storage.loadSettings();
		return { ...settings, readOnly };
	});

	// settings.set / prices.set read, modify and write a file: run them one at a time so two
	// quick saves can't overwrite each other.
	let writeChain: Promise<unknown> = Promise.resolve();
	const serial = <T>(fn: () => Promise<T>): Promise<T> => {
		const run = writeChain.then(fn, fn);
		writeChain = run.catch(() => undefined);
		return run;
	};

	ctx.handle("settings.set", (input) => serial(async () => {
		const { settings, readOnly } = await storage.loadSettings();
		if (readOnly) throw new Error("Settings were saved by a newer version of this plugin; they are read-only here.");
		const next = mergeSettings(settings, input);
		await storage.saveSettings(next);
		if (next.onlinePrices && !settings.onlinePrices) online.maybeRefresh();
		notify(true);
		return next;
	}));

	async function pricesPayload(): Promise<PricesPayload> {
		const { settings } = await storage.loadSettings();
		const [{ priceOf, prices, aliases }, snap] = await Promise.all([resolver(settings), store.get()]);
		// One row per product: "openai-chatgpt:x" and "chatgpt:x" are the same model.
		const tokens = new Map<string, number>();
		const calls = new Map<string, { all: number; billed: number }>();
		const variants = new Map<string, Set<string>>();
		const fitted = withBilledRatios(snap.events, priceOf);
		for (const ev of snap.events) {
			if (ev.recordedCostUsd !== undefined) continue; // host-priced plugin lines need no price
			const key = canonicalModel(ev.model);
			tokens.set(key, (tokens.get(key) ?? 0) + processed(sumCalls(ev.calls)));
			const c = calls.get(key) ?? { all: 0, billed: 0 };
			c.all += callCount(ev); // aggregate jobs hold one summed pseudo-call for many
			c.billed += ev.calls.filter((x) => x.costUsd !== undefined).length;
			calls.set(key, c);
			let set = variants.get(key);
			if (!set) variants.set(key, (set = new Set()));
			set.add(ev.model);
		}
		const billedShare = (key: string): number => {
			const c = calls.get(key);
			return c && c.all > 0 ? c.billed / c.all : 0;
		};
		const overrideOf = (key: string): Price | null => {
			if (Object.hasOwn(prices.overrides, key)) return prices.overrides[key]!;
			for (const v of variants.get(key) ?? []) if (Object.hasOwn(prices.overrides, v)) return prices.overrides[v]!;
			return null;
		};
		const rows = [...tokens.entries()].sort((a, b) => b[1] - a[1]).map(([model, t]) => ({
			model,
			label: `${modelIdOf(model)} · ${providerLabel(providerOf(model))}`,
			tokens: t,
			resolved: fitted(model),
			override: overrideOf(model),
			alias: aliasTarget(model, aliases),
			billedShare: billedShare(model),
		}));
		const st = online.status();
		return {
			rows,
			snapshotDate: SNAPSHOT_DATE,
			online: { enabled: settings.onlinePrices, source: ONLINE_SOURCE_NAME, ...st },
		};
	}

	ctx.handle("prices.get", pricesPayload);

	ctx.handle("prices.refreshOnline", async () => {
		const { settings } = await storage.loadSettings();
		if (!settings.onlinePrices) throw new Error("Live prices are turned off in settings.");
		await online.refresh().catch(() => {}); // the error is shown through status().error
		return pricesPayload();
	});

	ctx.handle("prices.set", (input) => serial(async () => {
		if (!isObj(input)) throw new Error("Price update must be an object.");
		const update = input as PricesUpdate;
		const current = await storage.loadPrices();
		if (current.readOnly) throw new Error("Prices were saved by a newer version of this plugin; they are read-only here.");
		const overrides: Record<string, Price> = { ...current.overrides };
		const aliases: Record<string, string | null> = { ...current.aliases };
		if (update.overrides !== undefined) {
			if (!isObj(update.overrides)) throw new Error("overrides must be an object.");
			for (const [model, price] of Object.entries(update.overrides)) {
				if (!/^[^\s:]+:\S+$/.test(model)) throw new Error(`Invalid model id: ${model}`);
				// Rows are merged per product, so drop overrides saved under another route of it.
				for (const k of Object.keys(overrides)) if (k !== model && canonicalModel(k) === canonicalModel(model)) delete overrides[k];
				if (price === null) delete overrides[model];
				else if (isValidPrice(price)) overrides[model] = { input: price.input, output: price.output, cacheRead: price.cacheRead, cacheWrite: price.cacheWrite };
				else throw new Error(`Invalid price for ${model}: every rate must be a number from 0 to 1,000,000 (USD per 1M tokens).`);
			}
		}
		if (update.aliases !== undefined) {
			if (!isObj(update.aliases)) throw new Error("aliases must be an object.");
			for (const [model, target] of Object.entries(update.aliases)) {
				if (!/^[^\s:]+:\S+$/.test(model)) throw new Error(`Invalid alias source "${model}": use "provider:model".`);
				if (target === null) delete aliases[model];
				else if (typeof target === "string" && /^[^\s:]+:\S+$/.test(target)) aliases[model] = target;
				else throw new Error(`Invalid alias target for ${model}: use "provider:model".`);
			}
		}
		await storage.savePrices({ overrides, aliases });
		notify(true);
		return pricesPayload();
	}));

	ctx.cleanup(() => {
		off();
		if (notifyTimer) clearTimeout(notifyTimer);
		store.dispose();
		return store.flush().catch(() => {});
	});
}
