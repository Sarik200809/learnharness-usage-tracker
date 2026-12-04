const SVG_NS = "http://www.w3.org/2000/svg";

export type Child = Node | string | number | null | undefined | false;

export interface Attrs {
	className?: string;
	id?: string;
	text?: string;
	title?: string;
	role?: string;
	tabIndex?: number;
	type?: string;
	value?: string;
	placeholder?: string;
	disabled?: boolean;
	min?: string;
	step?: string;
	style?: string;
	attrs?: Record<string, string | number | boolean | undefined>;
}

/**
 * Create an HTML element safely without innerHTML.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	opts?: Attrs | null,
	...children: Child[]
): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (opts) {
		if (opts.className !== undefined) node.className = opts.className;
		if (opts.id !== undefined) node.id = opts.id;
		if (opts.text !== undefined) node.textContent = opts.text;
		if (opts.title !== undefined) node.title = opts.title;
		if (opts.role !== undefined) node.setAttribute("role", opts.role);
		if (opts.tabIndex !== undefined) node.tabIndex = opts.tabIndex;
		if (opts.style !== undefined) node.setAttribute("style", opts.style);
		if (opts.type !== undefined) node.setAttribute("type", opts.type);
		if (opts.placeholder !== undefined) node.setAttribute("placeholder", opts.placeholder);
		if (opts.min !== undefined) node.setAttribute("min", opts.min);
		if (opts.step !== undefined) node.setAttribute("step", opts.step);
		if (opts.value !== undefined && "value" in node) {
			(node as HTMLInputElement).value = opts.value;
		}
		if (opts.disabled !== undefined && "disabled" in node) {
			(node as HTMLButtonElement).disabled = opts.disabled;
		}
		if (opts.attrs) {
			for (const [k, v] of Object.entries(opts.attrs)) {
				if (v === undefined || v === false) continue;
				node.setAttribute(k, v === true ? "" : String(v));
			}
		}
	}
	appendChildren(node, children);
	return node;
}

/**
 * Create an SVG element via createElementNS.
 */
export function svgEl<K extends keyof SVGElementTagNameMap>(
	tag: K,
	attrs?: Record<string, string | number | undefined> | null,
	...children: Child[]
): SVGElementTagNameMap[K] {
	const node = document.createElementNS(SVG_NS, tag);
	if (attrs) {
		for (const [k, v] of Object.entries(attrs)) {
			if (v !== undefined) node.setAttribute(k, String(v));
		}
	}
	appendChildren(node, children);
	return node;
}

export function appendChildren(parent: Element, children: readonly Child[]): void {
	for (const child of children) {
		if (child === null || child === undefined || child === false) continue;
		if (typeof child === "string" || typeof child === "number") {
			parent.appendChild(document.createTextNode(String(child)));
		} else {
			parent.appendChild(child);
		}
	}
}

export function clear(node: Element): void {
	node.replaceChildren();
}

export function on<K extends keyof HTMLElementEventMap>(
	target: HTMLElement,
	type: K,
	listener: (ev: HTMLElementEventMap[K]) => void,
	signal: AbortSignal,
): void {
	target.addEventListener(type, listener, { signal });
}

/** Trusted static SVG icons (zero interpolated data). */
export const USAGE_ICON =
	'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13.5h11"/><path d="M4.5 11V7.5"/><path d="M8 11V4"/><path d="M11.5 11V6"/></svg>';

export const REFRESH_ICON =
	'<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.73"/><path d="M13.5 2.75v2.75h-2.75"/></svg>';
