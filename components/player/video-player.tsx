"use client";
import {
	KeyboardHelp,
	isHelpKey,
	ownsRangeKey,
} from "@/components/player/keyboard-help";

import { StatusIllustration } from "@/components/status/status-illustration";
import { PrimaryActionButton } from "@/components/ui/primary-action-button";
import { ErrorContent } from "@/components/status/error-content";
import { startHlsViewerControl } from "@/lib/hls-viewer-control";
import {
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
	type RefObject,
} from "react";
import Hls from "hls.js";
import { useDesktopPlayback } from "@/lib/desktop-playback";
import {
	DesktopPictureInPicture,
	useDesktopPictureInPicture,
	type CapturableVideo,
} from "@/components/player/desktop-picture-in-picture";
import Image from "next/image";
import {
	ArrowLeft,
	AudioLines,
	Captions,
	Check,
	ChevronLeft,
	FastForward,
	LoaderCircle,
	Maximize,
	Minimize,
	Pause,
	PictureInPicture,
	Play,
	Settings,
	Volume2,
	VolumeX,
	X,
} from "lucide-react";
import {
	getPlaybackInfo,
	refreshPlaybackAccess,
	heartbeatPlaybackViewer,
	isPlaybackViewerTerminalError,
	endPlaybackViewer,
	waitForPlaybackReady,
	cancelPlaybackSession,
	getPlaybackSessionStatus,
	getPlaybackMarkers,
	getEpisodes,
	getSeasons,
	landscapeImage,
	getTrickplayInfo,
	playbackStreams,
	playbackUrl,
	playbackUrlWithAccess,
	preserveTrickplay,
	reportPlayback,
	savedPlaybackPositionSeconds,
	setPlayed,
	subtitleUrl,
	trickplayPreview,
	type MediaItem,
	type MediaSource,
	type PlaybackInfo,
	type PlaybackMarker,
	type TrickplayInfo,
	type ViewerCommandAck,
} from "@/lib/media-api";
import { shouldUseHlsJs } from "@/lib/browser-device-profile";
import { notifyVideoPlaybackStarted } from "@/lib/video-playback-events";
import type { AuthSession } from "@/lib/session";
import { useI18n } from "@/lib/i18n";
import { useSubtitlePreferences } from "@/components/subtitle-preferences-provider";
import { usePlaybackBehaviorPreferences } from "@/components/playback-behavior-preferences-provider";
import { SyncplayGroupMenu } from "@/components/syncplay/group-menu";
import { SyncplayStatusBanner } from "@/components/syncplay/status-banner";
import {
	parseWebVttCues,
	SUBTITLE_FONT_STACKS,
	subtitleOuterShadow,
	type SubtitleCue,
	type SubtitleStyle,
} from "@/lib/subtitle-preferences";
import { useSyncplay, type SyncplayGroup } from "@/lib/syncplay";
import { BlurHashImage } from "@/components/ui/blurhash-image";
import {
	readStoredVideoPlayerPreferences,
	writeStoredVideoPlayerPreferences,
	type VideoPlayerPreferences,
} from "@/lib/player-preferences";

import {
	readVideoDiagnosticsEnabled,
	subscribeVideoDiagnosticsEnabled,
	writeVideoDiagnosticsEnabled,
	type VideoStartupAttempt,
	type VideoStartupDiagnostics,
} from "@/lib/initial-video-diagnostics";
import { VideoStartupDiagnosticsPanel } from "@/components/player/video-startup-diagnostics";

const videoDiagnosticsServerSnapshot = () => false;
const subscribeToDesktopBridge = () => () => undefined;
const desktopBridgeSnapshot = () => Boolean(window.zenstreamDesktop);
const desktopBridgeServerSnapshot = () => false;

type LocalVideoPlayback = {
	url: string;
	subtitleUrls: string[];
	checkpoint: (position: number, duration: number, complete: boolean) => void;
};

type Props = {
	localPlayback?: LocalVideoPlayback;
	item: MediaItem;
	session: AuthSession;
	fullscreenHostRef?: { current: HTMLDivElement | null };
	initialAudioStreamId?: number;
	initialSubtitleStreamIndex?: number | null;
	initialStreams?: ReturnType<typeof playbackStreams>;
	startupDiagnostics?: VideoStartupDiagnostics;
	initialStartupAttempt?: VideoStartupAttempt;
	/**
	 * The route-level player owns the initial negotiation. Waiting for those
	 * streams avoids a second request that can race the parent's result and
	 * replace a source while it is becoming playable.
	 */
	deferPlaybackNegotiation?: boolean;
	onAcceptInitialViewer?: () => void;
	onRetryInitialPlayback?: () => void;
	initialVideoProfileFailed?: boolean;
	watchHistoryEnabled?: boolean;
	watchHistoryLoaded?: boolean;
	onClose: () => void;
	onBack?: () => void;
	minimized?: boolean;
	onExpand?: () => void;
	onDesktopPipChange?: (itemId: string, active: boolean) => void;
	onNext?: (item: MediaItem) => void;
	onPlayedChange?: (played: boolean) => void;
};

type VideoPreferencesUpdate =
	| Partial<VideoPlayerPreferences>
	| ((current: VideoPlayerPreferences) => Partial<VideoPlayerPreferences>);
const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
type TimeDisplayMode = "elapsed" | "remaining";
const NEXT_UP_WINDOW_SECONDS = 10;

const PLAYER_TIME_DISPLAY_STORAGE_KEY = "zenstream:player:time-display";

function NextUpProgress({
	videoRef,
	duration,
	playing,
}: {
	videoRef: { current: HTMLVideoElement | null };
	duration: number;
	playing: boolean;
}) {
	const fillRef = useRef<HTMLDivElement>(null);

	useLayoutEffect(() => {
		const video = videoRef.current;
		const fill = fillRef.current;
		if (!video || !fill) return;

		const update = () => {
			const remaining = duration - video.currentTime;
			const fraction = Math.max(
				0,
				Math.min(1, remaining / NEXT_UP_WINDOW_SECONDS),
			);
			fill.style.transform = `scaleX(${fraction})`;
		};
		update();

		if (!playing) {
			video.addEventListener("timeupdate", update);
			return () => video.removeEventListener("timeupdate", update);
		}

		let frame = window.requestAnimationFrame(draw);
		function draw() {
			update();
			frame = window.requestAnimationFrame(draw);
		}
		return () => window.cancelAnimationFrame(frame);
	}, [videoRef, duration, playing]);

	return (
		<div aria-hidden="true" className="h-0.5 bg-white/10">
			<div
				ref={fillRef}
				data-testid="next-up-progress"
				className="h-full origin-left bg-violet-300"
			/>
		</div>
	);
}

function isTimeDisplayMode(value: string | null): value is TimeDisplayMode {
	return value === "elapsed" || value === "remaining";
}

const timeDisplayListeners = new Set<() => void>();
let fallbackTimeDisplayMode: TimeDisplayMode = "remaining";

function readTimeDisplayMode(): TimeDisplayMode {
	if (typeof window === "undefined") return fallbackTimeDisplayMode;
	try {
		const stored = window.localStorage.getItem(PLAYER_TIME_DISPLAY_STORAGE_KEY);
		if (isTimeDisplayMode(stored)) return stored;
		return "remaining";
	} catch {
		// Storage may be disabled; the in-memory default remains usable.
		return fallbackTimeDisplayMode;
	}
}

function subscribeToTimeDisplay(listener: () => void) {
	timeDisplayListeners.add(listener);
	const handleStorage = (event: StorageEvent) => {
		if (event.key === PLAYER_TIME_DISPLAY_STORAGE_KEY) listener();
	};
	window.addEventListener("storage", handleStorage);
	return () => {
		timeDisplayListeners.delete(listener);
		window.removeEventListener("storage", handleStorage);
	};
}

function getServerTimeDisplayMode(): TimeDisplayMode {
	return "remaining";
}

function storeTimeDisplayMode(next: TimeDisplayMode) {
	fallbackTimeDisplayMode = next;
	try {
		window.localStorage.setItem(PLAYER_TIME_DISPLAY_STORAGE_KEY, next);
	} catch {
		// Storage may be disabled; keep the selection for this player session.
	}
	for (const listener of timeDisplayListeners) listener();
}

type ItemPlaybackInfo = ReturnType<typeof playbackStreams> & { itemId: string };
type SourceMetadata = {
	session: AuthSession;
	itemId: string;
	sourceId: string;
	markers?: Awaited<ReturnType<typeof getPlaybackMarkers>>;
	trickplay?: TrickplayInfo;
};

export const HLS_TEXT_TRACK_CONFIG = {
	enableWebVTT: false,
	enableCEA708Captions: false,
	renderTextTracksNatively: false,
	subtitleDisplay: false,
	// hls.js defaults to roughly 30 seconds of forward media. That is a poor
	// fit for this player's long-form streams: a short network hiccup can reach
	// the playhead before the browser has a useful safety margin. Keep the
	// browser's normal memory guard, but allow a materially larger forward and
	// back buffer for the web client. Native direct playback remains governed by
	// the browser's own buffering policy.
	maxBufferLength: 120,
	maxMaxBufferLength: 300,
	maxBufferSize: 128 * 1024 * 1024,
	backBufferLength: 60,
	// Media requests are authenticated by the same-site browser session. Keep
	// the initial resource ticket in the URL as a fallback for older servers,
	// but do not rely on it for requests made after the ticket expires.
	xhrSetup: (xhr: XMLHttpRequest) => {
		xhr.withCredentials = true;
	},
	fetchSetup: (context: { url: string }, init: RequestInit) =>
		new Request(context.url, { ...init, credentials: "include" }),
};

type HlsErrorData = {
	type?: string;
	details?: string;
	fatal?: boolean;
	response?: { code?: number };
	url?: string;
};

