"use client";

import { LoaderCircle, Play, Shuffle } from "lucide-react";
import { PrimaryActionButton } from "@/components/ui/primary-action-button";

export function AudioDetailPlaybackActions({
	playLabel,
	shuffleLabel,
	onPlay,
	onShuffle,
	disabled = false,
	busy = false,
	labelled = false,
	collapseShuffle = false,
	className = "",
}: {
	playLabel: string;
	shuffleLabel: string;
	onPlay: () => void;
	onShuffle: () => void;
	disabled?: boolean;
	busy?: boolean;
	labelled?: boolean;
	collapseShuffle?: boolean;
	className?: string;
}) {
	const shuffle = (
		<button
			type="button"
			disabled={disabled}
			onClick={onShuffle}
			aria-label={shuffleLabel}
			title={shuffleLabel}
			className={`group h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed disabled:opacity-40 ${collapseShuffle ? "hidden sm:inline-flex" : "inline-flex"}`}
		>
			<Shuffle className="h-5 w-5 icon-muted transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
		</button>
	);
	const playIcon = busy ? (
		<LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
	) : (
		<Play className="h-4 w-4 fill-current" aria-hidden="true" />
	);

	return (
		<div
			data-start-audio=""
			className={`flex shrink-0 items-center gap-2 ${className}`}
		>
			{labelled ? (
				<>
					<PrimaryActionButton onClick={onPlay} disabled={disabled} aria-busy={busy}>
						{playIcon}
						{playLabel}
					</PrimaryActionButton>
					{shuffle}
				</>
			) : (
				<>
					{shuffle}
					<button
						type="button"
						disabled={disabled}
						onClick={onPlay}
						aria-label={playLabel}
						aria-busy={busy}
						title={playLabel}
						className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-black transition hover:bg-white/90 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-40"
					>
						{busy ? playIcon : <Play className="ml-0.5 h-5 w-5 fill-current" />}
					</button>
				</>
			)}
		</div>
	);
}
