import { el, on } from "../dom.ts";

export interface SegmentedOption<T extends string> {
	value: T;
	label: string;
	title?: string;
}

export interface SegmentedProps<T extends string> {
	label: string;
	options: readonly SegmentedOption<T>[];
	value: T;
	onChange: (value: T) => void;
	className?: string;
}

/** The group element plus `set()`, which moves the selection without rebuilding (keeps focus). */
export interface SegmentedHandle<T extends string> {
	el: HTMLElement;
	set(value: T): void;
}

/**
 * Accessible radiogroup segmented control with arrow-key navigation.
 * Buttons are created once; `set()` only changes classes, aria-checked and tabIndex,
 * so a focused button survives a re-render (docs/development.md: UI rules).
 */
export function renderSegmented<T extends string>(
	props: SegmentedProps<T>,
	signal: AbortSignal,
): SegmentedHandle<T> {
	const group = el("div", {
		className: props.className ? `ut-seg ${props.className}` : "ut-seg",
		role: "radiogroup",
		attrs: { "aria-label": props.label },
	});

	let value = props.value;
	const buttons: HTMLButtonElement[] = [];

	const paint = (): void => {
		props.options.forEach((opt, i) => {
			const btn = buttons[i]!;
			const active = opt.value === value;
			btn.className = active ? "ut-seg-btn ut-seg-btn-active" : "ut-seg-btn";
			btn.tabIndex = active ? 0 : -1;
			btn.setAttribute("aria-checked", active ? "true" : "false");
		});
	};

	const choose = (next: T): void => {
		if (next === value) return;
		value = next;
		paint();
		props.onChange(next);
	};

	props.options.forEach((opt, i) => {
		const btn = el("button", {
			className: "ut-seg-btn",
			type: "button",
			role: "radio",
			text: opt.label,
			title: opt.title,
		});
		btn.dataset.focusKey = `seg:${props.label}:${opt.value}`;

		on(btn, "click", () => choose(opt.value), signal);

		on(
			btn,
			"keydown",
			(ev) => {
				const n = props.options.length;
				let nextIdx: number | null = null;
				if (ev.key === "ArrowRight" || ev.key === "ArrowDown") nextIdx = (i + 1) % n;
				else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") nextIdx = (i - 1 + n) % n;
				else if (ev.key === "Home") nextIdx = 0;
				else if (ev.key === "End") nextIdx = n - 1;
				if (nextIdx === null) return;
				ev.preventDefault();
				buttons[nextIdx]?.focus();
				choose(props.options[nextIdx]!.value);
			},
			signal,
		);

		buttons.push(btn);
		group.appendChild(btn);
	});
	paint();

	return {
		el: group,
		set(next: T) {
			if (next === value) return;
			value = next;
			paint();
		},
	};
}