const playerDebug = (event: string, details?: unknown) => {
	if (typeof window === "undefined") return;
	const rendered =
		typeof details === "string" ? details : JSON.stringify(details ?? "");
	const safe = rendered.replace(/access=[^&\s"']+/gi, "access=<redacted>");
	const method = /error|failed|fatal|timeout|fallback/i.test(event)
		? "warn"
		: "info";
	console[method](`[Player] ${event}`, safe);
};

function safePlayerUrl(value?: string) {
	if (!value) return "-";
	try {
		const parsed = new URL(value, window.location.origin);
		return `${parsed.pathname}${parsed.searchParams.has("access") ? "?access=<redacted>" : parsed.search}`;
	} catch {
		return value.replace(/access=[^&\s"']+/gi, "access=<redacted>");
	}
}

export function clearMediaSession(video: HTMLVideoElement, hls?: Hls | null) {
	hls?.stopLoad();
	hls?.detachMedia();
	hls?.destroy();
	video.pause();
	video.removeAttribute("src");
	for (const child of Array.from(video.children)) {
		if (child.tagName !== "TRACK") child.remove();
	}
	video.load();
}

export type BufferedTimeRange = [number, number];

export function normalizeBufferedRanges(
	ranges: Array<readonly [number, number]>,
	mergeGapSeconds = 0.05,
	durationSeconds = Number.POSITIVE_INFINITY,
): BufferedTimeRange[] {
	const duration =
		Number.isFinite(durationSeconds) && durationSeconds >= 0
			? durationSeconds
			: Number.POSITIVE_INFINITY;
	const normalized = ranges
		.filter(
			([start, end]) =>
				Number.isFinite(start) && Number.isFinite(end) && end > start,
		)
		.map(
			([start, end]) =>
				[
					Math.min(duration, Math.max(0, start)),
					Math.min(duration, Math.max(0, end)),
				] as BufferedTimeRange,
		)
		.filter(([start, end]) => end > start)
		.sort(([left], [right]) => left - right);
	const merged: BufferedTimeRange[] = [];
	for (const [start, end] of normalized) {
		const previous = merged[merged.length - 1];
		if (previous && start <= previous[1] + mergeGapSeconds) {
			previous[1] = Math.max(previous[1], end);
		} else {
			merged.push([start, end]);
		}
	}
	return merged;
}

export function bufferedRangeForPosition(
	ranges: Array<readonly [number, number]>,
	position: number,
	toleranceSeconds = 0.25,
): BufferedTimeRange | null {
	if (!Number.isFinite(position)) return null;
	const tolerance = Math.max(0, toleranceSeconds);
	const match = ranges.find(
		([start, end]) =>
			Number.isFinite(start) &&
			Number.isFinite(end) &&
			end > start &&
			position >= start - tolerance &&
			position <= end + tolerance,
	);
	return match ? [match[0], match[1]] : null;
}

export function bufferedSecondsAhead(
	ranges: Array<readonly [number, number]>,
	position: number,
) {
	if (!Number.isFinite(position)) return 0;
	return ranges.reduce((maximum, [start, end]) => {
		if (position < start || position > end) return maximum;
		return Math.max(maximum, end - position);
	}, 0);
}

function videoBufferedSecondsAhead(video: HTMLVideoElement | null) {
	if (!video) return 0;
	const ranges: BufferedTimeRange[] = [];
	for (let index = 0; index < video.buffered.length; index += 1) {
		try {
			ranges.push([video.buffered.start(index), video.buffered.end(index)]);
		} catch {
			// A range can disappear between length/start reads while the source is
			// being replaced. The remaining ranges are still useful diagnostics.
		}
	}
	return bufferedSecondsAhead(
		normalizeBufferedRanges(ranges, 0.05, video.duration),
		video.currentTime,
	);
}

export function syncplayWaitingForMembers(
	state: SyncplayGroup | null,
	itemId: string,
) {
	if (!state || state.itemId !== itemId) return false;
	// An intentional pause is not a readiness barrier. A member can still have
	// a stale loading flag from the last playback transition, but that should
	// not obscure a paused player's controls with the loading indicator.
	const playbackState =
		state.playbackState ?? (state.playing ? "playing" : "paused");
	if (!state.resumeWhenReady && playbackState === "paused") return false;
	return (
		state.resumeWhenReady &&
		state.members.some(
			(member) =>
				member.watchingTogether !== false &&
				(member.loading ||
					(member.viewing &&
						(member.readyGeneration ?? -1) !== (state.mediaGeneration ?? -1))),
		)
	);
}

export function advanceToNextEpisode(
	nextItem: MediaItem | null,
	onNext: Props["onNext"],
	onClose: Props["onClose"],
) {
	if (nextItem && onNext) {
		onNext(nextItem);
		return;
	}
	onClose();
}

export function nextEpisodeSyncplayCommand(item: MediaItem) {
	return {
		action: "media" as const,
		itemId: item.Id,
		position: 0,
		playing: true,
	};
}

export function advanceToNextEpisodeWithSyncplay(
	nextItem: MediaItem,
	command: (
		value: ReturnType<typeof nextEpisodeSyncplayCommand>,
	) => Promise<unknown>,
	onNext: Props["onNext"],
	onClose: Props["onClose"],
) {
	void command(nextEpisodeSyncplayCommand(nextItem))
		.then(() => advanceToNextEpisode(nextItem, onNext, onClose))
		.catch(() => undefined);
}

export function syncplayTimelineTarget(state: SyncplayGroup, now: number) {
	const playbackState =
		state.playbackState ?? (state.playing ? "playing" : "paused");
	const startsAt = state.effectiveAt ?? state.updatedAt;
	const anchorAt = state.anchorServerTime ?? state.updatedAt;
	const shouldPlay = playbackState === "playing" && now >= startsAt;
	return {
		position:
			(state.anchorPosition ?? state.position) +
			(shouldPlay ? Math.max(0, now - anchorAt) * (state.playbackRate ?? 1) : 0),
		shouldPlay,
		startsAt,
	};
}

export function syncplayStateWantsPlaying(
	state: SyncplayGroup | null,
	itemId: string,
) {
	return Boolean(
		state &&
		state.itemId === itemId &&
		(state.playing || state.playbackState === "playing"),
	);
}

export function syncplayMediaIsReady(
	video: Pick<HTMLMediaElement, "readyState">,
) {
	return video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
}

export function syncplayWaitingEventIsBuffering(
	video: Pick<HTMLMediaElement, "readyState">,
) {
	return !syncplayMediaIsReady(video);
}

export function syncplayWaitingIsSeekTransition(
	seekSettlingUntil: number,
	now: number,
) {
	return seekSettlingUntil > now;
}

export type SyncplayBufferingReport = {
	groupId: string;
	itemId: string;
	mediaGeneration: number;
	timelineRevision: number;
	epoch: number;
};

export function syncplayBufferingReportIsCurrent(
	report: SyncplayBufferingReport,
	current: SyncplayGroup | null,
	currentEpoch: number,
) {
	return Boolean(
		current &&
		report.epoch === currentEpoch &&
		report.groupId === current.id &&
		report.itemId === current.itemId &&
		report.mediaGeneration === (current.mediaGeneration ?? 0) &&
		report.timelineRevision === (current.timelineRevision ?? current.revision),
	);
}

export function syncplayInitialLoading(
	video: Pick<HTMLMediaElement, "readyState"> | null,
) {
	return !video || !syncplayMediaIsReady(video);
}

export function syncplayItemIsLoading(
	readyItemId: string | null,
	itemId: string,
	video: Pick<HTMLMediaElement, "readyState"> | null,
) {
	return readyItemId !== itemId || syncplayInitialLoading(video);
}

export function syncplayMediaLoadIsReady(
	readyItemId: string | null,
	readyLoadId: number | null,
	itemId: string,
	loadId: number,
	video: Pick<HTMLMediaElement, "readyState"> | null,
) {
	return (
		readyItemId === itemId &&
		readyLoadId === loadId &&
		!syncplayInitialLoading(video)
	);
}

export function optimisticSeekTimelineTarget(
	position: number,
	playing: boolean,
	startedAt: number,
	now: number,
) {
	return {
		position: position + (playing ? Math.max(0, now - startedAt) : 0),
		shouldPlay: playing,
		startsAt: startedAt,
	};
}

export async function startSyncedMedia(
	video: Pick<HTMLMediaElement, "muted" | "play">,
	onMutedFallback: () => void,
	onBlocked: () => void,
) {
	playerDebug("play requested", { muted: video.muted });
	try {
		await video.play();
		playerDebug("play started", { muted: video.muted });
		return true;
	} catch (error) {
		playerDebug("play rejected", { muted: video.muted, error });
		if (!video.muted) {
			video.muted = true;
			onMutedFallback();
			try {
				await video.play();
				playerDebug("muted fallback play started");
				return true;
			} catch {
				// The stream is still not playable; use the readiness barrier below.
			}
		}
		onBlocked();
		playerDebug("play blocked; reporting buffering");
		return false;
	}
}

const SKIP_MARKER_SHORTCUTS = { intro: "I", outro: "O" };

function activeSkipMarker(
	marker: PlaybackMarker | undefined,
	currentTime: number,
) {
	return marker && currentTime >= marker.start && currentTime < marker.end
		? marker
		: undefined;
}

export function SkipMarkerActions({
	markers,
	currentTime,
	labelIntro,
	labelOutro,
	onSkip,
	disabled = false,
}: {
	markers: { intro?: PlaybackMarker; outro?: PlaybackMarker } | null;
	currentTime: number;
	labelIntro: string;
	labelOutro: string;
	onSkip: (marker: PlaybackMarker) => void;
	disabled?: boolean;
}) {
	const intro = activeSkipMarker(markers?.intro, currentTime);
	const outro = activeSkipMarker(markers?.outro, currentTime);
	return (
		<div className="zenstream-player-skip-actions pointer-events-none absolute bottom-24 left-5 right-5 z-20 flex flex-wrap justify-end gap-2 md:bottom-28 md:left-10 md:right-10">
			{intro && (
				<button
					type="button"
					aria-label={labelIntro}
					aria-keyshortcuts={disabled ? undefined : SKIP_MARKER_SHORTCUTS.intro}
					data-tooltip={labelIntro}
					disabled={disabled}
					className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-white/25 bg-black/60 px-3 py-2 text-sm font-medium text-white/90 shadow-xl shadow-black/20 backdrop-blur-xl transition hover:border-white/40 hover:bg-black/75 disabled:cursor-not-allowed disabled:opacity-45 sm:px-6 sm:py-3 sm:text-base"
					onClick={() => onSkip(intro)}
				>
					<FastForward className="h-5 w-5 icon-muted" />
					{labelIntro}
				</button>
			)}
			{outro && (
				<button
					type="button"
					aria-label={labelOutro}
					aria-keyshortcuts={disabled ? undefined : SKIP_MARKER_SHORTCUTS.outro}
					data-tooltip={labelOutro}
					disabled={disabled}
					className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-white/25 bg-black/60 px-3 py-2 text-sm font-medium text-white/90 shadow-xl shadow-black/20 backdrop-blur-xl transition hover:border-white/40 hover:bg-black/75 disabled:cursor-not-allowed disabled:opacity-45 sm:px-6 sm:py-3 sm:text-base"
					onClick={() => onSkip(outro)}
				>
					<FastForward className="h-5 w-5 icon-muted" />
					{labelOutro}
				</button>
			)}
		</div>
	);
}

export function VideoPlayer({
	item,
	session,
	localPlayback,
	initialAudioStreamId,
	initialSubtitleStreamIndex,
	initialStreams,
	startupDiagnostics,
	initialStartupAttempt,
	deferPlaybackNegotiation = false,
	onAcceptInitialViewer,
	onRetryInitialPlayback,
	initialVideoProfileFailed = false,
	fullscreenHostRef,
	watchHistoryEnabled = true,
	watchHistoryLoaded = false,
	onClose,
	onBack,
	minimized = false,
	onExpand,
	onDesktopPipChange,
	onNext,
	onPlayedChange,
}: Props) {
	const { t } = useI18n();
	const mediaPlaybackFailedMessage = t("mediaPlaybackFailed");
	const { style } = useSubtitlePreferences();
	const { autoplayNextEpisode } = usePlaybackBehaviorPreferences();
	const syncplay = useSyncplay();
	const syncplayActive = syncplay.active;
	const syncplayGroupId = syncplayActive?.id;
	const syncplayItemId = syncplayActive?.itemId;
	const syncplayGeneration = syncplayActive?.mediaGeneration ?? 0;
	const syncplayTimelineRevision =
		syncplayActive?.timelineRevision ?? syncplayActive?.revision;
	const syncplayCanControl = syncplay.canControl;
	const syncplayCommand = syncplay.command;
	const syncplayServerNow = syncplay.serverNow;
	const applyingSyncRef = useRef(false);
	const suppressSyncPlayRef = useRef(false);
	const suppressSyncPauseRef = useRef(false);
	const videoRef = useRef<HTMLVideoElement>(null);
	const nativeSubtitleTrackRef = useRef<HTMLTrackElement>(null);
	const playerRef = useRef<HTMLDivElement>(null);
	const toolbarRef = useRef<HTMLDivElement>(null);

	const lastSubtitleRef = useRef<{ itemId: string; value: string }>(null);
	const hlsRef = useRef<Hls | null>(null);
	const handledViewerCommandsRef = useRef(new Set<string>());
	const viewerCommandAcksRef = useRef<ViewerCommandAck[]>([]);
	const endedViewerSessionsRef = useRef(new Set<string>());
	const syncplayStateRef = useRef(syncplay.active);
	const syncplayApiRef = useRef({
		presence: syncplay.presence,
		serverNow: syncplay.serverNow,
	});
	const qualityRequestRef = useRef(0);
	const sourceRef = useRef<MediaSource | undefined>(initialStreams?.source);
	const initialStreamsRef = useRef(initialStreams);
	const initialStartupSourceRef = useRef<{
		source: MediaSource;
		attempt: VideoStartupAttempt;
	} | null>(null);
	const mediaStartupRef = useRef<VideoStartupAttempt | undefined>(undefined);
	const fallbackUsedRef = useRef(false);
	const resumeTimeRef = useRef<number | null>(null);
	const resumePlayingRef = useRef<boolean | null>(null);
	const clearedPlayedRef = useRef(false);
	const advancingToNextRef = useRef(false);
	const suppressNextClickRef = useRef(false);
	const videoClickTimerRef = useRef<number | null>(null);
	const touchVideoInteractionRef = useRef(false);
	const controlsTimerRef = useRef<number | undefined>(undefined);
	const bufferingTimerRef = useRef<number | undefined>(undefined);
	const bufferingEpochRef = useRef(0);
	const waitingTimerRef = useRef<number | undefined>(undefined);
	const hlsRecoveryUsedRef = useRef(false);
	const mediaWaitingRef = useRef(false);
	const mediaLoadIdRef = useRef(0);
	const mediaLoadActiveRef = useRef(false);
	const transcodedFallbackRef = useRef<Promise<boolean> | null>(null);
	const bufferedRef = useRef(false);
	const readyItemIdRef = useRef<string | null>(null);
	const readyLoadIdRef = useRef<number | null>(null);
	const readyPresenceKeyRef = useRef<string | null>(null);
	const readyPresencePendingRef = useRef<{ key: string } | null>(null);
	const syncplayRecoveryEpochRef = useRef(syncplay.recoveryEpoch);
	const appliedTimelineRef = useRef<string | null>(null);
	const settlingTimelineRef = useRef<string | null>(null);
	const seekedTimelineRef = useRef<string | null>(null);
	const seekPreviewRef = useRef<{ itemId: string; value: number } | null>(null);
	// Browsers briefly emit waiting/pause while a seek switches decoder
	// timestamps. Do not publish that transient state to the Syncplay room.
	const seekSettlingUntilRef = useRef(0);
	const [url, setUrl] = useState<string | undefined>(
		() =>
			localPlayback?.url ??
			(initialStreams?.source ? playbackUrl(initialStreams.source) : undefined),
	);
	const [info, setInfo] = useState<ItemPlaybackInfo | undefined>(() =>
		initialStreams ? { ...initialStreams, itemId: item.Id } : undefined,
	);
	const [sourceMetadata, setSourceMetadata] = useState<SourceMetadata>();
	const activeSource = info?.itemId === item.Id ? info.source : undefined;
	const metadataSourceId =
		activeSource?.sessionState === "starting" ? undefined : activeSource?.Id;
	const currentMetadata =
		sourceMetadata?.session === session &&
		sourceMetadata.itemId === item.Id &&
		sourceMetadata.sourceId === metadataSourceId
			? sourceMetadata
			: undefined;
	const markers = currentMetadata?.markers ?? null;
	const [settingsSection, setSettingsSection] = useState<
		"root" | "quality" | "speed" | "offset"
	>("root");
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [keyboardHelpOpen, setKeyboardHelpOpen] = useState(false);
	const debugOpen = useSyncExternalStore(
		subscribeVideoDiagnosticsEnabled,
		readVideoDiagnosticsEnabled,
		videoDiagnosticsServerSnapshot,
	);
	const [debugStats, setDebugStats] = useState({
		manifestParsed: false,
		fragmentsRequested: 0,
		fragmentsBuffered: 0,
		lastRequest: "",
		lastFragment: "",
		lastHlsError: "",
		lastMediaErrorCode: "",
	});
	const [trackMenu, setTrackMenu] = useState<"audio" | "subtitle" | null>(null);
	const [playing, setPlaying] = useState(false);
	const playbackPending =
		syncplay.active?.itemId === item.Id &&
		syncplay.pendingPlaybackAction === (playing ? "pause" : "play");
	const playPauseLabel = playbackPending
		? t(playing ? "syncplayPausing" : "syncplayResuming")
		: playing
			? "Pause"
			: "Play";
	const [preferences, setPreferences] = useState<VideoPlayerPreferences>(() =>
		readStoredVideoPlayerPreferences(),
	);
	const { muted, volume } = preferences;
	const [personalSpeed, setPersonalSpeed] = useState(1);
	const speedRoom = syncplayItemId === item.Id ? syncplayActive : null;
	const speed = speedRoom ? (speedRoom.playbackRate ?? 1) : personalSpeed;
	const canChangeSpeed =
		!speedRoom || (syncplayCanControl && speedRoom.playbackRate != null);
	const [quality, setQuality] = useState("0");
	const [audio, setAudio] = useState(
		initialAudioStreamId == null ? "" : String(initialAudioStreamId),
	);
	const [subtitleSelection, setSubtitleSelection] = useState<{
		itemId: string;
		value: string;
	}>();
	const initialSubtitle =
		initialSubtitleStreamIndex == null ? "" : String(initialSubtitleStreamIndex);
	// A choice from the player takes precedence over a late playback response.
	const subtitle =
		subtitleSelection?.itemId === item.Id
			? subtitleSelection.value
			: initialSubtitle;
	const [subtitleCueData, setSubtitleCueData] = useState<{
		url: string;
		cues: SubtitleCue[];
	}>();
	const [offset, setOffset] = useState(0);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);
	const timeDisplayMode = useSyncExternalStore(
		subscribeToTimeDisplay,
		readTimeDisplayMode,
		getServerTimeDisplayMode,
	);
	const [bufferedRanges, setBufferedRanges] = useState<{
		itemId: string;
		loadId: number;
		ranges: Array<[number, number]>;
	}>({ itemId: item.Id, loadId: 0, ranges: [] });
	const [error, setError] = useState("");
	const playbackError = onRetryInitialPlayback
		? initialVideoProfileFailed
			? t("initialVideoAutoUnavailable")
			: mediaPlaybackFailedMessage
		: error;
	const initialRetryLabel = t(
		initialVideoProfileFailed ? "retryWithDefaultQuality" : "retry",
	);
	const [buffering, setBuffering] = useState(true);
	const [controlsVisible, setControlsVisible] = useState(true);
	const [isFullscreen, setIsFullscreen] = useState(false);
	const [pipSupported, setPipSupported] = useState(false);
	const [isPictureInPicture, setIsPictureInPicture] = useState(false);
	const [pipUnavailable, setPipUnavailable] = useState(false);
	const desktopPip = useSyncExternalStore(
		subscribeToDesktopBridge,
		desktopBridgeSnapshot,
		desktopBridgeServerSnapshot,
	);
	const closeWhileBrowsingRef = useRef<(() => void) | null>(null);
	const {
		floating,
		open: openDesktopPip,
		close: closeDesktopPip,
		dismiss: dismissDesktopPip,
	} = useDesktopPictureInPicture(item.Id, onDesktopPipChange, () =>
		closeWhileBrowsingRef.current?.(),
	);
	const returnFromPipAfterExpand = useRef(false);

	useEffect(() => {
		if (minimized || !returnFromPipAfterExpand.current) return;
		returnFromPipAfterExpand.current = false;
		closeDesktopPip();
		playerRef.current?.focus({ preventScroll: true });
	}, [closeDesktopPip, minimized]);
	const [timelinePreview, setTimelinePreview] = useState<
		NonNullable<ReturnType<typeof trickplayPreview>> & {
			time: number;
			left: number;
			itemId: string;
			sourceId?: string;
		}
	>();
	const [seekPreview, setSeekPreview] = useState<{
		itemId: string;
		value: number;
	} | null>(null);
	const [, setDebugRefresh] = useState(0);
	const [previewUnavailable, setPreviewUnavailable] = useState(false);
	const [nextItem, setNextItem] = useState<MediaItem | null>(null);
	const [nextChecked, setNextChecked] = useState(false);
	const [nextUpChoice, setNextUpChoice] = useState({
		itemId: item.Id,
		dismissed: false,
	});
	if (nextUpChoice.itemId !== item.Id) {
		setNextUpChoice({ itemId: item.Id, dismissed: false });
	}
	const nextUpDismissed =
		nextUpChoice.itemId === item.Id && nextUpChoice.dismissed;
	const updatePreferences = useCallback((update: VideoPreferencesUpdate) => {
		setPreferences((current) => {
			const changes = typeof update === "function" ? update(current) : update;
			const next = { ...current, ...changes };
			writeStoredVideoPlayerPreferences(next);
			return next;
		});
	}, []);
	const setVideoMuted = useCallback(
		(nextMuted: boolean) => updatePreferences({ muted: nextMuted }),
		[updatePreferences],
	);
	const setVideoVolume = useCallback(
		(nextVolume: number) =>
			updatePreferences((current) => ({
				volume: Number.isFinite(nextVolume)
					? Math.max(0, Math.min(1, nextVolume))
					: current.volume,
				muted: false,
			})),
		[updatePreferences],
	);
	const savedPositionSeconds = savedPlaybackPositionSeconds(item);
	const knownDuration = item.RunTimeTicks ? item.RunTimeTicks / 10_000_000 : 0;
	const displayedCurrentTime =
		seekPreview?.itemId === item.Id ? seekPreview.value : currentTime;
	const totalDuration = duration > 0 ? duration : knownDuration;
	const timerPosition =
		totalDuration > 0
			? Math.max(0, Math.min(displayedCurrentTime, totalDuration))
			: Math.max(0, displayedCurrentTime);
	const timerText =
		timeDisplayMode === "elapsed"
			? `${formatPlayerTime(timerPosition)} / ${formatPlayerTime(totalDuration)}`
			: `-${formatPlayerTime(Math.max(0, totalDuration - timerPosition))} / ${formatPlayerTime(totalDuration)}`;
	const timeDisplayActionLabel =
		timeDisplayMode === "remaining"
			? t("showElapsedTime")
			: t("showRemainingTime");
	const skipMarkerDisabled = Boolean(syncplay.active && !syncplay.canControl);
	const debugSource = sourceRef.current ?? info?.source;
	const playbackSessionId = info?.source?.sessionId;
	const viewerSessionId = info?.source?.viewerSessionId;
	const streamTracksViewer = info?.source?.viewerTracking === "hls-v1";
	const socketControlsViewer =
		streamTracksViewer || info?.source?.viewerControl === "socket-v1";
	const viewerControlRef = useRef<ReturnType<
		typeof startHlsViewerControl
	> | null>(null);
	const playbackSessionIdRef = useRef(playbackSessionId);
	useEffect(() => {
		playbackSessionIdRef.current = playbackSessionId;
	}, [playbackSessionId]);
	const toggleTimeDisplay = useCallback(() => {
		storeTimeDisplayMode(
			timeDisplayMode === "remaining" ? "elapsed" : "remaining",
		);
	}, [timeDisplayMode]);
	useEffect(() => {
		if (
			(!minimized || document.activeElement === document.body) &&
			!floating &&
			!document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')
		)
			playerRef.current?.focus({ preventScroll: true });
	}, [item.Id, minimized, floating]);
	function showSettingsSection(section: typeof settingsSection) {
		// The selected row unmounts when switching sections. Keep Escape in the player.
		playerRef.current?.focus({ preventScroll: true });
		setSettingsSection(section);
	}
	function dismissMenus() {
		setTrackMenu(null);
		setSettingsOpen(false);
		setSettingsSection("root");
		playerRef.current?.focus({ preventScroll: true });
	}
	function openKeyboardHelp() {
		playerRef.current?.focus({ preventScroll: true });
		setSettingsOpen(false);
		setTrackMenu(null);
		setKeyboardHelpOpen(true);
	}
	function closeKeyboardHelp() {
		setKeyboardHelpOpen(false);
	}
	const selectedSubtitleStream = info?.subtitles.find(
		(stream) => subtitle !== "" && stream.Index === Number(subtitle),
	);
	const subtitleTrackUrl = subtitle
		? localPlayback
			? (localPlayback.subtitleUrls[Number(subtitle)] ?? "")
			: info?.source
				? subtitleUrl(session, item.Id, info.source, Number(subtitle))
				: ""
		: "";
	const cancelPlaybackSource = useCallback(
		async (source: MediaSource | undefined, reason: string) => {
			if (!source) return;
			let stopWorker = source?.mode !== "direct";
			if (source?.viewerSessionId) {
				const viewerSessionId = source.viewerSessionId;
				if (endedViewerSessionsRef.current.has(viewerSessionId)) return;
				endedViewerSessionsRef.current.add(viewerSessionId);
				try {
					const result = await endPlaybackViewer(session, viewerSessionId);
					stopWorker = result.stopWorker === true;
				} catch (error) {
					playerDebug("viewer session end failed", {
						viewerSessionId,
						reason,
						error: error instanceof Error ? error.message : String(error),
					});
				}
			}
			if (!source?.sessionId || source.mode === "direct" || !stopWorker) return;
			const sessionId = source.sessionId;
			await cancelPlaybackSession(session, sessionId).then(
				() =>
					playerDebug("HLS session cancellation requested", { sessionId, reason }),
				(error) =>
					playerDebug("HLS session cancellation failed", {
						sessionId,
						reason,
						error: error instanceof Error ? error.message : String(error),
					}),
			);
		},
		[session],
	);
	const cancelActiveSession = useCallback(
		(reason: string) => cancelPlaybackSource(sourceRef.current, reason),
		[cancelPlaybackSource],
	);
	const reportCurrentProgress = useCallback(
		(video: HTMLVideoElement | null, closing = false) => {
			if (!watchHistoryEnabled && !localPlayback) return;
			if (!video || !Number.isFinite(video.currentTime)) return;
			// An unloaded source can still read as zero before its resume seek.
			if (video.currentTime <= 0 && !(closing && mediaLoadActiveRef.current))
				return;
			const mediaDuration = Number.isFinite(video.duration) ? video.duration : 0;
			const durationSeconds =
				mediaDuration > 0 ? mediaDuration : duration || knownDuration;
			const position = video.currentTime;
			if (localPlayback) {
				if (!video.ended)
					localPlayback.checkpoint(position, durationSeconds, false);
				return;
			}
			void reportPlayback(
				session,
				item.Id,
				position,
				video.paused,
				durationSeconds,
			).catch(() => undefined);
		},
		[
			duration,
			item.Id,
			knownDuration,
			localPlayback,
			session,
			watchHistoryEnabled,
		],
	);
	const handleClose = useCallback(() => {
		closeDesktopPip();
		if (document.pictureInPictureElement === videoRef.current)
			void document.exitPictureInPicture().catch(() => undefined);
		reportCurrentProgress(videoRef.current, true);
		void cancelActiveSession("player_close");
		onClose();
	}, [cancelActiveSession, closeDesktopPip, onClose, reportCurrentProgress]);
	useLayoutEffect(() => {
		closeWhileBrowsingRef.current = minimized ? handleClose : null;
	}, [handleClose, minimized]);
	const handleCloseRef = useRef(handleClose);
	useEffect(() => {
		handleCloseRef.current = handleClose;
	}, [handleClose]);
	const debugVideo = videoRef.current;
	const debugVideoStream = debugSource?.MediaStreams?.find(
		(stream) => stream.Type === "Video",
	);
	const debugAudioStream = debugSource?.MediaStreams?.find(
		(stream) => stream.Type === "Audio",
	);
	const debugBufferedRanges =
		bufferedRanges.itemId === item.Id &&
		bufferedRanges.loadId === mediaLoadIdRef.current
			? bufferedRanges.ranges
			: [];
	const debugBufferAhead = bufferedSecondsAhead(
		debugBufferedRanges,
		currentTime,
	);
	const nextUpRemaining = Math.max(0, duration - currentTime);
	const nextUpVisible =
		item.Type === "Episode" &&
		nextChecked &&
		duration > 0 &&
		nextUpRemaining <= NEXT_UP_WINDOW_SECONDS &&
		Boolean(nextItem);
	const nextUpCanPlay = !syncplayActive || syncplayCanControl;
	const nextUpWillAutoplay =
		autoplayNextEpisode &&
		nextUpCanPlay &&
		(!syncplayActive || syncplayActive.hostUserId === session.userId);
	useEffect(() => {
		if (!debugOpen) return;
		const timer = window.setInterval(
			() => setDebugRefresh((value) => value + 1),
			250,
		);
		return () => window.clearInterval(timer);
	}, [debugOpen]);
	useEffect(() => {
		const source = sourceRef.current;
		if (!source?.sessionId || source.mode === "direct") return;
		let active = true;
		const heartbeat = () => {
			void getPlaybackSessionStatus(session, source.sessionId as string)
				.then((status) => {
					if (!active) return;
					playerDebug("HLS session heartbeat", {
						sessionId: status.sessionId,
						sessionState: status.sessionState,
						processAlive: status.processAlive,
						segmentCount: status.segmentCount,
					});
				})
				.catch((error) => {
					if (active)
						playerDebug("HLS session heartbeat failed", {
							sessionId: source.sessionId,
							error: error instanceof Error ? error.message : String(error),
						});
				});
		};
		const timer = streamTracksViewer
			? undefined
			: window.setInterval(heartbeat, 15_000);
		const cancelOnPageHide = () => {
			active = false;
			void cancelPlaybackSource(source, "page_hide");
		};
		window.addEventListener("pagehide", cancelOnPageHide);
		return () => {
			active = false;
			window.clearInterval(timer);
			window.removeEventListener("pagehide", cancelOnPageHide);
			void cancelPlaybackSource(source, "player_unmount");
		};
	}, [
		cancelPlaybackSource,
		info?.source?.mode,
		playbackSessionId,
		session,
		streamTracksViewer,
	]);
	useEffect(() => {
		if (!viewerSessionId) return undefined;
		let active = true;
		let viewerEnded = false;
		let heartbeatInFlight = false;
		handledViewerCommandsRef.current.clear();
		viewerCommandAcksRef.current = [];
		const acknowledged = new Map<string, ViewerCommandAck>();
		/** Queues the command result for the next available connection. */
		const sendCommandAck = (ack: ViewerCommandAck) => {
			if (!viewerControlRef.current?.sendState([ack]))
				viewerCommandAcksRef.current.push(ack);
		};
		const applyCommands = async (
			commands: Array<{ id: string; action: "pause" | "resume" | "stop" }>,
		) => {
			for (const command of commands) {
				if (!active) return;
				if (handledViewerCommandsRef.current.has(command.id)) {
					const previous = acknowledged.get(command.id);
					if (previous) sendCommandAck(previous);
					continue;
				}
				handledViewerCommandsRef.current.add(command.id);
				let success = true;
				let error: string | undefined;
				try {
					const video = videoRef.current;
					if (!video) throw new Error("Player is not ready.");
					if (command.action === "pause") video.pause();
					else if (command.action === "resume") await video.play();
					else handleCloseRef.current();
				} catch (caught) {
					success = false;
					error = caught instanceof Error ? caught.message : String(caught);
				}
				const ack = { id: command.id, success, error };
				acknowledged.set(command.id, ack);
				if (acknowledged.size > 64) {
					const oldest = acknowledged.keys().next().value;
					if (oldest !== undefined) {
						acknowledged.delete(oldest);
						handledViewerCommandsRef.current.delete(oldest);
					}
				}
				sendCommandAck(ack);
			}
		};
		/** Reads the actual playhead from the active media element. */
		const viewerState = () => {
			const video = videoRef.current;
			const positionSeconds =
				video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
			const mediaDuration =
				video && Number.isFinite(video.duration) ? video.duration : 0;
			return {
				positionSeconds: Math.max(0, positionSeconds),
				durationSeconds: mediaDuration > 0 ? mediaDuration : undefined,
				paused: video?.paused ?? true,
			};
		};
		/** Maintains viewer controls for servers and sources using the legacy protocol. */
		const heartbeat = async () => {
			if (!active || heartbeatInFlight) return;
			heartbeatInFlight = true;
			const commandAcks = viewerCommandAcksRef.current.splice(0);
			try {
				const response = await heartbeatPlaybackViewer(session, viewerSessionId, {
					...viewerState(),
					workerSessionId: playbackSessionIdRef.current,
					commandAcks,
				});
				if (active) await applyCommands(response.commands ?? []);
			} catch (error) {
				if (!active) return;
				if (isPlaybackViewerTerminalError(error)) {
					active = false;
					viewerEnded = true;
					window.clearInterval(timer);
					return;
				}
				if (!viewerControlRef.current?.sendState(commandAcks))
					viewerCommandAcksRef.current.unshift(...commandAcks);
				playerDebug("viewer heartbeat failed", {
					viewerSessionId,
					error: error instanceof Error ? error.message : String(error),
				});
			} finally {
				heartbeatInFlight = false;
			}
		};
		const endViewer = () => {
			if (viewerEnded || endedViewerSessionsRef.current.has(viewerSessionId))
				return;
			viewerEnded = true;
			endedViewerSessionsRef.current.add(viewerSessionId);
			void endPlaybackViewer(session, viewerSessionId).catch(() => undefined);
		};
		let timer: number | undefined;
		const video = videoRef.current;
		const stateEvents = ["play", "pause", "seeked", "ended"];
		/** Reports a play, pause, seek, or end event over the viewer socket. */
		const sendViewerState = () => viewerControlRef.current?.sendState();
		/** Switches heartbeat transports when the viewer socket becomes ready or drops. */
		const updateHeartbeat = (socketReady: boolean) => {
			window.clearInterval(timer);
			if (
				active &&
				socketReady &&
				viewerCommandAcksRef.current.length &&
				viewerControlRef.current?.sendState(viewerCommandAcksRef.current)
			) {
				viewerCommandAcksRef.current = [];
			}
			timer =
				active && !socketReady ? window.setInterval(heartbeat, 2_000) : undefined;
		};
		updateHeartbeat(false);
		if (socketControlsViewer) {
			viewerControlRef.current = startHlsViewerControl(
				session,
				viewerSessionId,
				viewerState,
				applyCommands,
				updateHeartbeat,
			);
			for (const event of stateEvents)
				video?.addEventListener(event, sendViewerState);
		} else {
			heartbeat();
		}
		const endOnPageHide = () => {
			active = false;
			viewerControlRef.current?.close();
			endViewer();
		};
		window.addEventListener("pagehide", endOnPageHide);
		return () => {
			active = false;
			window.clearInterval(timer);
			window.removeEventListener("pagehide", endOnPageHide);
			for (const event of stateEvents)
				video?.removeEventListener(event, sendViewerState);
			viewerControlRef.current?.close();
			viewerControlRef.current = null;
			endViewer();
		};
	}, [session, socketControlsViewer, viewerSessionId]);
	useEffect(() => {
		if (
			viewerSessionId &&
			viewerSessionId === initialStreams?.source?.viewerSessionId
		)
			onAcceptInitialViewer?.();
	}, [
		initialStreams?.source?.viewerSessionId,
		onAcceptInitialViewer,
		viewerSessionId,
	]);

	const updateBufferedRanges = useCallback(
		(video: HTMLVideoElement, expectedLoadId = mediaLoadIdRef.current) => {
			if (mediaLoadIdRef.current !== expectedLoadId) return;
			const ranges: BufferedTimeRange[] = [];
			let mediaDuration = knownDuration;
			try {
				const value = video.duration;
				if (Number.isFinite(value) && value > 0) mediaDuration = value;
			} catch {
				// The duration can be unavailable while a source is changing.
			}
			try {
				for (let index = 0; index < video.buffered.length; index += 1) {
					try {
						const start = video.buffered.start(index);
						const end = video.buffered.end(index);
						if (Number.isFinite(start) && Number.isFinite(end) && end > start)
							ranges.push([start, end]);
					} catch {
						// A range can disappear between length/start reads while the
						// source is being replaced.
					}
				}
			} catch {
				// Some browsers can invalidate the TimeRanges object during a
				// source transition. Keep the empty snapshot for this generation.
			}
			if (mediaLoadIdRef.current !== expectedLoadId) return;
			setBufferedRanges({
				itemId: item.Id,
				loadId: expectedLoadId,
				ranges: normalizeBufferedRanges(ranges, 0.05, mediaDuration),
			});
		},
		[item.Id, knownDuration],
	);
	const cancelPendingBufferingReport = useCallback(
		(reason: string) => {
			if (bufferingTimerRef.current !== undefined) {
				window.clearTimeout(bufferingTimerRef.current);
				bufferingTimerRef.current = undefined;
			}
			bufferingEpochRef.current += 1;
			playerDebug("buffering report canceled", {
				itemId: item.Id,
				reason,
				epoch: bufferingEpochRef.current,
			});
		},
		[item.Id],
	);
	const clearMediaWaitTimers = useCallback(() => {
		if (waitingTimerRef.current !== undefined) {
			window.clearTimeout(waitingTimerRef.current);
			waitingTimerRef.current = undefined;
		}
		mediaWaitingRef.current = false;
	}, []);
	const invalidateMediaLoad = useCallback(
		(reason: string) => {
			mediaStartupRef.current?.finish("replaced");
			mediaStartupRef.current = undefined;
			mediaLoadActiveRef.current = false;
			mediaLoadIdRef.current += 1;
			setBufferedRanges({
				itemId: item.Id,
				loadId: mediaLoadIdRef.current,
				ranges: [],
			});
			clearMediaWaitTimers();
			readyItemIdRef.current = null;
			readyLoadIdRef.current = null;
			readyPresenceKeyRef.current = null;
			seekedTimelineRef.current = null;
			const state = syncplayStateRef.current;
			if (state?.itemId === item.Id) {
				bufferedRef.current = true;
				void syncplayApiRef.current
					.presence(
						true,
						true,
						state.mediaGeneration ?? 0,
						state.timelineRevision ?? state.revision,
					)
					.catch(() => undefined);
			}
			playerDebug("media load invalidated", {
				itemId: item.Id,
				reason,
				loadId: mediaLoadIdRef.current,
			});
		},
		[clearMediaWaitTimers, item.Id],
	);
	const reportBuffering = useCallback(
		(loading: boolean) => {
			cancelPendingBufferingReport(
				loading ? "new loading signal" : "new ready signal",
			);
			const state = syncplayStateRef.current;
			if (
				!loading &&
				state?.pauseReason === "seek" &&
				settlingTimelineRef.current != null
			)
				return;
			if (!state || state.itemId !== item.Id || bufferedRef.current === loading)
				return;
			const itemId = item.Id;
			const generation = state.mediaGeneration ?? 0;
			const timelineRevision = state.timelineRevision ?? state.revision;
			const epoch = bufferingEpochRef.current;
			const report = {
				groupId: state.id,
				itemId,
				mediaGeneration: generation,
				timelineRevision,
				epoch,
			};
			playerDebug("buffering changed", {
				loading,
				groupId: state.id,
				itemId,
				generation,
				timelineRevision,
				epoch,
			});
			bufferingTimerRef.current = window.setTimeout(
				() => {
					bufferingTimerRef.current = undefined;
					const current = syncplayStateRef.current;
					if (
						!syncplayBufferingReportIsCurrent(
							report,
							current,
							bufferingEpochRef.current,
						)
					) {
						playerDebug("buffering report discarded", {
							loading,
							...report,
							currentGeneration: current?.mediaGeneration,
							currentTimelineRevision: current?.timelineRevision ?? current?.revision,
						});
						return;
					}
					bufferedRef.current = loading;
					playerDebug("buffering report sent", {
						loading,
						groupId: state.id,
						itemId,
						generation,
						timelineRevision,
						epoch,
					});
					void syncplayApiRef.current
						.presence(true, loading, generation, timelineRevision)
						.catch(() => undefined);
				},
				loading ? 750 : 300,
			);
		},
		[cancelPendingBufferingReport, item.Id],
	);
	const releaseSyncplayPresence = useCallback(
		(reason: string) => {
			cancelPendingBufferingReport(`terminal playback: ${reason}`);
			bufferedRef.current = false;
			const state = syncplayStateRef.current;
			if (state?.itemId !== item.Id) return;
			playerDebug("SyncPlay presence released", {
				groupId: state.id,
				itemId: item.Id,
				generation: state.mediaGeneration ?? 0,
				timelineRevision: state.timelineRevision ?? state.revision,
				reason,
			});
			void syncplayApiRef.current
				.presence(
					false,
					false,
					state.mediaGeneration ?? 0,
					state.timelineRevision ?? state.revision,
				)
				.catch(() => undefined);
		},
		[cancelPendingBufferingReport, item.Id],
	);
	useEffect(() => {
		if (onRetryInitialPlayback)
			releaseSyncplayPresence("initial playback negotiation failed");
	}, [onRetryInitialPlayback, releaseSyncplayPresence]);

	const failPlayback = useCallback(
		(reason: string, diagnostics?: Record<string, unknown>) => {
			mediaStartupRef.current?.finish("media failed");
			clearMediaWaitTimers();
			cancelPendingBufferingReport(`terminal playback: ${reason}`);
			hlsRef.current?.stopLoad();
			mediaLoadActiveRef.current = false;
			releaseSyncplayPresence(reason);
			setBuffering(false);
			setError(mediaPlaybackFailedMessage);
			playerDebug("playback terminal failure", {
				...diagnostics,
				reason,
				mode: sourceRef.current?.mode,
				sessionId: sourceRef.current?.sessionId,
				sourceId: sourceRef.current?.Id,
			});
		},
		[
			cancelPendingBufferingReport,
			clearMediaWaitTimers,
			mediaPlaybackFailedMessage,
			releaseSyncplayPresence,
		],
	);
	const fetchTranscodedPlayback = useCallback(
		async (audioStreamId?: number, previousSource?: MediaSource) => {
			let playback: Awaited<ReturnType<typeof getPlaybackInfo>> | undefined;
			try {
				playback = await getPlaybackInfo(session, item.Id, {
					viewerControl: "socket-v1",
					sourceId: previousSource?.Id ?? sourceRef.current?.Id,
					audioStreamId: audioStreamId ?? (audio ? Number(audio) : undefined),
					requestedMode: "video-transcode",
					startPositionSeconds: resumeTimeRef.current ?? savedPositionSeconds,
				});
				if (playback.sessionId && playback.source?.sessionState === "starting") {
					const status = await waitForPlaybackReady(session, playback.sessionId);
					playerDebug("fallback HLS session ready", {
						sessionId: status.sessionId,
						mode: playback.source.mode,
						sessionState: status.sessionState,
						playlistReady: status.playlistReady,
						segmentCount: status.segmentCount,
					});
					playback.source.sessionState = "ready";
				}
				const parsed = playbackStreams(playback);
				if (!parsed.source || parsed.source.mode === "direct")
					throw new Error("The server did not return a transcoded session.");
				return {
					...parsed,
					source: preserveTrickplay(
						parsed.source,
						previousSource ?? sourceRef.current,
					),
				};
			} catch (error) {
				if (
					playback?.sessionId &&
					playback.sessionId !== sourceRef.current?.sessionId
				) {
					await cancelPlaybackSession(session, playback.sessionId).catch(
						() => undefined,
					);
					playerDebug("canceled uncommitted fallback session", {
						sessionId: playback.sessionId,
						reason: error instanceof Error ? error.message : String(error),
					});
				}
				throw error;
			}
		},
		[audio, item.Id, savedPositionSeconds, session],
	);
	const requestTranscodedPlayback = useCallback(
		async (
			expectedLoadId = mediaLoadIdRef.current,
			expectedSourceId = sourceRef.current?.Id,
		) => {
			const isCurrentLoad = () =>
				mediaLoadActiveRef.current &&
				mediaLoadIdRef.current === expectedLoadId &&
				(expectedSourceId == null || sourceRef.current?.Id === expectedSourceId);
			if (!isCurrentLoad()) return false;
			if (localPlayback) {
				failPlayback("Unable to load saved media.");
				return false;
			}
			if (transcodedFallbackRef.current) return transcodedFallbackRef.current;
			if (fallbackUsedRef.current) {
				if (isCurrentLoad()) {
					failPlayback("transcode fallback was already attempted");
				}
				return false;
			}
			fallbackUsedRef.current = true;
			const previousSource = sourceRef.current;
			const video = videoRef.current;
			if (video && Number.isFinite(video.currentTime)) {
				resumeTimeRef.current = video.currentTime;
				resumePlayingRef.current = !video.paused;
			}
			setError("");
			setBuffering(true);
			const fallback = (async () => {
				try {
					const next = await fetchTranscodedPlayback(undefined, previousSource);
					if (!next.source) throw new Error("Missing transcoded source.");
					if (!isCurrentLoad()) {
						if (next.source.sessionId)
							await cancelPlaybackSession(session, next.source.sessionId).catch(
								() => undefined,
							);
						return false;
					}
					invalidateMediaLoad("transcoded fallback");
					sourceRef.current = next.source;
					setInfo((previous) => ({
						...next,
						itemId: item.Id,
						qualities: previous?.qualities ?? next.qualities,
					}));
					setQuality("1");
					setUrl(playbackUrl(next.source));
					return true;
				} catch (error) {
					if (!isCurrentLoad()) return false;
					playerDebug("video fallback failed", {
						error: error instanceof Error ? error.message : String(error),
					});
					failPlayback("transcode fallback failed", {
						error: error instanceof Error ? error.message : String(error),
						bufferedSeconds: videoBufferedSecondsAhead(video),
					});
					return false;
				}
			})();
			transcodedFallbackRef.current = fallback;
			try {
				return await fallback;
			} finally {
				if (transcodedFallbackRef.current === fallback)
					transcodedFallbackRef.current = null;
			}
		},
		[
			fetchTranscodedPlayback,
			localPlayback,
			failPlayback,
			invalidateMediaLoad,
			item.Id,
			session,
		],
	);
	const handlePlaybackFailure = useCallback(
		(reason: string, diagnostics?: Record<string, unknown>) => {
			if (!mediaLoadActiveRef.current) return false;
			if (transcodedFallbackRef.current) return true;
			const source = sourceRef.current;
			if (
				!source ||
				fallbackUsedRef.current ||
				source.mode === "video-transcode"
			) {
				failPlayback(reason, diagnostics);
				return false;
			}
			void requestTranscodedPlayback(mediaLoadIdRef.current, source.Id);
			return true;
		},
		[failPlayback, requestTranscodedPlayback],
	);
	const handleHlsError = useCallback(
		(
			hls: Hls,
			data: HlsErrorData,
			expectedLoadId: number,
			expectedSourceId: string | undefined,
		) => {
			if (
				!mediaLoadActiveRef.current ||
				mediaLoadIdRef.current !== expectedLoadId ||
				(expectedSourceId != null && sourceRef.current?.Id !== expectedSourceId)
			)
				return;
			const video = videoRef.current;
			const diagnostics = {
				type: data.type,
				details: data.details,
				responseCode: data.response?.code,
				currentTime: video?.currentTime,
				bufferedSeconds: videoBufferedSecondsAhead(video),
			};
			const networkError = data.type === Hls.ErrorTypes.NETWORK_ERROR;
			const responseCode = data.response?.code;
			if (
				networkError &&
				(responseCode === 0 || (responseCode != null && responseCode >= 400))
			) {
				handlePlaybackFailure("HLS network error", diagnostics);
				return;
			}
			if (
				!hlsRecoveryUsedRef.current &&
				(data.type === Hls.ErrorTypes.MEDIA_ERROR || networkError)
			) {
				hlsRecoveryUsedRef.current = true;
				setError("");
				setBuffering(true);
				reportBuffering(true);
				playerDebug("recovering HLS error once", diagnostics);
				try {
					if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
						hls.recoverMediaError();
					} else {
						hls.startLoad(
							video && Number.isFinite(video.currentTime)
								? Math.max(0, video.currentTime)
								: -1,
						);
					}
				} catch (error) {
					handlePlaybackFailure("HLS recovery threw", {
						...diagnostics,
						error: error instanceof Error ? error.message : String(error),
					});
				}
				return;
			}
			handlePlaybackFailure("HLS fatal error", diagnostics);
		},
		[handlePlaybackFailure, reportBuffering],
	);
	const startSyncedPlayback = useCallback(
		(video: HTMLVideoElement) => {
			playerDebug("sync timeline requested playback", {
				currentTime: video.currentTime,
				readyState: video.readyState,
				networkState: video.networkState,
			});
			suppressSyncPlayRef.current = true;
			void startSyncedMedia(
				video,
				() => setVideoMuted(true),
				() => {
					// A rejected play() means this member is not ready, even if the
					// media element previously emitted canplay. Clear the optimistic
					// readiness flag so the barrier receives the loading transition.
					readyPresenceKeyRef.current = null;
					bufferedRef.current = false;
					reportBuffering(true);
				},
			).then((started) => {
				if (!started) suppressSyncPlayRef.current = false;
			});
		},
		[reportBuffering, setVideoMuted],
	);
	const acknowledgeMediaReady = useCallback(
		(
			video: HTMLVideoElement,
			expectedLoadId = mediaLoadIdRef.current,
			reason = "media playable",
		) => {
			if (
				!mediaLoadActiveRef.current ||
				mediaLoadIdRef.current !== expectedLoadId ||
				!syncplayMediaIsReady(video)
			)
				return false;
			readyItemIdRef.current = item.Id;
			readyLoadIdRef.current = expectedLoadId;
			updateBufferedRanges(video, expectedLoadId);
			clearMediaWaitTimers();
			cancelPendingBufferingReport(reason);
			setError("");
			setBuffering(false);

			const state = syncplayStateRef.current;
			if (state?.itemId !== item.Id) return true;
			const generation = state.mediaGeneration ?? 0;
			const timelineRevision = state.timelineRevision ?? state.revision;
			const timelineKey = `${generation}:${timelineRevision}`;
			const seekTimeline = state.pauseReason === "seek";
			const settlingSeek =
				seekTimeline && seekedTimelineRef.current !== timelineKey;
			const presenceKey = `${expectedLoadId}:${state.id}:${item.Id}:${generation}:${timelineRevision}:${settlingSeek ? "seek" : "ready"}:${syncplayRecoveryEpochRef.current}`;
			if (seekTimeline && !settlingSeek) {
				settlingTimelineRef.current = null;
				seekSettlingUntilRef.current = 0;
			}
			if (
				(readyPresenceKeyRef.current === presenceKey ||
					readyPresencePendingRef.current?.key === presenceKey) &&
				bufferedRef.current === settlingSeek
			)
				return true;
			const submission = { key: presenceKey };
			const recoveryEpoch = syncplayRecoveryEpochRef.current;
			readyPresencePendingRef.current = submission;
			bufferedRef.current = settlingSeek;
			void syncplayApiRef.current
				.presence(true, settlingSeek, generation, timelineRevision)
				.then((delivery) => {
					if (readyPresencePendingRef.current !== submission) return;
					readyPresencePendingRef.current = null;
					const current = syncplayStateRef.current;
					if (
						delivery === "acknowledged" &&
						mediaLoadActiveRef.current &&
						mediaLoadIdRef.current === expectedLoadId &&
						syncplayRecoveryEpochRef.current === recoveryEpoch &&
						current?.id === state.id &&
						current.itemId === item.Id &&
						(current.mediaGeneration ?? 0) === generation &&
						(current.timelineRevision ?? current.revision) === timelineRevision
					) {
						readyPresenceKeyRef.current = presenceKey;
					}
				})
				.catch(() => {
					if (readyPresencePendingRef.current === submission)
						readyPresencePendingRef.current = null;
				});
			return true;
		},
		[
			cancelPendingBufferingReport,
			clearMediaWaitTimers,
			item.Id,
			updateBufferedRanges,
		],
	);

	useEffect(() => {
		syncplayStateRef.current = syncplay.active;
	}, [syncplay.active]);
	useEffect(() => {
		syncplayRecoveryEpochRef.current = syncplay.recoveryEpoch;
		readyPresenceKeyRef.current = null;
		readyPresencePendingRef.current = null;
	}, [syncplay.recoveryEpoch]);
	useEffect(() => {
		syncplayApiRef.current = {
			presence: syncplay.presence,
			serverNow: syncplay.serverNow,
		};
	}, [syncplay.presence, syncplay.serverNow]);
	useEffect(() => {
		initialStreamsRef.current = initialStreams;
	}, [initialStreams]);
	useEffect(() => {
		cancelPendingBufferingReport("item changed");
		invalidateMediaLoad("item changed");
		sourceRef.current = initialStreamsRef.current?.source;
		fallbackUsedRef.current = false;
		resumeTimeRef.current = null;
		resumePlayingRef.current = null;
		advancingToNextRef.current = false;
		readyItemIdRef.current = null;
		readyLoadIdRef.current = null;
		readyPresenceKeyRef.current = null;
		settlingTimelineRef.current = null;
		seekedTimelineRef.current = null;
		bufferedRef.current = true;
	}, [cancelPendingBufferingReport, invalidateMediaLoad, item.Id]);
	const currentBufferedRanges =
		bufferedRanges.itemId === item.Id &&
		bufferedRanges.loadId === mediaLoadIdRef.current
			? bufferedRanges.ranges
			: [];
	const playableBufferedRange = bufferedRangeForPosition(
		currentBufferedRanges,
		displayedCurrentTime,
	);
	const displayedBufferedRanges = playableBufferedRange
		? [playableBufferedRange]
		: [];

	useEffect(() => {
		let active = true;
		Promise.resolve().then(() => {
			if (active) {
				setNextItem(null);
				setNextChecked(false);
			}
		});
		if (
			Boolean(localPlayback) ||
			item.Type !== "Episode" ||
			!item.SeriesId ||
			item.IndexNumber == null ||
			item.ParentIndexNumber == null
		) {
			Promise.resolve().then(() => active && setNextChecked(true));
			return;
		}
		const seriesId = item.SeriesId;
		void (async () => {
			try {
				const seasons = await getSeasons(session, seriesId);
				const current = seasons.find(
					(season) => season.IndexNumber === item.ParentIndexNumber,
				);
				let episodes = current?.Id
					? await getEpisodes(session, seriesId, current.Id)
					: [];
				let next = episodes
					.filter((episode) => (episode.IndexNumber ?? 0) > item.IndexNumber!)
					.sort((a, b) => (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0))[0];
				if (!next) {
					const season = seasons
						.filter((entry) => (entry.IndexNumber ?? 0) > item.ParentIndexNumber!)
						.sort((a, b) => (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0))[0];
					if (season?.Id) {
						episodes = await getEpisodes(session, seriesId, season.Id);
						next = episodes.sort(
							(a, b) => (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0),
						)[0];
					}
				}
				if (active) setNextItem(next ?? null);
			} catch {
				/* optional */
			}
			if (active) setNextChecked(true);
		})();
		return () => {
			active = false;
		};
	}, [
		item.Id,
		item.Type,
		item.SeriesId,
		item.IndexNumber,
		item.ParentIndexNumber,
		localPlayback,
		session,
	]);

	const playNext = useCallback(
		async (automatic = false) => {
			const target = nextItem;
			if (advancingToNextRef.current) return;
			if (target && syncplayActive) {
				if (
					!syncplayCanControl ||
					(automatic && syncplayActive.hostUserId !== session.userId)
				)
					return;
				advancingToNextRef.current = true;
				// Keep the current source alive until the group accepts the media change.
				// Clearing it first leaves the web player with no recovery path when the
				// command times out or is rejected.
				void syncplayCommand(nextEpisodeSyncplayCommand(target))
					.then(() => {
						setNextItem(null);
						setNextChecked(false);
						setCurrentTime(0);
						setDuration(0);
						invalidateMediaLoad("next episode");
						setUrl(undefined);
						advanceToNextEpisode(target, onNext, onClose);
					})
					.catch(() => {
						advancingToNextRef.current = false;
					});
				return;
			}
			advancingToNextRef.current = true;
			setNextItem(null);
			setNextChecked(false);
			setCurrentTime(0);
			setDuration(0);
			invalidateMediaLoad("next episode");
			setUrl(undefined);
			advanceToNextEpisode(target, onNext, onClose);
		},
		[
			nextItem,
			onClose,
			onNext,
			syncplayActive,
			syncplayCanControl,
			syncplayCommand,
			invalidateMediaLoad,
			session.userId,
		],
	);

	useEffect(() => {
		if (localPlayback) return;
		let active = true;
		if (deferPlaybackNegotiation && !initialStreams) {
			return () => {
				active = false;
			};
		}
		const resolvePlaybackReady = async (playback: PlaybackInfo) => {
			const sessionId = playback.source?.sessionId;
			playerDebug("negotiation complete", {
				mode: playback.source?.mode,
				sessionId,
				sessionState: playback.source?.sessionState,
				url: playback.source?.url,
			});
			if (sessionId && playback.source?.sessionState === "starting") {
				playerDebug("waiting for HLS session readiness", {
					sessionId,
					mode: playback.source.mode,
				});
				const status = await waitForPlaybackReady(session, sessionId);
				playerDebug("HLS session ready", {
					sessionId: status.sessionId,
					sessionState: status.sessionState,
					playlistReady: status.playlistReady,
					segmentCount: status.segmentCount,
				});
				if (active) initialStartupAttempt?.ready();
				return {
					...playback,
					sessionId,
					source: { ...playback.source, sessionState: "ready" },
				};
			}
			if (active) initialStartupAttempt?.ready();
			return playback;
		};
		const streams = (
			initialStreams
				? Promise.resolve(initialStreams)
				: getPlaybackInfo(session, item.Id, {
						viewerControl: "socket-v1",
						audioStreamId: initialAudioStreamId,
						startPositionSeconds: savedPositionSeconds,
						// Keep subtitles out of the media pipeline; the selected track is
						// fetched as VTT and rendered by CustomSubtitleCue below.
					})
		)
			.then(resolvePlaybackReady)
			.then(playbackStreams);
		streams
			.then((next) => {
				if (!active) return;
				const nextUrl = playbackUrl(next.source);
				const previousSource = sourceRef.current;
				const sourceChanged =
					previousSource?.Id !== next.source?.Id ||
					previousSource?.sessionId !== next.source?.sessionId ||
					previousSource?.mode !== next.source?.mode ||
					playbackUrl(previousSource) !== nextUrl;
				playerDebug("playback source selected", {
					mode: next.source?.mode,
					sessionId: next.source?.sessionId,
					sessionState: next.source?.sessionState,
					url: next.source?.url,
				});
				if (sourceChanged) invalidateMediaLoad("playback source changed");
				sourceRef.current = next.source;
				if (next.source && initialStartupAttempt) {
					initialStartupSourceRef.current = {
						source: next.source,
						attempt: initialStartupAttempt,
					};
				}
				// The first negotiation is automatic. A fallback is allowed exactly
				// once for this source.
				fallbackUsedRef.current = next.source?.mode === "video-transcode";
				setInfo({ ...next, itemId: item.Id });
				setUrl(nextUrl);
				const initialAudio =
					initialAudioStreamId == null
						? (next.audio.find((track) => track.IsDefault) ?? next.audio[0])
						: next.audio.find((track) => track.Index === initialAudioStreamId);
				setAudio(initialAudio?.Index != null ? String(initialAudio.Index) : "");
			})
			.catch((error) => {
				if (!active) return;
				initialStartupAttempt?.finish("source readiness failed");
				playerDebug("playback negotiation or readiness failed", {
					error: error instanceof Error ? error.message : String(error),
				});
				releaseSyncplayPresence("playback negotiation failed");
				setBuffering(false);
				setError("Playback could not be loaded.");
			});
		return () => {
			active = false;
		};
	}, [
		item.Id,
		session,
		initialAudioStreamId,
		initialStreams,
		initialStartupAttempt,
		localPlayback,
		deferPlaybackNegotiation,
		savedPositionSeconds,
		invalidateMediaLoad,
		releaseSyncplayPresence,
	]);
	useEffect(() => {
		if (!syncplayGroupId || syncplayItemId !== item.Id) return;
		// A client can join after the media element already emitted `canplay`.
		// In that case there may be no future event to clear the loading flag, so
		// inspect the current readyState when entering the readiness barrier.
		const video = videoRef.current;
		// A reused <video> can still report the previous episode's readyState while
		// Next Up is replacing its source. Never count that stale media as readiness
		// for the new item/generation.
		if (
			video &&
			acknowledgeMediaReady(video, mediaLoadIdRef.current, "late SyncPlay entry")
		)
			return;
		const loading =
			!mediaLoadActiveRef.current ||
			!syncplayMediaLoadIsReady(
				readyItemIdRef.current,
				readyLoadIdRef.current,
				item.Id,
				mediaLoadIdRef.current,
				video,
			);
		// Keep this in the same meaning as reportBuffering(): it stores the last
		// loading state sent to the server, not whether the video is buffered.
		// Otherwise a later canplay event can be incorrectly deduplicated.
		bufferedRef.current = loading;
		void syncplayApiRef.current
			.presence(true, loading, syncplayGeneration, syncplayTimelineRevision)
			.catch(() => undefined);
	}, [
		syncplayGroupId,
		syncplayItemId,
		syncplayGeneration,
		syncplayTimelineRevision,
		syncplay.recoveryEpoch,
		item.Id,
		acknowledgeMediaReady,
	]);
	useEffect(() => {
		const video = videoRef.current;
		if (video && syncplayItemId !== item.Id) video.playbackRate = personalSpeed;
	}, [item.Id, personalSpeed, syncplayItemId]);

	useEffect(() => {
		const state = syncplayActive;
		const video = videoRef.current;
		if (!state || !video || state.itemId !== item.Id) {
			cancelPendingBufferingReport("timeline no longer applies");
			return;
		}
		cancelPendingBufferingReport("authoritative timeline changed");
		const timelineKey = `${state.mediaGeneration ?? 0}:${state.timelineRevision ?? state.revision}`;
		let forceSeek = appliedTimelineRef.current !== timelineKey;
		appliedTimelineRef.current = timelineKey;
		if (forceSeek) {
			settlingTimelineRef.current =
				state.pauseReason === "seek" ? timelineKey : null;
			seekedTimelineRef.current = null;
			seekSettlingUntilRef.current =
				state.pauseReason === "seek" ? performance.now() + 2_500 : 0;
		}
		if (
			forceSeek &&
			syncplayMediaLoadIsReady(
				readyItemIdRef.current,
				readyLoadIdRef.current,
				item.Id,
				mediaLoadIdRef.current,
				video,
			)
		) {
			playerDebug("reasserting readiness for new timeline", {
				groupId: state.id,
				itemId: item.Id,
				generation: state.mediaGeneration,
				timelineRevision: state.timelineRevision,
			});
			void acknowledgeMediaReady(
				video,
				mediaLoadIdRef.current,
				"authoritative timeline changed",
			);
		}
		const roomRate = state.playbackRate ?? 1;
		const apply = () => {
			const now = syncplayServerNow();
			const timeline = syncplayTimelineTarget(state, now);
			const error = video.currentTime - timeline.position;
			if (timeline.shouldPlay && !syncplayMediaIsReady(video)) {
				video.playbackRate = roomRate;
				return;
			}
			applyingSyncRef.current = true;
			const shouldSeek = forceSeek || Math.abs(error) > 2;
			if (shouldSeek) video.currentTime = timeline.position;
			const correction =
				timeline.shouldPlay && !shouldSeek && Math.abs(error) > 0.25
					? Math.max(0.95, Math.min(1.05, 1 - error / 12))
					: 1;
			video.playbackRate = roomRate * correction;
			if (timeline.shouldPlay && video.paused) startSyncedPlayback(video);
			if (!timeline.shouldPlay && !video.paused) {
				suppressSyncPauseRef.current = true;
				video.pause();
			}
			window.setTimeout(() => {
				applyingSyncRef.current = false;
			}, 0);
			forceSeek = false;
		};
		apply();
		const interval = window.setInterval(apply, 1000);
		const startsAt = state.effectiveAt ?? state.updatedAt;
		const startDelay = Math.max(0, (startsAt - syncplayServerNow()) * 1000);
		const startTimer = window.setTimeout(apply, startDelay + 20);
		return () => {
			window.clearInterval(interval);
			window.clearTimeout(startTimer);
		};
	}, [
		syncplayActive,
		item.Id,
		syncplayServerNow,
		cancelPendingBufferingReport,
		acknowledgeMediaReady,
		startSyncedPlayback,
	]);

	useEffect(() => {
		const source = info?.source;
		const sourceId = source?.Id;
		if (!sourceId || localPlayback) return;
		let active = true;
		let timer: number | undefined;
		const expiresIn = Math.max(30, source.accessExpiresIn ?? 15 * 60);
		const schedule = (delay: number) => {
			timer = window.setTimeout(renew, delay);
		};
		const renew = async () => {
			if (!active || sourceRef.current?.Id !== sourceId) return;
			try {
				const refreshed = await refreshPlaybackAccess(
					session,
					item.Id,
					sourceId,
					source.sessionId,
					source.playbackAccessMode,
					source.playbackLeaseToken,
				);
				if (!active || sourceRef.current?.Id !== sourceId) return;
				if (
					source.playbackAccessMode === "lease-v1" &&
					refreshed.playbackAccessMode === "lease-v1"
				) {
					const nextSource = {
						...source,
						accessExpiresIn: refreshed.expiresIn,
					};
					sourceRef.current = nextSource;
					setInfo((previous) => {
						if (!previous || previous.source?.Id !== sourceId) return previous;
						return { ...previous, source: nextSource };
					});
					return;
				}
				if (!refreshed.ticket) {
					schedule(30_000);
					return;
				}
				const video = videoRef.current;
				if (video && Number.isFinite(video.currentTime)) {
					resumeTimeRef.current = video.currentTime;
					resumePlayingRef.current = !video.paused;
				}
				const nextSource = {
					...source,
					url: playbackUrlWithAccess(source, refreshed.ticket),
					accessExpiresIn: refreshed.expiresIn,
				};
				sourceRef.current = nextSource;
				setInfo((previous) => {
					if (!previous || previous.source?.Id !== sourceId) return previous;
					return { ...previous, source: nextSource };
				});
				setUrl(nextSource.url);
			} catch {
				if (active) schedule(30_000);
			}
		};
		schedule(Math.max(15_000, (expiresIn - 60) * 1000));
		return () => {
			active = false;
			if (timer !== undefined) window.clearTimeout(timer);
		};
	}, [info?.source, item.Id, localPlayback, session]);

	// Recovery depends on the selected audio track. Updating that callback must
	// not reload the current URL before the replacement stream is negotiated.
	const onHlsError = useEffectEvent(handleHlsError);
	useEffect(() => {
		const video = videoRef.current;
		if (!video || !url) return;
		const loadId = ++mediaLoadIdRef.current;
		let active = true;
		mediaLoadActiveRef.current = false;
		setBufferedRanges({ itemId: item.Id, loadId, ranges: [] });
		clearMediaWaitTimers();
		readyItemIdRef.current = null;
		readyLoadIdRef.current = null;
		readyPresenceKeyRef.current = null;
		seekedTimelineRef.current = null;
		setBuffering(true);
		setDebugStats({
			manifestParsed: false,
			fragmentsRequested: 0,
			fragmentsBuffered: 0,
			lastRequest: safePlayerUrl(url),
			lastFragment: "",
			lastHlsError: "",
			lastMediaErrorCode: "",
		});
		hlsRecoveryUsedRef.current = false;
		clearMediaSession(video, hlsRef.current);
		hlsRef.current = null;
		const sourceId = sourceRef.current?.Id;
		const groupState = syncplayStateRef.current;
		if (groupState?.itemId === item.Id) {
			bufferedRef.current = true;
			void syncplayApiRef.current
				.presence(
					true,
					true,
					groupState.mediaGeneration ?? 0,
					groupState.timelineRevision ?? groupState.revision,
				)
				.catch(() => undefined);
		}
		mediaLoadActiveRef.current = true;
		const isCurrentLoad = () =>
			active && mediaLoadActiveRef.current && mediaLoadIdRef.current === loadId;
		const boundStartup = initialStartupSourceRef.current;
		const startup =
			boundStartup?.source === sourceRef.current
				? boundStartup?.attempt
				: undefined;
		if (startup) mediaStartupRef.current = startup;
		const isHls = /\.m3u8(?:\?|$)/i.test(url);
		const useHlsJs = isHls && shouldUseHlsJs() && Hls.isSupported();
		startup?.observe(
			video,
			useHlsJs ? "hls.js" : isHls ? "native HLS" : "native media",
			isCurrentLoad,
		);
		// Native HLS and hls.js can add a second subtitle track asynchronously.
		// Install the suppression listener before assigning src so the browser
		// cannot briefly select the stream's original captions.
		disableNativeSubtitleTracks(video, nativeSubtitleTrackRef.current?.track);
		const position = savedPositionSeconds;
		const onMetadata = () => {
			void (async () => {
				if (!isCurrentLoad()) return;
				const mediaReady = acknowledgeMediaReady(video, loadId, "loadedmetadata");
				disableNativeSubtitleTracks(video, nativeSubtitleTrackRef.current?.track);
				const currentGroupState = syncplayStateRef.current;
				const syncplayApi = syncplayApiRef.current;
				if (currentGroupState?.itemId === item.Id) {
					const timeline = syncplayTimelineTarget(
						currentGroupState,
						syncplayApi.serverNow(),
					);
					applyingSyncRef.current = true;
					if (
						Number.isFinite(timeline.position) &&
						timeline.position < video.duration
					)
						video.currentTime = timeline.position;
					if (timeline.shouldPlay && mediaReady) startSyncedPlayback(video);
					else if (!video.paused) {
						suppressSyncPauseRef.current = true;
						video.pause();
					}
					window.setTimeout(() => {
						applyingSyncRef.current = false;
					}, 0);
					return;
				}
				if (currentGroupState) return;
				const mediaDuration = Number.isFinite(video.duration) ? video.duration : 0;
				const negotiatedPosition = sourceRef.current?.startPositionSeconds ?? 0;
				const requestedPosition =
					resumeTimeRef.current ??
					(negotiatedPosition > 0 ? negotiatedPosition : position);
				if (
					Number.isFinite(requestedPosition) &&
					requestedPosition > 0 &&
					(!mediaDuration || requestedPosition < mediaDuration)
				) {
					playerDebug("native initial position", {
						requestedPosition,
						mode: sourceRef.current?.mode,
						sessionId: sourceRef.current?.sessionId,
						duration: mediaDuration,
					});
					video.currentTime = requestedPosition;
				}
				resumeTimeRef.current = null;
				setDuration(mediaDuration > 0 ? mediaDuration : knownDuration);
				const shouldPlay = resumePlayingRef.current ?? true;
				resumePlayingRef.current = null;
				if (shouldPlay) void Promise.resolve(video.play()).catch(() => undefined);
			})();
		};
		const onTextTrackAdded = () =>
			disableNativeSubtitleTracks(video, nativeSubtitleTrackRef.current?.track);
		const onBufferedMetadata = () => updateBufferedRanges(video, loadId);
		const suppressHlsSubtitles = () => {
			const hls = hlsRef.current;
			if (hls) {
				hls.subtitleDisplay = false;
				hls.subtitleTrack = -1;
			}
			disableNativeSubtitleTracks(video, nativeSubtitleTrackRef.current?.track);
		};
		const textTracks = video.textTracks;
		const onCanPlay = () => {
			if (!isCurrentLoad()) return;
			const mediaReady = acknowledgeMediaReady(video, loadId, "canplay");
			if (
				mediaReady &&
				video.paused &&
				syncplayStateWantsPlaying(syncplayStateRef.current, item.Id) &&
				!suppressSyncPlayRef.current
			)
				startSyncedPlayback(video);
			playerDebug("media canplay", {
				readyState: video.readyState,
				networkState: video.networkState,
				buffered: video.buffered.length,
			});
		};
		const onPlaying = () => {
			if (!isCurrentLoad()) return;
			acknowledgeMediaReady(video, loadId, "playing");
			playerDebug("media first playable signal", {
				readyState: video.readyState,
				networkState: video.networkState,
				currentTime: video.currentTime,
			});
		};
		const onMediaError = () => {
			if (!isCurrentLoad()) return;
			const mediaErrorCode = video.error?.code;
			setDebugStats((previous) => ({
				...previous,
				lastMediaErrorCode:
					mediaErrorCode == null ? "unknown" : String(mediaErrorCode),
			}));
			playerDebug("media error", {
				readyState: video.readyState,
				networkState: video.networkState,
				nativeErrorCode: mediaErrorCode,
				message: video.error?.message,
				bufferedSeconds: videoBufferedSecondsAhead(video),
				mode: sourceRef.current?.mode,
				sessionId: sourceRef.current?.sessionId,
			});
		};
		video.addEventListener("loadedmetadata", onMetadata, { once: true });
		video.addEventListener("loadedmetadata", onBufferedMetadata);
		video.addEventListener("canplay", onCanPlay);
		video.addEventListener("playing", onPlaying);
		const onProgress = () => {
			updateBufferedRanges(video, loadId);
			acknowledgeMediaReady(video, loadId, "progress");
		};
		const onTimeUpdate = () => {
			updateBufferedRanges(video, loadId);
			acknowledgeMediaReady(video, loadId, "timeupdate");
		};
		video.addEventListener("progress", onProgress);
		video.addEventListener("timeupdate", onTimeUpdate);
		video.addEventListener("error", onMediaError);
		video.addEventListener("canplay", onTextTrackAdded);
		video.addEventListener("playing", onTextTrackAdded);
		video.addEventListener("progress", onTextTrackAdded);
		video.addEventListener("timeupdate", onTextTrackAdded);
		if (typeof textTracks.addEventListener === "function")
			textTracks.addEventListener("addtrack", onTextTrackAdded);
		if (useHlsJs) {
			const source = sourceRef.current;
			const requestedStart = source?.startPositionSeconds ?? 0;
			const workerStart = source?.actualStartPositionSeconds ?? 0;
			const sourceDuration = source?.durationSeconds ?? knownDuration;
			// The seekable playlist begins at zero even when the worker starts later.
			// Fetch its first segment, then let loadedmetadata seek to the exact resume
			// point. Room timelines and a newer local seek still own their starts.
			const useWorkerStart =
				!groupState &&
				!!source?.sessionId &&
				Number.isFinite(workerStart) &&
				workerStart > 0 &&
				workerStart <= requestedStart &&
				requestedStart < sourceDuration &&
				(resumeTimeRef.current === null ||
					resumeTimeRef.current === requestedStart);
			const hls = new Hls({
				...HLS_TEXT_TRACK_CONFIG,
				...(useWorkerStart ? { startPosition: workerStart } : {}),
			});
			hlsRef.current = hls;
			suppressHlsSubtitles();
			hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, suppressHlsSubtitles);
			hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, suppressHlsSubtitles);
			hls.on(Hls.Events.SUBTITLE_TRACK_LOADED, suppressHlsSubtitles);
			hls.on(Hls.Events.MANIFEST_PARSED, () => {
				if (!isCurrentLoad()) return;
				playerDebug("HLS manifest parsed", { url, mode: sourceRef.current?.mode });
				setDebugStats((previous) => ({ ...previous, manifestParsed: true }));
				setError("");
			});
			hls.on(Hls.Events.FRAG_LOADING, (_event, data) => {
				if (!isCurrentLoad()) return;
				setDebugStats((previous) => ({
					...previous,
					fragmentsRequested: previous.fragmentsRequested + 1,
					lastRequest: safePlayerUrl(data.frag?.url),
				}));
			});
			hls.on(Hls.Events.FRAG_BUFFERED, (_event, data) => {
				if (!isCurrentLoad()) return;
				playerDebug("HLS fragment buffered", {
					url: data.frag?.url,
					currentTime: video.currentTime,
				});
				setDebugStats((previous) => ({
					...previous,
					fragmentsBuffered: previous.fragmentsBuffered + 1,
					lastFragment: safePlayerUrl(data.frag?.url),
				}));
				updateBufferedRanges(video, loadId);
				acknowledgeMediaReady(video, loadId, "HLS fragment buffered");
			});
			hls.on(Hls.Events.ERROR, (_event, data) => {
				playerDebug(data.fatal ? "HLS fatal error" : "HLS error", {
					type: data.type,
					details: data.details,
					fatal: data.fatal,
					responseCode: data.response?.code,
					url: data.url,
					bufferedSeconds: videoBufferedSecondsAhead(video),
					mode: sourceRef.current?.mode,
					sessionId: sourceRef.current?.sessionId,
				});
				setDebugStats((previous) => ({
					...previous,
					lastHlsError: `${data.type}/${data.details}${data.fatal ? " (fatal)" : ""}`,
				}));
				if (!isCurrentLoad() || !data.fatal) return;
				onHlsError(hls, data, loadId, sourceId);
			});
			hls.loadSource(url);
			hls.attachMedia(video);
		} else {
			video.src = url;
			video.load();
		}
		return () => {
			active = false;
			startup?.finish("replaced");
			if (mediaStartupRef.current === startup) mediaStartupRef.current = undefined;
			if (mediaLoadIdRef.current === loadId) mediaLoadActiveRef.current = false;
			clearMediaWaitTimers();
			video.removeEventListener("loadedmetadata", onMetadata);
			video.removeEventListener("loadedmetadata", onBufferedMetadata);
			video.removeEventListener("progress", onProgress);
			video.removeEventListener("timeupdate", onTimeUpdate);
			video.removeEventListener("canplay", onCanPlay);
			video.removeEventListener("playing", onPlaying);
			video.removeEventListener("error", onMediaError);
			video.removeEventListener("canplay", onTextTrackAdded);
			video.removeEventListener("playing", onTextTrackAdded);
			video.removeEventListener("progress", onTextTrackAdded);
			video.removeEventListener("timeupdate", onTextTrackAdded);
			if (typeof textTracks.removeEventListener === "function")
				textTracks.removeEventListener("addtrack", onTextTrackAdded);
			if (hlsRef.current) {
				hlsRef.current.destroy();
				hlsRef.current = null;
			}
		};
	}, [
		clearMediaWaitTimers,
		acknowledgeMediaReady,
		startSyncedPlayback,
		updateBufferedRanges,
		url,
		item.Id,
		savedPositionSeconds,
		knownDuration,
		info?.source?.Id,
		info?.source?.sessionId,
		info?.source?.mode,
	]);

	useEffect(() => {
		if (!metadataSourceId || localPlayback) return;
		const controller = new AbortController();
		const { signal } = controller;
		const scope = { session, itemId: item.Id, sourceId: metadataSourceId };
		const publish = (metadata: Pick<SourceMetadata, "markers" | "trickplay">) => {
			if (signal.aborted || sourceRef.current?.Id !== metadataSourceId) return;
			setSourceMetadata((previous) => ({
				...(previous?.session === session &&
				previous.itemId === scope.itemId &&
				previous.sourceId === metadataSourceId
					? previous
					: scope),
				...metadata,
			}));
		};

		// These are display metadata, not prerequisites for attaching media.
		// Keeping them outside the transport state avoids a reload on arrival.
		void getPlaybackMarkers(session, item.Id, metadataSourceId, signal)
			.then((markers) => publish({ markers }))
			.catch(() => undefined);
		void getTrickplayInfo(session, item.Id, metadataSourceId, signal)
			.then((trickplay) => {
				if (trickplay) publish({ trickplay });
			})
			.catch(() => undefined);
		return () => controller.abort();
	}, [item.Id, localPlayback, metadataSourceId, session]);

	useEffect(() => {
		return () => releaseSyncplayPresence("item exit");
	}, [item.Id, releaseSyncplayPresence]);

	useEffect(() => {
		const video = videoRef.current;
		if (!video) return;
		// A detached video can still respond to the browser’s media controls.
		return () => clearMediaSession(video);
	}, []);

	useEffect(() => {
		if (videoRef.current) videoRef.current.volume = volume;
	}, [volume]);

	const needsSubtitleOverlay = style.renderer === "overlay" || Boolean(floating);
	useEffect(() => {
		if (!needsSubtitleOverlay || !subtitleTrackUrl) return;
		const controller = new AbortController();
		void fetch(subtitleTrackUrl, {
			cache: "no-store",
			credentials: localPlayback ? "omit" : "include",
			signal: controller.signal,
		})
			.then(async (response) => {
				if (!response.ok) throw new Error("Subtitle request failed.");
				const text = await response.text();
				if (!controller.signal.aborted)
					setSubtitleCueData({ url: subtitleTrackUrl, cues: parseWebVttCues(text) });
			})
			.catch(() => {
				if (!controller.signal.aborted)
					setSubtitleCueData({ url: subtitleTrackUrl, cues: [] });
			});
		return () => controller.abort();
	}, [localPlayback, needsSubtitleOverlay, subtitleTrackUrl]);

	useEffect(() => {
		const timer = window.setInterval(() => {
			const video = videoRef.current;
			reportCurrentProgress(video);
			if (video && !video.paused) viewerControlRef.current?.sendState();
		}, 10_000);
		const flushOnLifecycle = () => reportCurrentProgress(videoRef.current);
		const handleVisibility = () => {
			if (document.visibilityState === "hidden") flushOnLifecycle();
		};
		window.addEventListener("pagehide", flushOnLifecycle);
		document.addEventListener("visibilitychange", handleVisibility);
		return () => {
			window.clearInterval(timer);
			flushOnLifecycle();
			window.removeEventListener("pagehide", flushOnLifecycle);
			document.removeEventListener("visibilitychange", handleVisibility);
		};
	}, [reportCurrentProgress]);

	useEffect(() => {
		if (!settingsOpen && !trackMenu) return;
		const closeMenus = (event: PointerEvent) => {
			const target = event.target as Element | null;
			if (target?.closest("[data-player-context], [data-player-context-trigger]"))
				return;
			suppressNextClickRef.current = true;
			setSettingsOpen(false);
			setTrackMenu(null);
		};
		document.addEventListener("pointerdown", closeMenus);
		return () => document.removeEventListener("pointerdown", closeMenus);
	}, [settingsOpen, trackMenu]);

	useLayoutEffect(() => {
		const toolbar = toolbarRef.current;
		const player = playerRef.current;
		if ((!settingsOpen && !trackMenu) || minimized || !toolbar || !player) return;

		const updatePanelSpace = () => {
			const top = Math.max(0, player.getBoundingClientRect().top);
			const space = Math.max(0, toolbar.getBoundingClientRect().top - top);
			toolbar.style.setProperty("--player-panel-space", `${space}px`);
		};
		updatePanelSpace();
		const observer =
			typeof ResizeObserver === "undefined"
				? null
				: new ResizeObserver(updatePanelSpace);
		observer?.observe(toolbar);
		observer?.observe(player);
		window.addEventListener("resize", updatePanelSpace);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", updatePanelSpace);
			toolbar.style.removeProperty("--player-panel-space");
		};
	}, [minimized, settingsOpen, trackMenu]);

	useEffect(
		() => () => {
			if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
			if (bufferingTimerRef.current !== undefined)
				window.clearTimeout(bufferingTimerRef.current);
			bufferingTimerRef.current = undefined;
			clearMediaWaitTimers();
			mediaLoadActiveRef.current = false;
			bufferingEpochRef.current += 1;
			if (videoClickTimerRef.current)
				window.clearTimeout(videoClickTimerRef.current);
		},
		[clearMediaWaitTimers],
	);

	useEffect(() => {
		if (minimized) return;
		const { documentElement, body } = document;
		const previousDocumentOverflow = documentElement.style.overflow;
		const previousBodyOverflow = body.style.overflow;
		documentElement.style.overflow = "hidden";
		body.style.overflow = "hidden";

		return () => {
			documentElement.style.overflow = previousDocumentOverflow;
			body.style.overflow = previousBodyOverflow;
		};
	}, [minimized]);

	useEffect(() => {
		const player = fullscreenHostRef?.current ?? playerRef.current;
		const syncFullscreenState = () =>
			setIsFullscreen(document.fullscreenElement === player);
		document.addEventListener("fullscreenchange", syncFullscreenState);
		syncFullscreenState();
		return () => {
			document.removeEventListener("fullscreenchange", syncFullscreenState);
			if (!fullscreenHostRef && document.fullscreenElement === player)
				exitFullscreenSafely();
		};
	}, [fullscreenHostRef]);

	useEffect(() => {
		const video = videoRef.current;
		if (!video) return;
		setPipSupported(
			desktopPip
				? typeof (video as CapturableVideo).captureStream === "function"
				: Boolean(
						document.pictureInPictureEnabled &&
						typeof video.requestPictureInPicture === "function",
					),
		);
		if (desktopPip) return;
		const onEnter = () => setIsPictureInPicture(true);
		const onLeave = () => setIsPictureInPicture(false);
		video.addEventListener("enterpictureinpicture", onEnter);
		video.addEventListener("leavepictureinpicture", onLeave);
		return () => {
			video.removeEventListener("enterpictureinpicture", onEnter);
			video.removeEventListener("leavepictureinpicture", onLeave);
			if (document.pictureInPictureElement === video)
				void document.exitPictureInPicture().catch(() => undefined);
		};
	}, [desktopPip]);

	const scheduleControlsAutoHide = useCallback(() => {
		if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
		controlsTimerRef.current = window.setTimeout(() => {
			if (!settingsOpen && !trackMenu) setControlsVisible(false);
		}, 2500);
	}, [settingsOpen, trackMenu]);
	const showControls = useCallback(() => {
		setControlsVisible(true);
		scheduleControlsAutoHide();
	}, [scheduleControlsAutoHide]);
	useEffect(() => {
		scheduleControlsAutoHide();
	}, [scheduleControlsAutoHide]);
	function seekPlayback(target: number) {
		const video = videoRef.current;
		const source = sourceRef.current;
		if (!video || !source) return;
		const mediaDuration =
			Number.isFinite(video.duration) && video.duration > 0
				? video.duration
				: duration || knownDuration;
		const boundedTarget = Math.max(0, Math.min(mediaDuration || target, target));
		playerDebug("native media seek", {
			target: boundedTarget,
			currentTime: video.currentTime,
			readyState: video.readyState,
			networkState: video.networkState,
			buffered: video.buffered.length,
			mode: source.mode,
			sessionId: source.sessionId,
		});
		video.currentTime = boundedTarget;
		setError("");
	}
	function togglePlay() {
		const video = videoRef.current;
		if (!video || (syncplay.active && !syncplay.canControl)) return;
		playerDebug("toggle play", {
			paused: video?.paused,
			currentTime: video?.currentTime,
			canControl: syncplay.canControl,
			groupId: syncplay.active?.id,
		});
		if (syncplay.active) {
			void syncplay
				.command({
					action: video.paused ? "play" : "pause",
					itemId: item.Id,
					position: video.currentTime,
					playing: video.paused,
				})
				.catch(() => undefined);
			return;
		}
		if (video.paused) void video.play().catch(() => undefined);
		else video.pause();
	}
	useDesktopPlayback(
		"video",
		Boolean(url),
		playing,
		{
			toggle: nextUpCanPlay && !playbackPending && !error ? togglePlay : undefined,
			next: nextUpCanPlay && nextItem ? () => void playNext() : undefined,
		},
		[item.SeriesName, item.Name].filter(Boolean).join(" · "),
	);

	function returnFromDesktopPip() {
		window.focus();
		if (minimized && onExpand) {
			// Keep the floating session alive until the full player route is visible.
			returnFromPipAfterExpand.current = true;
			onExpand();
			return;
		}
		closeDesktopPip();
		playerRef.current?.focus({ preventScroll: true });
	}

	function toggleFullscreen() {
		closeDesktopPip();
		if (videoClickTimerRef.current) {
			window.clearTimeout(videoClickTimerRef.current);
			videoClickTimerRef.current = null;
		}
		const fullscreenTarget = fullscreenHostRef?.current ?? playerRef.current;
		if (document.fullscreenElement) {
			exitFullscreenSafely();
		} else {
			void fullscreenTarget?.requestFullscreen?.();
		}
	}
	function togglePictureInPicture() {
		const video = videoRef.current;
		if (desktopPip) {
			setPipUnavailable(false);
			if (floating) {
				closeDesktopPip();
			} else if (
				video &&
				!document.fullscreenElement &&
				!document.documentElement.hasAttribute("data-zenstream-fullscreen") &&
				!openDesktopPip(video, item.Name)
			) {
				setPipUnavailable(true);
			}
			return;
		}
		if (!video || !document.pictureInPictureEnabled) {
			setError(t("pictureInPictureUnavailable"));
			return;
		}
		if (document.pictureInPictureElement === video) {
			void document
				.exitPictureInPicture()
				.catch(() => setError(t("pictureInPictureUnavailable")));
			return;
		}
		void video
			.requestPictureInPicture()
			.catch(() => setError(t("pictureInPictureUnavailable")));
	}
	function handleVideoPointerDown(event: React.PointerEvent<HTMLVideoElement>) {
		if (event.pointerType !== "touch") return;
		touchVideoInteractionRef.current = true;
		event.stopPropagation();
		if (controlsVisible) {
			if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
			setControlsVisible(false);
		} else {
			showControls();
		}
	}
	function handleVideoClick() {
		if (minimized) {
			togglePlay();
			return;
		}
		if (touchVideoInteractionRef.current) {
			touchVideoInteractionRef.current = false;
			return;
		}
		playerRef.current?.focus({ preventScroll: true });
		if (videoClickTimerRef.current)
			window.clearTimeout(videoClickTimerRef.current);
		videoClickTimerRef.current = window.setTimeout(() => {
			videoClickTimerRef.current = null;
			togglePlay();
		}, 250);
	}
	function handlePlay() {
		if (
			localPlayback ||
			!watchHistoryLoaded ||
			!watchHistoryEnabled ||
			!item.UserData?.Played ||
			clearedPlayedRef.current
		)
			return;
		clearedPlayedRef.current = true;
		void setPlayed(session, item.Id, false)
			.then(() => onPlayedChange?.(false))
			.catch(() => {
				clearedPlayedRef.current = false;
			});
	}
	function seek(delta: number) {
		const video = videoRef.current;
		if (!video) return;
		const previewTarget =
			seekPreviewRef.current?.itemId === item.Id
				? seekPreviewRef.current.value
				: video.currentTime;
		seekTo(previewTarget + delta);
	}
	function mediaDurationSeconds() {
		const mediaDuration = videoRef.current?.duration;
		if (
			mediaDuration != null &&
			Number.isFinite(mediaDuration) &&
			mediaDuration > 0
		)
			return mediaDuration;
		return duration > 0 ? duration : knownDuration;
	}
	function seekTo(target: number) {
		if (!videoRef.current) return;
		const mediaDuration = mediaDurationSeconds();
		const boundedTarget = Math.max(
			0,
			Math.min(mediaDuration > 0 ? mediaDuration : Infinity, target),
		);
		stageSeek(boundedTarget);
		commitPendingSeek();
	}
	function stageSeek(target: number) {
		const video = videoRef.current;
		if (!video) return;
		const preview = { itemId: item.Id, value: target };
		if (syncplay.active) {
			if (syncplay.canControl) {
				seekPreviewRef.current = preview;
				setSeekPreview(preview);
			}
			return;
		}
		// Keep slider movement visual-only until release. The backend owns the
		// logical HLS timeline; native media seeking requests its segment.
		seekPreviewRef.current = preview;
		setSeekPreview(preview);
	}
	function commitPendingSeek() {
		const pending = seekPreviewRef.current;
		const video = videoRef.current;
		if (!pending || pending.itemId !== item.Id || !video) return;
		const target = pending.value;
		if (!syncplay.active) {
			// Keep the selected value rendered until the media element confirms the
			// native seek. Clearing it here makes a paused slider jump back to the
			// old currentTime for one render, which is especially visible during
			// repeated or reverse seeks.
			setCurrentTime(target);
			seekPlayback(target);
			return;
		}
		if (!syncplay.canControl) return;
		cancelPendingBufferingReport("local seek committed");
		seekPreviewRef.current = null;
		setSeekPreview(null);
		const room = syncplayStateRef.current;
		const shouldResume = Boolean(
			room?.playbackState === "playing" || room?.resumeWhenReady,
		);
		void syncplay
			.command({
				action: "seek",
				itemId: item.Id,
				position: target,
				playing: shouldResume,
			})
			.catch(() => undefined);
	}
	function commitTimelineSeek(value: string) {
		stageSeek(Number(value));
		commitPendingSeek();
	}
	function prepareSourceSwitch(source: MediaSource, reason: string) {
		const previous = sourceRef.current;
		if (
			playbackUrl(source) === url &&
			previous &&
			source.Id === previous.Id &&
			source.sessionId === previous.sessionId &&
			source.mode === previous.mode
		) {
			// React retains the current media element when negotiation returns the same stream.
			setBuffering(false);
			return;
		}
		const video = videoRef.current;
		// A second switch can arrive before the first stream has metadata.
		// Keep its pending seek and play state until the replacement is ready.
		if (video && !syncplay.active && resumeTimeRef.current === null) {
			resumePlayingRef.current = !video.paused;
			resumeTimeRef.current = Number.isFinite(video.currentTime)
				? video.currentTime
				: currentTime;
		}
		invalidateMediaLoad(reason);
	}
	function chooseQuality(value: string) {
		if (localPlayback) return;
		// The route owns startup until a source is ready. Do not race the
		// initial negotiation (or its explicit Retry) from the quality menu.
		if (deferPlaybackNegotiation && !info?.source) return;
		setError("");
		setBuffering(true);
		setDuration(knownDuration);
		setQuality(value);
		dismissMenus();
		const bitrate = Number(value);
		const request = ++qualityRequestRef.current;
		let pendingSessionId: string | undefined;
		getPlaybackInfo(session, item.Id, {
			viewerControl: "socket-v1",
			...(bitrate ? { maxStreamingBitrate: bitrate } : {}),
			sourceId: info?.source?.Id,
			audioStreamId: audio ? Number(audio) : undefined,
			// Subtitles are rendered by the custom VTT overlay; never ask the server
			// to encode them into the video stream.
		})
			.then(async (playback) => {
				pendingSessionId = playback.sessionId;
				if (request !== qualityRequestRef.current) {
					if (pendingSessionId && pendingSessionId !== info?.source?.sessionId)
						await cancelPlaybackSession(session, pendingSessionId).catch(
							() => undefined,
						);
					return;
				}
				if (playback.sessionId && playback.source?.sessionState === "starting") {
					const status = await waitForPlaybackReady(session, playback.sessionId);
					playerDebug("quality HLS session ready", {
						sessionId: status.sessionId,
						mode: playback.source.mode,
						playlistReady: status.playlistReady,
						segmentCount: status.segmentCount,
					});
					playback.source.sessionState = "ready";
				}
				const parsed = playbackStreams(playback);
				const source = preserveTrickplay(parsed.source, info?.source);
				if (!source)
					throw new Error("The server did not return a playback source.");
				prepareSourceSwitch(source, "quality changed");
				sourceRef.current = source;
				fallbackUsedRef.current = source?.mode === "video-transcode";
				setInfo((previous) => ({
					...parsed,
					source,
					itemId: item.Id,
					qualities: previous?.qualities ?? parsed.qualities,
				}));
				setUrl(playbackUrl(source));
			})
			.catch((error) => {
				if (pendingSessionId && pendingSessionId !== info?.source?.sessionId)
					void cancelPlaybackSession(session, pendingSessionId).catch(
						() => undefined,
					);
				playerDebug("quality change failed", {
					error: error instanceof Error ? error.message : String(error),
				});
				if (request === qualityRequestRef.current) {
					setBuffering(false);
					setError("This quality could not be loaded.");
				}
			});
	}
	function chooseTrack(kind: "audio" | "subtitle", value: string) {
		dismissMenus();
		if (kind === "subtitle") {
			const changed = subtitle !== value;
			if (value || subtitle)
				lastSubtitleRef.current = { itemId: item.Id, value: value || subtitle };
			setSubtitleSelection({ itemId: item.Id, value });
			if (changed) setSubtitleCueData(undefined);
			return;
		}
		const nextAudio = value;
		if (!info?.source) return;
		const request = ++qualityRequestRef.current;
		let pendingSessionId: string | undefined;
		setBuffering(true);
		setError("");
		getPlaybackInfo(session, item.Id, {
			viewerControl: "socket-v1",
			sourceId: info.source.Id,
			audioStreamId: nextAudio ? Number(nextAudio) : undefined,
		})
			.then(async (playback) => {
				pendingSessionId = playback.sessionId;
				if (request !== qualityRequestRef.current) {
					if (pendingSessionId && pendingSessionId !== info.source?.sessionId)
						await cancelPlaybackSession(session, pendingSessionId).catch(
							() => undefined,
						);
					return;
				}
				if (playback.sessionId && playback.source?.sessionState === "starting") {
					const status = await waitForPlaybackReady(session, playback.sessionId);
					playerDebug("audio HLS session ready", {
						sessionId: status.sessionId,
						mode: playback.source.mode,
						playlistReady: status.playlistReady,
						segmentCount: status.segmentCount,
					});
					playback.source.sessionState = "ready";
				}
				const parsed = playbackStreams(playback);
				const source = preserveTrickplay(parsed.source, info.source);
				if (!source) throw new Error("The server did not return a media source.");
				prepareSourceSwitch(source, "audio track changed");
				setAudio(nextAudio);
				sourceRef.current = source;
				fallbackUsedRef.current = source.mode === "video-transcode";
				setInfo((previous) => ({
					...parsed,
					source,
					itemId: item.Id,
					qualities: previous?.qualities ?? parsed.qualities,
				}));
				setUrl(playbackUrl(source));
			})
			.catch(() => {
				if (pendingSessionId && pendingSessionId !== info.source?.sessionId)
					void cancelPlaybackSession(session, pendingSessionId).catch(
						() => undefined,
					);
				if (request === qualityRequestRef.current) {
					setBuffering(false);
					setError("This track could not be loaded.");
				}
			});
	}
	function toggleSubtitles() {
		const subtitles = info?.subtitles ?? [];
		if (subtitles.length === 0) return;
		if (subtitle) {
			chooseTrack("subtitle", "");
			return;
		}
		const previous = lastSubtitleRef.current;
		const remembered = subtitles.find(
			(track) =>
				String(track.Index) ===
				(previous?.itemId === item.Id ? previous.value : initialSubtitle),
		);
		chooseTrack(
			"subtitle",
			remembered ? String(remembered.Index) : String(subtitles[0].Index),
		);
	}
	function openTrackMenu(kind: "audio" | "subtitle") {
		if (kind === "audio" && (info?.audio.length ?? 0) < 2) return;
		if (kind === "subtitle" && (info?.subtitles.length ?? 0) === 0) return;
		setSettingsOpen(false);
		setTrackMenu(kind);
	}
	function openQualitySettings() {
		if (localPlayback) return;
		setTrackMenu(null);
		setSettingsSection("quality");
		setSettingsOpen(true);
	}
	function changePlaybackSpeed(value: number) {
		if (!canChangeSpeed || value === speed) return;
		if (speedRoom) {
			void syncplayCommand({
				action: "speed",
				itemId: item.Id,
				playbackRate: value,
			}).catch(() => undefined);
		} else {
			setPersonalSpeed(value);
		}
	}
	function adjustPlaybackSpeed(direction: -1 | 1) {
		const currentIndex = speeds.indexOf(speed);
		const nextIndex = Math.max(
			0,
			Math.min(speeds.length - 1, currentIndex + direction),
		);
		changePlaybackSpeed(speeds[nextIndex]);
	}
	function adjustSubtitleOffset(direction: -1 | 1) {
		setOffset(
			(current) =>
				Math.round(Math.max(-5, Math.min(5, current + direction * 0.1)) * 10) / 10,
		);
	}
	function skip(marker: PlaybackMarker) {
		stageSeek(marker.end);
		commitPendingSeek();
	}
	function handlePlayerKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
		if ((event.target as Node).ownerDocument !== document) return;
		if (floating) {
			if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
			switch (event.key.toLowerCase()) {
				case "escape":
				case "p":
					event.preventDefault();
					returnFromDesktopPip();
					break;
				case "f":
					event.preventDefault();
					if (minimized) onExpand?.();
					toggleFullscreen();
					break;
			}
			return;
		}
		if (
			event.defaultPrevented ||
			event.nativeEvent.isComposing ||
			keyboardHelpOpen
		)
			return;
		if (minimized) {
			if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
			const key = event.key.toLowerCase();
			if (isHelpKey(event)) {
				event.preventDefault();
				openKeyboardHelp();
				return;
			}
			if (event.shiftKey) return;
			if (key === " " && (event.target as Element).closest("button,a")) return;
			if (key === " " || key === "k") {
				event.preventDefault();
				togglePlay();
			} else if (key === "t") {
				event.preventDefault();
				toggleTimeDisplay();
			} else if (key === "f") {
				event.preventDefault();
				onExpand?.();
			}
			return;
		}
		showControls();
		const target = event.target instanceof Element ? event.target : null;
		const key = event.key;
		if (!event.currentTarget.contains(document.activeElement)) return;
		if (key === "Escape") {
			if (trackMenu || settingsOpen) {
				event.preventDefault();
				dismissMenus();
			}
			return;
		}
		if (ownsRangeKey(target, key)) return;
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (
			target?.closest(
				"input:not([type=range]), textarea, select, [contenteditable=true], [data-player-context]",
			)
		)
			return;
		if (settingsOpen || trackMenu) return;

		const isHelpShortcut = isHelpKey(event);
		const isNextShortcut = key.toLowerCase() === "n" && event.shiftKey;
		const isSpeedShortcut = key === "<" || key === ">";
		if (event.shiftKey && !isHelpShortcut && !isNextShortcut && !isSpeedShortcut)
			return;
		const lowerKey = key.toLowerCase();
		const isIntroShortcut =
			lowerKey === SKIP_MARKER_SHORTCUTS.intro.toLowerCase();
		const repeatableKeys = [
			"ArrowLeft",
			"ArrowRight",
			"ArrowUp",
			"ArrowDown",
			"j",
			"J",
			"l",
			"L",
			"<",
			">",
			"[",
			"]",
		];
		if (event.repeat && !repeatableKeys.includes(key)) return;
		if (key === " " && target?.closest("button, [role='button']")) return;

		if (key === " " || (!event.shiftKey && lowerKey === "k")) {
			event.preventDefault();
			togglePlay();
		} else if (key === "ArrowLeft" || (!event.shiftKey && lowerKey === "j")) {
			event.preventDefault();
			seek(-10);
		} else if (key === "ArrowRight" || (!event.shiftKey && lowerKey === "l")) {
			event.preventDefault();
			seek(10);
		} else if (key === "ArrowUp" || key === "ArrowDown") {
			event.preventDefault();
			const direction = key === "ArrowUp" ? 1 : -1;
			if (!muted || direction > 0)
				setVideoVolume((muted ? 0 : volume) + direction * 0.05);
		} else if (!event.shiftKey && lowerKey === "m") {
			event.preventDefault();
			setVideoMuted(!muted);
		} else if (!event.shiftKey && lowerKey === "f") {
			event.preventDefault();
			toggleFullscreen();
		} else if (!event.shiftKey && lowerKey === "p" && pipSupported) {
			event.preventDefault();
			togglePictureInPicture();
		} else if (!event.shiftKey && lowerKey === "c" && info?.subtitles.length) {
			event.preventDefault();
			toggleSubtitles();
		} else if (
			!event.shiftKey &&
			lowerKey === "a" &&
			(info?.audio.length ?? 0) > 1
		) {
			event.preventDefault();
			openTrackMenu("audio");
		} else if (!event.shiftKey && lowerKey === "s" && info?.subtitles.length) {
			event.preventDefault();
			openTrackMenu("subtitle");
		} else if (!event.shiftKey && lowerKey === "q") {
			event.preventDefault();
			openQualitySettings();
		} else if (isSpeedShortcut) {
			event.preventDefault();
			adjustPlaybackSpeed(key === "<" ? -1 : 1);
		} else if ((key === "[" || key === "]") && style.renderer === "overlay") {
			event.preventDefault();
			adjustSubtitleOffset(key === "[" ? -1 : 1);
		} else if (/^[0-9]$/.test(key)) {
			const mediaDuration = mediaDurationSeconds();
			if (mediaDuration > 0) {
				event.preventDefault();
				seekTo((mediaDuration * Number(key)) / 10);
			}
		} else if (key === "Home" || key === "End") {
			const mediaDuration = mediaDurationSeconds();
			if (mediaDuration > 0) {
				event.preventDefault();
				seekTo(key === "Home" ? 0 : mediaDuration);
			}
		} else if (
			!skipMarkerDisabled &&
			(isIntroShortcut || lowerKey === SKIP_MARKER_SHORTCUTS.outro.toLowerCase())
		) {
			const marker = activeSkipMarker(
				isIntroShortcut ? markers?.intro : markers?.outro,
				currentTime,
			);
			if (marker) {
				event.preventDefault();
				skip(marker);
			}
		} else if (
			isNextShortcut &&
			nextUpVisible &&
			!nextUpDismissed &&
			nextUpCanPlay &&
			nextItem
		) {
			event.preventDefault();
			void playNext();
		} else if (isHelpShortcut) {
			event.preventDefault();
			openKeyboardHelp();
		} else if (!event.shiftKey && lowerKey === "t") {
			event.preventDefault();
			toggleTimeDisplay();
		}
	}
	function previewTimeline(event: React.PointerEvent<HTMLInputElement>) {
		if (!duration) return;
		const rect = event.currentTarget.getBoundingClientRect();
		const left = Math.max(
			0,
			Math.min(1, (event.clientX - rect.left) / rect.width),
		);
		const time = left * duration;
		const trickplay = currentMetadata?.trickplay;
		const source =
			activeSource && !activeSource.Trickplay && trickplay
				? {
						...activeSource,
						Trickplay: { [String(trickplay.frameWidth ?? 0)]: trickplay },
					}
				: activeSource;
		const preview = trickplayPreview(session, item.Id, source, time);
		if (preview) {
			setPreviewUnavailable(false);
			setTimelinePreview({
				time,
				left,
				...preview,
				itemId: item.Id,
				sourceId: source?.Id,
			});
		} else {
			setTimelinePreview(undefined);
			setPreviewUnavailable(false);
		}
	}

	const timeline = (
		<div className="relative mb-3 flex h-5 items-center">
			<div
				data-testid="player-timeline"
				className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded bg-white/20"
			>
				{duration > 0 &&
					displayedBufferedRanges.map(([start, end]) => (
						<span
							key={`${start}-${end}`}
							data-testid="player-buffered-range"
							className="absolute inset-y-0 bg-white/35"
							style={{
								left: `${(start / duration) * 100}%`,
								width: `${((end - start) / duration) * 100}%`,
							}}
						/>
					))}
				<span
					className="absolute inset-y-0 left-0 bg-violet-400"
					style={{
						width: `${duration > 0 ? (displayedCurrentTime / duration) * 100 : 0}%`,
					}}
				/>
				{markers?.intro && duration > 0 && (
					<span
						className="absolute inset-y-0 bg-violet-300/90"
						style={{
							left: `${(markers.intro.start / duration) * 100}%`,
							width: `${((markers.intro.end - markers.intro.start) / duration) * 100}%`,
						}}
					/>
				)}
				{markers?.outro && duration > 0 && (
					<span
						className="absolute inset-y-0 bg-violet-300/90"
						style={{
							left: `${(markers.outro.start / duration) * 100}%`,
							width: `${((markers.outro.end - markers.outro.start) / duration) * 100}%`,
						}}
					/>
				)}
			</div>
			<input
				aria-label="Seek"
				type="range"
				min="0"
				max={duration}
				step="0.1"
				value={Math.min(displayedCurrentTime, duration || displayedCurrentTime)}
				className="absolute inset-x-0 top-1/2 z-10 h-5 w-full -translate-y-1/2 cursor-pointer appearance-none bg-transparent accent-violet-300 [&::-moz-range-track]:bg-transparent [&::-webkit-slider-runnable-track]:bg-transparent"
				onPointerMove={previewTimeline}
				onPointerLeave={() => {
					setTimelinePreview(undefined);
					setPreviewUnavailable(false);
				}}
				onPointerDown={previewTimeline}
				onPointerUp={(event) => {
					// A focused slider commits on blur. Touch input may never focus it.
					if (document.activeElement === event.currentTarget)
						playerRef.current?.focus({ preventScroll: true });
					else commitTimelineSeek(event.currentTarget.value);
				}}
				onBlur={(event) => commitTimelineSeek(event.currentTarget.value)}
				onKeyUp={(event) => {
					if (ownsRangeKey(event.currentTarget, event.key))
						commitTimelineSeek(event.currentTarget.value);
				}}
				onInput={(event) => stageSeek(Number(event.currentTarget.value))}
				onChange={(event) => stageSeek(Number(event.target.value))}
			/>
			{timelinePreview?.itemId === item.Id &&
				timelinePreview.sourceId === activeSource?.Id && (
					<TrickplayBubble
						preview={timelinePreview}
						compact={minimized}
						onError={() => {
							setTimelinePreview(undefined);
							setPreviewUnavailable(true);
						}}
					/>
				)}
			{previewUnavailable && (
				<div className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 rounded bg-black/90 px-3 py-2 text-xs text-white/65">
					Preview unavailable
				</div>
			)}
		</div>
	);

	return (
		<div
			ref={playerRef}
			className={`${
				fullscreenHostRef
					? "absolute inset-0 h-full w-full"
					: "zenstream-window-viewport fixed inset-0 z-[200] h-[100dvh]"
			} overflow-hidden bg-black text-white ${floating || minimized || controlsVisible ? "cursor-default" : "cursor-none"}`}
			onPointerMove={showControls}
			onPointerDown={(event) => {
				showControls();
				if (event.target === event.currentTarget)
					event.currentTarget.focus({ preventScroll: true });
			}}
			onClickCapture={(event) => {
				if (!suppressNextClickRef.current) return;
				suppressNextClickRef.current = false;
				event.preventDefault();
				event.stopPropagation();
			}}
			style={minimized ? { containerType: "size" } : undefined}
			onKeyDown={handlePlayerKeyDown}
			tabIndex={0}
		>
			{!floating && keyboardHelpOpen && (
				<KeyboardHelp
					context={minimized ? "mini" : "video"}
					closeKeyboardHelp={closeKeyboardHelp}
					video={{
						pip: pipSupported,
						captions: Boolean(info?.subtitles.length),
						audio: (info?.audio.length ?? 0) > 1,
						quality: !localPlayback,
						overlay: style.renderer === "overlay",
						intro: Boolean(markers?.intro && !skipMarkerDisabled),
						outro: Boolean(markers?.outro && !skipMarkerDisabled),
						next: item.Type === "Episode" && Boolean(nextItem) && nextUpCanPlay,
						speed: canChangeSpeed,
					}}
				/>
			)}
			{style.renderer === "native" && (
				<style>{nativeSubtitleCueCss(style, minimized)}</style>
			)}
			<video
				ref={videoRef}
				className={`zenstream-video h-full w-full object-contain ${floating ? "pointer-events-none opacity-0" : ""}`}
				aria-hidden={floating ? true : undefined}
				crossOrigin={localPlayback ? "anonymous" : "use-credentials"}
				onPointerDown={minimized ? undefined : handleVideoPointerDown}
				playsInline
				disablePictureInPicture={desktopPip}
				preload="auto"
				onClick={handleVideoClick}
				onDoubleClick={minimized ? undefined : toggleFullscreen}
				muted={muted}
				onLoadedMetadata={(event) => {
					const video = event.currentTarget;
					video.playbackRate = speed;
					const value = video.duration;
					const mediaDuration = Number.isFinite(value) && value > 0 ? value : 0;
					setDuration(mediaDuration > 0 ? mediaDuration : knownDuration);
				}}
				onWaiting={() => {
					// `waiting` is also emitted while a browser is seeking to the
					// synchronized timeline.  That is not a transport stall when the
					// element already has future data; reporting it to the server makes
					// the whole room pause, then resume, and seek again in a loop.
					const video = videoRef.current;
					if (!video || !mediaLoadActiveRef.current) return;
					if (
						settlingTimelineRef.current != null ||
						syncplayWaitingIsSeekTransition(
							seekSettlingUntilRef.current,
							performance.now(),
						)
					) {
						playerDebug("video waiting ignored during seek transition", {
							currentTime: video?.currentTime,
							readyState: video?.readyState,
						});
						return;
					}
					if (!syncplayWaitingEventIsBuffering(video)) {
						playerDebug("video waiting ignored; media has future data", {
							readyState: video.readyState,
						});
						return;
					}
					if (waitingTimerRef.current !== undefined)
						window.clearTimeout(waitingTimerRef.current);
					mediaWaitingRef.current = true;
					const loadId = mediaLoadIdRef.current;
					playerDebug("video waiting", {
						currentTime: video.currentTime,
						readyState: video.readyState,
						bufferedSeconds: videoBufferedSecondsAhead(video),
						mode: sourceRef.current?.mode,
						sessionId: sourceRef.current?.sessionId,
					});
					waitingTimerRef.current = window.setTimeout(() => {
						waitingTimerRef.current = undefined;
						if (
							!mediaLoadActiveRef.current ||
							mediaLoadIdRef.current !== loadId ||
							!mediaWaitingRef.current ||
							video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
						)
							return;
						setBuffering(true);
						reportBuffering(true);
					}, 250);
				}}
				onCanPlay={(event) => {
					if (url && !mediaLoadActiveRef.current) return;
					const video = event.currentTarget;
					if (!acknowledgeMediaReady(video, mediaLoadIdRef.current, "canplay"))
						return;
					const syncState = syncplayStateRef.current;
					const timelineKey = syncState
						? `${syncState.mediaGeneration ?? 0}:${syncState.timelineRevision ?? syncState.revision}`
						: null;
					const settlingSeek =
						syncState?.pauseReason === "seek" &&
						(settlingTimelineRef.current === timelineKey ||
							appliedTimelineRef.current !== timelineKey);
					if (!settlingSeek) seekSettlingUntilRef.current = 0;
					applyingSyncRef.current = false;
					playerDebug("video canplay", {
						currentTime: video.currentTime,
						readyState: video.readyState,
					});
					reportBuffering(false);
					if (
						video?.paused &&
						syncplayStateWantsPlaying(syncplayStateRef.current, item.Id) &&
						!suppressSyncPlayRef.current
					)
						startSyncedPlayback(video);
				}}
				onDurationChange={() => {
					const value = videoRef.current?.duration ?? 0;
					if (Number.isFinite(value) && value > 0) setDuration(value);
				}}
				onSeeking={(event) => {
					playerDebug("media seeking", {
						currentTime: event.currentTarget.currentTime,
						readyState: event.currentTarget.readyState,
					});
				}}
				onSeeked={(event) => {
					if (socketControlsViewer && event.currentTarget.paused) {
						reportCurrentProgress(event.currentTarget);
					}
					const value = event.currentTarget.currentTime;
					setCurrentTime(Number.isFinite(value) ? value : 0);
					const pending = seekPreviewRef.current;
					if (pending?.itemId === item.Id && Math.abs(pending.value - value) < 1.5) {
						seekPreviewRef.current = null;
						setSeekPreview(null);
					}
					playerDebug("media seeked", {
						currentTime: value,
						readyState: event.currentTarget.readyState,
					});
					const syncState = syncplayStateRef.current;
					if (
						mediaLoadActiveRef.current &&
						syncState?.itemId === item.Id &&
						syncState.pauseReason === "seek"
					) {
						const generation = syncState.mediaGeneration ?? 0;
						const timelineRevision = syncState.timelineRevision ?? syncState.revision;
						const timelineKey = `${generation}:${timelineRevision}`;
						if (
							settlingTimelineRef.current === timelineKey ||
							appliedTimelineRef.current === timelineKey
						) {
							seekedTimelineRef.current = timelineKey;
							acknowledgeMediaReady(
								event.currentTarget,
								mediaLoadIdRef.current,
								"seeked",
							);
						}
					}
				}}
				onTimeUpdate={() => {
					const video = videoRef.current;
					if (video) setPlaying(!video.paused && !video.ended);
					const value = videoRef.current?.currentTime ?? 0;
					setCurrentTime(
						Number.isFinite(value) ? Math.min(value, duration || value) : 0,
					);
				}}
				onEmptied={() => setPlaying(false)}
				onEnded={(event) => {
					setPlaying(false);
					const video = event.currentTarget;
					localPlayback?.checkpoint(video.currentTime, video.duration, true);
					if (nextChecked && nextItem && !nextUpDismissed) {
						if (autoplayNextEpisode) void playNext(true);
						return;
					}
					onClose();
				}}
				onPlay={(e) => {
					setPlaying(!e.currentTarget.paused && !e.currentTarget.ended);
					if (url && !mediaLoadActiveRef.current) return;
					if (!e.currentTarget.paused && !e.currentTarget.ended)
						notifyVideoPlaybackStarted();
					const logicalTime = e.currentTarget.currentTime;
					const syncState = syncplayStateRef.current;
					const syncWantsPlaying = Boolean(
						syncState?.playing || syncState?.playbackState === "playing",
					);
					playerDebug("video play event", {
						currentTime: logicalTime,
						suppressed: suppressSyncPlayRef.current,
						applying: applyingSyncRef.current,
						authoritativePlaying: syncWantsPlaying,
						canControl: syncplay.canControl,
					});
					handlePlay();
					if (suppressSyncPlayRef.current) {
						suppressSyncPlayRef.current = false;
						return;
					}
					if (
						syncplay.active &&
						!advancingToNextRef.current &&
						!applyingSyncRef.current &&
						!syncWantsPlaying &&
						syncplay.canControl
					)
						void syncplay
							.command({
								action: "play",
								itemId: item.Id,
								position: logicalTime,
								playing: true,
							})
							.catch(() => undefined);
				}}
				onPlaying={(event) => {
					setPlaying(!event.currentTarget.paused && !event.currentTarget.ended);
					if (url && !mediaLoadActiveRef.current) return;
					if (
						!acknowledgeMediaReady(
							event.currentTarget,
							mediaLoadIdRef.current,
							"video playing",
						)
					)
						return;
					disableNativeSubtitleTracks(
						event.currentTarget,
						nativeSubtitleTrackRef.current?.track,
					);
					setBuffering(false);
					clearMediaWaitTimers();
					cancelPendingBufferingReport("playing");
					if (settlingTimelineRef.current == null) seekSettlingUntilRef.current = 0;
					applyingSyncRef.current = false;
					reportBuffering(false);
				}}
				onPause={(e) => {
					setPlaying(false);
					if (url && !mediaLoadActiveRef.current) return;
					const logicalTime = e.currentTarget.currentTime;
					reportCurrentProgress(e.currentTarget);
					const syncState = syncplayStateRef.current;
					const syncWantsPlaying = Boolean(
						syncState?.playing || syncState?.playbackState === "playing",
					);
					playerDebug("video pause event", {
						currentTime: logicalTime,
						suppressed: suppressSyncPauseRef.current,
						applying: applyingSyncRef.current,
						authoritativePlaying: syncWantsPlaying,
						canControl: syncplay.canControl,
					});
					if (
						syncplayWaitingIsSeekTransition(
							seekSettlingUntilRef.current,
							performance.now(),
						)
					) {
						playerDebug("video pause ignored during seek transition");
						return;
					}

					if (suppressSyncPauseRef.current) {
						suppressSyncPauseRef.current = false;
						return;
					}
					if (
						syncplay.active &&
						!advancingToNextRef.current &&
						!applyingSyncRef.current &&
						syncWantsPlaying &&
						syncplay.canControl
					)
						void syncplay
							.command({
								action: "pause",
								itemId: item.Id,
								position: logicalTime,
								playing: false,
							})
							.catch(() => undefined);
				}}
				onError={() => {
					if (!mediaLoadActiveRef.current) return;
					const video = videoRef.current;
					const nativeErrorCode = video?.error?.code;
					playerDebug("video error event", {
						nativeErrorCode,
						readyState: video?.readyState,
						networkState: video?.networkState,
						bufferedSeconds: videoBufferedSecondsAhead(video),
						mode: sourceRef.current?.mode,
						sessionId: sourceRef.current?.sessionId,
					});
					// Do not replace an already playable source with an error overlay
					// when the browser has recovered and can play it.
					if (video && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
					handlePlaybackFailure("native media error", {
						nativeErrorCode,
						bufferedSeconds: videoBufferedSecondsAhead(video),
					});
				}}
			>
				{style.renderer === "native" && subtitleTrackUrl && (
					<NativeSubtitleTrack
						key={subtitleTrackUrl}
						videoRef={videoRef}
						trackRef={nativeSubtitleTrackRef}
						url={subtitleTrackUrl}
						language={selectedSubtitleStream?.Language ?? "und"}
						label={
							selectedSubtitleStream?.DisplayTitle ??
							selectedSubtitleStream?.Language ??
							t("subtitleTrack")
						}
						style={style}
						compact={minimized}
					/>
				)}
			</video>
			{!floating &&
				style.renderer === "overlay" &&
				subtitleTrackUrl &&
				subtitleCueData?.url === subtitleTrackUrl &&
				subtitleCueData.cues.length > 0 && (
					<PlaybackSubtitleOverlay
						key={subtitleTrackUrl}
						videoRef={videoRef}
						cues={subtitleCueData.cues}
						offset={offset}
						style={style}
						compact={minimized}
					/>
				)}
			{floating && (
				<DesktopPictureInPicture
					floating={floating}
					playing={playing}
					canControl={nextUpCanPlay && !playbackPending && !error}
					status={error || (buffering ? t("loading") : undefined)}
					muted={muted}
					volume={volume}
					position={timerPosition}
					duration={totalDuration}
					time={`${formatPlayerTime(timerPosition)} / ${formatPlayerTime(totalDuration)}`}
					subtitle={subtitle}
					subtitles={(info?.subtitles ?? []).map((track) => ({
						value: String(track.Index),
						label: track.DisplayTitle ?? track.Language ?? t("subtitleTrack"),
					}))}
					onPlayPause={togglePlay}
					onJump={seek}
					onSeek={stageSeek}
					onSeekCommit={commitPendingSeek}
					onMute={() => setVideoMuted(!muted)}
					onVolume={setVideoVolume}
					onSubtitle={(value) => chooseTrack("subtitle", value)}
					onClose={dismissDesktopPip}
					onReturn={returnFromDesktopPip}
					onFullscreen={() => {
						window.focus();
						if (minimized) onExpand?.();
						toggleFullscreen();
					}}
				>
					{subtitleTrackUrl &&
						subtitleCueData?.url === subtitleTrackUrl &&
						subtitleCueData.cues.length > 0 && (
							<PlaybackSubtitleOverlay
								key={subtitleTrackUrl}
								videoRef={videoRef}
								cues={subtitleCueData.cues}
								offset={offset}
								style={style}
								compact
								animationWindow={floating.window}
							/>
						)}
				</DesktopPictureInPicture>
			)}
			{floating && (
				<div className="absolute inset-0 grid place-content-center gap-3 bg-black p-3 text-center">
					{onBack && !minimized && (
						<button
							type="button"
							aria-label={t("back")}
							onClick={onBack}
							className="absolute left-5 top-5 rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white"
						>
							<ArrowLeft className="size-5" aria-hidden="true" />
						</button>
					)}
					<p className="text-xs text-white/60 sm:text-sm">
						{t("pictureInPictureActive")}
					</p>
					<PrimaryActionButton
						type="button"
						onClick={returnFromDesktopPip}
						className="mx-auto"
					>
						<PictureInPicture className="size-4" aria-hidden="true" />
						{t("pictureInPictureReturn")}
					</PrimaryActionButton>
				</div>
			)}
			{!floating && !minimized && (
				<>
					<div
						className={`pointer-events-none absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/85 transition-opacity duration-300 ${controlsVisible || settingsOpen || trackMenu ? "opacity-100" : "opacity-0"}`}
					/>
					<div
						className={`absolute left-3 top-[calc(0.75rem+env(safe-area-inset-top))] flex max-w-[calc(100%-4.5rem)] items-start gap-2 transition-opacity duration-300 sm:left-5 sm:top-5 sm:gap-3 md:left-10 md:top-8 ${controlsVisible || settingsOpen || trackMenu ? "opacity-100" : "pointer-events-none opacity-0"}`}
					>
						<button
							aria-label={t("back")}
							className="group pointer-events-auto rounded-full bg-black/30 p-2 text-white/70 hover:text-white"
							onClick={onBack ?? handleClose}
						>
							<ArrowLeft className="icon-muted group-hover:opacity-100 group-focus-visible:opacity-100" />
						</button>
						<div className="min-w-0">
							{item.Type === "Episode" && (
								<p className="truncate text-xs uppercase tracking-[.16em] text-white/55 sm:tracking-[.2em]">
									{`${item.SeriesName ?? "Series"} · S${item.ParentIndexNumber ?? 0}:E${item.IndexNumber ?? 0}`}
								</p>
							)}
							{item.Name && (
								<h1 className="mt-1 line-clamp-2 text-base font-semibold sm:text-lg">
									{item.Name}
								</h1>
							)}
						</div>
					</div>
					<div
						className={`absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] transition-opacity duration-300 sm:right-5 sm:top-5 md:right-10 md:top-8 ${controlsVisible || settingsOpen || trackMenu ? "opacity-100" : "pointer-events-none opacity-0"}`}
					>
						{localPlayback ? (
							<span className="rounded-full bg-black/55 px-3 py-1.5 text-xs text-white/75">
								{t("downloadFromDevice")}
							</span>
						) : (
							<SyncplayGroupMenu
								userId={session.userId}
								avatarVersion={session.avatarVersion}
								playerContext
								buttonClassName="flex h-10 w-10 items-center justify-center rounded-full bg-black/30 text-white/70 transition hover:bg-black/50 hover:text-white"
							/>
						)}
					</div>
					<SyncplayStatusBanner
						room={
							syncplayActive?.itemId === item.Id &&
							syncplay.currentMember?.watchingTogether !== false
								? syncplayActive
								: null
						}
						interrupted={syncplay.connectionInterrupted}
						canControl={syncplayCanControl}
						waitingForMembers={syncplayWaitingForMembers(syncplayActive, item.Id)}
						ended={!syncplayActive && syncplay.endedPlaybackItem === item.Id}
						onContinueSolo={() => {
							syncplay.dismissEndedPlayback();
							void videoRef.current?.play().catch(() => undefined);
						}}
					/>
					{debugOpen && (
						<div
							data-testid="player-debug-panel"
							className="pointer-events-none absolute left-3 top-[calc(4.5rem+env(safe-area-inset-top))] z-40 w-[min(29rem,calc(100vw-1.5rem))] rounded-lg border border-white/10 bg-[#10151bcc] px-3 py-2 font-mono text-[10px] leading-[1.35] text-white/85 shadow-2xl backdrop-blur-md sm:left-5 sm:top-24 md:left-10"
						>
							<div className="mb-1 text-[11px] font-semibold text-white">
								Playback diagnostics
							</div>
							{startupDiagnostics && (
								<VideoStartupDiagnosticsPanel diagnostics={startupDiagnostics} />
							)}
							<div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
								<span className="text-white/50">Mode</span>
								<span>{debugSource?.mode ?? "negotiating"}</span>
								<span className="text-white/50">Session</span>
								<span>{debugSource?.sessionId ?? "direct/no session"}</span>
								<span className="text-white/50">State</span>
								<span>{debugSource?.sessionState ?? "ready"}</span>
								<span className="text-white/50">Stream</span>
								<span className="truncate" title={safePlayerUrl(url)}>
									{safePlayerUrl(url)}
								</span>
								<span className="text-white/50">Source</span>
								<span>
									{debugSource?.Container ?? "-"} /{" "}
									{debugSource?.Bitrate
										? `${Math.round(debugSource.Bitrate / 1000)} kbps`
										: "bitrate -"}
								</span>
								<span className="text-white/50">Video</span>
								<span>
									{debugVideoStream?.Codec ?? "-"} {debugVideoStream?.Width ?? "?"}x
									{debugVideoStream?.Height ?? "?"}
								</span>
								<span className="text-white/50">Audio</span>
								<span>
									{debugAudioStream?.Codec ?? "-"} / {debugAudioStream?.Channels ?? "?"}
									ch
								</span>
								<span className="text-white/50">Position</span>
								<span>
									{displayedCurrentTime.toFixed(2)} /{" "}
									{(duration || knownDuration || 0).toFixed(2)}s
								</span>
								<span className="text-white/50">Buffered</span>
								<span>
									{debugBufferedRanges.length
										? debugBufferedRanges
												.map(([start, end]) => `${start.toFixed(1)}-${end.toFixed(1)}`)
												.join(" ")
										: "none"}{" "}
									({debugBufferAhead.toFixed(1)}s ahead)
								</span>
								<span className="text-white/50">Native</span>
								<span>
									{debugVideo?.paused ? "paused" : "playing"} / ready{" "}
									{debugVideo?.readyState ?? 0} / network {debugVideo?.networkState ?? 0}
								</span>
								<span className="text-white/50">HLS</span>
								<span>
									manifest {debugStats.manifestParsed ? "yes" : "no"} / requested{" "}
									{debugStats.fragmentsRequested} / buffered{" "}
									{debugStats.fragmentsBuffered}
								</span>
								<span className="text-white/50">Request</span>
								<span className="truncate" title={debugStats.lastRequest || undefined}>
									{debugStats.lastRequest || "-"}
								</span>
								<span className="text-white/50">Last segment</span>
								<span className="truncate" title={debugStats.lastFragment || undefined}>
									{debugStats.lastFragment || "-"}
								</span>
								<span className="text-white/50">Errors</span>
								<span>{debugStats.lastHlsError || "-"}</span>
								<span className="text-white/50">Native error</span>
								<span>{debugStats.lastMediaErrorCode || "-"}</span>
							</div>
						</div>
					)}
					{!onRetryInitialPlayback &&
						(buffering || syncplayWaitingForMembers(syncplay.active, item.Id)) && (
							<div
								data-testid="player-loading"
								className="pointer-events-none absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 p-4 shadow-xl backdrop-blur-md"
								role="status"
								aria-label="Loading"
							>
								<LoaderCircle className="h-8 w-8 animate-spin text-white/85 drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)]" />
							</div>
						)}
					{playbackError && (
						<div className="pointer-events-none absolute inset-x-0 inset-y-12 z-20 grid place-items-center">
							<ErrorContent
								kind="playback-failed"
								variant="player"
								className="pointer-events-auto max-w-full rounded-xl bg-black/85"
								title={t("videoPlaybackFailedTitle")}
								message={
									playbackError === mediaPlaybackFailedMessage ? null : playbackError
								}
								onRetry={onRetryInitialPlayback}
								retryLabel={initialRetryLabel}
							/>
						</div>
					)}
					<SkipMarkerActions
						markers={markers}
						currentTime={currentTime}
						labelIntro={t("skipIntro")}
						labelOutro={t("skipOutro")}
						onSkip={skip}
						disabled={skipMarkerDisabled}
					/>
					{nextUpVisible && nextItem && !nextUpDismissed && (
						<section
							aria-label={t("nextUp")}
							data-testid="next-up"
							className="zenstream-player-next-up absolute right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 w-88 overflow-hidden rounded-2xl border border-white/15 bg-neutral-950/90 text-white shadow-xl backdrop-blur-xl md:right-10 md:bottom-28"
						>
							<div className="space-y-3 p-3.5">
								<div className="flex items-center justify-between gap-3 text-xs font-medium">
									<h2 className="text-violet-200">{t("nextUp")}</h2>
									{nextUpWillAutoplay && nextUpRemaining > 0 && (
										<span className="text-white/75 tabular-nums">
											{t("nextUpIn", { seconds: Math.ceil(nextUpRemaining) })}
										</span>
									)}
								</div>
								<div className="flex items-center gap-3">
									{(() => {
										const image = landscapeImage(nextItem);
										return image ? (
											<div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg sm:w-28">
												<BlurHashImage
													image={image}
													alt=""
													sizes="(min-width: 640px) 112px, 96px"
													className="object-cover"
												/>
											</div>
										) : null;
									})()}
									<div className="min-w-0">
										<p className="text-xs text-white/65">
											S{nextItem.ParentIndexNumber ?? 0}:E{nextItem.IndexNumber ?? 0}
										</p>
										<p className="mt-0.5 line-clamp-2 text-sm leading-snug font-semibold">
											{nextItem.Name}
										</p>
									</div>
								</div>
								<div className="grid grid-cols-2 gap-2">
									<button
										type="button"
										onClick={() => {
											setNextUpChoice({ itemId: item.Id, dismissed: true });
											playerRef.current?.focus({ preventScroll: true });
										}}
										className="min-h-11 rounded-lg bg-white/10 px-2 py-1.5 text-xs font-semibold hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-violet-300"
									>
										{t("keepWatching")}
									</button>
									<button
										type="button"
										onClick={() => void playNext()}
										disabled={!nextUpCanPlay}
										className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-neutral-950 enabled:hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300 disabled:opacity-50"
									>
										<Play size={14} fill="currentColor" aria-hidden="true" />
										{t("playNext")}
									</button>
								</div>
							</div>
							{nextUpWillAutoplay && (
								<NextUpProgress
									videoRef={videoRef}
									duration={duration}
									playing={playing}
								/>
							)}
						</section>
					)}
					<div
						className={`zenstream-player-controls absolute bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-3 right-3 transition-opacity duration-300 sm:bottom-5 sm:left-5 sm:right-5 md:bottom-8 md:left-10 md:right-10 ${controlsVisible || settingsOpen || trackMenu ? "opacity-100" : "pointer-events-none opacity-0"}`}
					>
						{timeline}
						<div
							ref={toolbarRef}
							className="zenstream-player-toolbar relative flex flex-wrap items-center gap-1.5 sm:gap-3"
						>
							<div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
								<button
									aria-label={playPauseLabel}
									aria-busy={playbackPending || undefined}
									aria-keyshortcuts="Space K"
									onClick={togglePlay}
									className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/10 md:h-auto md:w-auto"
								>
									{playbackPending ? (
										<LoaderCircle className="motion-safe:animate-spin" />
									) : playing ? (
										<Pause />
									) : (
										<Play />
									)}
								</button>
								<div className="group flex shrink-0 items-center gap-2">
									<button
										aria-label={muted ? "Unmute" : "Mute"}
										aria-keyshortcuts="M"
										onClick={() => setVideoMuted(!muted)}
										className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/10 md:h-auto md:w-auto"
									>
										{muted ? <VolumeX /> : <Volume2 />}
									</button>
									<div className="relative h-5 w-0 shrink-0 overflow-hidden opacity-0 transition-[width,opacity] duration-200 group-hover:w-20 group-hover:opacity-100">
										<div className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/20">
											<div
												className="h-full bg-violet-300 transition-[width] duration-100"
												style={{ width: `${(muted ? 0 : volume) * 100}%` }}
											/>
										</div>
										<input
											aria-label="Volume"
											onPointerUp={() => playerRef.current?.focus({ preventScroll: true })}
											type="range"
											min="0"
											max="1"
											step="0.01"
											value={muted ? 0 : volume}
											onChange={(event) => {
												setVideoVolume(Number(event.target.value));
											}}
											className="zenstream-player-volume-slider relative z-10 h-5 w-full cursor-pointer appearance-none bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 [&::-moz-range-track]:bg-transparent [&::-webkit-slider-runnable-track]:bg-transparent"
										/>
									</div>
								</div>
								<button
									type="button"
									data-testid="player-time"
									aria-label={timeDisplayActionLabel}
									aria-keyshortcuts="T"
									aria-pressed={timeDisplayMode === "elapsed"}
									title={timeDisplayActionLabel}
									onClick={toggleTimeDisplay}
									className="flex h-10 min-w-[5.5rem] shrink-0 items-center justify-center px-1 text-xs tabular-nums text-white/80 transition-colors hover:text-white/60 focus:outline-none focus-visible:text-white/60 sm:min-w-[6.25rem] sm:text-sm"
								>
									{timerText}
								</button>
							</div>
							<span className="min-w-2 flex-1" />
							{(info?.audio.length ?? 0) > 1 && (
								<button
									data-player-context-trigger
									aria-label={t("audioTrack")}
									aria-keyshortcuts="A"
									onClick={() => {
										setTrackMenu(trackMenu === "audio" ? null : "audio");
										setSettingsOpen(false);
									}}
									className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-full p-2 text-white/70 transition hover:bg-white/10 hover:text-white md:h-auto md:w-auto"
								>
									<AudioLines className="icon-muted group-hover:opacity-100 group-focus-visible:opacity-100" />
								</button>
							)}
							{(info?.subtitles.length ?? 0) > 0 && (
								<button
									data-player-context-trigger
									aria-label={t("subtitleTrack")}
									aria-keyshortcuts="S"
									onClick={() => {
										setTrackMenu(trackMenu === "subtitle" ? null : "subtitle");
										setSettingsOpen(false);
									}}
									className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-full p-2 text-white/70 transition hover:bg-white/10 hover:text-white md:h-auto md:w-auto"
								>
									<Captions className="icon-muted group-hover:opacity-100 group-focus-visible:opacity-100" />
								</button>
							)}
							<button
								data-player-context-trigger
								aria-label={t("settings")}
								className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/10 md:h-auto md:w-auto"
								onClick={() => {
									setSettingsOpen(!settingsOpen);
									setSettingsSection("root");
									setTrackMenu(null);
								}}
							>
								<Settings />
							</button>
							{pipUnavailable && (
								<span
									role="status"
									className="absolute bottom-full right-0 mb-3 w-max max-w-52 rounded-md bg-neutral-900 px-3 py-2 text-xs text-white"
								>
									{t("pictureInPictureUnavailable")}
								</span>
							)}
							{pipSupported && (!desktopPip || !isFullscreen) && (
								<button
									aria-label={
										floating || isPictureInPicture
											? t("exitPictureInPicture")
											: t("pictureInPicture")
									}
									aria-keyshortcuts="P"
									onClick={togglePictureInPicture}
									className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/10 md:h-auto md:w-auto"
								>
									<PictureInPicture />
								</button>
							)}
							<button
								aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
								aria-keyshortcuts="F"
								onClick={toggleFullscreen}
								className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-white/10 md:h-auto md:w-auto"
							>
								{isFullscreen ? <Minimize /> : <Maximize />}
							</button>
							{trackMenu === "audio" && (
								<ChoicePanel
									options={info!.audio.map((track) => ({
										value: String(track.Index),
										label: track.DisplayTitle ?? track.Language ?? t("audioTrack"),
									}))}
									value={audio}
									onChange={(value) => chooseTrack("audio", value)}
								/>
							)}
							{trackMenu === "subtitle" && (
								<ChoicePanel
									options={[
										{ value: "", label: t("subtitlesOff") },
										...info!.subtitles.map((track) => ({
											value: String(track.Index),
											label: track.DisplayTitle ?? track.Language ?? t("subtitleTrack"),
										})),
									]}
									value={subtitle}
									onChange={(value) => chooseTrack("subtitle", value)}
								/>
							)}
							{settingsOpen && (
								<div
									data-player-context
									onPointerDown={(event) => event.stopPropagation()}
									onClick={(event) => event.stopPropagation()}
									className="zenstream-player-panel absolute bottom-full right-0 z-30 mb-2 w-[min(16rem,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-white/20 bg-black/60 p-2 text-xs shadow-2xl backdrop-blur-xl"
								>
									{settingsSection === "root" && (
										<div className="grid gap-1">
											{!localPlayback && (
												<MenuRow
													label={t("quality")}
													onClick={() => showSettingsSection("quality")}
												/>
											)}
											<MenuRow
												label={t("speed")}
												onClick={() => showSettingsSection("speed")}
											/>
											{style.renderer === "overlay" && (
												<MenuRow
													label={t("subtitleOffset")}
													onClick={() => showSettingsSection("offset")}
												/>
											)}
											<MenuRow
												label={t("openKeyboardShortcuts")}
												ariaKeyShortcuts="Shift+/"
												onClick={openKeyboardHelp}
											/>
											<MenuRow
												label={debugOpen ? "Hide diagnostics" : "Show diagnostics"}
												onClick={() => {
													writeVideoDiagnosticsEnabled(!debugOpen);
													if (debugOpen) startupDiagnostics?.clear();
													dismissMenus();
												}}
											/>
										</div>
									)}
									{settingsSection === "quality" && (
										<SettingsSubmenu
											title={t("quality")}
											onBack={() => showSettingsSection("root")}
										>
											<ChoicePanel
												floating={false}
												options={(info?.qualities ?? [0]).map((value) => ({
													value: String(value),
													label: value ? `${Math.round(value / 1_000_000)} Mbps` : "Auto",
												}))}
												value={quality}
												onChange={chooseQuality}
											/>
										</SettingsSubmenu>
									)}
									{settingsSection === "speed" && (
										<SettingsSubmenu
											title={t("speed")}
											onBack={() => showSettingsSection("root")}
										>
											<ChoicePanel
												floating={false}
												options={speeds.map((value) => ({
													value: String(value),
													label: `${value}x`,
												}))}
												value={String(speed)}
												disabled={!canChangeSpeed}
												onChange={(value) => {
													changePlaybackSpeed(Number(value));
													dismissMenus();
												}}
											/>
										</SettingsSubmenu>
									)}
									{settingsSection === "offset" && (
										<SettingsSubmenu
											title={t("subtitleOffset")}
											onBack={() => showSettingsSection("root")}
										>
											<div className="grid gap-2">
												<span className="text-white/60">
													{offset > 0 ? "+" : ""}
													{offset.toFixed(1)}s
												</span>
												<input
													aria-label={t("subtitleOffset")}
													type="range"
													min="-5"
													max="5"
													step="0.1"
													value={offset}
													onChange={(event) => setOffset(Number(event.target.value))}
													className="accent-violet-400"
												/>
											</div>
										</SettingsSubmenu>
									)}
								</div>
							)}
						</div>
					</div>
				</>
			)}
			{!floating && minimized && (
				<>
					<div className="zenstream-mini-controls pointer-events-none absolute inset-0 bg-black/55 opacity-0 transition-opacity duration-150">
						<button
							aria-label={t("expandPlayer")}
							aria-keyshortcuts="F"
							data-tooltip={t("expandPlayer")}
							onClick={onExpand}
							className="pointer-events-auto absolute left-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-transparent transition-colors hover:bg-white/20 focus-visible:bg-white/20"
						>
							<Maximize size={18} />
						</button>
						<button
							aria-label={t("close")}
							data-tooltip={t("close")}
							onClick={handleClose}
							className="pointer-events-auto absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-transparent transition-colors hover:bg-white/20 focus-visible:bg-white/20"
						>
							<X size={20} />
						</button>
						<button
							aria-label={playPauseLabel}
							aria-busy={playbackPending || undefined}
							aria-keyshortcuts="Space K"
							onClick={togglePlay}
							disabled={Boolean(syncplay.active && !syncplay.canControl)}
							className="pointer-events-auto absolute left-1/2 top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-transparent transition-colors hover:bg-white/20 focus-visible:bg-white/20"
						>
							{playbackPending ? (
								<LoaderCircle className="motion-safe:animate-spin" />
							) : playing ? (
								<Pause />
							) : (
								<Play />
							)}
						</button>
					</div>
					<div className="zenstream-mini-controls absolute inset-x-2 bottom-0 opacity-0 transition-opacity duration-150">
						<button
							type="button"
							data-testid="player-time"
							aria-label={timeDisplayActionLabel}
							aria-keyshortcuts="T"
							aria-pressed={timeDisplayMode === "elapsed"}
							data-tooltip={timeDisplayActionLabel}
							onClick={toggleTimeDisplay}
							className="mb-0.5 flex h-6 items-center text-sm tabular-nums text-white/80 transition-colors hover:text-white/60 focus:outline-none focus-visible:text-white/60"
						>
							{timerText}
						</button>
						{timeline}
					</div>
					{playbackError && (
						<div
							role="alert"
							className="pointer-events-none absolute inset-0 z-20 grid place-items-center px-8 text-center"
						>
							<div className="pointer-events-auto flex max-h-full min-h-0 flex-col items-center gap-0.5 overflow-auto rounded-lg bg-black/85 px-1 py-0.5">
								<StatusIllustration
									kind="playback-failed"
									className="h-8 w-12 shrink-0"
								/>
								<h2 className="text-xs font-semibold leading-tight">
									{t("videoPlaybackFailedTitle")}
								</h2>
								{playbackError !== mediaPlaybackFailedMessage && (
									<p className="sr-only">{playbackError}</p>
								)}
								{onRetryInitialPlayback && (
									<button
										type="button"
										className="min-h-7 shrink-0 rounded-md bg-white px-2 text-xs font-semibold text-black hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2"
										onClick={onRetryInitialPlayback}
									>
										{initialRetryLabel}
									</button>
								)}
							</div>
						</div>
					)}
				</>
			)}
		</div>
	);
}

