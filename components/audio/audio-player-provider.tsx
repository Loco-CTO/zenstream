"use client";

import Hls from "hls.js";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from "react";
import {
	endPlaybackViewer,
	fetchArtistTracks,
	fetchAudioAlbumData,
	getPlaybackInfo,
	playbackUrl,
	playbackUrlWithAccess,
	recordAudioPlayStart,
	reportPlayback,
	refreshPlaybackAccess,
	savedPlaybackPositionSeconds,
	supportsMusicDataSaver,
	setFavorite,
	type MediaItem,
	type PlaybackInfo,
	withPrimaryArtworkFallback,
} from "@/lib/media-api";
import { usePlaybackBehaviorPreferences } from "@/components/playback-behavior-preferences-provider";
import { useI18n } from "@/lib/i18n";
import {
	confirmsMusicDataSaver,
	MUSIC_DATA_SAVER_PROFILE,
} from "@/lib/music-data-saver";
import { shouldUseHlsJs } from "@/lib/browser-device-profile";
import { subscribeToVideoPlaybackStarted } from "@/lib/video-playback-events";
import type { AuthSession } from "@/lib/session";
import {
	orderAudioPlaylistStart,
	selectNextAudioQueueEntry,
	selectPreviousAudioQueueEntry,
} from "@/components/audio/audio-queue-logic";
import {
	readStoredAudioPlayerPreferences,
	writeStoredAudioPlayerPreferences,
	type AudioLoopMode,
	type AudioPlayerPreferences,
} from "@/lib/player-preferences";

export type { AudioLoopMode } from "@/lib/player-preferences";

export type AudioQueueEntry = {
	download?: { source: LocalAudioPlayback; session: AuthSession };
	id: string;
	track: MediaItem;
	playbackInstanceId: string;
};

type PendingAudio = { item: MediaItem; failed: boolean };

export type AudioPlayerState = {
	queue: AudioQueueEntry[];
	currentIndex: number;
	currentTrack: MediaItem | null;
	positionSeconds: number;
	durationSeconds: number;
	isPlaying: boolean;
	shuffle: boolean;
	volume: number;
	muted: boolean;
	loopMode: AudioLoopMode;
	isLoading: boolean;
	pendingAudio: PendingAudio | null;
	error: string | null;
	autoplayBlocked: boolean;
	queueOpen: boolean;
	lyricsOpen: boolean;
};

type AudioPlayerContextValue = AudioPlayerState & {
	localPlayback?: LocalAudioPlayback;
	session: AuthSession;
	playAlbum: (
		album: MediaItem,
		tracks: MediaItem[],
		selectedTrackId?: string,
		shuffle?: boolean,
		preserveSelectedFirst?: boolean,
	) => void;
	playAudioItem: (item: MediaItem, albumTracks?: MediaItem[]) => Promise<void>;
	cancelPendingAudio: () => void;
	addAlbumToQueue: (album: MediaItem, tracks: MediaItem[]) => void;
	togglePlay: () => void;
	stop: () => void;
	resume: () => void;
	playNext: () => void;
	playPrevious: () => void;
	playQueueItem: (index: number) => void;
	seek: (positionSeconds: number) => void;
	setVolume: (volume: number) => void;
	toggleMuted: () => void;
	toggleShuffle: () => void;
	cycleLoopMode: () => void;
	removeQueueItem: (entryId: string) => void;
	reorderQueue: (fromIndex: number, toIndex: number) => void;
	setQueueOpen: (open: boolean) => void;
	toggleLyrics: () => void;
	setLyricsOpen: (open: boolean) => void;
	toggleFavorite: () => Promise<void>;
	clearAudioPlayer: () => void;
};

type AudioPreferencesUpdate =
	| Partial<AudioPlayerPreferences>
	| ((current: AudioPlayerPreferences) => Partial<AudioPlayerPreferences>);

type MusicDataSaverErrorKey =
	| "musicDataSaverUnsupported"
	| "musicDataSaverUnconfirmed"
	| "musicDataSaverFailed";

class MusicDataSaverError extends Error {
	constructor(readonly key: MusicDataSaverErrorKey) {
		super(key);
	}
}

const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(null);

