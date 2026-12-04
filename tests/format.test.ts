import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	formatTokens,
	formatUsd,
	formatUsdAxis,
	formatPercent,
	formatCount,
	formatAxisTick,
	formatTableDate,
	formatTooltipDate,
	formatRangeLabel,
	providerLabel,
	prettyModel,
} from "../src/core/format.ts";

describe("formatTokens", () => {
	it("formats values below 1000 as integers", () => {
		assert.equal(formatTokens(0), "0");
		assert.equal(formatTokens(1), "1");
		assert.equal(formatTokens(842), "842");
		assert.equal(formatTokens(999), "999");
		assert.equal(formatTokens(999.6), "1K");
	});

	it("formats K/M/B/T with 3 significant digits and strips trailing zeros", () => {
		assert.equal(formatTokens(1_000), "1K");
		assert.equal(formatTokens(1_240), "1.24K");
		assert.equal(formatTokens(38_400), "38.4K");
		assert.equal(formatTokens(100_000), "100K");
		assert.equal(formatTokens(999_600), "1M");
		assert.equal(formatTokens(1_240_000), "1.24M");
		assert.equal(formatTokens(18_000_000), "18M");
		assert.equal(formatTokens(76_400_000), "76.4M");
		assert.equal(formatTokens(4_180_000_000), "4.18B");
		assert.equal(formatTokens(1_500_000_000_000), "1.5T");
	});

	it("handles non-finite and negative values", () => {
		assert.equal(formatTokens(Number.NaN), "0");
		assert.equal(formatTokens(Number.POSITIVE_INFINITY), "0");
		assert.equal(formatTokens(-1_500), "-1.5K");
	});
});

describe("formatUsd", () => {
	it("returns em-dash for missing values", () => {
		assert.equal(formatUsd(null), "—");
		assert.equal(formatUsd(undefined), "—");
		assert.equal(formatUsd(Number.NaN), "—");
	});

	it("formats cents and dollars with grouping and approx prefix", () => {
		assert.equal(formatUsd(0), "$0.00");
		assert.equal(formatUsd(0.0042), "$0.0042");
		assert.equal(formatUsd(0.00001), "<$0.0001");
		assert.equal(formatUsd(0.48), "$0.48");
		assert.equal(formatUsd(0.4812, { detailed: true }), "$0.4812");
		assert.equal(formatUsd(42.18), "$42.18");
		assert.equal(formatUsd(5312.64, { approx: true }), "≈$5,312.64");
		assert.equal(formatUsd(0.0042, { approx: true }), "≈$0.0042");
	});

	it("formats compact axis USD", () => {
		assert.equal(formatUsdAxis(0), "$0");
		assert.equal(formatUsdAxis(50), "$50");
		assert.equal(formatUsdAxis(0.25), "$0.25");
		assert.equal(formatUsdAxis(1500), "$1.5K");
	});
});

describe("formatPercent", () => {
	it("formats percentages with <0.1% and >99.9% clamps", () => {
		assert.equal(formatPercent(null), "—");
		assert.equal(formatPercent(0), "0%");
		assert.equal(formatPercent(0.0004), "<0.1%");
		assert.equal(formatPercent(0.404), "40.4%");
		assert.equal(formatPercent(0.9994), ">99.9%");
		assert.equal(formatPercent(1), "100%");
	});
});

describe("formatCount", () => {
	it("formats singular and plural counts with grouping", () => {
		assert.equal(formatCount(1, "session"), "1 session");
		assert.equal(formatCount(0, "session"), "0 sessions");
		assert.equal(formatCount(42, "turn"), "42 turns");
		assert.equal(formatCount(1240, "call"), "1,240 calls");
		assert.equal(formatCount(2, "entry", "entries"), "2 entries");
	});
});

describe("dates and labels", () => {
	it("formats local dates and hours cleanly", () => {
		const ts = new Date(2026, 10, 5, 14, 0, 0).getTime(); // Nov 5, 2026 2 PM local
		assert.equal(formatAxisTick(ts, "day"), "NOV 5");
		assert.equal(formatTableDate(ts, "day"), "Nov 5");
		assert.match(formatAxisTick(ts, "hour"), /2\s*PM/);
		assert.match(formatTooltipDate(ts, "day"), /Thu, Nov 5/);
		assert.match(formatRangeLabel(ts, new Date(2026, 11, 4, 14, 0, 0).getTime(), "30d"), /Nov 5 – Dec 4/);
	});

	it("maps provider labels and prettyModel per docs/development.md (UI rules)", () => {
		assert.equal(providerLabel("chatgpt"), "ChatGPT");
		assert.equal(providerLabel("openai-chatgpt"), "ChatGPT");
		assert.equal(providerLabel("claude-code"), "Claude Code");
		assert.equal(providerLabel("github-copilot-subscription"), "GitHub Copilot");
		assert.equal(providerLabel("xai-subscription"), "Grok");
		assert.equal(providerLabel("anthropic"), "Anthropic");
		assert.equal(providerLabel("google"), "Google");
		assert.equal(providerLabel("mistral"), "mistral");

		assert.equal(prettyModel("chatgpt:gpt-6.1-sol"), "gpt-6.1-sol · ChatGPT");
		assert.equal(prettyModel("claude-code:opus"), "opus · Claude Code");
		assert.equal(prettyModel("anthropic:claude-sonnet-4"), "claude-sonnet-4 · Anthropic");
		assert.equal(prettyModel("chatgpt:gpt-6.1-sol", false), "gpt-6.1-sol");
		assert.equal(prettyModel("raw-model"), "raw-model");
	});
});

describe("formatTokens: huge", () => it("past 1000T digits are grouped, never exponential", () => {
	assert.equal(formatTokens(1.25e15), "1,250T");
	assert.equal(formatTokens(1e100), ">999,999,999T");
	assert.equal(formatTokens(999e12), "999T");
}));
