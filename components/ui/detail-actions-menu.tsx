"use client";

import { Ellipsis } from "lucide-react";
import {
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
	useSyncExternalStore,
	type CSSProperties,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useFullscreenPortalTarget } from "@/components/ui/fullscreen-portal";
import { useI18n } from "@/lib/i18n";

export type DetailAction = {
	id: string;
	label: string;
	icon: ReactNode;
	onSelect: () => void;
	disabled?: boolean;
	divider?: boolean;
	narrowOnly?: boolean;
};

const narrowActionsQuery = "(width < 40rem)";

function subscribeToNarrowActions(onChange: () => void) {
	const query = window.matchMedia?.(narrowActionsQuery);
	query?.addEventListener("change", onChange);
	return () => query?.removeEventListener("change", onChange);
}

function hasNarrowActions() {
	return window.matchMedia?.(narrowActionsQuery)?.matches ?? false;
}

export function DetailActionsMenu({
	actions,
	label,
	compact = false,
	anchor,
}: {
	actions: (DetailAction | null)[];
	label?: string;
	compact?: boolean;
	anchor?: RefObject<HTMLButtonElement | null>;
}) {
	const { t } = useI18n();
	const portal = useFullscreenPortalTarget();
	const id = useId();
	const localAnchor = useRef<HTMLButtonElement>(null);
	const trigger = anchor ?? localAnchor;
	const panel = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	const [position, setPosition] = useState<CSSProperties>();
	const narrow = useSyncExternalStore(
		subscribeToNarrowActions,
		hasNarrowActions,
		() => false,
	);
	const activeActions = actions
		.filter((action) => action !== null)
		.filter((action) => !action.narrowOnly || narrow);
	const name = label ?? t("detailMoreActions");

	const close = useCallback(
		(restoreFocus = false) => {
			setOpen(false);
			setPosition(undefined);
			if (restoreFocus) trigger.current?.focus();
		},
		[trigger],
	);

	useEffect(() => {
		if (!open || !portal) return;
		const place = () => {
			const button = trigger.current?.getBoundingClientRect();
			const menu = panel.current;
			if (!button || !menu) return;
			const edge = 8;
			const gap = 6;
			const width = Math.min(menu.offsetWidth, innerWidth - edge * 2);
			const below = innerHeight - button.bottom - gap - edge;
			const above = button.top - gap - edge;
			const flip = menu.scrollHeight > below && above > below;
			setPosition({
				left: Math.max(
					edge,
					Math.min(button.right - width, innerWidth - width - edge),
				),
				top: flip ? undefined : button.bottom + gap,
				bottom: flip ? innerHeight - button.top + gap : undefined,
				maxHeight: Math.max(0, flip ? above : below),
			});
		};
		const outside = (event: PointerEvent) => {
			if (!(event.target instanceof Node)) return;
			if (
				!trigger.current?.contains(event.target) &&
				!panel.current?.contains(event.target)
			)
				close();
		};
		place();
		document.addEventListener("pointerdown", outside);
		window.addEventListener("scroll", place, true);
		window.addEventListener("resize", place);
		return () => {
			document.removeEventListener("pointerdown", outside);
			window.removeEventListener("scroll", place, true);
			window.removeEventListener("resize", place);
		};
	}, [close, narrow, open, portal, trigger]);

	const positioned = Boolean(position);
	useEffect(() => {
		if (open && positioned)
			panel.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
	}, [open, positioned, narrow]);

	function navigate(event: KeyboardEvent) {
		event.stopPropagation();
		if (event.key === "Escape" || event.key === "Tab") {
			if (event.key === "Escape") event.preventDefault();
			close(true);
			return;
		}
		if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
		event.preventDefault();
		const items = Array.from(
			panel.current?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? [],
		);
		if (items.length === 0) return;
		const current = items.findIndex((item) => item === document.activeElement);
		const next =
			event.key === "Home"
				? 0
				: event.key === "End"
					? items.length - 1
					: (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
						items.length;
		items[next].focus();
	}

	if (activeActions.length === 0) return null;
	return (
		<>
			<button
				ref={trigger}
				type="button"
				aria-label={name}
				title={name}
				aria-expanded={open}
				aria-haspopup="menu"
				aria-controls={open ? id : undefined}
				onClick={(event) => {
					event.stopPropagation();
					if (open) close();
					else setOpen(true);
				}}
				onKeyDown={(event) => {
					event.stopPropagation();
					if (event.key === "ArrowDown" || event.key === "ArrowUp") {
						event.preventDefault();
						setOpen(true);
					}
				}}
				className={`inline-flex shrink-0 items-center justify-center rounded-md text-white/65 transition hover:bg-white/8 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-300/60 aria-expanded:bg-white/10 aria-expanded:text-white ${compact ? "size-8" : "size-10"}`}
			>
				<Ellipsis className="size-4" aria-hidden="true" />
			</button>
			{open &&
				portal &&
				createPortal(
					<div
						id={id}
						ref={panel}
						role="menu"
						aria-label={name}
						onKeyDown={navigate}
						onClick={(event) => event.stopPropagation()}
						style={position ?? { visibility: "hidden" }}
						className="fixed z-[300] w-max min-w-44 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-lg border border-[var(--c-glass-border)] bg-[var(--c-glass-deep)] p-1.5 shadow-2xl shadow-black/50 backdrop-blur-xl"
					>
						{activeActions.map((action, index) => (
							<div key={action.id} role="none">
								<button
									type="button"
									role="menuitem"
									tabIndex={-1}
									disabled={action.disabled}
									onClick={() => {
										close(true);
										action.onSelect();
									}}
									className="flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs text-white/80 outline-none transition hover:bg-white/[.07] hover:text-white focus:bg-white/10 focus:text-white disabled:opacity-40 sm:min-h-8 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:opacity-75"
								>
									{action.icon}
									{action.label}
								</button>
								{action.divider && index < activeActions.length - 1 && (
									<hr role="separator" className="my-1 border-white/10" />
								)}
							</div>
						))}
					</div>,
					portal,
				)}
		</>
	);
}
