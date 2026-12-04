export type ThemeMode = "dark" | "light";

export interface ThemeColors {
	background: string;
	surface: string;
	border: string;
	text: string;
	textMuted: string;
	accent: string;
	bold: string;
	italic: string;
	code: string;
	error: string;
	success: string;
	warning: string;
}

export interface PreviewTheme {
	id: string;
	name: string;
	mode: ThemeMode;
	colors: ThemeColors;
}

/**
 * Exact theme hex values from LearnHarness `src/core/themes.ts` (all 11 presets of app 0.7.0,
 * checked against the installed app bundle on 04 Dec 2026).
 */
export const PREVIEW_THEMES: readonly PreviewTheme[] = [
	{
		id: "default",
		name: "Default",
		mode: "dark",
		colors: {
			background: "#141414",
			surface: "#1c1c1c",
			border: "#434343",
			text: "#e6e6e6",
			textMuted: "#8d8d8d",
			accent: "#8d8d8d",
			bold: "#e6e6e6",
			italic: "#e6e6e6",
			code: "#e6e6e6",
			error: "#ef4444",
			success: "#22c55e",
			warning: "#f59e0b",
		},
	},
	{
		id: "catppuccin-latte",
		name: "Catppuccin Latte",
		mode: "light",
		colors: {
			background: "#eff1f5",
			surface: "#e6e9ef",
			border: "#ccd0da",
			text: "#4c4f69",
			textMuted: "#6c6f85",
			accent: "#8839ef",
			bold: "#7287fd",
			italic: "#ea76cb",
			code: "#fe640b",
			error: "#d20f39",
			success: "#40a02b",
			warning: "#df8e1d",
		},
	},
	{
		id: "gruvbox-dark",
		name: "Gruvbox Dark",
		mode: "dark",
		colors: {
			background: "#282828",
			surface: "#32302f",
			border: "#504945",
			text: "#ebdbb2",
			textMuted: "#a89984",
			accent: "#fe8019",
			bold: "#83a598",
			italic: "#d3869b",
			code: "#8ec07c",
			error: "#fb4934",
			success: "#b8bb26",
			warning: "#fabd2f",
		},
	},
	{
		id: "pastel",
		name: "Pastel",
		mode: "light",
		colors: {
			background: "#f2f0e8",
			surface: "#e8e6dc",
			border: "#d6d3c6",
			text: "#4a4842",
			textMuted: "#8f8b80",
			accent: "#4f8a46",
			bold: "#4f8a46",
			italic: "#8a5cb5",
			code: "#b8623b",
			error: "#c0533f",
			success: "#4f8a46",
			warning: "#b8862c",
		},
	},
	{
		id: "catppuccin-frappe",
		name: "Catppuccin Frappé",
		mode: "dark",
		colors: {
			background: "#303446",
			surface: "#414559",
			border: "#51576d",
			text: "#c6d0f5",
			textMuted: "#a5adce",
			accent: "#ca9ee6",
			bold: "#eebebe",
			italic: "#f4b8e4",
			code: "#ef9f76",
			error: "#e78284",
			success: "#a6d189",
			warning: "#e5c890",
		},
	},	{
		id: "catppuccin-macchiato",
		name: "Catppuccin Macchiato",
		mode: "dark",
		colors: {
			background: "#24273a",
			surface: "#363a4f",
			border: "#494d64",
			text: "#cad3f5",
			textMuted: "#a5adcb",
			accent: "#c6a0f6",
			bold: "#b7bdf8",
			italic: "#f5bde6",
			code: "#f5a97f",
			error: "#ed8796",
			success: "#a6da95",
			warning: "#eed49f",
		},
	},
	{
		id: "catppuccin-mocha",
		name: "Catppuccin Mocha",
		mode: "dark",
		colors: {
			background: "#1e1e2e",
			surface: "#313244",
			border: "#45475a",
			text: "#cdd6f4",
			textMuted: "#a6adc8",
			accent: "#cba6f7",
			bold: "#b4befe",
			italic: "#f5c2e7",
			code: "#fab387",
			error: "#f38ba8",
			success: "#a6e3a1",
			warning: "#f9e2af",
		},
	},
	{
		id: "rose-pine",
		name: "Rosé Pine",
		mode: "dark",
		colors: {
			background: "#191724",
			surface: "#1f1d2e",
			border: "#403d52",
			text: "#e0def4",
			textMuted: "#908caa",
			accent: "#c4a7e7",
			bold: "#c4a7e7",
			italic: "#ebbcba",
			code: "#f6c177",
			error: "#eb6f92",
			success: "#9ccfd8",
			warning: "#f6c177",
		},
	},
	{
		id: "rose-pine-dawn",
		name: "Rosé Pine Dawn",
		mode: "light",
		colors: {
			background: "#faf4ed",
			surface: "#fffaf3",
			border: "#dfdad9",
			text: "#575279",
			textMuted: "#797593",
			accent: "#907aa9",
			bold: "#907aa9",
			italic: "#d7827e",
			code: "#ea9d34",
			error: "#b4637a",
			success: "#56949f",
			warning: "#ea9d34",
		},
	},
	{
		id: "ivory",
		name: "Ivory",
		mode: "light",
		colors: {
			background: "#faf9f5",
			surface: "#f0eee6",
			border: "#e0ddd2",
			text: "#3d3d3a",
			textMuted: "#83827d",
			accent: "#d97757",
			bold: "#3266c9",
			italic: "#3f8f6b",
			code: "#c4613f",
			error: "#c43d3d",
			success: "#3f8f6b",
			warning: "#b8822a",
		},
	},
	{
		id: "nvchad-onedark",
		name: "NvChad Onedark",
		mode: "dark",
		colors: {
			background: "#1e222a",
			surface: "#282c34",
			border: "#42464e",
			text: "#abb2bf",
			textMuted: "#565c64",
			accent: "#61afef",
			bold: "#c882e7",
			italic: "#a3b8ef",
			code: "#e7c787",
			error: "#e06c75",
			success: "#98c379",
			warning: "#e7c787",
		},
	},
];