function newPlaybackInstanceId() {
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
		return crypto.randomUUID();
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function isExpectedPlayInterruption(error: unknown) {
	if (!error || typeof error !== "object") return false;
	const name = "name" in error ? error.name : undefined;
	const message = "message" in error ? error.message : undefined;
	return (
		name === "AbortError" ||
		(typeof message === "string" &&
			/play\(\).*request was interrupted/i.test(message))
	);
}

function uniqueTracks(tracks: MediaItem[]) {
	const seen = new Set<string>();
	return tracks.filter((track) => {
		if (!track.Id || seen.has(track.Id)) return false;
		seen.add(track.Id);
		return track.Type === "Audio";
	});
}

type LocalAudioPlayback = {
	source: (
		trackId: string,
	) => { url: string; artwork: string | null } | undefined;
	checkpoint: (
		trackId: string,
		position: number,
		duration: number,
		complete: boolean,
	) => void;
};

export function AudioPlayerProvider({
	session,
	watchHistoryEnabled: historyEnabled = true,
	localPlayback: availableDownloads,
	clearPlayback = false,
	onPlaybackStart,
	children,
}: {
	session: AuthSession;
	clearPlayback?: boolean;
	onPlaybackStart?: () => void;
	watchHistoryEnabled?: boolean;
	localPlayback?: LocalAudioPlayback;
	children: ReactNode;
}) {
	const { t } = useI18n();
	const { musicDataSaver } = usePlaybackBehaviorPreferences();
	const musicDataSaverRef = useRef(musicDataSaver);
	useEffect(() => {
		musicDataSaverRef.current = musicDataSaver;
	}, [musicDataSaver]);

	const [queue, setQueue] = useState<AudioQueueEntry[]>([]);
	const [currentIndex, setCurrentIndex] = useState(-1);
	const [positionSeconds, setPositionSeconds] = useState(0);
	const [durationSeconds, setDurationSeconds] = useState(0);
	const [isPlaying, setIsPlaying] = useState(false);
	const [preferences, setPreferences] = useState<AudioPlayerPreferences>(() =>
		readStoredAudioPlayerPreferences(),
	);
	const { shuffle, volume, muted, loopMode } = preferences;
	const [isLoading, setIsLoading] = useState(false);
	const [pendingAudio, setPendingAudio] = useState<PendingAudio | null>(null);
	const pendingAudioRequest = useRef<AbortController | null>(null);
	useEffect(() => () => pendingAudioRequest.current?.abort(), []);
	const [sourceRetry, setSourceRetry] = useState(0);
	const [playbackError, setError] = useState<
		string | MusicDataSaverError | null
	>(null);
	const error =
		playbackError instanceof MusicDataSaverError
			? t(playbackError.key)
			: playbackError;
	const [autoplayBlocked, setAutoplayBlocked] = useState(false);
	const [queueOpen, setQueueOpen] = useState(false);
	const [lyricsOpen, setLyricsOpen] = useState(false);
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const hlsRef = useRef<{ generation: number; instance: Hls } | null>(null);
	const loadGeneration = useRef(0);
	const failedSourceRef = useRef<{
		entryId: string;
		retrying: boolean;
	} | null>(null);
	const playAttemptGeneration = useRef(0);
	const shouldPlayRef = useRef(false);
	const queueRef = useRef(queue);
	const currentIndexRef = useRef(currentIndex);
	const volumeRef = useRef(volume);
	const mutedRef = useRef(muted);
	const shuffleRef = useRef(shuffle);
	const loopModeRef = useRef(loopMode);
	const playedEntryIdsRef = useRef(new Set<string>());
	const shuffleHistoryRef = useRef<string[]>([]);
	const pendingStartPositionRef = useRef<{
		entryId: string;
		positionSeconds: number;
	} | null>(null);
	const progressReportedAt = useRef(0);
	const watchHistoryEnabled = useRef(historyEnabled);
	const playStartPromises = useRef(new Map<string, Promise<void>>());
	const playStartCompleted = useRef(new Set<string>());
	const playStartGeneration = useRef(0);

	const releaseHls = useCallback((generation?: number) => {
		const owner = hlsRef.current;
		if (!owner || (generation !== undefined && owner.generation !== generation))
			return;
		// Revoke ownership before destroy: it can dispatch events synchronously.
		hlsRef.current = null;
		owner.instance.destroy();
	}, []);

	const invalidatePlayAttempt = useCallback(() => {
		playAttemptGeneration.current += 1;
	}, []);

	const updatePreferences = useCallback((update: AudioPreferencesUpdate) => {
		setPreferences((current) => {
			const changes = typeof update === "function" ? update(current) : update;
			const next = { ...current, ...changes };
			writeStoredAudioPlayerPreferences(next);
			return next;
		});
	}, []);

	// Telemetry follows the current preference without replacing the playback callbacks.
	useLayoutEffect(() => {
		watchHistoryEnabled.current = historyEnabled;
	}, [historyEnabled]);

	useEffect(() => {
		queueRef.current = queue;
	}, [queue]);
	useEffect(() => {
		currentIndexRef.current = currentIndex;
	}, [currentIndex]);
	useEffect(() => {
		volumeRef.current = volume;
		mutedRef.current = muted;
		if (audioRef.current) audioRef.current.volume = muted ? 0 : volume;
	}, [muted, volume]);
	useEffect(() => {
		loopModeRef.current = loopMode;
	}, [loopMode]);
	useEffect(() => {
		shuffleRef.current = shuffle;
	}, [shuffle]);

	const currentEntry = queue[currentIndex] ?? null;
	const currentTrack = currentEntry?.track ?? null;
	const currentEntryId = currentEntry?.id;
	// The selected queue entry owns its local source until playback ends, even if the catalogue reconnects.
	const localPlayback = currentEntry?.download?.source ?? availableDownloads;
	const playbackSession = currentEntry?.download?.session ?? session;
	const isLocalPlayback = Boolean(localPlayback);
	const localSourceUrl = currentEntry
		? localPlayback?.source(currentEntry.track.Id)?.url
		: undefined;
	const remotePlaybackSession = isLocalPlayback ? undefined : playbackSession;
	const localPlaybackRef = useRef(localPlayback);
	useLayoutEffect(() => {
		localPlaybackRef.current = localPlayback;
	}, [localPlayback]);
	const playTrigger = useRef<Element | null>(null);
	useEffect(() => {
		if (!currentEntryId) return;
		const trigger = playTrigger.current;
		playTrigger.current = null;
		if (trigger && trigger === document.activeElement) {
			document
				.querySelector<HTMLElement>("[data-audio-player-bar]")
				?.focus({ preventScroll: true });
		}
	}, [currentEntryId]);

	const sendPlayStart = useCallback(
		(entry: AudioQueueEntry) => {
			if (
				!remotePlaybackSession ||
				!watchHistoryEnabled.current ||
				playStartCompleted.current.has(entry.id)
			)
				return;
			const pending = playStartPromises.current.get(entry.id);
			if (pending) return;
			const generation = playStartGeneration.current;
			const request = recordAudioPlayStart(
				remotePlaybackSession,
				entry.track.Id,
				entry.playbackInstanceId,
			)
				.then(() => {
					if (generation === playStartGeneration.current)
						playStartCompleted.current.add(entry.id);
				})
				.catch((requestError) => {
					playStartPromises.current.delete(entry.id);
					throw requestError;
				}) as Promise<void>;
			playStartPromises.current.set(entry.id, request);
			void request.catch((requestError) => {
				if (currentEntryId === entry.id)
					setError(
						requestError instanceof Error
							? requestError.message
							: "Could not record audio playback.",
					);
			});
		},
		[currentEntryId, remotePlaybackSession, watchHistoryEnabled],
	);

	const reportPosition = useCallback(
		(force = false, complete = false) => {
			const entry = queueRef.current[currentIndexRef.current];
			const audio = audioRef.current;
			if (!entry || !audio || (!localPlayback && !watchHistoryEnabled.current))
				return;
			const now = Date.now();
			if (!force && now - progressReportedAt.current < 10_000) return;
			progressReportedAt.current = now;
			if (localPlayback) {
				if (
					audio.src === localPlayback.source(entry.track.Id)?.url &&
					(!audio.ended || complete)
				) {
					localPlayback.checkpoint(
						entry.track.Id,
						audio.currentTime,
						audio.duration,
						complete,
					);
				}
				return;
			}
			void reportPlayback(
				session,
				entry.track.Id,
				audio.currentTime,
				audio.paused,
				audio.duration,
			).catch(() => undefined);
		},
		[localPlayback, session, watchHistoryEnabled],
	);

	const attemptPlay = useCallback(
		(entry: AudioQueueEntry) => {
			const audio = audioRef.current;
			if (!audio || !shouldPlayRef.current) return;
			const generation = ++playAttemptGeneration.current;
			void audio
				.play()
				.then(() => {
					if (
						generation !== playAttemptGeneration.current ||
						queueRef.current[currentIndexRef.current]?.id !== entry.id
					)
						return;
					playedEntryIdsRef.current.add(entry.id);
					setIsPlaying(true);
					setAutoplayBlocked(false);
					setError(null);
					sendPlayStart(entry);
				})
				.catch((playError) => {
					if (
						generation !== playAttemptGeneration.current ||
						queueRef.current[currentIndexRef.current]?.id !== entry.id
					)
						return;
					if (isExpectedPlayInterruption(playError)) {
						setIsPlaying(false);
						setAutoplayBlocked(false);
						return;
					}
					setIsPlaying(false);
					const blocked =
						typeof playError === "object" &&
						playError !== null &&
						"name" in playError &&
						playError.name === "NotAllowedError";
					setAutoplayBlocked(blocked);
					setError(
						typeof playError === "object" &&
							playError !== null &&
							"message" in playError &&
							typeof playError.message === "string"
							? playError.message
							: blocked
								? "Playback needs a user gesture."
								: "Audio could not be played.",
					);
				});
		},
		[sendPlayStart],
	);

	const transitionToQueueIndex = useCallback(
		(
			index: number,
			options: { resetPlayed?: boolean; recordHistory?: boolean } = {},
		) => {
			const target = queueRef.current[index];
			if (!target) return false;
			invalidatePlayAttempt();
			const current = queueRef.current[currentIndexRef.current];
			if (options.resetPlayed) {
				playedEntryIdsRef.current.clear();
				shuffleHistoryRef.current = [];
			}
			if (
				options.recordHistory !== false &&
				!options.resetPlayed &&
				shuffleRef.current &&
				current &&
				current.id !== target.id
			) {
				shuffleHistoryRef.current = [...shuffleHistoryRef.current, current.id];
			}
			pendingStartPositionRef.current = {
				entryId: target.id,
				positionSeconds: 0,
			};
			shouldPlayRef.current = true;
			currentIndexRef.current = index;
			setCurrentIndex(index);
			return true;
		},
		[invalidatePlayAttempt],
	);

	useEffect(() => {
		const audio = audioRef.current;
		if (!audio) return;
		const onTimeUpdate = () => {
			setPositionSeconds(audio.currentTime || 0);
			reportPosition();
		};
		const onLoadedMetadata = () => {
			const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
			setDurationSeconds(duration || currentEntry?.track.DurationSeconds || 0);
		};
		const onPlay = () => {
			// A pending play can arrive after video has taken playback ownership.
			if (!shouldPlayRef.current) {
				audio.pause();
				return;
			}
			setIsPlaying(true);
			onPlaybackStart?.();
			if (currentEntry) sendPlayStart(currentEntry);
		};
		const onPause = () => {
			setIsPlaying(false);
			reportPosition(true);
		};
		const onEnded = () => {
			reportPosition(true, true);
			const currentEntryAtEnd = queueRef.current[currentIndexRef.current];
			if (!currentEntryAtEnd) {
				shouldPlayRef.current = false;
				setIsPlaying(false);
				return;
			}
			const selection = selectNextAudioQueueEntry(
				queueRef.current,
				currentIndexRef.current,
				shuffleRef.current,
				loopModeRef.current,
				true,
				playedEntryIdsRef.current,
			);
			if (!selection) {
				invalidatePlayAttempt();
				shouldPlayRef.current = false;
				audio.pause();
				audio.currentTime = 0;
				setPositionSeconds(0);
				setIsPlaying(false);
				return;
			}
			playedEntryIdsRef.current = new Set(selection.playedEntryIds);
			if (selection.index === currentIndexRef.current) {
				shouldPlayRef.current = true;
				audio.currentTime = 0;
				setPositionSeconds(0);
				attemptPlay(currentEntryAtEnd);
				return;
			}
			transitionToQueueIndex(selection.index, {
				resetPlayed: selection.resetPlayed,
			});
		};
		const onError = () => {
			setIsPlaying(false);
			setError("Audio could not be played.");
		};
		audio.addEventListener("timeupdate", onTimeUpdate);
		audio.addEventListener("loadedmetadata", onLoadedMetadata);
		audio.addEventListener("play", onPlay);
		audio.addEventListener("pause", onPause);
		audio.addEventListener("ended", onEnded);
		audio.addEventListener("error", onError);
		return () => {
			audio.removeEventListener("timeupdate", onTimeUpdate);
			audio.removeEventListener("loadedmetadata", onLoadedMetadata);
			audio.removeEventListener("play", onPlay);
			audio.removeEventListener("pause", onPause);
			audio.removeEventListener("ended", onEnded);
			audio.removeEventListener("error", onError);
		};
	}, [
		attemptPlay,
		currentEntry,
		onPlaybackStart,
		reportPosition,
		sendPlayStart,
		transitionToQueueIndex,
		invalidatePlayAttempt,
	]);

	useEffect(() => {
		const audio = audioRef.current;
		// Favorite updates replace the entry object, not the selected playback.
		const entry = queueRef.current[currentIndexRef.current];
		const generation = ++loadGeneration.current;
		failedSourceRef.current = null;
		let active = true;
		let accessRefreshTimer: number | undefined;
		// Keep the checkpoint owner for this load while allowing snapshots to
		// replace their callbacks without restarting the media element.
		const localCheckpoint = localPlaybackRef.current?.checkpoint;
		const ownsHls = (instance: Hls) =>
			active &&
			generation === loadGeneration.current &&
			hlsRef.current?.instance === instance;
		if (!audio || !entry || entry.id !== currentEntryId) {
			if (audio) {
				audio.pause();
				audio.removeAttribute("src");
				audio.load();
			}
			setIsLoading(false);
			setIsPlaying(false);
			setPositionSeconds(0);
			setDurationSeconds(0);
			return;
		}
		setIsLoading(true);
		setIsPlaying(false);
		setPositionSeconds(0);
		setDurationSeconds(entry.track.DurationSeconds ?? 0);
		setError(null);
		setAutoplayBlocked(false);
		const pendingStart = pendingStartPositionRef.current;
		const startPosition =
			pendingStart?.entryId === entry.id
				? pendingStart.positionSeconds
				: savedPlaybackPositionSeconds(entry.track);
		const applyStartPosition = () => {
			if (
				!active ||
				generation !== loadGeneration.current ||
				audioRef.current !== audio
			)
				return false;
			const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
			const target = Math.max(
				0,
				Number.isFinite(startPosition) ? startPosition : 0,
			);
			const boundedTarget = duration > 0 ? Math.min(target, duration) : target;
			try {
				audio.currentTime = boundedTarget;
			} catch {
				// The browser may reject a seek until metadata is available; the next
				// metadata event will retry it.
				return false;
			}
			if (pendingStartPositionRef.current?.entryId === entry.id)
				pendingStartPositionRef.current = null;
			return true;
		};
		const onStartMetadata = () => {
			if (applyStartPosition())
				audio.removeEventListener("loadedmetadata", onStartMetadata);
		};
		audio.addEventListener("loadedmetadata", onStartMetadata);
		const renewAccess = async (
			playback: PlaybackInfo,
			expiresInSeconds: number,
		) => {
			const source = playback.source;
			const sourceId = source?.Id;
			if (!source || !sourceId || !remotePlaybackSession) return;
			if (
				!active ||
				generation !== loadGeneration.current ||
				queueRef.current[currentIndexRef.current]?.id !== entry.id
			)
				return;
			try {
				const refreshed = await refreshPlaybackAccess(
					remotePlaybackSession,
					entry.track.Id,
					sourceId,
					playback.sessionId,
					source.playbackAccessMode,
					source.playbackLeaseToken,
				);
				if (
					!active ||
					generation !== loadGeneration.current ||
					queueRef.current[currentIndexRef.current]?.id !== entry.id
				)
					return;
				if (
					source.playbackAccessMode === "lease-v1" &&
					refreshed.playbackAccessMode === "lease-v1"
				) {
					scheduleAccessRenewal(playback, refreshed.expiresIn);
					return;
				}
				if (!refreshed.ticket) {
					scheduleAccessRenewal(playback, expiresInSeconds, 30_000);
					return;
				}
				const nextUrl = playbackUrlWithAccess(source, refreshed.ticket);
				const position = audio.currentTime;
				const shouldPlay = !audio.paused;
				const restorePositionAndPlay = () => {
					if (!active || generation !== loadGeneration.current) return;
					try {
						audio.currentTime = position;
					} catch {
						// Metadata may not be ready until a later event.
					}
					if (shouldPlay && shouldPlayRef.current) attemptPlay(entry);
				};
				releaseHls(generation);
				if (
					/\.m3u8(?:\?|$)/i.test(nextUrl) &&
					shouldUseHlsJs() &&
					Hls.isSupported()
				) {
					const hls = new Hls({ enableWorker: true });
					hlsRef.current = { generation, instance: hls };
					hls.on(Hls.Events.MANIFEST_PARSED, () => {
						if (ownsHls(hls)) restorePositionAndPlay();
					});
					hls.on(Hls.Events.ERROR, (_event, data) => {
						if (data.fatal && ownsHls(hls))
							setError("Audio stream could not be loaded.");
					});
					hls.loadSource(nextUrl);
					hls.attachMedia(audio);
				} else {
					audio.addEventListener("loadedmetadata", restorePositionAndPlay, {
						once: true,
					});
					audio.src = nextUrl;
					audio.load();
				}
				scheduleAccessRenewal(playback, refreshed.expiresIn);
			} catch {
				if (active) scheduleAccessRenewal(playback, expiresInSeconds, 30_000);
			}
		};
		const scheduleAccessRenewal = (
			playback: PlaybackInfo,
			expiresInSeconds: number,
			retryDelayMs?: number,
		) => {
			if (!playback.source?.Id) return;
			if (accessRefreshTimer !== undefined)
				window.clearTimeout(accessRefreshTimer);
			accessRefreshTimer = window.setTimeout(
				() => void renewAccess(playback, expiresInSeconds),
				retryDelayMs ??
					Math.max(15_000, (Math.max(30, expiresInSeconds) - 60) * 1000),
			);
		};
		const isCurrentLoad = () =>
			active &&
			generation === loadGeneration.current &&
			audioRef.current === audio &&
			queueRef.current[currentIndexRef.current]?.id === entry.id;
		const playWhenRequested = () => {
			if (isCurrentLoad() && shouldPlayRef.current) attemptPlay(entry);
		};
		// Snapshot this preference at source start. Toggling it must not reload
		// media that already belongs to the current queue entry.
		const dataSaver = !isLocalPlayback && musicDataSaverRef.current;
		const capabilityCheck = dataSaver ? new AbortController() : undefined;
		let dataSaverViewerId: string | undefined;
		const retireDataSaverViewer = () => {
			const viewerId = dataSaverViewerId;
			dataSaverViewerId = undefined;
			if (viewerId && remotePlaybackSession)
				void endPlaybackViewer(remotePlaybackSession, viewerId).catch(
					() => undefined,
				);
		};
		const negotiate = async () => {
			if (isLocalPlayback) {
				if (!localSourceUrl)
					throw new Error("This track is no longer available on this device.");
				return { source: { url: localSourceUrl } } satisfies PlaybackInfo;
			}
			if (!remotePlaybackSession) return;
			if (capabilityCheck) {
				const supported = await supportsMusicDataSaver(
					remotePlaybackSession,
					capabilityCheck.signal,
				);
				if (!isCurrentLoad()) return;
				if (!supported) throw new MusicDataSaverError("musicDataSaverUnsupported");
			}
			return getPlaybackInfo(remotePlaybackSession, entry.track.Id, {
				startPositionSeconds: startPosition,
				...(dataSaver && { audioStreamingProfile: MUSIC_DATA_SAVER_PROFILE }),
			});
		};
		void negotiate()
			.then((playback) => {
				if (!playback) return;
				if (dataSaver)
					dataSaverViewerId =
						playback.source?.viewerSessionId ?? playback.viewerSessionId;
				if (!isCurrentLoad()) {
					retireDataSaverViewer();
					return;
				}
				const url = isLocalPlayback
					? playback.source?.url
					: playbackUrl(playback.source);
				if (!url)
					throw new Error("This track is no longer available on this device.");
				if (dataSaver && !confirmsMusicDataSaver(playback, url))
					throw new MusicDataSaverError("musicDataSaverUnconfirmed");
				scheduleAccessRenewal(
					playback,
					playback.accessExpiresIn ?? playback.source?.accessExpiresIn ?? 15 * 60,
				);
				audio.volume = mutedRef.current ? 0 : volumeRef.current;
				audio.preload = "metadata";
				if (/\.m3u8(?:\?|$)/i.test(url) && shouldUseHlsJs() && Hls.isSupported()) {
					const hls = new Hls({ enableWorker: true });
					hlsRef.current = { generation, instance: hls };
					hls.once(Hls.Events.MANIFEST_PARSED, () => {
						if (!ownsHls(hls)) return;
						applyStartPosition();
						playWhenRequested();
					});
					hls.on(Hls.Events.ERROR, (_event, data) => {
						if (data.fatal && ownsHls(hls))
							setError("Audio stream could not be loaded.");
					});
					hls.loadSource(url);
					hls.attachMedia(audio);
				} else {
					audio.src = url;
					audio.load();
					// A directly assigned source can be ordinary audio or native HLS.
					playWhenRequested();
				}
				setIsLoading(false);
			})
			.catch((loadError) => {
				retireDataSaverViewer();
				if (!isCurrentLoad()) return;
				failedSourceRef.current = { entryId: entry.id, retrying: false };
				setIsLoading(false);
				setError(
					loadError instanceof MusicDataSaverError
						? loadError
						: dataSaver
							? new MusicDataSaverError("musicDataSaverFailed")
							: loadError instanceof Error
								? loadError.message
								: "Audio could not be loaded.",
				);
			});
		return () => {
			active = false;
			capabilityCheck?.abort();
			releaseHls(generation);
			retireDataSaverViewer();
			if (accessRefreshTimer !== undefined)
				window.clearTimeout(accessRefreshTimer);
			invalidatePlayAttempt();
			audio.removeEventListener("loadedmetadata", onStartMetadata);
			if (isLocalPlayback && !audio.ended && audio.src === localSourceUrl) {
				localCheckpoint?.(entry.track.Id, audio.currentTime, audio.duration, false);
			}
			audio.pause();
			audio.removeAttribute("src");
			audio.load();
		};
	}, [
		attemptPlay,
		currentEntryId,
		invalidatePlayAttempt,
		releaseHls,
		isLocalPlayback,
		localSourceUrl,
		remotePlaybackSession,
		sourceRetry,
	]);

	const makeEntries = useCallback(
		(tracks: MediaItem[]) => {
			return uniqueTracks(tracks).map((track) => {
				const playbackInstanceId = newPlaybackInstanceId();
				return {
					id: `${track.Id}:${playbackInstanceId}`,
					track,
					playbackInstanceId,
					download: availableDownloads
						? { source: availableDownloads, session }
						: undefined,
				};
			});
		},
		[availableDownloads, session],
	);

	const cancelPendingAudio = useCallback(() => {
		pendingAudioRequest.current?.abort();
		pendingAudioRequest.current = null;
		setPendingAudio(null);
	}, []);

	useEffect(
		() =>
			subscribeToVideoPlaybackStarted(() => {
				// Keep the queue for an explicit resume, while cancelling any pending
				// negotiation or play attempt that could start audio over the video.
				cancelPendingAudio();
				shouldPlayRef.current = false;
				invalidatePlayAttempt();
				audioRef.current?.pause();
				setIsPlaying(false);
				setAutoplayBlocked(false);
			}),
		[cancelPendingAudio, invalidatePlayAttempt],
	);

	const playAlbum = useCallback(
		(
			album: MediaItem,
			tracks: MediaItem[],
			selectedTrackId?: string,
			useShuffle = shuffle,
			preserveSelectedFirst = false,
		) => {
			const unique = uniqueTracks(tracks).map((track) =>
				withPrimaryArtworkFallback(track, album),
			);
			const selectedIndex = selectedTrackId
				? unique.findIndex((track) => track.Id === selectedTrackId)
				: 0;
			const ordered = orderAudioPlaylistStart(
				unique,
				selectedIndex >= 0 ? selectedIndex : 0,
				useShuffle,
				preserveSelectedFirst && selectedIndex >= 0,
			);
			if (!ordered.length) return;
			// Only transfer focus on explicit playback, never on an automatic queue advance.
			playTrigger.current = document.activeElement?.closest("[data-start-audio]")
				? document.activeElement
				: null;
			cancelPendingAudio();
			invalidatePlayAttempt();
			const entries = makeEntries(ordered);
			const requestedIndex = selectedTrackId
				? entries.findIndex((entry) => entry.track.Id === selectedTrackId)
				: 0;
			const index = requestedIndex >= 0 ? requestedIndex : 0;
			playedEntryIdsRef.current.clear();
			shuffleHistoryRef.current = [];
			pendingStartPositionRef.current = {
				entryId: entries[index].id,
				positionSeconds: availableDownloads
					? savedPlaybackPositionSeconds(entries[index].track)
					: 0,
			};
			shouldPlayRef.current = true;
			queueRef.current = entries;
			currentIndexRef.current = index;
			setQueue(entries);
			setCurrentIndex(index);
			setQueueOpen(false);
			setError(null);
		},
		[
			cancelPendingAudio,
			invalidatePlayAttempt,
			availableDownloads,
			makeEntries,
			shuffle,
		],
	);

	const playAudioItem = useCallback(
		async (item: MediaItem, albumTracks?: MediaItem[]) => {
			const isTrack = item.Type === "Audio";
			const isArtist = item.Type === "MusicArtist";
			const albumId = isTrack ? item.AlbumId : item.Id;
			if (isTrack && (albumTracks?.length || !albumId)) {
				playAlbum(item, albumTracks?.length ? albumTracks : [item], item.Id, false);
				return;
			}
			if (!albumId) return;

			pendingAudioRequest.current?.abort();
			const request = new AbortController();
			pendingAudioRequest.current = request;
			setPendingAudio({ item, failed: false });

			let album = item;
			let tracks: MediaItem[] = [];
			try {
				if (isArtist) {
					tracks = uniqueTracks(await fetchArtistTracks(session, item.Id));
				} else {
					const data = await fetchAudioAlbumData(session, albumId);
					album = data.album;
					tracks = uniqueTracks(data.tracks);
				}
			} catch {
				// A track card can still play its own item if its album is unavailable.
			}
			if (request.signal.aborted) return;

			if (isTrack) {
				playAlbum(
					album,
					tracks.some((track) => track.Id === item.Id) ? tracks : [item],
					item.Id,
					false,
				);
			} else if (tracks.length) {
				playAlbum(album, tracks);
			} else {
				pendingAudioRequest.current = null;
				setPendingAudio({ item, failed: true });
			}
		},
		[playAlbum, session],
	);

	const addAlbumToQueue = useCallback(
		(album: MediaItem, tracks: MediaItem[]) => {
			const entries = makeEntries(
				uniqueTracks(tracks).map((track) =>
					withPrimaryArtworkFallback(track, album),
				),
			);
			if (!entries.length) return;
			const wasEmpty = queueRef.current.length === 0;
			const nextQueue = wasEmpty ? entries : [...queueRef.current, ...entries];
			queueRef.current = nextQueue;
			setQueue(nextQueue);
			if (wasEmpty) {
				playedEntryIdsRef.current.clear();
				shuffleHistoryRef.current = [];
				pendingStartPositionRef.current = {
					entryId: entries[0].id,
					positionSeconds: 0,
				};
				setCurrentIndex(0);
			}
		},
		[makeEntries],
	);

	const requestPlay = useCallback(
		(entry: AudioQueueEntry) => {
			shouldPlayRef.current = true;
			setAutoplayBlocked(false);
			const failure = failedSourceRef.current;
			if (failure?.entryId === entry.id) {
				if (!failure.retrying) {
					// Multiple controls may request Play before the load effect runs.
					failure.retrying = true;
					setSourceRetry((attempt) => attempt + 1);
				}
			} else if (audioRef.current?.getAttribute("src")) {
				attemptPlay(entry);
			}
		},
		[attemptPlay],
	);

	const togglePlay = useCallback(() => {
		const audio = audioRef.current;
		const entry = queueRef.current[currentIndexRef.current];
		if (!audio || !entry) return;
		if (audio.paused) {
			requestPlay(entry);
		} else {
			shouldPlayRef.current = false;
			invalidatePlayAttempt();
			audio.pause();
		}
	}, [requestPlay, invalidatePlayAttempt]);

	const resume = useCallback(() => {
		const entry = queueRef.current[currentIndexRef.current];
		if (!entry) return;
		requestPlay(entry);
	}, [requestPlay]);

	const playNext = useCallback(() => {
		const selection = selectNextAudioQueueEntry(
			queueRef.current,
			currentIndexRef.current,
			shuffleRef.current,
			loopModeRef.current,
			false,
			playedEntryIdsRef.current,
		);
		if (!selection) {
			invalidatePlayAttempt();
			shouldPlayRef.current = false;
			audioRef.current?.pause();
			if (audioRef.current) audioRef.current.currentTime = 0;
			setPositionSeconds(0);
			setIsPlaying(false);
			return;
		}
		playedEntryIdsRef.current = new Set(selection.playedEntryIds);
		transitionToQueueIndex(selection.index, {
			resetPlayed: selection.resetPlayed,
		});
	}, [invalidatePlayAttempt, transitionToQueueIndex]);

	const playPrevious = useCallback(() => {
		const audio = audioRef.current;
		if (audio && audio.currentTime > 3) {
			audio.currentTime = 0;
			setPositionSeconds(0);
			return;
		}
		const selection = selectPreviousAudioQueueEntry(
			queueRef.current,
			currentIndexRef.current,
			shuffleRef.current,
			shuffleHistoryRef.current,
		);
		if (!selection) return;
		shuffleHistoryRef.current = selection.history;
		transitionToQueueIndex(selection.index, { recordHistory: false });
	}, [transitionToQueueIndex]);

	const playQueueItem = useCallback(
		(index: number) => {
			if (index < 0 || index >= queueRef.current.length) return;
			if (index === currentIndexRef.current) {
				const entry = queueRef.current[index];
				const audio = audioRef.current;
				if (audio?.ended) {
					audio.currentTime = 0;
					setPositionSeconds(0);
				}
				requestPlay(entry);
				return;
			}
			transitionToQueueIndex(index);
		},
		[requestPlay, transitionToQueueIndex],
	);

	const seek = useCallback((nextPosition: number) => {
		const audio = audioRef.current;
		if (!audio || !Number.isFinite(nextPosition)) return;
		audio.currentTime = Math.max(0, nextPosition);
		setPositionSeconds(audio.currentTime);
	}, []);

	const setVolume = useCallback(
		(nextVolume: number) => {
			updatePreferences((current) => ({
				volume: Number.isFinite(nextVolume)
					? Math.max(0, Math.min(1, nextVolume))
					: current.volume,
				muted: false,
			}));
		},
		[updatePreferences],
	);

	const toggleMuted = useCallback(() => {
		updatePreferences((current) => ({ muted: !current.muted }));
	}, [updatePreferences]);

	const toggleShuffle = useCallback(() => {
		shuffleHistoryRef.current = [];
		updatePreferences((current) => ({ shuffle: !current.shuffle }));
	}, [updatePreferences]);

	const cycleLoopMode = useCallback(() => {
		updatePreferences((current) => ({
			loopMode:
				current.loopMode === "off"
					? "queue"
					: current.loopMode === "queue"
						? "single"
						: "off",
		}));
	}, [updatePreferences]);

	const removeQueueItem = useCallback((entryId: string) => {
		playedEntryIdsRef.current.delete(entryId);
		shuffleHistoryRef.current = shuffleHistoryRef.current.filter(
			(historyEntryId) => historyEntryId !== entryId,
		);
		const current = queueRef.current;
		const removedIndex = current.findIndex((entry) => entry.id === entryId);
		if (removedIndex < 0) return;
		const next = current.filter((entry) => entry.id !== entryId);
		const currentIndex = currentIndexRef.current;
		const nextIndex =
			removedIndex === currentIndex
				? Math.min(removedIndex, next.length - 1)
				: removedIndex < currentIndex
					? currentIndex - 1
					: currentIndex;
		queueRef.current = next;
		currentIndexRef.current = nextIndex;
		if (removedIndex === currentIndex) {
			playAttemptGeneration.current += 1;
			pendingStartPositionRef.current = next[nextIndex]
				? { entryId: next[nextIndex].id, positionSeconds: 0 }
				: null;
			if (nextIndex < 0) shouldPlayRef.current = false;
		}
		setQueue(next);
		setCurrentIndex(nextIndex);
	}, []);

	const reorderQueue = useCallback((fromIndex: number, toIndex: number) => {
		const current = queueRef.current;
		if (
			fromIndex < 0 ||
			toIndex < 0 ||
			fromIndex >= current.length ||
			toIndex >= current.length ||
			fromIndex === toIndex
		)
			return;
		const next = [...current];
		const [entry] = next.splice(fromIndex, 1);
		next.splice(toIndex, 0, entry);
		const currentIndex = currentIndexRef.current;
		const nextIndex =
			currentIndex === fromIndex
				? toIndex
				: fromIndex < currentIndex && currentIndex <= toIndex
					? currentIndex - 1
					: toIndex <= currentIndex && currentIndex < fromIndex
						? currentIndex + 1
						: currentIndex;
		queueRef.current = next;
		currentIndexRef.current = nextIndex;
		setQueue(next);
		setCurrentIndex(nextIndex);
	}, []);

	const toggleFavorite = useCallback(async () => {
		const entry = queueRef.current[currentIndexRef.current];
		if (!entry) return;
		const previous = Boolean(entry.track.UserData?.IsFavorite);
		const next = !previous;
		const updateCurrentTrack = (favorite: boolean) => {
			setQueue((current) =>
				current.map((candidate) =>
					candidate.id === entry.id
						? {
								...candidate,
								track: {
									...candidate.track,
									UserData: {
										...candidate.track.UserData,
										IsFavorite: favorite,
									},
								},
							}
						: candidate,
				),
			);
		};

		updateCurrentTrack(next);
		try {
			await setFavorite(session, entry.track.Id, next);
		} catch (favoriteError) {
			updateCurrentTrack(previous);
			setError(
				favoriteError instanceof Error
					? favoriteError.message
					: "Could not update the favorite.",
			);
		}
	}, [session]);

	const clearAudioPlayer = useCallback(() => {
		cancelPendingAudio();
		shouldPlayRef.current = false;
		invalidatePlayAttempt();
		queueRef.current = [];
		currentIndexRef.current = -1;
		playedEntryIdsRef.current.clear();
		shuffleHistoryRef.current = [];
		pendingStartPositionRef.current = null;
		loadGeneration.current += 1;
		releaseHls();
		const audio = audioRef.current;
		if (audio) {
			audio.pause();
			audio.removeAttribute("src");
			audio.load();
		}
		setQueue([]);
		setCurrentIndex(-1);
		setIsPlaying(false);
		setPositionSeconds(0);
		setDurationSeconds(0);
		setIsLoading(false);
		setError(null);
		setAutoplayBlocked(false);
		setQueueOpen(false);
		setLyricsOpen(false);
		playStartGeneration.current += 1;
		playStartPromises.current.clear();
		playStartCompleted.current.clear();
	}, [cancelPendingAudio, invalidatePlayAttempt, releaseHls]);

	useEffect(() => {
		if (!clearPlayback) return;
		let active = true;
		queueMicrotask(() => {
			if (active) clearAudioPlayer();
		});
		return () => {
			active = false;
		};
	}, [clearAudioPlayer, clearPlayback]);

	const toggleLyrics = useCallback(() => {
		setLyricsOpen((current) => !current);
	}, []);

	const stop = useCallback(() => {
		clearAudioPlayer();
	}, [clearAudioPlayer]);

	const value = useMemo<AudioPlayerContextValue>(
		() => ({
			localPlayback,
			session,
			queue,
			currentIndex,
			currentTrack,
			positionSeconds,
			durationSeconds,
			isPlaying,
			shuffle,
			volume,
			muted,
			loopMode,
			isLoading,
			pendingAudio,
			error,
			autoplayBlocked,
			queueOpen,
			lyricsOpen,
			playAlbum,
			playAudioItem,
			cancelPendingAudio,
			addAlbumToQueue,
			togglePlay,
			stop,
			resume,
			playNext,
			playPrevious,
			playQueueItem,
			seek,
			setVolume,
			toggleMuted,
			toggleShuffle,
			cycleLoopMode,
			removeQueueItem,
			reorderQueue,
			setQueueOpen,
			toggleLyrics,
			setLyricsOpen,
			toggleFavorite,
			clearAudioPlayer,
		}),
		[
			addAlbumToQueue,
			autoplayBlocked,
			cancelPendingAudio,
			clearAudioPlayer,
			currentIndex,
			currentTrack,
			cycleLoopMode,
			durationSeconds,
			error,
			isLoading,
			isPlaying,
			lyricsOpen,
			loopMode,
			pendingAudio,
			playAlbum,
			playNext,
			playQueueItem,
			playPrevious,
			playAudioItem,
			positionSeconds,
			queue,
			queueOpen,
			removeQueueItem,
			reorderQueue,
			resume,
			seek,
			localPlayback,
			session,
			setVolume,
			setLyricsOpen,
			stop,
			toggleMuted,
			shuffle,
			togglePlay,
			toggleShuffle,
			toggleFavorite,
			toggleLyrics,
			volume,
			muted,
		],
	);

	return (
		<AudioPlayerContext.Provider value={value}>
			<audio ref={audioRef} preload="metadata" aria-hidden="true" />
			{children}
		</AudioPlayerContext.Provider>
	);
}

export function useAudioPlayer() {
	const value = useContext(AudioPlayerContext);
	if (!value)
		throw new Error("useAudioPlayer must be used within AudioPlayerProvider");
	return value;
}
