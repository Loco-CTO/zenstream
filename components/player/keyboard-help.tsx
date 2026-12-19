"use client";
import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function isHelpKey(event: { key: string; shiftKey: boolean }) {
	return event.key === "?" || (event.key === "/" && event.shiftKey);
}
export function ownsRangeKey(target: Element | null, key: string) {
	return (
		Boolean(target?.closest('input[type="range"]')) &&
		[
			"ArrowLeft",
			"ArrowRight",
			"ArrowUp",
			"ArrowDown",
			"PageUp",
			"PageDown",
			"Home",
			"End",
		].includes(key)
	);
}
export function KeyboardHelp({
	closeKeyboardHelp,
	video,
	context,
}: {
	closeKeyboardHelp: () => void;
	context: "video" | "music" | "mini";
	video?: {
		pip: boolean;
		captions: boolean;
		audio: boolean;
		quality: boolean;
		overlay: boolean;
		intro: boolean;
		outro: boolean;
		next: boolean;
		speed: boolean;
	};
}) {
	const { t } = useI18n();
	const keyboardHelpCloseButtonRef = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const previous = document.activeElement;
		keyboardHelpCloseButtonRef.current?.focus();
		return () => {
			if (previous instanceof HTMLElement && previous.isConnected)
				previous.focus({ preventScroll: true });
		};
	}, []);
	const off = (available?: boolean) =>
		available === false ? t("shortcutUnavailable") : undefined;
	type Row = [string, string, string?];
	const play: Row = ["Space / K", t("keyboardShortcutPlayPause")];
	const seek: Row = ["← / →, J / L", t("keyboardShortcutSeek")];
	const volume: Row = ["↓ / ↑", t("keyboardShortcutVolume")];
	const mute: Row = ["M", t("keyboardShortcutMute")];
	const timer: Row = ["T", t("keyboardShortcutTimeDisplay")];
	const help: Row = ["Shift + / (?)", t("keyboardShortcutHelp")];
	const sections: { title: string; rows: Row[]; description?: string }[] = [
		{
			title: t("shortcutVideo"),
			rows: [
				play,
				seek,
				volume,
				mute,
				["F", t("keyboardShortcutFullscreen")],
				["P", t("keyboardShortcutPictureInPicture"), off(video?.pip)],
				["C", t("keyboardShortcutCaptions"), off(video?.captions)],
				["S", t("keyboardShortcutSubtitleTracks"), off(video?.captions)],
				["A", t("keyboardShortcutAudioTracks"), off(video?.audio)],
				["Q", t("keyboardShortcutQuality"), off(video?.quality)],
				["< / >", t("keyboardShortcutSpeed"), off(video?.speed)],
				[
					"[ / ]",
					t("keyboardShortcutSubtitleOffset"),
					video?.overlay ? off(video.captions) : t("shortcutOverlay"),
				],
				["0–9, Home / End", t("keyboardShortcutSeekPosition")],
				["I", t("skipIntro"), off(video?.intro) ?? t("shortcutMarkers")],
				["O", t("skipOutro"), off(video?.outro) ?? t("shortcutMarkers")],
				["Shift + N", t("keyboardShortcutNextEpisode"), off(video?.next)],
				timer,
				help,
				["Esc", t("keyboardShortcutClose")],
			],
		},
		{
			title: t("shortcutTimeline"),
			rows: [
				["← / →, ↓ / ↑", t("shortcutFine")],
				["Page Down / Page Up", t("shortcutPage")],
				["Home / End", t("shortcutBounds")],
			],
		},
		{
			title: t("shortcutAudio"),
			description: t("shortcutMusicFocus"),
			rows: [
				["Space", t("shortcutMusicPage")],
				["K", t("keyboardShortcutPlayPause")],
				seek,
				volume,
				mute,
				["Shift + P / Shift + N", t("shortcutTracks")],
				help,
			],
		},
		{
			title: t("shortcutMini"),
			rows: [play, ["F", t("expandPlayer")], timer, help],
		},
		{
			title: t("shortcutPip"),
			rows: [
				play,
				["← / →", t("keyboardShortcutSeek")],
				mute,
				["F", t("keyboardShortcutFullscreen")],
				["Esc", t("shortcutPanel")],
				["P / Esc", t("shortcutPipReturn")],
			],
		},
	];
	const currentTitle = t(
		context === "music"
			? "shortcutAudio"
			: context === "mini"
				? "shortcutMini"
				: "shortcutVideo",
	);
	const first = sections.findIndex((section) => section.title === currentTitle);
	if (first > 0) sections.unshift(...sections.splice(first, 1));
	const panel = (
		<div
			onClick={(event) => {
				if (event.target === event.currentTarget) closeKeyboardHelp();
			}}
			className="fixed inset-0 z-[500] flex items-center justify-center bg-black/75 p-4"
		>
			<section
				role="dialog"
				aria-modal="true"
				aria-labelledby="player-keyboard-shortcuts-title"
				onKeyDown={(event) => {
					event.stopPropagation();
					if (event.key === "Escape") {
						event.preventDefault();
						closeKeyboardHelp();
					} else if (event.key === "Tab") {
						event.preventDefault();
						keyboardHelpCloseButtonRef.current?.focus();
					}
				}}
				className="max-h-[calc(100dvh-2rem)] w-[min(36rem,100%)] overflow-y-auto rounded-2xl border border-white/20 bg-[#101114] p-4 shadow-2xl sm:p-6"
			>
				<div className="mb-4 flex items-start justify-between gap-4">
					<div>
						<h2
							id="player-keyboard-shortcuts-title"
							className="text-lg font-semibold"
						>
							{t("keyboardShortcuts")}
						</h2>
						<p className="mt-1 text-sm text-white/65">
							{t("keyboardShortcutsDescription")}
						</p>
					</div>
					<button
						ref={keyboardHelpCloseButtonRef}
						type="button"
						aria-label={t("close")}
						onClick={closeKeyboardHelp}
						className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
					>
						<X className="icon-muted group-hover:opacity-100 group-focus-visible:opacity-100" />
					</button>
				</div>
				{sections.map(({ title, rows, description }) => (
					<div key={title} className="mt-5 border-t border-white/10 pt-3">
						<h3 className="mb-2 text-sm font-semibold text-violet-200">{title}</h3>
						{description && (
							<p className="mb-2 text-sm text-white/70">{description}</p>
						)}
						<dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
							{rows.map(([keys, label, note]) => (
								<div className="contents" key={keys}>
									<dt>
										<kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">
											{keys}
										</kbd>
									</dt>
									<dd className="text-white/85">
										{label}
										{note && <span className="block text-xs text-white/65">{note}</span>}
									</dd>
								</div>
							))}
						</dl>
					</div>
				))}
			</section>
		</div>
	);
	return context === "mini" ? createPortal(panel, document.body) : panel;
}
