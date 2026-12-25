"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AudioPlayerBar } from "@/components/audio/audio-player-bar";
import {
	AudioPlayerProvider,
	useAudioPlayer,
} from "@/components/audio/audio-player-provider";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import { PlaybackBehaviorPreferencesProvider } from "@/components/playback-behavior-preferences-provider";
import {
	exitFullscreenSafely,
	VideoPlayer,
} from "@/components/player/video-player";
import { SubtitlePreferencesProvider } from "@/components/subtitle-preferences-provider";
import type { DownloadEntry } from "@/lib/desktop-downloads";

import { playbackStreams, type MediaItem } from "@/lib/media-api";
import { getAuthSession, type AuthSession } from "@/lib/session";

function localItem(entry: DownloadEntry): MediaItem {
	return {
		Id: entry.itemId,
		Name: entry.title,
		Type: entry.type,
		SeriesName: entry.parentTitle,
		SeriesId: entry.type === "Episode" ? entry.parentId : undefined,
		Album: entry.type === "Audio" ? entry.parentTitle : undefined,
		ParentIndexNumber: entry.season ?? undefined,
		IndexNumber: entry.index ?? undefined,
		Overview: entry.overview,
		DurationSeconds: entry.duration,
		RunTimeTicks: (entry.duration ?? 0) * 10_000_000,
		UserData: { PlaybackPositionTicks: entry.resumeAt * 10_000_000 },
	};
}

function localSession(): AuthSession {
	return (
		getAuthSession() ?? {
			token: "",
			userId: "desktop-offline",
			username: "ZenStream",
		}
	);
}

export function DownloadedVideoHost({
	localPath,
	entry,
	groupId,
	stop,
}: {
	entry?: DownloadEntry;
	groupId: string | null;
	localPath?: string;
	stop: boolean;
}) {
	const snapshot = useDesktopDownloads()?.snapshot;
	const [playback, setPlayback] = useState<{
		entry: DownloadEntry;
		groupId: string | null;
		localPath?: string;
	}>();
	const [pipItemId, setPipItemId] = useState<string | null>(null);
	const onDesktopPipChange = useCallback((itemId: string, active: boolean) => {
		setPipItemId((current) =>
			active ? itemId : current === itemId ? null : current,
		);
	}, []);
	const sourceAvailable = snapshot?.entries.some(
		(candidate) =>
			candidate.id === playback?.entry.id &&
			candidate.status === "saved" &&
			candidate.url,
	);

	if (entry && !stop && playback?.entry.id !== entry.id)
		setPlayback({ entry, groupId, localPath });
	else if (
		playback &&
		(stop || !sourceAvailable || (!entry && pipItemId !== playback.entry.itemId))
	)
		setPlayback(undefined);

	if (!playback || stop) return null;
	const minimized = entry?.id !== playback.entry.id;
	const params = new URLSearchParams();
	if (playback.groupId) params.set("group", playback.groupId);
	const origin = playback.localPath
		? new URL(playback.localPath, "https://localhost")
		: null;
	origin?.searchParams.delete("localPlay");
	const back = origin
		? origin.pathname + origin.search
		: params.size
			? "/downloads?" + params
			: "/downloads";
	params.set("play", playback.entry.id);
	return (
		<div
			className={minimized ? "pointer-events-none opacity-0" : "contents"}
			inert={minimized}
		>
			<DownloadedVideo
				key={playback.entry.id}
				entry={playback.entry}
				back={back}
				playPath={playback.localPath ?? "/downloads?" + params}
				minimized={minimized}
				pictureInPicture={pipItemId === playback.entry.itemId}
				onDesktopPipChange={onDesktopPipChange}
			/>
		</div>
	);
}

