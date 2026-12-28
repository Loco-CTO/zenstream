"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { useFullscreenPortalTarget } from "@/components/ui/fullscreen-portal";

export type DropdownOption = {
	value: string;
	label: string;
	disabled?: boolean;
	leadingIcon?: ReactNode;
};

const triggerClassName =
	"flex min-w-32 items-center justify-between gap-3 rounded-lg border border-[var(--c-glass-border)] bg-[var(--c-glass)] px-3 py-2 text-left text-xs text-white/75 shadow-lg shadow-black/20 outline-none backdrop-blur-xl transition hover:border-white/20 hover:bg-white/[.08] focus-visible:border-white/35 focus-visible:ring-2 focus-visible:ring-white/10";
const panelClassName =
	"fixed z-[300] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-lg border border-[var(--c-glass-border)] bg-black/25 p-1.5 shadow-2xl shadow-black/50 backdrop-blur-xl";

type DropdownProps = {
	"aria-label": string;
	value: string;
	options: DropdownOption[];
	onChange: (value: string) => void;
	className?: string;
	portalTarget?: HTMLElement;
	triggerContent?: ReactNode;
	disabled?: boolean;
};

export function Dropdown({
	value,
	options,
	onChange,
	className = "",
	portalTarget: customPortalTarget,
	triggerContent,
	disabled = false,
	...props
}: DropdownProps) {
	const fullscreenTarget = useFullscreenPortalTarget();
	const portalTarget = customPortalTarget ?? fullscreenTarget;
	const listboxId = useId();
	const triggerRef = useRef<HTMLButtonElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);
	const scrollActiveRef = useRef(false);
	const [open, setOpen] = useState(false);
	const [activeIndex, setActiveIndex] = useState(() =>
		selectedIndex(options, value),
	);
	const [menuStyle, setMenuStyle] = useState<React.CSSProperties>();
	const positioned = Boolean(menuStyle);
	const selected = options.find((option) => option.value === value);

	const closeMenu = useCallback(() => {
		setOpen(false);
		setMenuStyle(undefined);
	}, []);

	useEffect(() => {
		if (!open) return;
		const ownerDocument = triggerRef.current?.ownerDocument;
		const ownerWindow = ownerDocument?.defaultView;
		if (!ownerDocument || !ownerWindow) return;

		const positionMenu = () => {
			const rect = triggerRef.current?.getBoundingClientRect();
			const menu = menuRef.current;
			if (!rect || !menu) return;
			const edge = 12;
			const gap = 6;
			const viewportHeight = ownerWindow.innerHeight;
			const width = Math.min(
				Math.max(rect.width, 144),
				Math.max(0, ownerWindow.innerWidth - edge * 2),
			);
			const left = Math.min(
				Math.max(rect.left, edge),
				Math.max(edge, ownerWindow.innerWidth - width - edge),
			);
			const belowTop = Math.min(
				Math.max(rect.bottom + gap, edge),
				viewportHeight - edge,
			);
			const aboveBottom = Math.min(
				Math.max(rect.top - gap, edge),
				viewportHeight - edge,
			);
			const spaceBelow = Math.max(0, viewportHeight - edge - belowTop);
			const spaceAbove = Math.max(0, aboveBottom - edge);
			const desiredHeight = Math.min(menu.scrollHeight, viewportHeight * 0.7);
			const opensBelow = spaceBelow >= desiredHeight || spaceBelow >= spaceAbove;
			setMenuStyle({
				left,
				top: opensBelow ? belowTop : undefined,
				bottom: opensBelow ? undefined : viewportHeight - aboveBottom,
				width,
				maxHeight: Math.min(
					viewportHeight * 0.7,
					opensBelow ? spaceBelow : spaceAbove,
				),
			});
		};
		const closeOnOutsideClick = (event: PointerEvent) => {
			const target = event.target as Node;
			if (
				!triggerRef.current?.contains(target) &&
				!menuRef.current?.contains(target)
			) {
				closeMenu();
			}
		};

		positionMenu();
		const observer =
			typeof ResizeObserver === "undefined"
				? null
				: new ResizeObserver(positionMenu);
		if (triggerRef.current) observer?.observe(triggerRef.current);
		if (menuRef.current) observer?.observe(menuRef.current);
		ownerDocument.addEventListener("pointerdown", closeOnOutsideClick);
		ownerDocument.addEventListener("fullscreenchange", positionMenu);
		ownerWindow.addEventListener("resize", positionMenu);
		ownerWindow.addEventListener("scroll", positionMenu, true);
		return () => {
			observer?.disconnect();
			ownerDocument.removeEventListener("pointerdown", closeOnOutsideClick);
			ownerDocument.removeEventListener("fullscreenchange", positionMenu);
			ownerWindow.removeEventListener("resize", positionMenu);
			ownerWindow.removeEventListener("scroll", positionMenu, true);
		};
	}, [closeMenu, open, options.length, portalTarget]);

	useEffect(() => {
		if (!open || !positioned || !scrollActiveRef.current) return;
		const menu = menuRef.current;
		const option = menu?.children[activeIndex] as HTMLElement | undefined;
		if (!menu || !option) return;
		const menuBounds = menu.getBoundingClientRect();
		const optionBounds = option.getBoundingClientRect();
		if (optionBounds.top < menuBounds.top) {
			menu.scrollTop -= menuBounds.top - optionBounds.top;
		} else if (optionBounds.bottom > menuBounds.bottom) {
			menu.scrollTop += optionBounds.bottom - menuBounds.bottom;
		}
		scrollActiveRef.current = false;
	}, [activeIndex, open, positioned]);

	function moveActive(direction: 1 | -1) {
		if (!options.length) return;
		let next = activeIndex;
		do {
			next = (next + direction + options.length) % options.length;
		} while (options[next]?.disabled && next !== activeIndex);
		setActiveIndex(next);
	}

	function choose(option: DropdownOption) {
		if (disabled || option.disabled) return;
		onChange(option.value);
		closeMenu();
		triggerRef.current?.focus();
	}

	function toggleMenu() {
		if (open) {
			closeMenu();
		} else {
			// Some browsers do not focus buttons on pointer click.
			triggerRef.current?.focus({ preventScroll: true });
			scrollActiveRef.current = true;
			setActiveIndex(selectedIndex(options, value));
			setOpen(true);
		}
	}

	function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			scrollActiveRef.current = true;
			if (!open) {
				setActiveIndex(selectedIndex(options, value));
				setOpen(true);
			} else moveActive(event.key === "ArrowDown" ? 1 : -1);
		} else if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			if (open && options[activeIndex]) choose(options[activeIndex]);
			else {
				scrollActiveRef.current = true;
				setActiveIndex(selectedIndex(options, value));
				setOpen(true);
			}
		} else if (event.key === "Escape" && open) {
			event.preventDefault();
			closeMenu();
		}
	}

	function closeOnFocusLeave(event: React.FocusEvent<HTMLElement>) {
		const next = event.relatedTarget;
		if (
			open &&
			!triggerRef.current?.contains(next) &&
			!menuRef.current?.contains(next)
		) {
			closeMenu();
		}
	}

	return (
		<>
			<button
				ref={triggerRef}
				type="button"
				role="combobox"
				disabled={disabled}
				aria-label={props["aria-label"]}
				aria-expanded={open}
				aria-controls={listboxId}
				aria-haspopup="listbox"
				aria-activedescendant={open ? `${listboxId}-${activeIndex}` : undefined}
				onBlur={closeOnFocusLeave}
				onClick={toggleMenu}
				onKeyDown={handleKeyDown}
				className={`${triggerClassName} disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
			>
				{triggerContent ?? (
					<>
						<span className="truncate">{selected?.label ?? value}</span>
						<ChevronDown
							className={`h-3.5 w-3.5 shrink-0 icon-muted transition-transform ${open ? "rotate-180" : ""}`}
						/>
					</>
				)}
			</button>
			{open &&
				!disabled &&
				portalTarget &&
				createPortal(
					<div
						ref={menuRef}
						id={listboxId}
						role="listbox"
						tabIndex={-1}
						onBlur={closeOnFocusLeave}
						onKeyDown={(event) => {
							if (event.key !== "Escape") return;
							event.preventDefault();
							closeMenu();
							triggerRef.current?.focus();
						}}
						aria-label={props["aria-label"]}
						style={menuStyle ?? { visibility: "hidden" }}
						className={panelClassName}
					>
						{options.map((option, index) => (
							<button
								key={option.value}
								id={`${listboxId}-${index}`}
								type="button"
								role="option"
								tabIndex={-1}
								aria-selected={option.value === value}
								data-active={index === activeIndex || undefined}
								disabled={option.disabled}
								onPointerMove={() => {
									scrollActiveRef.current = false;
									if (!option.disabled) setActiveIndex(index);
								}}
								// Keep focus on the combobox while clicking an option.
								onMouseDown={(event) => event.preventDefault()}
								onClick={() => choose(option)}
								className={`flex w-full items-center justify-between gap-4 rounded-md px-3 py-2 text-left text-xs transition ${
									index === activeIndex
										? "bg-white/[.08] text-white"
										: "text-white/65 hover:bg-white/[.06] hover:text-white"
								} disabled:cursor-not-allowed disabled:opacity-35`}
							>
								<span className="flex min-w-0 items-center gap-2">
									{option.leadingIcon}
									<span className="truncate">{option.label}</span>
								</span>
								{option.value === value && <Check className="h-3.5 w-3.5 icon-muted" />}
							</button>
						))}
					</div>,
					portalTarget,
				)}
		</>
	);
}

function selectedIndex(options: DropdownOption[], value: string) {
	const index = options.findIndex(
		(option) => option.value === value && !option.disabled,
	);
	return index >= 0 ? index : options.findIndex((option) => !option.disabled);
}