function shiftHex(hex: string, add: number): string {
	const channels =
		hex.length === 4
			? hex
					.slice(1)
					.split("")
					.map((c) => parseInt(c + c, 16))
			: [
					parseInt(hex.slice(1, 3), 16),
					parseInt(hex.slice(3, 5), 16),
					parseInt(hex.slice(5, 7), 16),
				];
	return `#${channels
		.map((c) => Math.min(255, Math.max(0, c + add)).toString(16).padStart(2, "0"))
		.join("")}`;
}

const HOVER_STEP = 14;

/** Matches LearnHarness `themeVars(c, mode)`. */
export function themeVars(c: ThemeColors, mode: ThemeMode): Record<string, string> {
	return {
		"--background": c.background,
		"--foreground": c.text,
		"--card": c.surface,
		"--card-foreground": c.text,
		"--popover": c.surface,
		"--popover-foreground": c.text,
		"--primary": c.text,
		"--primary-foreground": c.background,
		"--secondary": c.surface,
		"--secondary-foreground": c.text,
		"--muted": c.surface,
		"--muted-foreground": c.textMuted,
		"--accent": shiftHex(c.surface, mode === "dark" ? HOVER_STEP : -HOVER_STEP),
		"--accent-foreground": c.text,
		"--destructive": c.error,
		"--border": c.border,
		"--input": c.border,
		"--ring": c.accent,
		"--lh-accent": c.accent,
		"--lh-line-strong": c.text,
		"--lh-ink-strong": c.bold,
		"--lh-ink-italic": c.italic,
		"--lh-ink-code": c.code,
		"--lh-error": c.error,
		"--lh-success": c.success,
		"--lh-warning": c.warning,
	};
}

export function applyTheme(theme: PreviewTheme): void {
	const root = document.documentElement;
	root.classList.toggle("light", theme.mode === "light");
	root.classList.toggle("dark", theme.mode === "dark");
	const vars = themeVars(theme.colors, theme.mode);
	for (const [k, v] of Object.entries(vars)) {
		root.style.setProperty(k, v);
	}
}
