/** Provider facts: which providers are subscriptions, display labels, pinned palette slots. */
import type { GroupId, SourceId } from "./types.ts";

/** Providers whose usage is billed by a plan, not per token (docs/development.md: Pricing). */
export const SUBSCRIPTION_PROVIDERS: ReadonlySet<string> = new Set([
	"chatgpt",
	"openai-chatgpt",
	"claude-code",
	"github-copilot-subscription",
	"xai-subscription",
]);

export const PALETTE_SIZE = 8;
export const OTHER_KEY = "__other";

/** Provider part of "provider:id". A bare id has no provider. */
export function providerOf(model: string): string {
	const colon = model.indexOf(":");
	return colon > 0 ? model.slice(0, colon) : "unknown";
}

/** Connection routes that are the same product; merged so one product = one legend row. */
const SAME_PROVIDER: Record<string, string> = { "openai-chatgpt": "chatgpt" };

export function canonicalProvider(provider: string): string {
	return (Object.hasOwn(SAME_PROVIDER, provider) ? SAME_PROVIDER[provider]! : provider);
}

/** "openai-chatgpt:gpt-6.1-sol" → "chatgpt:gpt-6.1-sol" (grouping key only; pricing uses the raw string). */
export function canonicalModel(model: string): string {
	const colon = model.indexOf(":");
	return colon > 0 ? `${canonicalProvider(model.slice(0, colon))}${model.slice(colon)}` : model;
}

export function modelIdOf(model: string): string {
	const colon = model.indexOf(":");
	return colon > 0 ? model.slice(colon + 1) : model;
}

export function isSubscriptionModel(model: string): boolean {
	return SUBSCRIPTION_PROVIDERS.has(providerOf(model));
}

const PROVIDER_LABELS: Record<string, string> = {
	chatgpt: "ChatGPT",
	"openai-chatgpt": "ChatGPT",
	"claude-code": "Claude Code",
	"github-copilot-subscription": "GitHub Copilot",
	"xai-subscription": "Grok",
	anthropic: "Anthropic",
	openai: "OpenAI",
	google: "Google",
	openrouter: "OpenRouter",
	unknown: "Unknown",
};

/** Display label for a provider id (docs/development.md: UI rules); unknown ids show as-is. */
export function providerLabel(provider: string): string {
	return (Object.hasOwn(PROVIDER_LABELS, provider) ? PROVIDER_LABELS[provider]! : provider);
}

/** Slot for a provider whose color people expect to stay put. */
const PINNED_PROVIDER_SLOTS: Record<string, number> = {
	"claude-code": 0,
	anthropic: 0,
	chatgpt: 1,
	"openai-chatgpt": 1,
	openai: 1,
	"openai-codex": 1,
	google: 2,
	"google-vertex": 2,
	openrouter: 3,
};

const SOURCE_SLOTS: Record<SourceId, number> = { conversation: 1, extraction: 2, job: 4, plugin: 3 };

function hash(text: string): number {
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

/**
 * Stable palette slots for every series key that exists in the data (not just the
 * current range), so a key keeps its color when the range or filters change.
 * Two providers that share a pinned slot (claude-code + anthropic) get stepped apart.
 */
export function assignColors(keys: readonly string[], groupBy: GroupId): Map<string, number> {
	const out = new Map<string, number>();
	const used = new Set<number>();
	const sorted = [...new Set(keys)].sort();
	const preferred = (key: string): number | undefined => {
		if (groupBy === "source") return SOURCE_SLOTS[key as SourceId];
		const provider = groupBy === "provider" ? key : providerOf(key);
		return Object.hasOwn(PINNED_PROVIDER_SLOTS, provider) ? PINNED_PROVIDER_SLOTS[provider] : undefined;
	};
	const take = (key: string, start: number) => {
		for (let step = 0; step < PALETTE_SIZE; step++) {
			const slot = (start + step) % PALETTE_SIZE;
			if (!used.has(slot)) { used.add(slot); out.set(key, slot); return; }
		}
		// Palette full: reuse a colour (stable per key). -1 stays reserved for "Other".
		out.set(key, start % PALETTE_SIZE);
	};
	// Pinned keys first so they win their slot; models of one provider share a family start.
	for (const key of sorted) { const p = preferred(key); if (p !== undefined && !used.has(p)) { used.add(p); out.set(key, p); } }
	for (const key of sorted) {
		if (out.has(key)) continue;
		const p = preferred(key);
		take(key, p ?? hash(key) % PALETTE_SIZE);
	}
	return out;
}