function DownloadedVideo({
	entry,
	back,
	playPath,
	minimized,
	pictureInPicture,
	onDesktopPipChange,
}: {
	entry: DownloadEntry;
	back: string;
	playPath: string;
	minimized: boolean;
	pictureInPicture: boolean;
	onDesktopPipChange: (itemId: string, active: boolean) => void;
}) {
	const api = useDesktopDownloads()?.api;
	const router = useRouter();
	const [source] = useState(entry);
	const [session] = useState(localSession);
	const [item] = useState(() => localItem(source));
	const diagnostics = api?.diagnostics;
	const playing = useRef(false);
	const logStop = useCallback(
		(reason: "media-ended" | "player-closed") => {
			if (!playing.current) return;
			playing.current = false;
			diagnostics?.report("local.video-stopped", reason);
		},
		[diagnostics],
	);
	useEffect(() => () => logStop("player-closed"), [logStop]);
	const localPlayback = useMemo(
		() => ({
			url: source.url ?? "",
			subtitleUrls: source.subtitles.map((track) => track.url),
			checkpoint: (position: number, duration: number, complete: boolean) => {
				void api
					?.checkpoint(source.id, position, duration, complete)
					.catch(() => undefined);
			},
		}),
		[api, source],
	);
	const [streams] = useState(() =>
		playbackStreams({
			source: {
				Id: source.id,
				mode: "direct",
				SupportsDirectPlay: true,
				durationSeconds: source.duration,
				MediaStreams: source.subtitles.map((track, index) => ({
					Index: index,
					Type: "Subtitle",
					Language: track.language,
					DisplayTitle: track.label,
				})),
			},
		}),
	);
	const close = () => {
		exitFullscreenSafely();
		if (!minimized) router.replace(back);
	};
	return (
		<div
			className="contents"
			onPlayingCapture={(event) => {
				if (!(event.target instanceof HTMLVideoElement) || playing.current) return;
				playing.current = true;
				diagnostics?.report("local.video-started");
			}}
			onEndedCapture={() => logStop("media-ended")}
			onErrorCapture={(event) => {
				if (event.target instanceof HTMLVideoElement)
					diagnostics?.report("local.video-interrupted", "media-error");
			}}
		>
			<SubtitlePreferencesProvider>
				<PlaybackBehaviorPreferencesProvider userId={session.userId}>
					<VideoPlayer
						item={item}
						session={session}
						initialStreams={streams}
						localPlayback={localPlayback}
						watchHistoryEnabled={false}
						minimized={minimized}
						onDesktopPipChange={onDesktopPipChange}
						onExpand={() => router.push(playPath)}
						onBack={pictureInPicture ? close : undefined}
						onClose={close}
					/>
				</PlaybackBehaviorPreferencesProvider>
			</SubtitlePreferencesProvider>
		</div>
	);
}

export function DownloadedAudio({
	entry,
	entries,
	onStop,
}: {
	entry: DownloadEntry;
	entries: DownloadEntry[];
	onStop: () => void;
}) {
	const api = useDesktopDownloads()?.api;
	const [session] = useState(localSession);
	const [tracks] = useState(() =>
		entries
			.filter(
				(row) =>
					row.type === "Audio" &&
					row.status === "saved" &&
					row.url &&
					(entry.parentId ? row.parentId === entry.parentId : row.id === entry.id),
			)
			.sort((left, right) => (left.index ?? 0) - (right.index ?? 0)),
	);
	const [items] = useState(() => tracks.map(localItem));
	const localPlayback = useMemo(
		() => ({
			source: (trackId: string) => {
				const row = tracks.find((candidate) => candidate.itemId === trackId);
				return row?.url ? { url: row.url, artwork: row.artwork } : undefined;
			},
			checkpoint: (
				trackId: string,
				position: number,
				duration: number,
				complete: boolean,
			) => {
				const row = tracks.find((candidate) => candidate.itemId === trackId);
				if (row)
					void api
						?.checkpoint(row.id, position, duration, complete)
						.catch(() => undefined);
			},
		}),
		[api, tracks],
	);
	return (
		<PlaybackBehaviorPreferencesProvider userId={session.userId}>
			<AudioPlayerProvider
				session={session}
				localPlayback={localPlayback}
				watchHistoryEnabled={false}
			>
				<StartDownloadedAudio tracks={items} selectedId={entry.itemId} />
				<AudioPlayerBar onStop={onStop} />
			</AudioPlayerProvider>
		</PlaybackBehaviorPreferencesProvider>
	);
}

function StartDownloadedAudio({
	tracks,
	selectedId,
}: {
	tracks: MediaItem[];
	selectedId: string;
}) {
	const { playAlbum, isPlaying, error } = useAudioPlayer();
	const diagnostics = useDesktopDownloads()?.api.diagnostics;
	const started = useRef(false);
	const played = useRef(false);
	useEffect(() => {
		if (isPlaying && !played.current) {
			played.current = true;
			diagnostics?.report("local.music-started");
		}
	}, [diagnostics, isPlaying]);
	useEffect(() => {
		if (error) diagnostics?.report("local.music-interrupted", "media-error");
	}, [diagnostics, error]);
	useEffect(
		() => () => {
			if (played.current)
				diagnostics?.report("local.music-stopped", "player-closed");
		},
		[diagnostics],
	);
	useEffect(() => {
		const selected = tracks.find((track) => track.Id === selectedId);
		if (started.current || !selected) return;
		started.current = true;
		playAlbum(selected, tracks, selectedId, false);
	}, [playAlbum, selectedId, tracks]);
	return null;
}