function MenuRow({
	label,
	onClick,
	ariaKeyShortcuts,
}: {
	label: string;
	onClick: () => void;
	ariaKeyShortcuts?: string;
}) {
	return (
		<button
			type="button"
			aria-keyshortcuts={ariaKeyShortcuts}
			onClick={onClick}
			className="rounded-md px-3 py-2 text-left text-xs font-normal leading-5 text-white/75 transition hover:bg-white/10 hover:text-white"
		>
			{label}
		</button>
	);
}

function SettingsSubmenu({
	title,
	onBack,
	children,
}: {
	title: string;
	onBack: () => void;
	children: React.ReactNode;
}) {
	return (
		<div className="grid gap-1">
			<button
				type="button"
				onClick={onBack}
				className="mb-1 flex items-center gap-1 rounded-lg px-2 py-2 text-left text-xs font-medium leading-5 text-white/85 transition hover:bg-white/10 hover:text-white"
			>
				<ChevronLeft className="h-4 w-4 icon-muted" />
				{title}
			</button>
			{children}
		</div>
	);
}

function ChoicePanel({
	options,
	value,
	onChange,
	floating = true,
	disabled = false,
}: {
	options: Array<{ value: string; label: string }>;
	value: string;
	onChange: (value: string) => void;
	floating?: boolean;
	disabled?: boolean;
}) {
	return (
		<div
			data-player-context={floating ? true : undefined}
			className={
				floating
					? "zenstream-player-panel absolute bottom-full right-0 z-20 mb-2 w-[min(14rem,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-white/20 bg-black/60 p-2 text-xs shadow-2xl backdrop-blur-xl"
					: "text-xs"
			}
		>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					disabled={disabled}
					onClick={() => onChange(option.value)}
					className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-xs font-normal leading-5 text-white/75 transition enabled:hover:bg-white/10 enabled:hover:text-white disabled:opacity-60"
				>
					{option.value === value ? (
						<Check className="h-4 w-4 shrink-0 icon-muted" />
					) : (
						<span className="h-4 w-4 shrink-0" />
					)}
					{option.label}
				</button>
			))}
		</div>
	);
}

