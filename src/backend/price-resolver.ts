/**
 * Price resolution (docs/development.md: Pricing), first hit wins:
 *   override → host catalog → live (OpenRouter) → bundled snapshot
 * (for "openrouter:*" models live comes before the catalog: it is OpenRouter's own current
 * list, while the catalog is the copy shipped with the app) for the model itself, then the same chain for its alias target (subscription model →
 * API model). Subscription models are always "api-equivalent".
 * Overrides may be keyed by the merged model ("chatgpt:…" also covers "openai-chatgpt:…").
 */
import { canonicalModel, isSubscriptionModel } from "../core/providers.ts";
import type { Price, PriceOrigin, ResolvedPrice } from "../core/types.ts";
import aliasesDefault from "./aliases.default.json" with { type: "json" };
import snapshot from "./prices.snapshot.json" with { type: "json" };

export const SNAPSHOT_DATE: string = snapshot.date;
const SNAPSHOT: Record<string, Price> = snapshot.prices;
export const DEFAULT_ALIASES: Record<string, string> = aliasesDefault.aliases;

export interface CatalogModel { provider: string; id: string; cost: Price | null }

export interface ResolverInput {
	overrides: Record<string, Price>;
	/** User aliases merged over defaults (null entries already removed). */
	aliases: Record<string, string>;
	catalog: readonly CatalogModel[];
	/** Live price lookup; omitted when live prices are off. */
	online?: (model: string) => Price | undefined;
}

/** Exact alias, else "<provider>:*" wildcard ("anthropic:*" keeps the same id). */
export function aliasTarget(model: string, aliases: Record<string, string>): string | null {
	const get = (k: string): string | undefined => (Object.hasOwn(aliases, k) ? aliases[k] : undefined);
	const exact = get(model) ?? get(canonicalModel(model));
	if (exact) return exact;
	const colon = model.indexOf(":");
	if (colon <= 0) return null;
	const wild = get(`${model.slice(0, colon)}:*`);
	if (!wild) return null;
	return wild.endsWith(":*") ? `${wild.slice(0, -1)}${model.slice(colon + 1)}` : wild;
}

export function makeResolver(input: ResolverInput): (model: string) => ResolvedPrice {
	const catalog = new Map<string, Price>();
	for (const m of input.catalog) if (m.cost) catalog.set(`${m.provider}:${m.id}`, m.cost);
	const cache = new Map<string, ResolvedPrice>();
	// Overrides by exact key, else by product ("openai-chatgpt:x" and "chatgpt:x" are one model).
	const byProduct = new Map<string, Price>();
	for (const [k, v] of Object.entries(input.overrides)) {
		const c = canonicalModel(k);
		if (k === c || !byProduct.has(c)) byProduct.set(c, v);
	}
	const own = (m: string): Price | undefined =>
		(Object.hasOwn(input.overrides, m) ? input.overrides[m] : undefined) ?? byProduct.get(canonicalModel(m));

	/** Price for one exact model id and where it came from. Live and bundled prices exist
	 * only for API models, so subscription ids skip them. */
	const lookup = (model: string, apiSources: boolean): { price: Price; origin: PriceOrigin } | null => {
		const o = own(model);
		if (o) return { price: o, origin: "override" };
		if (apiSources && model.startsWith("openrouter:")) {
			const live = input.online?.(model);
			if (live) return { price: live, origin: "online" };
		}
		const c = catalog.get(model);
		if (c) return { price: c, origin: "catalog" };
		if (!apiSources) return null;
		const live = input.online?.(model);
		if (live) return { price: live, origin: "online" };
		const s = Object.hasOwn(SNAPSHOT, model) ? SNAPSHOT[model] : undefined;
		if (s) return { price: s, origin: "snapshot" };
		return null;
	};

	return (model: string): ResolvedPrice => {
		const hit = cache.get(model);
		if (hit) return hit;
		const subscription = isSubscriptionModel(model);
		let out: ResolvedPrice = { price: null, basis: null, origin: "none" };
		// Subscription models: an override or a real catalog price (an all-zero one means
		// "included in the plan", not an API rate); otherwise priced through their alias.
		const found = lookup(model, !subscription);
		const direct = subscription && found?.origin === "catalog" && isZero(found.price) ? null : found;
		if (direct) {
			out = { price: direct.price, basis: subscription ? "api-equivalent" : "api", origin: direct.origin };
		} else {
			const target = aliasTarget(model, input.aliases);
			const via = target ? lookup(target, true) : null;
			if (target && via) {
				// "alias" = the target's LearnHarness catalog price; override/online/snapshot keep their origin.
				const origin: PriceOrigin = via.origin === "catalog" ? "alias" : via.origin;
				out = { price: via.price, basis: "api-equivalent", origin, via: target };
			}
		}
		cache.set(model, out);
		return out;
	};
}

const isZero = (p: Price): boolean => p.input === 0 && p.output === 0 && p.cacheRead === 0 && p.cacheWrite === 0;
