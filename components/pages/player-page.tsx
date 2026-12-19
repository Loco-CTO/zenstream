"use client";

import {
	useCallback,
	useEffect,
	useEffectEvent,
	useMemo,
	useRef,
	useState,
} from "react";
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
	waitForPlaybackReady,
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
import { usePlaybackBehaviorPreferences } from "@/components/playback-behavior-preferences-provider";
import {
	browserInitialVideoProfile,
	confirmsInitialVideoProfile,
	supportsInitialVideoProfile,
	type InitialVideoProfile,
} from "@/lib/initial-video-quality";

type TrackChoice = { audio?: number; subtitle?: number | null };

type StartupTarget = {
	itemId: string;
	requested: TrackChoice;
	session: AuthSession;
	startPositionSeconds: number;
};
type StartupRetry = {
	target: StartupTarget;
	tracks?: TrackChoice;
	sourceId?: string;
};
type StartupRequest = { target: StartupTarget; retry?: StartupRetry };
type StartupOutcome =
	| {
			request: StartupRequest;
			status: "failed";
			tracks?: TrackChoice;
			profileFailed: boolean;
			sourceId?: string;
	  }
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
	onDesktopPipChange,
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
	onDesktopPipChange?: (itemId: string, active: boolean) => void;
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
	const { initialVideoAutoQuality } = usePlaybackBehaviorPreferences();
	const startupVideoProfile = useEffectEvent(() =>
		initialVideoAutoQuality && !active ? browserInitialVideoProfile() : undefined,
	);
	const joinedSyncplay = useEffectEvent(() => Boolean(active));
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
			setRetry({ target, tracks: current.tracks, sourceId: current.sourceId });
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
		const { tracks: retryTracks, sourceId: retrySourceId } = request.retry ?? {};
		const controller = new AbortController();
		const { signal } = controller;
		const attempt = startupDiagnostics.begin();
		let attemptedTracks: TrackChoice | undefined;
		let attemptedProfile: InitialVideoProfile | undefined;
		let attemptedSourceId: string | undefined;
		let waitingForProfileReadiness = false;
		// Read connection hints at the start only. A later setting or network
		// change does not restart an active or in-flight negotiation.
		const suggestedProfile = request.retry ? undefined : startupVideoProfile();
		const profileRequest = suggestedProfile
			? supportsInitialVideoProfile(suggestedProfile, signal)
			: Promise.resolve(false);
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
		Promise.all([
			getPlaybackSource(session, itemId, signal),
			preferenceRequest,
			profileRequest,
		])
			.then(async ([source, preference, profileSupported]) => {
				if (signal.aborted) return;
				const sourceStreams = playbackStreams({ source });
				const selectedStreams = (
					tracks: ReturnType<typeof playbackStreams>,
				): TrackChoice => ({
					audio:
						requested.audio ??
						preferredTrackIndex(tracks.audio, preference.audioLanguage),
					subtitle:
						requested.subtitle !== undefined
							? requested.subtitle
							: preferredSubtitleIndex(tracks.subtitles, preference.subtitleLanguage),
				});
				attemptedTracks = retryTracks ?? selectedStreams(sourceStreams);

				const videoProfile =
					profileSupported && suggestedProfile && source.Id && !joinedSyncplay()
						? { id: suggestedProfile, sourceId: source.Id }
						: undefined;
				attemptedProfile = videoProfile?.id;
				attemptedSourceId = videoProfile?.sourceId ?? retrySourceId;

				// A negotiation POST may already have allocated a viewer even if its
				// request becomes obsolete. Let the response identify what to retire.
				// A failed or ambiguous POST is replayed only by an explicit Retry.
				attempt?.negotiating();
				const playback = await getPlaybackInfo(session, itemId, {
					viewerControl: "socket-v1",
					startPositionSeconds,
					audioStreamId: attemptedTracks.audio,
					...(attemptedSourceId ? { sourceId: attemptedSourceId } : {}),
					...(attemptedProfile ? { videoStreamingProfile: attemptedProfile } : {}),
				});
				unclaimedViewer =
					playback.source?.viewerSessionId ?? playback.viewerSessionId;
				if (signal.aborted) {
					retireUnclaimedViewer();
					return;
				}
				attempt?.negotiated();
				const playbackSourceUrl = playbackUrl(playback.source);
				if (
					videoProfile &&
					!confirmsInitialVideoProfile(
						playback,
						videoProfile.id,
						videoProfile.sourceId,
						attemptedTracks.audio,
						playbackSourceUrl,
					)
				) {
					throw new Error("The server did not confirm the suggested video quality.");
				}
				let streams = playbackStreams(playback);
				if (videoProfile && streams.source?.sessionState === "starting") {
					waitingForProfileReadiness = true;
					// Do not hand off the viewer until the profiled worker is usable.
					// The route can then offer the same explicit fallback on a worker
					// startup failure as on a rejected profile.
					if (!streams.source.sessionId)
						throw new Error(
							"The suggested video quality did not start a playback session.",
						);
					await waitForPlaybackReady(session, streams.source.sessionId, { signal });
					if (signal.aborted) return;
					attempt?.ready();
					streams = {
						...streams,
						source: { ...streams.source, sessionState: "ready" },
					};
				}
				setOutcome({
					request,
					status: "ready",
					streams,
					startupAttempt: attempt,
					tracks:
						retryTracks ??
						(videoProfile ? attemptedTracks : selectedStreams(streams)),
					acceptViewer: () => {
						unclaimedViewer = undefined;
					},
				});
			})
			.catch(() => {
				retireUnclaimedViewer();
				if (!signal.aborted) {
					attempt?.finish(
						waitingForProfileReadiness
							? "source readiness failed"
							: attemptedTracks
								? "negotiation failed"
								: "source lookup failed",
					);
					setOutcome({
						request,
						status: "failed",
						tracks: attemptedTracks,
						profileFailed: attemptedProfile !== undefined,
						sourceId: attemptedSourceId ?? retrySourceId,
					});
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
			initialVideoProfileFailed={
				current?.status === "failed" && current.profileFailed
			}
			onRetryInitialPlayback={
				current?.status === "failed" ? retryPlayback : undefined
			}
			minimized={minimized}
			onExpand={onExpand}
			onDesktopPipChange={onDesktopPipChange}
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
			className="zenstream-window-viewport fixed inset-0 z-[200] h-[100dvh] overflow-hidden bg-black text-white"
		>
			{player}
		</div>
	);
}