function formatTime(seconds: number) {
	const minutes = Math.floor(seconds / 60);
	return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function formatPlayerTime(seconds: number) {
	const rounded = Math.max(0, Math.round(seconds));
	const minutes = Math.floor(rounded / 60);
	return `${minutes}:${String(rounded % 60).padStart(2, "0")}`;
}

function hexToRgba(hex: string, opacity: number) {
	const value = hex.slice(1);
	const red = Number.parseInt(value.slice(0, 2), 16);
	const green = Number.parseInt(value.slice(2, 4), 16);
	const blue = Number.parseInt(value.slice(4, 6), 16);
	return `rgba(${red}, ${green}, ${blue}, ${opacity / 100})`;
}

export function nativeSubtitleCueCss(style: SubtitleStyle, compact = false) {
	const cue = "video.zenstream-video::cue";
	const text = `${cue}(*)`;
	const textStyle = `color: ${style.fontColor}; font-family: ${SUBTITLE_FONT_STACKS[style.fontFamily]}; font-size: ${compact ? `clamp(10px, ${style.textScale / 20}cqh, 36px)` : `clamp(16px, ${style.textScale / 20}vh, 72px)`}; font-weight: ${style.bold ? 700 : 400}; line-height: 1.15; text-shadow: ${subtitleOuterShadow(style.borderSize, style.borderColor)}; white-space: pre-line;`;
	return `${cue} { ${textStyle} background-color: ${hexToRgba(style.backgroundColor, style.backgroundOpacity)}; } ${text} { ${textStyle} }`;
}

export function nativeSubtitleTextLineCount(cueText: string): number {
	return Math.max(
		1,
		cueText.replace(/<br\s*\/?>/gi, "\n").split(/\r?\n/).length,
	);
}

export function nativeSubtitleLineHeight(
	textScale = 100,
	viewportHeight = typeof window === "undefined" ? 900 : window.innerHeight,
): number {
	const safeScale = Number.isFinite(textScale)
		? Math.min(200, Math.max(50, textScale))
		: 100;
	const safeViewportHeight = Number.isFinite(viewportHeight)
		? Math.max(0, viewportHeight)
		: 900;
	const fontSize = Math.min(
		72,
		Math.max(16, (safeViewportHeight * safeScale) / 2_000),
	);
	return fontSize * 1.15;
}

export function nativeSubtitleLineNumber(
	videoHeight: number,
	bottomSpacing: number,
	cueText = "",
	lineHeight = nativeSubtitleLineHeight(),
): number | null {
	if (
		!Number.isFinite(videoHeight) ||
		videoHeight <= 0 ||
		!Number.isFinite(lineHeight) ||
		lineHeight <= 0
	)
		return null;
	const spacing = Number.isFinite(bottomSpacing)
		? Math.min(300, Math.max(0, bottomSpacing))
		: 48;
	const cueLines = nativeSubtitleTextLineCount(cueText);
	const lineCountForSpacing = cueLines + Math.round(spacing / lineHeight);
	const availableLines = Math.max(
		cueLines,
		Math.floor(videoHeight / lineHeight),
	);
	return -Math.min(lineCountForSpacing, availableLines);
}

export function nativeSubtitleVttWithBottomSpacing(
	input: string,
	videoHeight: number,
	bottomSpacing: number,
	textScale = 100,
	lineHeight = nativeSubtitleLineHeight(textScale),
): string {
	const newline = input.match(/\r\n|\n|\r/)?.[0] ?? "\n";
	const lines = input.split(/\r\n|\n|\r/);
	for (let index = 0; index < lines.length; index += 1) {
		const match = lines[index].match(/^(\s*\S+\s+-->\s+\S+)(.*)$/);
		if (!match) continue;
		const cueText: string[] = [];
		for (
			let cueLine = index + 1;
			cueLine < lines.length && lines[cueLine].trim() !== "";
			cueLine += 1
		)
			cueText.push(lines[cueLine]);
		const settings = match[2];
		const cueSettings = settings.trim().split(/\s+/).filter(Boolean);
		if (cueSettings.some((setting) => /^vertical:/i.test(setting))) continue;
		const line = nativeSubtitleLineNumber(
			videoHeight,
			bottomSpacing,
			cueText.join("\n"),
			lineHeight,
		);
		if (line === null) continue;
		const trailingWhitespace = settings.match(/\s*$/)?.[0] ?? "";
		const otherSettings = cueSettings.filter(
			(setting) => !/^line:/i.test(setting),
		);
		lines[index] = `${match[1]} ${[`line:${line}`, ...otherSettings].join(
			" ",
		)}${trailingWhitespace}`;
	}
	return lines.join(newline);
}

export function nativeSubtitleViewportHeight(video: HTMLVideoElement): number {
	const rect = video.getBoundingClientRect();
	const boxHeight = rect.height || video.clientHeight;
	return Math.max(0, boxHeight);
}

export function applyNativeSubtitleBottomSpacing(
	video: HTMLVideoElement,
	track: TextTrack,
	bottomSpacing: number,
	textScale = 100,
	lineHeight = nativeSubtitleLineHeight(textScale),
) {
	const videoHeight = nativeSubtitleViewportHeight(video);
	if (!track.cues) return;

	for (const cue of Array.from(track.cues)) {
		const vttCue = cue as VTTCue;
		if (vttCue.vertical || !("snapToLines" in vttCue) || !("line" in vttCue))
			continue;
		const line = nativeSubtitleLineNumber(
			videoHeight,
			bottomSpacing,
			vttCue.text ?? "",
			lineHeight,
		);
		if (line === null) continue;
		try {
			if (!vttCue.snapToLines) vttCue.snapToLines = true;
			if ("lineAlign" in vttCue && vttCue.lineAlign !== "start")
				vttCue.lineAlign = "start";
			if (vttCue.line !== line) vttCue.line = line;
		} catch {
			// Retain the browser's normal cue placement when the fields are read-only.
		}
	}
}

export function disableNativeSubtitleTracks(
	video: HTMLVideoElement,
	selectedTrack?: TextTrack | null,
) {
	for (const track of Array.from(video.textTracks)) {
		const mode = track === selectedTrack ? "showing" : "disabled";
		if (track.mode !== mode) track.mode = mode;
	}
}

export function exitFullscreenSafely() {
	const exitFullscreen = document.exitFullscreen?.();
	if (exitFullscreen) void exitFullscreen.catch(() => undefined);
}

function NativeSubtitleTrack({
	videoRef,
	trackRef,
	url,
	language,
	label,
	style,
	compact,
}: {
	videoRef: RefObject<HTMLVideoElement | null>;
	trackRef: RefObject<HTMLTrackElement | null>;
	url: string;
	language: string;
	label: string;
	style: SubtitleStyle;
	compact: boolean;
}) {
	const [source, setSource] = useState("");
	const bottomSpacing = compact
		? Math.min(12, style.bottomSpacing)
		: style.bottomSpacing;
	const { textScale } = style;
	const initialVtt = useEffectEvent((text: string, video: HTMLVideoElement) =>
		nativeSubtitleVttWithBottomSpacing(
			text,
			nativeSubtitleViewportHeight(video),
			bottomSpacing,
			textScale,
			compact ? compactSubtitleLineHeight(video, textScale) : undefined,
		),
	);

	useEffect(() => {
		const video = videoRef.current;
		if (!video || typeof URL.createObjectURL !== "function") return;
		const controller = new AbortController();
		let objectUrl: string | undefined;
		// Attach one pre-positioned track. Resizes and style changes update its cues in place.
		void fetch(url, {
			cache: "no-store",
			credentials: url.startsWith("zenstream-local:") ? "omit" : "include",
			signal: controller.signal,
		})
			.then(async (response) => {
				if (!response.ok) throw new Error("Subtitle request failed.");
				const text = await response.text();
				if (controller.signal.aborted) return;
				objectUrl = URL.createObjectURL(
					new Blob([initialVtt(text, video)], { type: "text/vtt" }),
				);
				setSource(objectUrl);
			})
			.catch(() => {
				if (!controller.signal.aborted) setSource(url);
			});
		return () => {
			controller.abort();
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, [url, videoRef]);

	const trackSource = typeof URL.createObjectURL === "function" ? source : url;
	useEffect(() => {
		const video = videoRef.current;
		const element = trackRef.current;
		const track = element?.track;
		if (!video || !element || !track) return;

		const showTrack = () => {
			disableNativeSubtitleTracks(video, track);
			if (track.mode !== "showing") track.mode = "showing";
		};
		const positionCues = () =>
			applyNativeSubtitleBottomSpacing(
				video,
				track,
				bottomSpacing,
				textScale,
				compact ? compactSubtitleLineHeight(video, textScale) : undefined,
			);
		const restoreTrack = () => {
			showTrack();
			positionCues();
		};
		element.addEventListener("load", restoreTrack);
		video.addEventListener("loadedmetadata", restoreTrack);
		video.textTracks.addEventListener?.("change", showTrack);
		window.addEventListener("resize", positionCues);
		document.addEventListener("fullscreenchange", positionCues);
		const resizeObserver =
			typeof ResizeObserver === "undefined"
				? null
				: new ResizeObserver(positionCues);
		resizeObserver?.observe(video);
		restoreTrack();
		return () => {
			element.removeEventListener("load", restoreTrack);
			video.removeEventListener("loadedmetadata", restoreTrack);
			video.textTracks.removeEventListener?.("change", showTrack);
			window.removeEventListener("resize", positionCues);
			document.removeEventListener("fullscreenchange", positionCues);
			resizeObserver?.disconnect();
		};
	}, [bottomSpacing, compact, textScale, trackRef, trackSource, videoRef]);

	if (!trackSource) return null;
	return (
		<track
			key={trackSource}
			ref={trackRef}
			kind="subtitles"
			src={trackSource}
			srcLang={language}
			label={label}
			default
			onError={() => setSource(url)}
		/>
	);
}

function compactSubtitleLineHeight(video: HTMLVideoElement, textScale: number) {
	return (
		Math.min(
			36,
			Math.max(10, (nativeSubtitleViewportHeight(video) * textScale) / 2000),
		) * 1.15
	);
}

function PlaybackSubtitleOverlay({
	videoRef,
	cues,
	offset,
	style,
	compact,
	animationWindow,
}: {
	videoRef: RefObject<HTMLVideoElement | null>;
	cues: SubtitleCue[];
	offset: number;
	style: SubtitleStyle;
	compact: boolean;
	animationWindow?: Window;
}) {
	const [time, setTime] = useState<number>();
	useEffect(() => {
		const video = videoRef.current;
		if (!video || cues.length === 0) return;
		const frameWindow = animationWindow ?? window;
		let frame: number | undefined;
		let previousTime = Infinity;
		let nextCueChange = -Infinity;

		const update = () => {
			const time = video.currentTime + offset;
			if (time >= previousTime && time < nextCueChange) return;
			previousTime = time;
			nextCueChange = Infinity;
			for (const cue of cues) {
				if (time < cue.start) nextCueChange = Math.min(nextCueChange, cue.start);
				else if (time < cue.end) nextCueChange = Math.min(nextCueChange, cue.end);
			}
			setTime(time);
		};
		const sync = () => {
			update();
			const shouldTick = !frameWindow.closed && !video.paused && !video.ended;
			if (shouldTick && frame === undefined)
				frame = frameWindow.requestAnimationFrame(tick);
			if (!shouldTick && frame !== undefined) {
				if (!frameWindow.closed) frameWindow.cancelAnimationFrame(frame);
				frame = undefined;
			}
		};
		function tick() {
			frame = undefined;
			sync();
		}

		const events = [
			"play",
			"playing",
			"pause",
			"seeking",
			"seeked",
			"timeupdate",
			"ended",
			"emptied",
		];
		for (const event of events) video.addEventListener(event, sync);
		sync();
		return () => {
			if (frame !== undefined && !frameWindow.closed)
				frameWindow.cancelAnimationFrame(frame);
			for (const event of events) video.removeEventListener(event, sync);
		};
	}, [animationWindow, cues, offset, videoRef]);

	return time === undefined ? null : (
		<CustomSubtitleCue cues={cues} time={time} style={style} compact={compact} />
	);
}

export function CustomSubtitleCue({
	cues,
	time,
	style,
	compact = false,
}: {
	cues: SubtitleCue[];
	time: number;
	style: SubtitleStyle;
	compact?: boolean;
}) {
	const activeCues = cues.filter(
		(candidate) => time >= candidate.start && time < candidate.end,
	);
	if (activeCues.length === 0) return null;
	const shadow = subtitleOuterShadow(style.borderSize, style.borderColor);
	const cueStyle: React.CSSProperties = {
		color: style.fontColor,
		backgroundColor: hexToRgba(style.backgroundColor, style.backgroundOpacity),
		fontFamily: SUBTITLE_FONT_STACKS[style.fontFamily],
		fontSize: compact
			? `clamp(10px, ${style.textScale / 20}cqh, 36px)`
			: `clamp(16px, ${style.textScale / 20}vh, 72px)`,
		fontWeight: style.bold ? 700 : 400,
		lineHeight: 1.15,
		whiteSpace: "pre-line",
		padding: style.backgroundOpacity ? "0.08em 0.2em" : undefined,
		textShadow: shadow,
	};
	return (
		<div
			data-testid="subtitle-overlay"
			className="pointer-events-none absolute inset-x-4 flex flex-col items-center gap-1 text-center"
			style={{
				bottom: `${compact ? Math.min(12, style.bottomSpacing) : style.bottomSpacing}px`,
			}}
			aria-live="off"
		>
			{activeCues.map((cue, index) => (
				<span
					data-testid="subtitle-cue"
					key={`${cue.start}-${cue.end}-${index}`}
					style={cueStyle}
				>
					{cue.text}
				</span>
			))}
		</div>
	);
}

export function TrickplayBubble({
	preview,
	compact = false,
	onError,
}: {
	preview: NonNullable<ReturnType<typeof trickplayPreview>> & {
		time: number;
		left: number;
	};
	compact?: boolean;
	onError: () => void;
}) {
	const scale = Math.min(
		1,
		(compact ? 160 : 240) / preview.width,
		(compact ? 100 : 150) / preview.height,
	);
	const previewWidth = preview.width * scale;
	const previewEdge = previewWidth / 2;
	return (
		<div
			className="zenstream-player-timeline-preview pointer-events-none absolute bottom-8 z-20 -translate-x-1/2 overflow-hidden rounded-md border border-white/20 bg-black shadow-2xl"
			style={{
				left: `clamp(${previewEdge}px, ${preview.left * 100}%, calc(100% - ${previewEdge}px))`,
				width: previewWidth,
			}}
		>
			<div
				className="relative overflow-hidden"
				style={{ height: preview.height * scale }}
			>
				<Image
					src={preview.url}
					alt="Timeline preview"
					width={preview.width * preview.columns}
					height={preview.height * preview.rows}
					unoptimized
					onError={onError}
					className="absolute left-0 top-0 max-w-none"
					style={{
						width: preview.width * preview.columns * scale,
						height: preview.height * preview.rows * scale,
						transform: `translate(${-preview.cellX * preview.width * scale}px, ${-preview.cellY * preview.height * scale}px)`,
					}}
				/>
			</div>
			<span className="block px-2 py-1 text-center text-xs text-white/80">
				{formatTime(preview.time)}
			</span>
		</div>
	);
}
