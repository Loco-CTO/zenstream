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
}: {
	playLabel: string;
	shuffleLabel: string;
	onPlay: () => void;
	onShuffle: () => void;
	disabled?: boolean;
	busy?: boolean;
}) {
	return (
		<div className="flex shrink-0 items-center gap-2">
			<PrimaryActionButton onClick={onPlay} disabled={disabled} aria-busy={busy}>
				{busy ? (
					<LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
				) : (
					<Play className="h-4 w-4 fill-current" aria-hidden="true" />
				)}
				{playLabel}
			</PrimaryActionButton>
			<button
				type="button"
				disabled={disabled}
				onClick={onShuffle}
				aria-label={shuffleLabel}
				title={shuffleLabel}
				className="group inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed disabled:opacity-40"
			>
				<Shuffle className="h-5 w-5 icon-muted transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
			</button>
		</div>
	);
}
