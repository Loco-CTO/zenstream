"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
	VideoPlayer,
	exitFullscreenSafely,
} from "@/components/player/video-player";
import {
	endPlaybackViewer,
	getPlaybackInfo,
	getPlaybackSource,
	playbackStreams,
	playbackUrl,
	savedPlaybackPositionSeconds,
	type DetailData,
} from "@/lib/media-api";
import {
	getPlaybackPreference,
	type PlaybackPreference,
} from "@/lib/preferences";
import {
	preferredSubtitleIndex,
	preferredTrackIndex,
} from "@/lib/playback-preferences";
import type { AuthSession } from "@/lib/session";
import { useSyncplay } from "@/lib/syncplay";
import { getLastNonPlayerPath } from "@/lib/player-navigation";
import {
	createVideoStartupDiagnostics,
	type VideoStartupAttempt,
} from "@/lib/initial-video-diagnostics";

type TrackChoice = { audio?: number; subtitle?: number | null };

type StartupTarget = {
	itemId: string;
	requested: TrackChoice;
	session: AuthSession;
	startPositionSeconds: number;
};
type StartupRetry = { target: StartupTarget; tracks?: TrackChoice };
type StartupRequest = { target: StartupTarget; retry?: StartupRetry };
type StartupOutcome =
	| { request: StartupRequest; status: "failed"; tracks?: TrackChoice }
	| {
			request: StartupRequest;
			status: "ready";
			streams: ReturnType<typeof playbackStreams>;
			tracks: TrackChoice;
			acceptViewer: () => void;
			startupAttempt?: VideoStartupAttempt;
	  };

const DEFAULT_PLAYBACK_PREFERENCE: PlaybackPreference = {
	audioLanguage: null,
	subtitleLanguage: null,
	audioLanguages: [],
	subtitleLanguages: [],
};

function logPlaybackPreferenceFallback(itemId: string, error: unknown) {
	if (typeof window === "undefined") return;
	console.warn("[Player] playback preference fallback", {
		itemId,
		reason:
			error instanceof Error ? `${error.name}: ${error.message}` : String(error),
		tracks: "default/first",
	});
}

export function playbackTrackChoices(
	search: Pick<URLSearchParams, "get">,
): TrackChoice {
	const trackId = (name: string) => {
		const value = search.get(name);
		if (value == null || value.trim() === "") return undefined;
		const parsed = Number(value);
		return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
	};
	const subtitle = search.get("subtitle");
	return {
		audio: trackId("audio"),
		subtitle: subtitle === "off" ? null : trackId("subtitle"),
	};
}

