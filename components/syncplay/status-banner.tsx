"use client";

import { LoaderCircle, Pause, Play, Users, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { SyncplayGroup } from "@/lib/syncplay";

const SERVER_UNREACHABLE_DELAY_MS = 12_000;

export function SyncplayStatusBanner({
	room,
	interrupted,
	canControl,
	waitingForMembers,
	ended,
	onContinueSolo,
}: {
	room: SyncplayGroup | null;
	interrupted: boolean;
	canControl: boolean;
	waitingForMembers: boolean;
	ended: boolean;
	onContinueSolo: () => void;
}) {
	const { t } = useI18n();
	const [unreachable, setUnreachable] = useState(false);

	useEffect(() => {
		if (!interrupted) return;
		const timeout = window.setTimeout(
			() => setUnreachable(true),
			SERVER_UNREACHABLE_DELAY_MS,
		);
		return () => {
			window.clearTimeout(timeout);
			setUnreachable(false);
		};
	}, [interrupted]);

	let title: string;
	let detail: string | undefined;
	let Icon = Pause;

	if (ended) {
		title = t("syncplayStatusEnded");
		Icon = Users;
	} else if (!room) {
		return null;
	} else if (interrupted) {
		title = t(
			unreachable ? "syncplayStatusUnreachable" : "syncplayStatusReconnecting",
		);
		detail = t("syncplayStatusRetrying");
		Icon = unreachable ? WifiOff : LoaderCircle;
	} else if (room.hostDisconnectedAt != null) {
		title = t("syncplayStatusHostDisconnected");
		detail = t("syncplayStatusWaitingForHost");
		Icon = WifiOff;
	} else if (
		(room.playbackState ?? (room.playing ? "playing" : "paused")) === "playing"
	) {
		return null;
	} else {
		const watching = room.members.filter(
			(member) => member.watchingTogether !== false,
		);
		const disconnected = watching.filter((member) => member.disconnected);
		const steppedAway = watching.filter(
			(member) => !member.viewing && member.loading,
		);
		const readyToResume =
			room.pauseReason === "background" ||
			room.pauseReason === "host-disconnected";

		if (disconnected.length > 0) {
			title =
				disconnected.length === 1
					? t("syncplayStatusViewerDisconnected", {
							member: disconnected[0].username,
						})
					: t("syncplayStatusViewersDisconnected", { count: disconnected.length });
			detail = t("syncplayStatusWaitingForViewers");
			Icon = WifiOff;
		} else if (readyToResume && steppedAway.length > 0) {
			title =
				steppedAway.length === 1 && steppedAway[0].disconnected === false
					? t("syncplayStatusViewerAway", { member: steppedAway[0].username })
					: t("syncplayStatusWaitingForViewers");
			Icon = Users;
		} else if (
			waitingForMembers ||
			room.resumeWhenReady ||
			(room.pauseReason === "seek" && watching.some((member) => member.loading))
		) {
			const waiting = watching.filter(
				(member) =>
					member.loading ||
					(member.viewing &&
						(member.readyGeneration ?? -1) !== (room.mediaGeneration ?? -1)),
			);
			title =
				room.pauseReason === "buffering" && waiting.length === 1
					? t("syncplayStatusBuffering", { member: waiting[0].username })
					: waiting.length > 1
						? t("syncplayStatusWaitingCount", { count: waiting.length })
						: t("syncplayStatusSyncing");
			Icon = LoaderCircle;
		} else {
			title = t(readyToResume ? "syncplayStatusReady" : "syncplayStatusPaused");
			if (!canControl) detail = t("syncplayStatusHostResumes");
			if (readyToResume) Icon = Play;
		}
	}

	return (
		<div className="pointer-events-none absolute inset-x-3 top-[calc(4.5rem+env(safe-area-inset-top))] z-30 flex justify-center sm:top-24 md:top-28">
			<div
				data-testid="syncplay-status-banner"
				className="flex w-fit max-w-sm items-center gap-3 rounded-xl border border-white/15 bg-zinc-950/90 px-3.5 py-2.5 text-white shadow-lg backdrop-blur-md"
			>
				<div className="grid size-8 shrink-0 place-items-center rounded-lg bg-violet-400/15 text-violet-200">
					<Icon
						aria-hidden="true"
						className={
							Icon === LoaderCircle ? "size-4 motion-safe:animate-spin" : "size-4"
						}
					/>
				</div>
				<div
					role="status"
					aria-live="polite"
					aria-atomic="true"
					className="min-w-0 [overflow-wrap:anywhere]"
				>
					<p className="text-sm leading-tight font-semibold">{title}</p>
					{detail && (
						<p className="mt-0.5 text-xs leading-snug text-white/70">{detail}</p>
					)}
				</div>
				{ended && (
					<button
						type="button"
						className="pointer-events-auto shrink-0 rounded-lg bg-white/10 px-2.5 py-2 text-xs font-medium hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-violet-200"
						onClick={onContinueSolo}
					>
						{t("syncplayStatusContinueSolo")}
					</button>
				)}
			</div>
		</div>
	);
}
