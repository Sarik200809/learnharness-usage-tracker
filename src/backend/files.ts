/** Plugin-owned storage under ctx.dataDirectory (docs/development.md: Plugin data). Atomic writes only. */
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { isValidPrice, parseSettingsFile } from "../core/validate.ts";
import type { Price, Settings } from "../core/types.ts";

export async function readJson(file: string): Promise<unknown> {
	try { return JSON.parse(await readFile(file, "utf8")); } catch { return undefined; }
}

/** temp file in the same folder → fsync → rename. Never leaves a half-written file. */
export async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
	await mkdir(path.dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
	const fh = await open(tmp, "w");
	try {
		await fh.writeFile(JSON.stringify(data, null, "\t") + "\n", "utf8");
		await fh.sync();
	} finally {
		await fh.close();
	}
	try { await rename(tmp, file); } catch (error) { await rm(tmp, { force: true }); throw error; }
}

export interface PriceFile { overrides: Record<string, Price>; aliases: Record<string, string | null>; readOnly: boolean }

export class PluginStorage {
	readonly dir: string;
	constructor(dir: string) { this.dir = dir; }
	get settingsFile(): string { return path.join(this.dir, "settings.json"); }
	get pricesFile(): string { return path.join(this.dir, "prices.json"); }
	get cacheFile(): string { return path.join(this.dir, "cache", "events-v1.json"); }

	async loadSettings(): Promise<{ settings: Settings; readOnly: boolean }> {
		return parseSettingsFile(await readJson(this.settingsFile));
	}

	async saveSettings(settings: Settings): Promise<void> {
		await writeJsonAtomic(this.settingsFile, settings);
	}

	/** prices.json holds both overrides and alias edits (one small file, one version). */
	async loadPrices(): Promise<PriceFile> {
		const raw = await readJson(this.pricesFile);
		const out: PriceFile = { overrides: {}, aliases: {}, readOnly: false };
		if (!raw || typeof raw !== "object") return out;
		const o = raw as Record<string, unknown>;
		if (typeof o.version === "number" && o.version > 1) return { ...out, readOnly: true };
		if (o.overrides && typeof o.overrides === "object") {
			for (const [k, v] of Object.entries(o.overrides as Record<string, unknown>)) if (isValidPrice(v)) out.overrides[k] = v;
		}
		if (o.aliases && typeof o.aliases === "object") {
			for (const [k, v] of Object.entries(o.aliases as Record<string, unknown>)) {
				if (v === null || (typeof v === "string" && /^[^\s:]+:\S+$/.test(v))) out.aliases[k] = v as string | null;
			}
		}
		return out;
	}

	async savePrices(file: Omit<PriceFile, "readOnly">): Promise<void> {
		await writeJsonAtomic(this.pricesFile, { version: 1, overrides: file.overrides, aliases: file.aliases });
	}
}