export function PlayerPage({
	initialData,
	initialSearch,
	minimized,
	onBack,
	onExpand,
	onDismiss,
	onNextItem,
	session,
	fullscreenHostRef: suppliedFullscreenHostRef,
	watchHistoryEnabled = true,
	watchHistoryLoaded = false,
}: {
	initialData: DetailData;
	initialSearch?: string;
	minimized?: boolean;
	onBack?: () => void;
	onExpand?: () => void;
	onDismiss?: () => void;
	onNextItem?: (itemId: string) => void;
	session: AuthSession;
	fullscreenHostRef?: { current: HTMLDivElement | null };
	watchHistoryEnabled?: boolean;
	watchHistoryLoaded?: boolean;
}) {
	const router = useRouter();
	const searchParams = useSearchParams();
	const localFullscreenHostRef = useRef<HTMLDivElement>(null);
	const fullscreenHostRef = suppliedFullscreenHostRef ?? localFullscreenHostRef;
	const { active, setWatchingTogether } = useSyncplay();
	const [item, setItem] = useState(initialData.item);
	const [outcome, setOutcome] = useState<StartupOutcome>();
	const [retry, setRetry] = useState<StartupRetry>();
	const [startupDiagnostics] = useState(createVideoStartupDiagnostics);
	const playerItem =
		item.Type === "Episode" &&
		!item.SeriesName &&
		initialData.backgroundItem?.Name
			? { ...item, SeriesName: initialData.backgroundItem.Name }
			: item;
	const startPositionSeconds = savedPlaybackPositionSeconds(item);
	const requestedTracks = useMemo(
		() =>
			playbackTrackChoices(
				initialSearch !== undefined
					? new URLSearchParams(initialSearch)
					: searchParams,
			),
		[initialSearch, searchParams],
	);
	const { audio, subtitle } = requestedTracks;
	const target = useMemo<StartupTarget>(
		() => ({
			itemId: item.Id,
			requested: { audio, subtitle },
			session,
			startPositionSeconds,
		}),
		[item.Id, audio, subtitle, session, startPositionSeconds],
	);
	const currentRetry = retry?.target === target ? retry : undefined;
	const request = useMemo<StartupRequest>(
		() => ({ target, retry: currentRetry }),
		[target, currentRetry],
	);
	const current = outcome?.request === request ? outcome : undefined;
	const ready = current?.status === "ready" ? current : undefined;
	const retryPlayback = useCallback(() => {
		if (current?.status === "failed")
			setRetry({ target, tracks: current.tracks });
	}, [current, target]);

	useEffect(() => {
		if (suppliedFullscreenHostRef) return;
		const fullscreenHost = localFullscreenHostRef.current;
		return () => {
			if (fullscreenHost && document.fullscreenElement === fullscreenHost)
				exitFullscreenSafely();
		};
	}, [suppliedFullscreenHostRef]);

	useEffect(() => {
		const { itemId, requested, session, startPositionSeconds } = request.target;
		const { tracks: retryTracks } = request.retry ?? {};
		const controller = new AbortController();
		const { signal } = controller;
		const attempt = startupDiagnostics.begin();
		let attemptedTracks: TrackChoice | undefined;
		let unclaimedViewer: string | undefined;
		const retireUnclaimedViewer = () => {
			const viewerId = unclaimedViewer;
			unclaimedViewer = undefined;
			if (viewerId)
				void endPlaybackViewer(session, viewerId).catch(() => undefined);
		};

		const preferenceRequest = getPlaybackPreference(session).catch((error) => {
			if (!signal.aborted) logPlaybackPreferenceFallback(itemId, error);
			return DEFAULT_PLAYBACK_PREFERENCE;
		});
		void Promise.all([
			getPlaybackSource(session, itemId, signal),
			preferenceRequest,
		])
			.then(async ([source, preference]) => {
				if (signal.aborted) return;
				const sourceStreams = playbackStreams({ source });
				attemptedTracks = retryTracks ?? {
					audio:
						requested.audio ??
						preferredTrackIndex(sourceStreams.audio, preference.audioLanguage),
					subtitle:
						requested.subtitle !== undefined
							? requested.subtitle
							: preferredSubtitleIndex(
									sourceStreams.subtitles,
									preference.subtitleLanguage,
								),
				};

				// A negotiation POST may already have allocated a viewer even if its
				// request becomes obsolete. Let the response identify what to retire.
				// A failed or ambiguous POST is replayed only by an explicit Retry.
				attempt?.negotiating();
				const playback = await getPlaybackInfo(session, itemId, {
					startPositionSeconds,
					audioStreamId: attemptedTracks.audio,
				});
				unclaimedViewer =
					playback.source?.viewerSessionId ?? playback.viewerSessionId;
				if (signal.aborted) {
					retireUnclaimedViewer();
					return;
				}
				attempt?.negotiated();
				playbackUrl(playback.source);
				const streams = playbackStreams(playback);
				setOutcome({
					request,
					status: "ready",
					streams,
					startupAttempt: attempt,
					tracks: retryTracks ?? {
						audio:
							requested.audio ??
							preferredTrackIndex(streams.audio, preference.audioLanguage),
						subtitle:
							requested.subtitle !== undefined
								? requested.subtitle
								: preferredSubtitleIndex(
										streams.subtitles,
										preference.subtitleLanguage,
									),
					},
					acceptViewer: () => {
						unclaimedViewer = undefined;
					},
				});
			})
			.catch(() => {
				retireUnclaimedViewer();
				if (!signal.aborted) {
					attempt?.finish(
						attemptedTracks ? "negotiation failed" : "source lookup failed",
					);
					setOutcome({ request, status: "failed", tracks: attemptedTracks });
				}
			});

		return () => {
			controller.abort();
			attempt?.finish("replaced");
			retireUnclaimedViewer();
		};
	}, [request, startupDiagnostics]);

	const player = (
		<VideoPlayer
			key={JSON.stringify([
				item.Id,
				audio,
				subtitle === null ? "off" : subtitle,
				startPositionSeconds,
			])}
			fullscreenHostRef={fullscreenHostRef}
			item={playerItem}
			session={session}
			watchHistoryEnabled={watchHistoryEnabled}
			watchHistoryLoaded={watchHistoryLoaded}
			// These are available as soon as the player mounts. Passing them here as
			// well as through the initial negotiation prevents the player's fallback
			// negotiation from briefly restoring the default tracks.
			initialAudioStreamId={requestedTracks.audio ?? ready?.tracks.audio}
			initialSubtitleStreamIndex={
				requestedTracks.subtitle !== undefined
					? requestedTracks.subtitle
					: ready?.tracks.subtitle
			}
			// PlayerPage owns the initial negotiation. Do not let VideoPlayer start
			// another request while the route-level streams are still arriving.
			deferPlaybackNegotiation
			initialStreams={ready?.streams}
			startupDiagnostics={startupDiagnostics}
			initialStartupAttempt={ready?.startupAttempt}
			onAcceptInitialViewer={ready?.acceptViewer}
			onRetryInitialPlayback={
				current?.status === "failed" ? retryPlayback : undefined
			}
			minimized={minimized}
			onExpand={onExpand}
			onBack={onBack}
			onClose={() => {
				if (active) void setWatchingTogether(false).catch(() => undefined);
				if (onDismiss) onDismiss();
				else router.replace(getLastNonPlayerPath());
			}}
			onNext={(next) => {
				if (active) return;
				if (onNextItem) {
					onNextItem(next.Id);
					return;
				}
				setItem(next);
				router.replace(`/play/${encodeURIComponent(next.Id)}`);
			}}
			onPlayedChange={() => undefined}
		/>
	);
	return suppliedFullscreenHostRef ? (
		player
	) : (
		<div
			ref={localFullscreenHostRef}
			data-testid="player-fullscreen-host"
			className="fixed inset-0 z-[200] h-[100dvh] overflow-hidden bg-black text-white"
		>
			{player}
		</div>
	);
}
