import { startHlsViewerControl } from "@/lib/hls-viewer-control";
import { act, fireEvent, render, within } from "@testing-library/react";
import Hls from "hls.js";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
	CustomSubtitleCue,
	TrickplayBubble,
	applyNativeSubtitleBottomSpacing,
	advanceToNextEpisode,
	advanceToNextEpisodeWithSyncplay,
	bufferedSecondsAhead,
	nextEpisodeSyncplayCommand,
	nativeSubtitleCueCss,
	nativeSubtitleLineHeight,
	nativeSubtitleLineNumber,
	nativeSubtitleTextLineCount,
	nativeSubtitleViewportHeight,
	nativeSubtitleVttWithBottomSpacing,
	normalizeBufferedRanges,
	bufferedRangeForPosition,
	disableNativeSubtitleTracks,
	exitFullscreenSafely,
	HLS_TEXT_TRACK_CONFIG,
	optimisticSeekTimelineTarget,
	SkipMarkerActions,
	startSyncedMedia,
	syncplayBufferingReportIsCurrent,
	syncplayInitialLoading,
	syncplayItemIsLoading,
	syncplayMediaLoadIsReady,
	syncplayMediaIsReady,
	syncplayWaitingEventIsBuffering,
	syncplayWaitingIsSeekTransition,
	syncplayStateWantsPlaying,
	syncplayTimelineTarget,
	VideoPlayer,
	syncplayWaitingForMembers,
} from "@/components/player/video-player";
import {
	DEFAULT_SUBTITLE_STYLE,
	parseWebVttCues,
	SUBTITLE_STYLE_STORAGE_KEY,
} from "@/lib/subtitle-preferences";
import { I18nProvider } from "@/lib/i18n";
import {
	PlaybackBehaviorPreferencesProvider,
	playbackBehaviorStorageKey,
} from "@/components/playback-behavior-preferences-provider";
import { SubtitlePreferencesProvider } from "@/components/subtitle-preferences-provider";
import { SyncplayProvider } from "@/lib/syncplay";
import { ToastProvider } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import {
	AUDIO_PLAYER_PREFERENCES_STORAGE_KEY,
	VIDEO_PLAYER_PREFERENCES_STORAGE_KEY,
} from "@/lib/player-preferences";
import {
	getEpisodes,
	getPlaybackMarkers,
	getPlaybackInfo,
	getSeasons,
	heartbeatPlaybackViewer,
	endPlaybackViewer,
	playbackStreams,
	reportPlayback,
	setPlayed,
	playbackUrl,
	refreshPlaybackAccess,
	type MediaItem,
} from "@/lib/media-api";
import type { SyncplayGroup } from "@/lib/syncplay";
import { subscribeToVideoPlaybackStarted } from "@/lib/video-playback-events";

vi.mock("@/lib/hls-viewer-control", () => ({
	startHlsViewerControl: vi.fn(),
}));

vi.mock("@/lib/media-api", async () => {
	const actual =
		await vi.importActual<typeof import("@/lib/media-api")>("@/lib/media-api");
	return {
		...actual,
		getPlaybackInfo: vi.fn().mockResolvedValue({}),
		refreshPlaybackAccess: vi
			.fn()
			.mockResolvedValue({ ticket: "legacy-ticket", expiresIn: 900 }),
		getEpisodes: vi.fn().mockResolvedValue([]),
		getPlaybackMarkers: vi.fn().mockResolvedValue(null),
		getSeasons: vi.fn().mockResolvedValue([]),
		getTrickplayInfo: vi.fn().mockResolvedValue(undefined),
		heartbeatPlaybackViewer: vi.fn().mockResolvedValue({
			viewerSessionId: "viewer-1",
			commands: [],
		}),
		endPlaybackViewer: vi.fn().mockResolvedValue({
			viewerSessionId: "viewer-1",
			stopWorker: false,
		}),
		reportPlayback: vi.fn().mockResolvedValue(undefined),
		setPlayed: vi.fn().mockResolvedValue(undefined),
		playbackStreams: vi.fn().mockReturnValue({
			source: { TranscodingUrl: "/video.m3u8" },
			audio: [],
			subtitles: [],
			lyrics: [],
			qualities: [],
		}),
		playbackUrl: vi.fn().mockReturnValue("/video.m3u8"),
	};
});

const defaultPlaybackStreams = {
	source: { TranscodingUrl: "/video.m3u8" },
	audio: [],
	subtitles: [],
	lyrics: [],
	qualities: [],
} as ReturnType<typeof playbackStreams>;
const PLAYER_TIME_DISPLAY_STORAGE_KEY = "zenstream:player:time-display";

describe("video player controls", () => {
	it("recognizes the transient decoder window after a seek", () => {
		expect(syncplayWaitingIsSeekTransition(1500, 1000)).toBe(true);
		expect(syncplayWaitingIsSeekTransition(1000, 1000)).toBe(false);
	});

	it("rejects a delayed buffering report from an older seek timeline", () => {
		const report = {
			groupId: "group",
			itemId: "movie",
			mediaGeneration: 3,
			timelineRevision: 8,
			epoch: 4,
		};
		const current = {
			id: "group",
			itemId: "movie",
			mediaGeneration: 3,
			timelineRevision: 9,
			revision: 12,
		} as SyncplayGroup;

		expect(syncplayBufferingReportIsCurrent(report, current, 4)).toBe(false);
		expect(
			syncplayBufferingReportIsCurrent(
				{ ...report, timelineRevision: 9 },
				current,
				4,
			),
		).toBe(true);
		expect(syncplayBufferingReportIsCurrent(report, current, 5)).toBe(false);
	});
	beforeEach(() => {
		vi.useFakeTimers();
		const storage = new Map<string, string>();
		Object.defineProperty(window, "localStorage", {
			configurable: true,
			value: {
				getItem: (key: string) => storage.get(key) ?? null,
				setItem: (key: string, value: string) => storage.set(key, value),
				removeItem: (key: string) => storage.delete(key),
				clear: () => storage.clear(),
			},
		});
		window.localStorage.removeItem(PLAYER_TIME_DISPLAY_STORAGE_KEY);
		vi
			.mocked(playbackStreams)
			.mockReset()
			.mockReturnValue(defaultPlaybackStreams);
		vi
			.mocked(getPlaybackInfo)
			.mockReset()
			.mockResolvedValue({} as never);
		vi.mocked(playbackUrl).mockReset().mockReturnValue("/video.m3u8");
		vi
			.mocked(refreshPlaybackAccess)
			.mockReset()
			.mockResolvedValue({ ticket: "legacy-ticket", expiresIn: 900 });
		vi.mocked(getEpisodes).mockReset().mockResolvedValue([]);
		vi.mocked(getPlaybackMarkers).mockReset().mockResolvedValue(null);
		vi.mocked(getSeasons).mockReset().mockResolvedValue([]);
		vi
			.mocked(heartbeatPlaybackViewer)
			.mockReset()
			.mockResolvedValue({ viewerSessionId: "viewer-1", commands: [] });
		vi
			.mocked(endPlaybackViewer)
			.mockReset()
			.mockResolvedValue({ viewerSessionId: "viewer-1", stopWorker: false });
		vi.mocked(reportPlayback).mockReset().mockResolvedValue(undefined);
		vi.mocked(setPlayed).mockReset().mockResolvedValue(undefined);
	});
	afterEach(() => vi.useRealTimers());

	async function flushPlayerEffects() {
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
	}

	it("notifies music players when an active episode starts playing", async () => {
		const started = vi.fn();
		const unsubscribe = subscribeToVideoPlaybackStarted(started);
		try {
			const { view } = renderEpisodePlayer({ withNext: false });
			await flushPlayerEffects();
			const video = view.container.querySelector("video")!;
			Object.defineProperty(video, "paused", { configurable: true, value: false });
			fireEvent.play(video);
			expect(started).toHaveBeenCalledOnce();
			Object.defineProperty(video, "paused", { configurable: true, value: true });
			fireEvent.play(video);
			expect(started).toHaveBeenCalledOnce();
		} finally {
			unsubscribe();
		}
	});

	function renderEpisodePlayer({
		autoplayNextEpisode = true,
		withNext = true,
		viewerSessionId,
		initialStreams,
		initialSubtitleStreamIndex,
		minimized = false,
	}: {
		autoplayNextEpisode?: boolean;
		withNext?: boolean;
		viewerSessionId?: string;
		initialStreams?: ReturnType<typeof playbackStreams>;
		initialSubtitleStreamIndex?: number;
		minimized?: boolean;
	} = {}) {
		const session = { token: "token", userId: "user", username: "Alex" };
		const item = {
			Id: "episode-1",
			Name: "Episode 1",
			Type: "Episode",
			SeriesId: "series-1",
			ParentIndexNumber: 1,
			IndexNumber: 1,
			RunTimeTicks: 120 * 10_000_000,
		} as MediaItem;
		const next = {
			Id: "episode-2",
			Name: "Episode 2",
			Type: "Episode",
			SeriesId: "series-1",
			ParentIndexNumber: 1,
			IndexNumber: 2,
		} as MediaItem;
		vi.mocked(getSeasons).mockResolvedValue(
			withNext
				? ([
						{
							Id: "season-1",
							Name: "Season 1",
							Type: "Season",
							IndexNumber: 1,
						},
					] as MediaItem[])
				: [],
		);
		vi.mocked(getEpisodes).mockResolvedValue(withNext ? [next] : []);
		if (!autoplayNextEpisode)
			window.localStorage.setItem(
				playbackBehaviorStorageKey(session.userId),
				JSON.stringify({ autoplayNextEpisode: false, autoplayBrowse: true }),
			);
		const onNext = vi.fn();
		const onClose = vi.fn();
		const view = render(
			<I18nProvider locale="en">
				<PlaybackBehaviorPreferencesProvider userId={session.userId}>
					<SubtitlePreferencesProvider>
						<VideoPlayer
							item={item}
							session={session}
							initialStreams={
								initialStreams ??
								({
									source: {
										Id: "source-1",
										mode: "direct",
										url: "/episode.mp4",
										viewerSessionId,
									},
									audio: [],
									subtitles: [],
									qualities: [],
								} as ReturnType<typeof playbackStreams>)
							}
							minimized={minimized}
							initialSubtitleStreamIndex={initialSubtitleStreamIndex}
							onClose={onClose}
							onNext={onNext}
						/>
					</SubtitlePreferencesProvider>
				</PlaybackBehaviorPreferencesProvider>
			</I18nProvider>,
		);
		return { view, onNext, onClose };
	}

	it("shows trickplay on the mini-player timeline when source previews are available", () => {
		const { view } = renderEpisodePlayer({
			withNext: false,
			minimized: true,
			initialStreams: {
				source: {
					Id: "source-1",
					mode: "direct",
					url: "/episode.mp4",
					Trickplay: {
						"120": {
							frameWidth: 120,
							frameHeight: 68,
							columns: 10,
							rows: 6,
							intervalSeconds: 2,
							frameCount: 60,
							sheets: [{ index: 0, url: "/timeline-sheet.webp" }],
						},
					},
				},
				audio: [],
				subtitles: [],
				qualities: [],
			} as ReturnType<typeof playbackStreams>,
		});
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "duration", { configurable: true, value: 120 });
		fireEvent.loadedMetadata(video);
		const timeline = view.getByRole("slider", { name: "Seek" });
		vi.spyOn(timeline, "getBoundingClientRect").mockReturnValue({
			left: 0,
			width: 120,
			top: 0,
			right: 120,
			bottom: 20,
			height: 20,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});
		fireEvent(
			timeline,
			new MouseEvent("pointermove", { bubbles: true, clientX: 60 }),
		);
		expect(view.getByAltText("Timeline preview")).toHaveAttribute(
			"src",
			"/timeline-sheet.webp",
		);
		fireEvent.pointerLeave(timeline);
		expect(view.queryByAltText("Timeline preview")).not.toBeInTheDocument();
	});

	it("releases the media source when the mini-player closes", async () => {
		const { view, onClose } = renderEpisodePlayer({
			withNext: false,
			minimized: true,
		});
		await flushPlayerEffects();
		const video = view.container.querySelector("video")!;
		expect(video).toHaveAttribute("src", "/video.m3u8");
		const pause = vi.spyOn(video, "pause").mockImplementation(() => undefined);
		const load = vi.spyOn(video, "load").mockImplementation(() => {
			expect(video).not.toHaveAttribute("src");
		});
		onClose.mockImplementation(() => view.unmount());

		fireEvent.click(view.getByRole("button", { name: "Close" }));
		expect(video).not.toBeInTheDocument();
		expect(pause).toHaveBeenCalledOnce();
		expect(load).toHaveBeenCalledOnce();
	});

	it("keeps mini-player transport icons synchronized with the actual media element", async () => {
		const { view } = renderEpisodePlayer({ withNext: false, minimized: true });
		await flushPlayerEffects();
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "paused", { configurable: true, value: false });
		Object.defineProperty(video, "ended", { configurable: true, value: false });
		fireEvent.playing(video);
		expect(view.getByRole("button", { name: "Pause" })).toBeInTheDocument();
		Object.defineProperty(video, "paused", { configurable: true, value: true });
		fireEvent.pause(video);
		expect(view.getByRole("button", { name: "Play" })).toBeInTheDocument();
		Object.defineProperty(video, "paused", { configurable: true, value: false });
		fireEvent.timeUpdate(video);
		expect(view.getByRole("button", { name: "Pause" })).toBeInTheDocument();
	});

	it("scopes transport, seek, and volume shortcuts to focused player content", async () => {
		window.localStorage.setItem(
			VIDEO_PLAYER_PREFERENCES_STORAGE_KEY,
			JSON.stringify({ volume: 0.5, muted: false }),
		);
		const { view } = renderEpisodePlayer({ withNext: false });
		await flushPlayerEffects();
		const player = view.container.firstElementChild as HTMLElement;
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "duration", {
			configurable: true,
			value: 120,
		});
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 30,
		});
		Object.defineProperty(video, "paused", {
			configurable: true,
			value: true,
		});
		const play = vi.spyOn(video, "play").mockResolvedValue(undefined);

		expect(player).toHaveFocus();
		player.blur();
		fireEvent.keyDown(player, { key: "ArrowRight" });
		expect(video.currentTime).toBe(30);

		player.focus();
		fireEvent.keyDown(player, { key: "ArrowRight" });
		expect(video.currentTime).toBe(40);
		fireEvent.keyDown(player, { key: "J" });
		expect(video.currentTime).toBe(30);
		fireEvent.keyDown(player, { key: "ArrowUp" });
		expect(
			JSON.parse(
				window.localStorage.getItem(VIDEO_PLAYER_PREFERENCES_STORAGE_KEY) ?? "{}",
			),
		).toMatchObject({ volume: 0.55, muted: false });
		fireEvent.keyDown(player, { key: "ArrowDown" });
		fireEvent.keyDown(player, { key: "M" });
		expect(
			JSON.parse(
				window.localStorage.getItem(VIDEO_PLAYER_PREFERENCES_STORAGE_KEY) ?? "{}",
			),
		).toMatchObject({ volume: 0.5, muted: true });

		fireEvent.keyDown(player, { key: " " });
		expect(play).toHaveBeenCalledOnce();
		view.getByRole("slider", { name: "Volume" }).focus();
		fireEvent.keyDown(view.getByRole("slider", { name: "Volume" }), {
			key: "ArrowUp",
		});
		expect(
			JSON.parse(
				window.localStorage.getItem(VIDEO_PLAYER_PREFERENCES_STORAGE_KEY) ?? "{}",
			),
		).toMatchObject({ volume: 0.5, muted: true });
	});

	it("supports absolute seeking, playback speed, and timer display shortcuts", async () => {
		const { view } = renderEpisodePlayer({ withNext: false });
		await flushPlayerEffects();
		const player = view.container.firstElementChild as HTMLElement;
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "duration", {
			configurable: true,
			value: 120,
		});
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 30,
		});
		fireEvent.loadedMetadata(video);
		player.focus();

		fireEvent.keyDown(player, { key: "5" });
		expect(video.currentTime).toBe(60);
		fireEvent.keyDown(player, { key: "Home" });
		expect(video.currentTime).toBe(0);
		fireEvent.keyDown(player, { key: "End" });
		expect(video.currentTime).toBe(120);
		fireEvent.keyDown(player, { key: "<", shiftKey: true });
		expect(video.playbackRate).toBe(0.75);
		fireEvent.keyDown(player, { key: ">", shiftKey: true });
		expect(video.playbackRate).toBe(1);
		fireEvent.keyDown(player, { key: "t" });
		expect(view.getByTestId("player-time")).toHaveAccessibleName(
			"Show remaining time",
		);
	});

	it("keeps shortcuts available on the timeline and mini-player controls", async () => {
		const { view } = renderEpisodePlayer({ minimized: true });
		await flushPlayerEffects();
		const timer = view.getByTestId("player-time");
		timer.focus();
		const before = timer.textContent;
		fireEvent.keyDown(timer, { key: "t" });
		expect(timer.textContent).not.toBe(before);
		const slider = view.getByRole("slider");
		slider.focus();
		expect(fireEvent.keyDown(slider, { key: "ArrowLeft" })).toBe(true);
		fireEvent.keyDown(slider, { key: "?", shiftKey: true });
		expect(view.getByRole("dialog")).toHaveTextContent("Mini-player");
	});
	it("retains keyboard control after settings rows unmount", async () => {
		const { view } = renderEpisodePlayer({ withNext: false });
		await flushPlayerEffects();
		const player = view.container.firstElementChild as HTMLElement;
		const openSpeed = () => {
			fireEvent.click(view.getByRole("button", { name: "Settings" }));
			const row = view.getByRole("button", { name: "Playback speed" });
			row.focus();
			fireEvent.click(row);
		};
		openSpeed();
		expect(player).toHaveFocus();
		fireEvent.keyDown(player, { key: "Escape" });
		expect(view.queryByRole("button", { name: "1.25x" })).not.toBeInTheDocument();
		openSpeed();
		const choice = view.getByRole("button", { name: "1.25x" });
		choice.focus();
		fireEvent.click(choice);
		expect(player).toHaveFocus();
		expect(choice).not.toBeInTheDocument();
	});
	it("opens a keyboard help dialog and restores focus when it closes", async () => {
		const { view } = renderEpisodePlayer({ withNext: false });
		await flushPlayerEffects();
		const player = view.container.firstElementChild as HTMLElement;
		player.focus();
		expect(
			view.queryByRole("button", { name: "Show keyboard shortcuts" }),
		).not.toBeInTheDocument();

		fireEvent.keyDown(player, { key: "?", shiftKey: true });
		const dialog = view.getByRole("dialog", { name: "Keyboard shortcuts" });
		expect(dialog).toHaveTextContent("Space / K");
		expect(dialog).toHaveTextContent("0–9, Home / End");
		expect(dialog).toHaveTextContent("Skip intro");
		expect(dialog).toHaveTextContent("Shift + P");
		expect(dialog).toHaveTextContent("Page Up");
		expect(dialog).toHaveTextContent("Skip outro");
		const closeButton = view.getByRole("button", { name: "Close" });
		expect(closeButton).toHaveFocus();
		fireEvent.keyDown(closeButton, { key: "Escape" });
		expect(view.queryByRole("dialog")).not.toBeInTheDocument();
		expect(player).toHaveFocus();

		fireEvent.click(view.getByRole("button", { name: "Settings" }));
		const settingsPanel = view.container.querySelector(".zenstream-player-panel");
		expect(settingsPanel).not.toBeNull();
		const menuLabels = Array.from(
			settingsPanel!.querySelectorAll("button"),
			(button) => button.textContent?.trim(),
		);
		expect(menuLabels.indexOf("Show keyboard shortcuts")).toBe(
			menuLabels.indexOf("Show diagnostics") - 1,
		);
		fireEvent.click(
			view.getByRole("button", { name: "Show keyboard shortcuts" }),
		);
		expect(
			view.getByRole("dialog", { name: "Keyboard shortcuts" }),
		).toBeInTheDocument();
	});

	it.each([
		{ type: "intro", label: "Skip intro", key: "I", otherLabel: "Skip outro" },
		{ type: "outro", label: "Skip outro", key: "O", otherLabel: "Skip intro" },
	])(
		"lists the $type shortcut when only that marker exists",
		async ({ type, label, key, otherLabel }) => {
			vi.mocked(playbackStreams).mockImplementation((value) => value as never);
			vi.mocked(getPlaybackMarkers).mockResolvedValue({
				[type]: { start: 10, end: 20 },
			});
			const { view } = renderEpisodePlayer({ withNext: false });
			await flushPlayerEffects();
			const player = view.container.firstElementChild as HTMLElement;
			player.focus();

			fireEvent.keyDown(player, { key: "?", shiftKey: true });
			const dialog = within(
				view.getByRole("dialog", { name: "Keyboard shortcuts" }),
			);
			expect(dialog.getByText(label).previousElementSibling).toHaveTextContent(
				key,
			);
			expect(dialog.getByText(otherLabel, { exact: false })).toHaveTextContent(
				"Unavailable for this video",
			);
		},
	);

	it("closes keyboard help on backdrop clicks but not dialog clicks", async () => {
		const { view } = renderEpisodePlayer({ withNext: false });
		await flushPlayerEffects();
		const player = view.container.firstElementChild as HTMLElement;
		player.focus();

		fireEvent.keyDown(player, { key: "?", shiftKey: true });
		const dialog = view.getByRole("dialog", { name: "Keyboard shortcuts" });
		const backdrop = dialog.parentElement;
		expect(backdrop).not.toBeNull();

		fireEvent.click(dialog);
		expect(dialog).toBeInTheDocument();

		fireEvent.click(backdrop!);
		expect(view.queryByRole("dialog")).not.toBeInTheDocument();
		expect(player).toHaveFocus();
	});

	it("toggles and selects subtitle and audio tracks with shortcuts", async () => {
		const streams = {
			source: { Id: "source-1", mode: "direct", url: "/episode.mp4" },
			audio: [
				{ Index: 1, Type: "Audio", DisplayTitle: "English audio" },
				{ Index: 2, Type: "Audio", DisplayTitle: "Japanese audio" },
			],
			subtitles: [
				{
					Index: 3,
					Type: "Subtitle",
					Language: "en",
					DisplayTitle: "English captions",
				},
				{
					Index: 4,
					Type: "Subtitle",
					Language: "ja",
					DisplayTitle: "Japanese captions",
				},
			],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi.mocked(playbackStreams).mockImplementation((value) => value as never);
		const { view } = renderEpisodePlayer({
			withNext: false,
			initialStreams: streams,
			initialSubtitleStreamIndex: 3,
		});
		await flushPlayerEffects();
		const player = view.container.firstElementChild as HTMLElement;
		player.focus();

		fireEvent.keyDown(player, { key: "S" });
		expect(
			view
				.getByRole("button", { name: "English captions" })
				.querySelector(".lucide-check"),
		).not.toBeNull();
		const choice = view.getByRole("button", { name: "Japanese captions" });
		choice.focus();
		fireEvent.click(choice);
		expect(player).toHaveFocus();
		fireEvent.keyDown(player, { key: "S" });
		expect(
			view
				.getByRole("button", { name: "Japanese captions" })
				.querySelector(".lucide-check"),
		).not.toBeNull();
		fireEvent.keyDown(player, { key: "Escape" });

		fireEvent.keyDown(player, { key: "C" });
		fireEvent.keyDown(player, { key: "S" });
		expect(
			view
				.getByRole("button", { name: "Subtitles off" })
				.querySelector(".lucide-check"),
		).not.toBeNull();
		fireEvent.keyDown(player, { key: "Escape" });
		fireEvent.keyDown(player, { key: "C" });
		fireEvent.keyDown(player, { key: "S" });
		expect(
			view
				.getByRole("button", { name: "Japanese captions" })
				.querySelector(".lucide-check"),
		).not.toBeNull();
		fireEvent.keyDown(player, { key: "Escape" });

		fireEvent.keyDown(player, { key: "A" });
		expect(
			view.getByRole("button", { name: "Japanese audio" }),
		).toBeInTheDocument();
		fireEvent.keyDown(player, { key: "Escape" });
		expect(
			view.queryByRole("button", { name: "Japanese audio" }),
		).not.toBeInTheDocument();
	});

	it.each(["a", "q"])(
		"keeps paused playback at the same position after a %s selection",
		async (key) => {
			const streams = {
				source: { Id: "source", mode: "direct", url: "/video.mp4" },
				audio: [
					{ Index: 1, DisplayTitle: "Primary" },
					{ Index: 2, DisplayTitle: "Alternate" },
				],
				subtitles: [],
				qualities: [0, 4000000],
			} as ReturnType<typeof playbackStreams>;
			vi.mocked(playbackStreams).mockImplementation((value) => value as never);
			vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
			vi.mocked(getPlaybackInfo).mockResolvedValue({
				...streams,
				source: { ...streams.source, url: "/changed.mp4" },
			} as never);
			const { view } = renderEpisodePlayer({
				initialStreams: streams,
				withNext: false,
			});
			await flushPlayerEffects();
			const video = view.container.querySelector("video")!;
			Object.defineProperty(video, "duration", { configurable: true, value: 120 });
			video.currentTime = 45;
			const loadedSources: string[] = [];
			const load = vi.spyOn(video, "load").mockImplementation(() => {
				if (video.hasAttribute("src")) loadedSources.push(video.src);
				video.currentTime = 0;
			});
			const play = vi.spyOn(video, "play").mockResolvedValue(undefined);
			fireEvent.keyDown(view.container.firstElementChild!, { key });
			fireEvent.click(
				view.getByRole("button", { name: key === "a" ? "Alternate" : "4 Mbps" }),
			);
			expect(load).not.toHaveBeenCalled();
			await flushPlayerEffects();
			expect(video.src).toContain("/changed.mp4");
			expect(loadedSources).toEqual([video.src]);
			fireEvent.loadedMetadata(video);
			expect(video.currentTime).toBe(45);
			expect(play).not.toHaveBeenCalled();
		},
	);
	it("skips active markers and only advances through visible Next Up", async () => {
		vi.mocked(playbackStreams).mockImplementation((value) => value as never);
		vi.mocked(getPlaybackMarkers).mockResolvedValue({
			intro: { start: 10, end: 20 },
			outro: { start: 80, end: 90 },
		} as never);
		const { view, onNext } = renderEpisodePlayer({ autoplayNextEpisode: false });
		await flushPlayerEffects();
		const player = view.container.firstElementChild as HTMLElement;
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "duration", {
			configurable: true,
			value: 120,
		});
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 15,
		});
		fireEvent.loadedMetadata(video);
		fireEvent.timeUpdate(video);
		await flushPlayerEffects();
		player.focus();

		fireEvent.keyDown(player, { key: "o" });
		expect(video.currentTime).toBe(15);
		fireEvent.keyDown(player, { key: "i" });
		expect(video.currentTime).toBe(20);
		fireEvent.timeUpdate(video);
		expect(
			view.queryByRole("button", { name: "Skip intro" }),
		).not.toBeInTheDocument();
		fireEvent.keyDown(player, { key: "i" });
		expect(video.currentTime).toBe(20);
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 85,
		});
		fireEvent.timeUpdate(video);
		fireEvent.keyDown(player, { key: "o" });
		expect(video.currentTime).toBe(90);

		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 100,
		});
		fireEvent.timeUpdate(video);
		fireEvent.keyDown(player, { key: "N", shiftKey: true });
		expect(onNext).not.toHaveBeenCalled();
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 115,
		});
		fireEvent.timeUpdate(video);
		expect(view.getByTestId("next-up")).toBeInTheDocument();
		fireEvent.keyDown(player, { key: "N", shiftKey: true });
		expect(onNext).toHaveBeenCalledWith(
			expect.objectContaining({ Id: "episode-2" }),
		);
	});

	function renderSyncplayEpisodePlayer(
		commandResponse: Response | Promise<Response>,
	) {
		const session = { token: "token", userId: "user", username: "Alex" };
		const item = {
			Id: "episode-1",
			Name: "Episode 1",
			Type: "Episode",
			SeriesId: "series-1",
			ParentIndexNumber: 1,
			IndexNumber: 1,
		} as MediaItem;
		const next = {
			Id: "episode-2",
			Name: "Episode 2",
			Type: "Episode",
			SeriesId: "series-1",
			ParentIndexNumber: 1,
			IndexNumber: 2,
		} as MediaItem;
		const active = {
			id: "group",
			name: "Alex's group",
			hostUserId: "user",
			hostName: "Alex",
			allowViewerControls: false,
			itemId: item.Id,
			position: 0,
			playing: true,
			resumeWhenReady: false,
			revision: 1,
			mediaGeneration: 0,
			timelineRevision: 1,
			updatedAt: 0,
			members: [
				{
					userId: "user",
					username: "Alex",
					viewing: false,
					loading: false,
					role: "host" as const,
				},
			],
		} satisfies SyncplayGroup;
		const streams = {
			source: { Id: "source-1", mode: "direct", url: "/episode-1.mp4" },
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi
			.mocked(getSeasons)
			.mockResolvedValue([
				{ Id: "season-1", Type: "Season", IndexNumber: 1 } as MediaItem,
			]);
		vi.mocked(getEpisodes).mockResolvedValue([next]);
		vi.mocked(playbackStreams).mockImplementation((value) => value as never);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		const commandBodies: unknown[] = [];
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (input, init) => {
				const url = String(input);
				if (
					url.endsWith("/api/syncplay/groups") &&
					(!init?.method || init.method === "GET")
				)
					return new Response(JSON.stringify({ groups: [active] }));
				if (url.endsWith("/api/auth/socket-ticket"))
					return new Response(JSON.stringify({ ticket: "socket-ticket" }));
				if (url.endsWith("/api/syncplay/groups/group/command")) {
					commandBodies.push(JSON.parse(String(init?.body)));
					return commandResponse;
				}
				if (url.endsWith("/api/syncplay/groups/group/presence"))
					return new Response(JSON.stringify(active));
				return new Response(JSON.stringify({}), { status: 404 });
			});
		const onNext = vi.fn();
		const onClose = vi.fn();
		const view = render(
			<I18nProvider locale="en">
				<ToastProvider>
					<PlaybackBehaviorPreferencesProvider userId={session.userId}>
						<SyncplayProvider session={session}>
							<SubtitlePreferencesProvider>
								<VideoPlayer
									item={item}
									session={session}
									initialStreams={streams}
									onClose={onClose}
									onNext={onNext}
								/>
							</SubtitlePreferencesProvider>
						</SyncplayProvider>
					</PlaybackBehaviorPreferencesProvider>
				</ToastProvider>
			</I18nProvider>,
		);
		return { active, commandBodies, fetchMock, next, onClose, onNext, view };
	}

	function renderSyncplaySeekBarrierPlayer(
		failReadyOnce = false,
		streamsOverride?: ReturnType<typeof playbackStreams>,
		{ canControl = true } = {},
	) {
		const session = { token: "token", userId: "user", username: "Alex" };
		const active = {
			id: "group",
			name: "Alex's group",
			hostUserId: canControl ? "user" : "host",
			hostName: "Alex",
			allowViewerControls: false,
			itemId: "movie",
			playbackRate: canControl ? 1 : 1.5,
			position: 45,
			playing: false,
			resumeWhenReady: true,
			revision: 4,
			mediaGeneration: 2,
			timelineRevision: 7,
			anchorPosition: 45,
			anchorServerTime: 0,
			effectiveAt: 0,
			playbackState: "paused" as const,
			pauseReason: "seek",
			updatedAt: 0,
			members: [
				{
					userId: "user",
					username: "Alex",
					viewing: true,
					loading: true,
					readyGeneration: 1,
					role: canControl ? ("host" as const) : ("viewer" as const),
				},
			],
		} satisfies SyncplayGroup;
		const streams =
			streamsOverride ??
			({
				source: { Id: "source", mode: "direct", url: "/movie.mp4" },
				audio: [],
				subtitles: [],
				qualities: [],
			} as ReturnType<typeof playbackStreams>);
		vi.mocked(playbackStreams).mockReturnValue(streams);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		const presenceBodies: Array<{ loading?: boolean; viewing?: boolean }> = [];
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (input, init) => {
				const url = String(input);
				if (
					url.endsWith("/api/syncplay/groups") &&
					(!init?.method || init.method === "GET")
				)
					return new Response(JSON.stringify({ groups: [active] }));
				if (url.endsWith("/api/auth/socket-ticket"))
					return new Response(JSON.stringify({ ticket: "socket-ticket" }));
				if (url.endsWith("/api/syncplay/groups/group/command")) {
					const body = JSON.parse(String(init?.body));
					active.playbackRate = body.playbackRate;
					active.revision += 1;
					return new Response(JSON.stringify(active));
				}
				if (url.endsWith("/api/syncplay/groups/group/presence")) {
					const body = JSON.parse(String(init?.body));
					presenceBodies.push(body);
					if (failReadyOnce && body.viewing && !body.loading) {
						failReadyOnce = false;
						throw new TypeError("Ready response lost");
					}
					return new Response(JSON.stringify(active));
				}
				return new Response(JSON.stringify({}), { status: 404 });
			});
		const renderPlayer = (includeStreams: boolean) => (
			<I18nProvider locale="en">
				<ToastProvider>
					<SyncplayProvider session={session}>
						<SubtitlePreferencesProvider>
							<VideoPlayer
								item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
								session={session}
								deferPlaybackNegotiation
								initialStreams={includeStreams ? streams : undefined}
								onClose={vi.fn()}
							/>
						</SubtitlePreferencesProvider>
					</SyncplayProvider>
				</ToastProvider>
			</I18nProvider>
		);
		const view = render(renderPlayer(false));
		return {
			fetchMock,
			loadInitialStreams: () => view.rerender(renderPlayer(true)),
			presenceBodies,
			view,
		};
	}

	it.each([true, false])(
		"applies room playback speed with control permission %s",
		async (canControl) => {
			const { fetchMock, view } = renderSyncplaySeekBarrierPlayer(
				false,
				undefined,
				{ canControl },
			);
			try {
				for (let attempt = 0; attempt < 8; attempt++) await flushPlayerEffects();
				const video = view.container.querySelector("video")!;
				const player = view.container.firstElementChild as HTMLElement;
				player.focus();
				fireEvent.keyDown(player, { key: ">", shiftKey: true });
				await flushPlayerEffects();
				const commands = fetchMock.mock.calls.filter(([url]) =>
					String(url).endsWith("/command"),
				);
				expect(commands).toHaveLength(canControl ? 1 : 0);
				if (canControl) {
					expect(JSON.parse(String(commands[0][1]?.body))).toMatchObject({
						action: "speed",
						itemId: "movie",
						playbackRate: 1.25,
					});
				}
				expect(video.playbackRate).toBe(canControl ? 1.25 : 1.5);
				await act(async () => {
					await vi.advanceTimersByTimeAsync(1200);
				});
				expect(video.playbackRate).toBe(canControl ? 1.25 : 1.5);
			} finally {
				view.unmount();
				fetchMock.mockRestore();
			}
		},
	);

	it("retries a lost ready report without a new media event or source reload", async () => {
		const { fetchMock, loadInitialStreams, presenceBodies, view } =
			renderSyncplaySeekBarrierPlayer(true);
		try {
			for (let attempt = 0; attempt < 8; attempt++) await flushPlayerEffects();
			loadInitialStreams();
			for (let attempt = 0; attempt < 8; attempt++) await flushPlayerEffects();
			const video = view.container.querySelector("video")!;
			const source = video.getAttribute("src");
			Object.defineProperty(video, "currentTime", {
				configurable: true,
				value: 45,
			});
			Object.defineProperty(video, "readyState", {
				configurable: true,
				value: HTMLMediaElement.HAVE_FUTURE_DATA,
			});
			fireEvent.seeked(video);
			fireEvent.canPlay(video);
			await flushPlayerEffects();
			const negotiations = vi.mocked(getPlaybackInfo).mock.calls.length;
			await act(async () => {
				await vi.advanceTimersByTimeAsync(1_500);
			});
			const reports = presenceBodies.filter(
				(report) => report.viewing && !report.loading,
			);
			expect(reports.length).toBeGreaterThanOrEqual(2);
			const requests = fetchMock.mock.calls.filter(
				([url, init]) =>
					String(url).endsWith("/presence") &&
					JSON.parse(String(init?.body)).loading === false,
			);
			expect(JSON.parse(String(requests[0][1]?.body))).toEqual(
				JSON.parse(String(requests[1][1]?.body)),
			);
			expect(view.container.querySelector("video")).toBe(video);
			expect(video.getAttribute("src")).toBe(source);
			expect(vi.mocked(getPlaybackInfo).mock.calls).toHaveLength(negotiations);
		} finally {
			view.unmount();
			fetchMock.mockRestore();
		}
	});

	it("completes a seek barrier when seeked arrives before future data", async () => {
		const { fetchMock, loadInitialStreams, presenceBodies, view } =
			renderSyncplaySeekBarrierPlayer();
		try {
			for (let attempt = 0; attempt < 8; attempt += 1) await flushPlayerEffects();
			loadInitialStreams();
			for (let attempt = 0; attempt < 8; attempt += 1) await flushPlayerEffects();
			const video = view.container.querySelector("video")!;
			Object.defineProperty(video, "currentTime", {
				configurable: true,
				value: 45,
			});
			Object.defineProperty(video, "readyState", {
				configurable: true,
				value: HTMLMediaElement.HAVE_METADATA,
			});
			fireEvent.seeked(video);
			await flushPlayerEffects();
			expect(presenceBodies).not.toEqual(
				expect.arrayContaining([
					expect.objectContaining({ loading: false, viewing: true }),
				]),
			);

			Object.defineProperty(video, "readyState", {
				configurable: true,
				value: HTMLMediaElement.HAVE_FUTURE_DATA,
			});
			fireEvent.canPlay(video);
			await flushPlayerEffects();
			expect(presenceBodies).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ loading: false, viewing: true }),
				]),
			);
		} finally {
			view.unmount();
			fetchMock.mockRestore();
		}
	});

	it("completes a seek barrier when future data arrives before seeked", async () => {
		const { fetchMock, loadInitialStreams, presenceBodies, view } =
			renderSyncplaySeekBarrierPlayer();
		try {
			for (let attempt = 0; attempt < 8; attempt += 1) await flushPlayerEffects();
			loadInitialStreams();
			for (let attempt = 0; attempt < 8; attempt += 1) await flushPlayerEffects();
			const video = view.container.querySelector("video")!;
			Object.defineProperty(video, "currentTime", {
				configurable: true,
				value: 45,
			});
			Object.defineProperty(video, "readyState", {
				configurable: true,
				value: HTMLMediaElement.HAVE_FUTURE_DATA,
			});
			fireEvent.canPlay(video);
			await flushPlayerEffects();
			expect(presenceBodies).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ loading: true, viewing: true }),
				]),
			);

			fireEvent.seeked(video);
			await flushPlayerEffects();
			const readyReports = presenceBodies.filter(
				(report) => report.loading === false && report.viewing === true,
			);
			expect(readyReports).toHaveLength(1);
		} finally {
			view.unmount();
			fetchMock.mockRestore();
		}
	});

	it("does not retry waiting events and falls back once on a real media error", async () => {
		const initialStreams = {
			source: {
				Id: "source-1",
				mode: "direct",
				url: "/episode-selected.mp4",
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		const transcodedStreams = {
			source: {
				Id: "source-transcoded",
				mode: "video-transcode",
				url: "/episode-transcoded.m3u8",
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi
			.mocked(playbackStreams)
			.mockReset()
			.mockReturnValueOnce(initialStreams)
			.mockReturnValue(transcodedStreams);
		vi.mocked(getPlaybackInfo).mockResolvedValue({
			source: transcodedStreams.source,
		} as never);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		const { view } = renderEpisodePlayer({ withNext: false });
		await flushPlayerEffects();
		await flushPlayerEffects();
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "readyState", {
			configurable: true,
			value: 1,
		});
		Object.defineProperty(video, "paused", {
			configurable: true,
			value: false,
		});
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			value: 37,
		});

		fireEvent.waiting(video);
		await act(async () => {
			vi.advanceTimersByTime(250 + 8_000);
			await Promise.resolve();
		});
		expect(getPlaybackInfo).not.toHaveBeenCalled();

		fireEvent.error(video);
		await flushPlayerEffects();
		expect(getPlaybackInfo).toHaveBeenCalledOnce();
		expect(getPlaybackInfo).toHaveBeenCalledWith(
			expect.anything(),
			"episode-1",
			expect.objectContaining({
				requestedMode: "video-transcode",
				startPositionSeconds: 37,
			}),
		);

		await flushPlayerEffects();
		fireEvent.error(video);
		expect(getPlaybackInfo).toHaveBeenCalledOnce();
		expect(view.getByRole("alert")).toBeInTheDocument();
	});

	it("acknowledges a late Syncplay entry after the media event was missed", async () => {
		const active = {
			id: "group",
			name: "Alex's group",
			hostUserId: "user",
			hostName: "Alex",
			allowViewerControls: false,
			itemId: "movie",
			position: 0,
			playing: false,
			resumeWhenReady: true,
			revision: 4,
			mediaGeneration: 2,
			timelineRevision: 7,
			updatedAt: 0,
			members: [
				{
					userId: "user",
					username: "Alex",
					viewing: true,
					loading: true,
					readyGeneration: 1,
					role: "host" as const,
				},
			],
		} satisfies SyncplayGroup;
		const streams = {
			source: { Id: "source", mode: "direct", url: "/movie.mp4" },
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi.mocked(playbackStreams).mockReturnValue(streams);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		let releaseGroups: ((response: Response) => void) | undefined;
		const groupsResponse = new Promise<Response>((resolve) => {
			releaseGroups = resolve;
		});
		const presenceBodies: Array<{ loading?: boolean }> = [];
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (input, init) => {
				const url = String(input);
				if (
					url.endsWith("/api/syncplay/groups") &&
					(!init?.method || init.method === "GET")
				)
					return groupsResponse;
				if (url.endsWith("/api/auth/socket-ticket"))
					return new Response(JSON.stringify({ ticket: "socket-ticket" }));
				if (url.endsWith("/api/syncplay/groups/group/presence")) {
					presenceBodies.push(JSON.parse(String(init?.body)));
					return new Response(JSON.stringify(active));
				}
				return new Response(JSON.stringify({}), { status: 404 });
			});

		const view = render(
			<I18nProvider locale="en">
				<ToastProvider>
					<SyncplayProvider
						session={{ token: "token", userId: "user", username: "Alex" }}
					>
						<SubtitlePreferencesProvider>
							<VideoPlayer
								item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
								session={{ token: "token", userId: "user", username: "Alex" }}
								deferPlaybackNegotiation
								onClose={vi.fn()}
							/>
						</SubtitlePreferencesProvider>
					</SyncplayProvider>
				</ToastProvider>
			</I18nProvider>,
		);
		try {
			await flushPlayerEffects();
			view.rerender(
				<I18nProvider locale="en">
					<ToastProvider>
						<SyncplayProvider
							session={{ token: "token", userId: "user", username: "Alex" }}
						>
							<SubtitlePreferencesProvider>
								<VideoPlayer
									item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
									session={{ token: "token", userId: "user", username: "Alex" }}
									deferPlaybackNegotiation
									initialStreams={streams}
									onClose={vi.fn()}
								/>
							</SubtitlePreferencesProvider>
						</SyncplayProvider>
					</ToastProvider>
				</I18nProvider>,
			);
			for (let attempt = 0; attempt < 10; attempt += 1) await flushPlayerEffects();
			const video = view.container.querySelector("video")!;
			Object.defineProperty(video, "readyState", {
				configurable: true,
				value: HTMLMediaElement.HAVE_FUTURE_DATA,
			});
			releaseGroups?.(new Response(JSON.stringify({ groups: [active] })));
			for (let attempt = 0; attempt < 4; attempt += 1) await flushPlayerEffects();
			fireEvent.playing(video);
			await flushPlayerEffects();
			expect(presenceBodies).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ loading: false, viewing: true }),
				]),
			);
		} finally {
			view.unmount();
			fetchMock.mockRestore();
		}
	});

	it("does not let a previous media load satisfy the next episode barrier", async () => {
		const firstStreams = {
			source: { Id: "source-1", mode: "direct", url: "/episode-1.mp4" },
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		const secondStreams = {
			source: { Id: "source-2", mode: "direct", url: "/episode-2.mp4" },
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi.mocked(playbackStreams).mockImplementation((value) => value as never);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		const session = { token: "token", userId: "user", username: "Alex" };
		const view = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={
							{ Id: "episode-1", Name: "Episode 1", Type: "Episode" } as MediaItem
						}
						session={session}
						deferPlaybackNegotiation
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);
		await flushPlayerEffects();
		view.rerender(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={
							{ Id: "episode-1", Name: "Episode 1", Type: "Episode" } as MediaItem
						}
						session={session}
						deferPlaybackNegotiation
						initialStreams={firstStreams}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);
		for (let attempt = 0; attempt < 10; attempt += 1) await flushPlayerEffects();
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "readyState", {
			configurable: true,
			value: HTMLMediaElement.HAVE_FUTURE_DATA,
		});
		fireEvent.playing(video);
		expect(
			view.container.querySelector('[data-testid="player-loading"]'),
		).toBeNull();

		view.rerender(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={
							{ Id: "episode-2", Name: "Episode 2", Type: "Episode" } as MediaItem
						}
						session={session}
						initialStreams={secondStreams}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);
		await flushPlayerEffects();
		expect(view.getByTestId("player-loading")).toBeVisible();
	});

	it("keeps the old Syncplay source during a failed transition and ignores late pause", async () => {
		let rejectCommand!: (response: Response) => void;
		const commandResponse = new Promise<Response>((resolve) => {
			rejectCommand = resolve;
		});
		const test = renderSyncplayEpisodePlayer(commandResponse);
		try {
			for (let attempt = 0; attempt < 12; attempt += 1) await flushPlayerEffects();
			const video = test.view.container.querySelector("video")!;
			const initialSource = video.src;
			const pause = vi.spyOn(video, "pause");

			fireEvent.ended(video);
			for (let attempt = 0; attempt < 4; attempt += 1) await flushPlayerEffects();

			expect(test.commandBodies).toHaveLength(1);
			expect(video.src).toBe(initialSource);
			expect(test.onNext).not.toHaveBeenCalled();

			fireEvent.pause(video);
			expect(test.commandBodies).toHaveLength(1);

			await act(async () => {
				rejectCommand(
					new Response(JSON.stringify({ message: "Playback failed." }), {
						status: 500,
					}),
				);
				await Promise.resolve();
			});
			await flushPlayerEffects();
			expect(video.src).toBe(initialSource);
			expect(pause).not.toHaveBeenCalled();
			expect(test.onNext).not.toHaveBeenCalled();
			expect(test.onClose).not.toHaveBeenCalled();
		} finally {
			test.view.unmount();
			test.fetchMock.mockRestore();
		}
	});

	it.each(["confirmed", "different episode"])(
		"checks the room before navigating after a stalled Next Episode (%s)",
		async (result) => {
			const stalled = new Response("");
			const readBody = vi
				.spyOn(stalled, "json")
				.mockImplementation(() => new Promise(() => undefined));
			const test = renderSyncplayEpisodePlayer(stalled);
			const fetch = test.fetchMock.getMockImplementation()!;
			const snapshot = vi.fn(
				() =>
					new Response(
						JSON.stringify({
							...test.active,
							itemId: result === "confirmed" ? test.next.Id : "episode-3",
							revision: 2,
							mediaGeneration: 1,
							timelineRevision: 2,
							playing: false,
							resumeWhenReady: true,
						}),
					),
			);
			test.fetchMock.mockImplementation((input, init) =>
				String(input).endsWith("/api/syncplay/groups/group")
					? Promise.resolve(snapshot())
					: fetch(input, init),
			);
			for (let attempt = 0; attempt < 12; attempt += 1) await flushPlayerEffects();
			const video = test.view.container.querySelector("video")!;
			fireEvent.ended(video);
			fireEvent.ended(video);
			await flushPlayerEffects();
			expect(readBody).toHaveBeenCalledOnce();
			expect(test.onNext).not.toHaveBeenCalled();

			await act(async () => {
				await vi.advanceTimersByTimeAsync(8_000);
			});

			expect(snapshot).toHaveBeenCalledOnce();
			expect(test.commandBodies).toHaveLength(1);
			const warning = test.view.queryByText("Could not update Syncplay playback.");
			if (result === "confirmed") {
				expect(test.onNext).toHaveBeenCalledExactlyOnceWith(test.next);
				expect(warning).not.toBeInTheDocument();
			} else {
				expect(test.onNext).not.toHaveBeenCalled();
				expect(warning).toBeInTheDocument();
			}
		},
	);

	it("tears down the old Syncplay source only after the media command succeeds", async () => {
		let resolveCommand!: (response: Response) => void;
		const commandResponse = new Promise<Response>((resolve) => {
			resolveCommand = resolve;
		});
		const test = renderSyncplayEpisodePlayer(commandResponse);
		try {
			for (let attempt = 0; attempt < 12; attempt += 1) await flushPlayerEffects();
			const video = test.view.container.querySelector("video")!;
			const initialSource = video.src;
			const pause = vi.spyOn(video, "pause");

			fireEvent.ended(video);
			for (let attempt = 0; attempt < 4; attempt += 1) await flushPlayerEffects();
			expect(test.commandBodies).toHaveLength(1);
			expect(video.src).toBe(initialSource);
			expect(pause).not.toHaveBeenCalled();
			expect(test.onNext).not.toHaveBeenCalled();

			await act(async () => {
				resolveCommand(
					new Response(
						JSON.stringify({
							...test.active,
							itemId: test.next.Id,
							revision: 2,
							mediaGeneration: 1,
							timelineRevision: 2,
						}),
					),
				);
				await Promise.resolve();
			});
			await flushPlayerEffects();
			expect(test.onNext).toHaveBeenCalledWith(test.next);
			expect(pause).not.toHaveBeenCalled();
		} finally {
			test.view.unmount();
			test.fetchMock.mockRestore();
		}
	});

	it("shows a terminal error when the transcode fallback fails", async () => {
		const streams = {
			source: {
				Id: "source-1",
				mode: "direct",
				url: "/episode-selected.mp4",
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi.mocked(playbackStreams).mockReturnValue(streams);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		vi
			.mocked(getPlaybackInfo)
			.mockRejectedValue(new Error("fallback unavailable"));
		const { view } = renderEpisodePlayer({ withNext: false });
		await flushPlayerEffects();
		await flushPlayerEffects();

		fireEvent.error(view.container.querySelector("video")!);
		await flushPlayerEffects();

		expect(getPlaybackInfo).toHaveBeenCalledOnce();
		expect(view.getByRole("alert")).toBeInTheDocument();
	});

	it("falls back to transcoding after a direct HEVC playback error", async () => {
		const directStreams = {
			source: {
				Id: "source-hevc",
				mode: "direct",
				url: "/episode-hevc.mp4",
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		const transcodedStreams = {
			source: {
				Id: "source-transcoded",
				mode: "video-transcode",
				url: "/episode-transcoded.mp4",
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi
			.mocked(playbackStreams)
			.mockReturnValueOnce(directStreams)
			.mockReturnValueOnce(transcodedStreams);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		vi.mocked(getPlaybackInfo).mockResolvedValue({
			source: transcodedStreams.source,
		} as never);
		const { view } = renderEpisodePlayer({
			withNext: false,
			initialStreams: directStreams,
		});
		await flushPlayerEffects();

		fireEvent.error(view.container.querySelector("video")!);
		await flushPlayerEffects();
		await flushPlayerEffects();

		expect(getPlaybackInfo).toHaveBeenCalledOnce();
		expect(getPlaybackInfo).toHaveBeenCalledWith(
			expect.anything(),
			"episode-1",
			expect.objectContaining({
				sourceId: "source-hevc",
				requestedMode: "video-transcode",
			}),
		);
		expect(view.container.querySelector("video")?.getAttribute("src")).toContain(
			"/episode-transcoded.mp4",
		);
	});

	it("retries a fatal HLS network interruption once before transcoding", async () => {
		const previousMediaSource = Object.getOwnPropertyDescriptor(
			window,
			"MediaSource",
		);
		Object.defineProperty(window, "MediaSource", {
			configurable: true,
			value: {},
		});
		const listeners = new Map<string, (...args: unknown[]) => void>();
		const hlsSupported = vi.spyOn(Hls, "isSupported").mockReturnValue(true);
		const on = vi.spyOn(Hls.prototype, "on").mockImplementation(function (
			this: Hls,
			event,
			listener,
		) {
			listeners.set(event, listener as unknown as (...args: unknown[]) => void);
			return this;
		});
		const loadSource = vi
			.spyOn(Hls.prototype, "loadSource")
			.mockImplementation(() => undefined);
		const attachMedia = vi
			.spyOn(Hls.prototype, "attachMedia")
			.mockImplementation(() => undefined);
		const startLoad = vi
			.spyOn(Hls.prototype, "startLoad")
			.mockImplementation(() => undefined);
		const destroy = vi
			.spyOn(Hls.prototype, "destroy")
			.mockImplementation(() => undefined);
		const directStreams = {
			source: {
				Id: "source-hls",
				mode: "direct",
				url: "/episode-selected.m3u8",
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		const transcodedStreams = {
			source: {
				Id: "source-transcoded",
				mode: "video-transcode",
				url: "/episode-transcoded.mp4",
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi
			.mocked(playbackStreams)
			.mockReturnValueOnce(directStreams)
			.mockReturnValueOnce(transcodedStreams);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		vi.mocked(getPlaybackInfo).mockResolvedValue({
			source: transcodedStreams.source,
		} as never);
		let unmount: (() => void) | undefined;

		try {
			const { view } = renderEpisodePlayer({
				withNext: false,
				initialStreams: directStreams,
			});
			unmount = view.unmount;
			await flushPlayerEffects();

			expect(loadSource).toHaveBeenCalledWith(directStreams.source?.url);
			expect(attachMedia).toHaveBeenCalledOnce();
			const onHlsError = listeners.get(Hls.Events.ERROR);
			expect(onHlsError).toBeDefined();

			const networkError = {
				type: Hls.ErrorTypes.NETWORK_ERROR,
				details: "fragLoadError",
				fatal: true,
			};
			await act(async () => {
				onHlsError?.(Hls.Events.ERROR, networkError);
			});
			expect(startLoad).toHaveBeenCalledOnce();
			expect(getPlaybackInfo).not.toHaveBeenCalled();

			await act(async () => {
				onHlsError?.(Hls.Events.ERROR, networkError);
				await Promise.resolve();
			});
			await flushPlayerEffects();
			await flushPlayerEffects();

			expect(startLoad).toHaveBeenCalledOnce();
			expect(getPlaybackInfo).toHaveBeenCalledOnce();
			expect(getPlaybackInfo).toHaveBeenCalledWith(
				expect.anything(),
				"episode-1",
				expect.objectContaining({
					sourceId: "source-hls",
					requestedMode: "video-transcode",
				}),
			);
			expect(view.container.querySelector("video")?.getAttribute("src")).toContain(
				"/episode-transcoded.mp4",
			);
		} finally {
			unmount?.();
			hlsSupported.mockRestore();
			on.mockRestore();
			loadSource.mockRestore();
			attachMedia.mockRestore();
			startLoad.mockRestore();
			destroy.mockRestore();
			if (previousMediaSource)
				Object.defineProperty(window, "MediaSource", previousMediaSource);
			else Reflect.deleteProperty(window, "MediaSource");
		}
	});

	it.each([
		{ mode: "video-transcode", url: "/episode.m3u8", viewerTracking: "hls-v1" },
		{ mode: "direct", url: "/episode.mp4", viewerControl: "socket-v1" },
	] as const)(
		"uses viewer control for $mode and saves the actual paused position",
		async (source) => {
			const sendState = vi.fn().mockReturnValue(true);
			const close = vi.fn();
			vi.mocked(startHlsViewerControl).mockReturnValue({ sendState, close });
			const streams = {
				...defaultPlaybackStreams,
				source: {
					Id: "source-1",
					...source,
					viewerSessionId: "viewer-1",
				},
			} satisfies ReturnType<typeof playbackStreams>;
			vi.mocked(playbackStreams).mockReturnValue(streams);
			const { view } = renderEpisodePlayer({
				withNext: false,
				initialStreams: streams,
			});
			await flushPlayerEffects();
			const video = view.container.querySelector("video");
			if (!video) throw new Error("Expected a video element.");
			Object.defineProperty(video, "currentTime", {
				value: 51.25,
				writable: true,
			});
			Object.defineProperty(video, "duration", { value: 120 });
			const pause = vi
				.spyOn(video, "pause")
				.mockImplementation(() => fireEvent.pause(video));
			const resume = vi.spyOn(video, "play").mockResolvedValue();
			expect(startHlsViewerControl).toHaveBeenCalledExactlyOnceWith(
				expect.anything(),
				"viewer-1",
				expect.any(Function),
				expect.any(Function),
				expect.any(Function),
			);
			const [, , getState, applyCommands, onReadyChange] = vi.mocked(
				startHlsViewerControl,
			).mock.calls[0];
			onReadyChange?.(true);
			await act(async () => {
				await applyCommands([{ id: "pause-command", action: "pause" }]);
				await vi.advanceTimersByTimeAsync(20_000);
				await applyCommands([{ id: "resume-command", action: "resume" }]);
				await applyCommands([{ id: "resume-command", action: "resume" }]);
			});
			expect(heartbeatPlaybackViewer).not.toHaveBeenCalled();
			expect(pause).toHaveBeenCalled();
			expect(resume).toHaveBeenCalledOnce();
			expect(sendState).toHaveBeenCalledWith([
				expect.objectContaining({ id: "resume-command", success: true }),
			]);
			expect(getState()).toMatchObject({ positionSeconds: 51.25 });

			onReadyChange?.(false);
			sendState.mockReturnValue(false);
			await act(() =>
				applyCommands([{ id: "pause-while-reconnecting", action: "pause" }]),
			);
			sendState.mockClear();
			sendState.mockReturnValue(true);
			onReadyChange?.(true);
			expect(sendState).toHaveBeenCalledExactlyOnceWith([
				expect.objectContaining({ id: "pause-while-reconnecting", success: true }),
			]);

			onReadyChange?.(false);
			await act(() => vi.advanceTimersByTimeAsync(2_000));
			expect(heartbeatPlaybackViewer).toHaveBeenCalledWith(
				expect.anything(),
				"viewer-1",
				expect.objectContaining({ positionSeconds: 51.25 }),
			);
			onReadyChange?.(true);
			expect(reportPlayback).toHaveBeenCalledWith(
				expect.anything(),
				"episode-1",
				51.25,
				true,
				120,
			);
			video.currentTime = 62.75;
			fireEvent.seeked(video);
			expect(reportPlayback).toHaveBeenLastCalledWith(
				expect.anything(),
				"episode-1",
				62.75,
				true,
				120,
			);

			await act(async () => {
				await applyCommands(
					Array.from({ length: 64 }, (_, index) => ({
						id: `pause-${index}`,
						action: "pause" as const,
					})),
				);
				pause.mockClear();
				await applyCommands([{ id: "pause-command", action: "pause" }]);
			});
			expect(pause).toHaveBeenCalledOnce();

			fireEvent(window, new Event("pagehide"));
			expect(close).toHaveBeenCalled();
			expect(endPlaybackViewer).toHaveBeenCalledWith(
				expect.anything(),
				"viewer-1",
			);
			view.unmount();
			expect(endPlaybackViewer).toHaveBeenCalledOnce();
		},
	);

	it("retries a remote command acknowledgment after a failed legacy heartbeat", async () => {
		const streams = {
			...defaultPlaybackStreams,
			source: { Id: "source-1", mode: "direct", viewerSessionId: "viewer-1" },
		} satisfies ReturnType<typeof playbackStreams>;
		vi.mocked(playbackStreams).mockReturnValue(streams);
		vi.mocked(heartbeatPlaybackViewer).mockResolvedValueOnce({
			viewerSessionId: "viewer-1",
			commands: [{ id: "pause-command", action: "pause" }],
		});
		renderEpisodePlayer({ withNext: false, initialStreams: streams });
		await flushPlayerEffects();
		vi
			.mocked(heartbeatPlaybackViewer)
			.mockRejectedValueOnce(
				new Error("Viewer connection temporarily unavailable."),
			);
		const acknowledgment = expect.objectContaining({
			commandAcks: [
				expect.objectContaining({ id: "pause-command", success: true }),
			],
		});
		await act(() => vi.advanceTimersByTimeAsync(2_000));
		await act(() => vi.advanceTimersByTimeAsync(2_000));
		expect(heartbeatPlaybackViewer).toHaveBeenNthCalledWith(
			2,
			expect.anything(),
			"viewer-1",
			acknowledgment,
		);
		expect(heartbeatPlaybackViewer).toHaveBeenNthCalledWith(
			3,
			expect.anything(),
			"viewer-1",
			acknowledgment,
		);
	});

	it("stops terminal viewer heartbeats without a redundant teardown", async () => {
		vi
			.mocked(heartbeatPlaybackViewer)
			.mockRejectedValue(new Error("Request failed with 404."));
		const { view } = renderEpisodePlayer({
			withNext: false,
			viewerSessionId: "viewer-1",
		});

		await flushPlayerEffects();
		expect(heartbeatPlaybackViewer).toHaveBeenCalledOnce();
		await act(async () => {
			vi.advanceTimersByTime(10_000);
			await Promise.resolve();
		});
		expect(heartbeatPlaybackViewer).toHaveBeenCalledOnce();

		view.unmount();
		await flushPlayerEffects();
		expect(endPlaybackViewer).not.toHaveBeenCalled();
	});

	it("keeps the active video source stable after a successful lease renewal", async () => {
		const streams = {
			source: {
				Id: "source-1",
				mode: "direct",
				url: "/episode-selected.mp4?access=pl1_opaque",
				accessExpiresIn: 90,
				playbackAccessMode: "lease-v1",
				playbackLeaseToken: "pl1_opaque",
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi.mocked(refreshPlaybackAccess).mockResolvedValue({
			playbackAccessMode: "lease-v1",
			expiresIn: 900,
		});
		vi.mocked(playbackStreams).mockReturnValue(streams);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		const { view } = renderEpisodePlayer({ withNext: false });
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 37,
		});
		Object.defineProperty(video, "paused", {
			configurable: true,
			value: false,
		});
		vi.spyOn(video, "play").mockResolvedValue(undefined);
		await flushPlayerEffects();
		const initialSource = video.src;
		const initialPauseCalls = vi.spyOn(video, "pause").mock.calls.length;
		const initialLoadCalls = vi.spyOn(video, "load").mock.calls.length;

		await act(async () => {
			vi.advanceTimersByTime(30_000);
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(video.src).toBe(initialSource);
		expect(vi.mocked(video.pause).mock.calls.length).toBe(initialPauseCalls);
		expect(vi.mocked(video.load).mock.calls.length).toBe(initialLoadCalls);
		expect(video.currentTime).toBe(37);
		expect(refreshPlaybackAccess).toHaveBeenCalledOnce();
	});

	it.each([
		[33.375, 32, 32],
		[31.99, 28, 28],
		[33.375, 0, -1],
		[33.375, undefined, -1],
		[33.375, 36, -1],
		[120, 120, -1],
		[33.375, 32, null],
	])(
		"selects the negotiated worker start for resume %s and worker %s",
		async (requested, actual, expected) => {
			vi.stubGlobal("MediaSource", expected === null ? undefined : {});
			const supported = vi.spyOn(Hls, "isSupported").mockReturnValue(true);
			const loadSource = vi
				.spyOn(Hls.prototype, "loadSource")
				.mockImplementation(() => undefined);
			const attachMedia = vi
				.spyOn(Hls.prototype, "attachMedia")
				.mockImplementation(() => undefined);
			try {
				const streams = {
					...defaultPlaybackStreams,
					source: {
						Id: "video",
						mode: "video-transcode",
						sessionId: "worker",
						url: "/video.m3u8",
						startPositionSeconds: requested,
						actualStartPositionSeconds: actual,
					},
				} satisfies ReturnType<typeof playbackStreams>;
				vi.mocked(playbackStreams).mockReturnValue(streams);
				const { view } = renderEpisodePlayer({
					withNext: false,
					initialStreams: streams,
				});
				await flushPlayerEffects();
				if (expected === null) expect(loadSource).not.toHaveBeenCalled();
				else
					expect(
						(loadSource.mock.contexts[0] as Hls | undefined)?.config.startPosition,
					).toBe(expected);

				const video = view.container.querySelector("video")!;
				if (expected === null)
					expect(video.getAttribute("src")).toBe("/video.m3u8");
				Object.defineProperty(video, "duration", { value: 120 });
				const play = vi.spyOn(video, "play").mockResolvedValue(undefined);
				fireEvent.loadedMetadata(video);
				await flushPlayerEffects();
				expect(video.currentTime).toBe(requested < 120 ? requested : 0);
				expect(play).toHaveBeenCalledOnce();
				view.unmount();
			} finally {
				attachMedia.mockRestore();
				loadSource.mockRestore();
				supported.mockRestore();
				vi.unstubAllGlobals();
			}
		},
	);

	it("does not preload the personal resume segment for an active SyncPlay room", async () => {
		vi.stubGlobal("MediaSource", {});
		const supported = vi.spyOn(Hls, "isSupported").mockReturnValue(true);
		const loadSource = vi
			.spyOn(Hls.prototype, "loadSource")
			.mockImplementation(() => undefined);
		const attachMedia = vi
			.spyOn(Hls.prototype, "attachMedia")
			.mockImplementation(() => undefined);
		const { fetchMock, loadInitialStreams, view } =
			renderSyncplaySeekBarrierPlayer(false, {
				...defaultPlaybackStreams,
				source: {
					Id: "video",
					mode: "video-transcode",
					sessionId: "worker",
					url: "/video.m3u8",
					startPositionSeconds: 33.375,
					actualStartPositionSeconds: 32,
					durationSeconds: 96,
				},
			});
		try {
			for (let attempt = 0; attempt < 8; attempt++) await flushPlayerEffects();
			loadInitialStreams();
			for (let attempt = 0; attempt < 8; attempt++) await flushPlayerEffects();
			expect(loadSource).toHaveBeenCalledOnce();
			expect(
				(loadSource.mock.contexts[0] as Hls | undefined)?.config.startPosition,
			).toBe(-1);

			const video = view.container.querySelector("video")!;
			Object.defineProperty(video, "duration", { value: 96 });
			const play = vi.spyOn(video, "play").mockResolvedValue(undefined);
			fireEvent.loadedMetadata(video);
			await flushPlayerEffects();
			expect(video.currentTime).toBe(45);
			expect(play).not.toHaveBeenCalled();
		} finally {
			view.unmount();
			fetchMock.mockRestore();
			attachMedia.mockRestore();
			loadSource.mockRestore();
			supported.mockRestore();
			vi.unstubAllGlobals();
		}
	});

	it("keeps the active HLS instance alive during lease renewal", async () => {
		const previousMediaSource = Object.getOwnPropertyDescriptor(
			window,
			"MediaSource",
		);
		Object.defineProperty(window, "MediaSource", {
			configurable: true,
			value: {},
		});
		const supported = vi.spyOn(Hls, "isSupported").mockReturnValue(true);
		const loadSource = vi
			.spyOn(Hls.prototype, "loadSource")
			.mockImplementation(() => undefined);
		const attachMedia = vi
			.spyOn(Hls.prototype, "attachMedia")
			.mockImplementation(() => undefined);
		const destroy = vi
			.spyOn(Hls.prototype, "destroy")
			.mockImplementation(() => undefined);
		try {
			const streams = {
				source: {
					Id: "source-hls",
					mode: "video-transcode",
					url: "/episode-selected.m3u8?access=pl1_opaque",
					accessExpiresIn: 90,
					playbackAccessMode: "lease-v1",
					playbackLeaseToken: "pl1_opaque",
				},
				audio: [],
				subtitles: [],
				qualities: [],
			} as ReturnType<typeof playbackStreams>;
			vi.mocked(playbackStreams).mockReturnValue(streams);
			vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
			vi.mocked(refreshPlaybackAccess).mockResolvedValue({
				playbackAccessMode: "lease-v1",
				expiresIn: 900,
			});
			const { view } = renderEpisodePlayer({ withNext: false });
			const video = view.container.querySelector("video")!;
			Object.defineProperty(video, "currentTime", {
				configurable: true,
				writable: true,
				value: 37,
			});
			Object.defineProperty(video, "paused", {
				configurable: true,
				value: false,
			});
			await flushPlayerEffects();
			const initialSource = video.src;
			const initialHlsLoads = loadSource.mock.calls.length;
			const initialAttachCalls = attachMedia.mock.calls.length;

			await act(async () => {
				vi.advanceTimersByTime(30_000);
				await Promise.resolve();
				await Promise.resolve();
			});

			expect(refreshPlaybackAccess).toHaveBeenCalledOnce();
			expect(video.src).toBe(initialSource);
			expect(video.currentTime).toBe(37);
			expect(loadSource).toHaveBeenCalledTimes(initialHlsLoads);
			expect(attachMedia).toHaveBeenCalledTimes(initialAttachCalls);
			expect(destroy).not.toHaveBeenCalled();
			view.unmount();
		} finally {
			supported.mockRestore();
			loadSource.mockRestore();
			attachMedia.mockRestore();
			destroy.mockRestore();
			if (previousMediaSource)
				Object.defineProperty(window, "MediaSource", previousMediaSource);
			else Reflect.deleteProperty(window, "MediaSource");
		}
	});

	it("replaces a legacy ticket URL when the server does not negotiate leases", async () => {
		const streams = {
			source: {
				Id: "source-legacy",
				mode: "direct",
				url: "/episode-selected.mp4?access=old-ticket",
				accessExpiresIn: 90,
			},
			audio: [],
			subtitles: [],
			qualities: [],
		} as ReturnType<typeof playbackStreams>;
		vi.mocked(playbackStreams).mockReturnValue(streams);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		vi.mocked(refreshPlaybackAccess).mockResolvedValue({
			ticket: "new-ticket",
			expiresIn: 900,
		});
		const { view } = renderEpisodePlayer({ withNext: false });
		const video = view.container.querySelector("video")!;
		await flushPlayerEffects();
		const initialLoadCount = vi.spyOn(video, "load").mock.calls.length;

		await act(async () => {
			vi.advanceTimersByTime(30_000);
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(new URL(video.src).searchParams.get("access")).toBe("new-ticket");
		expect(vi.mocked(video.load).mock.calls.length).toBeGreaterThan(
			initialLoadCount,
		);
	});

	it("suppresses automatic history writes and replay unwatch when disabled", () => {
		const videoItem = {
			Id: "movie",
			Name: "Movie",
			Type: "Movie",
			UserData: { Played: true },
		} as MediaItem;
		const { container } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={videoItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						watchHistoryEnabled={false}
						watchHistoryLoaded
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		const video = container.querySelector("video")!;
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			value: 15,
		});
		fireEvent.pause(video);
		fireEvent.play(video);

		expect(reportPlayback).not.toHaveBeenCalled();
		expect(setPlayed).not.toHaveBeenCalled();
	});

	it("does not unwatch on replay until Watch History has loaded", () => {
		const { container } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={
							{
								Id: "movie",
								Name: "Movie",
								Type: "Movie",
								UserData: { Played: true },
							} as MediaItem
						}
						session={{ token: "token", userId: "user", username: "Alex" }}
						watchHistoryEnabled
						watchHistoryLoaded={false}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		fireEvent.play(container.querySelector("video")!);
		expect(setPlayed).not.toHaveBeenCalled();
	});

	it("detects when an active Syncplay member is waiting", () => {
		const group = {
			itemId: "movie",
			resumeWhenReady: true,
			mediaGeneration: 2,
			members: [
				{
					userId: "other",
					username: "Other",
					viewing: true,
					loading: true,
					readyGeneration: -1,
					role: "viewer",
				},
			],
		} as SyncplayGroup;
		expect(syncplayWaitingForMembers(group, "movie")).toBe(true);
		expect(
			syncplayWaitingForMembers(
				{
					...group,
					members: [
						{
							userId: "other",
							username: "Other",
							viewing: false,
							loading: true,
							readyGeneration: -1,
							role: "viewer",
						},
					],
				},
				"movie",
			),
		).toBe(true);
		expect(
			syncplayWaitingForMembers(
				{
					...group,
					resumeWhenReady: false,
					playing: true,
					playbackState: "playing",
					members: [
						{
							userId: "other",
							username: "Other",
							viewing: true,
							loading: true,
							readyGeneration: -1,
							role: "viewer",
						},
					],
				},
				"movie",
			),
		).toBe(false);
		expect(
			syncplayWaitingForMembers(
				{
					...group,
					resumeWhenReady: false,
					members: [
						{
							userId: "other",
							username: "Other",
							viewing: true,
							loading: false,
							readyGeneration: 2,
							role: "viewer",
						},
					],
				},
				"movie",
			),
		).toBe(false);
		expect(
			syncplayWaitingForMembers(
				{
					...group,
					resumeWhenReady: false,
					playing: false,
					playbackState: "paused",
					members: [
						{
							userId: "other",
							username: "Other",
							viewing: true,
							loading: true,
							readyGeneration: -1,
							role: "viewer",
						},
					],
				},
				"movie",
			),
		).toBe(false);
		expect(syncplayWaitingForMembers(group, "other")).toBe(false);
	});

	it("clears the solo-host readiness overlay after playback is released", () => {
		expect(
			syncplayWaitingForMembers(
				{
					itemId: "movie",
					resumeWhenReady: false,
					playing: true,
					playbackState: "playing",
					mediaGeneration: 2,
					members: [
						{
							userId: "host",
							username: "Host",
							viewing: true,
							loading: false,
							readyGeneration: 2,
							role: "host",
						},
					],
				} as SyncplayGroup,
				"movie",
			),
		).toBe(false);
	});

	it("recognizes an authoritative playing state for the current item", () => {
		const state = {
			itemId: "movie",
			playing: true,
			playbackState: "playing" as const,
		} as SyncplayGroup;
		expect(syncplayStateWantsPlaying(state, "movie")).toBe(true);
		expect(
			syncplayStateWantsPlaying(
				{ ...state, playing: false, playbackState: "paused" },
				"movie",
			),
		).toBe(false);
		expect(syncplayStateWantsPlaying(state, "other")).toBe(false);
	});

	it("recognizes media that was already buffered before joining Syncplay", () => {
		expect(syncplayInitialLoading(null)).toBe(true);
		expect(syncplayInitialLoading({ readyState: 2 })).toBe(true);
		expect(syncplayInitialLoading({ readyState: 4 })).toBe(false);
		expect(syncplayMediaIsReady({ readyState: 2 })).toBe(false);
		expect(syncplayMediaIsReady({ readyState: 3 })).toBe(true);
		expect(syncplayMediaIsReady({ readyState: 4 })).toBe(true);
		expect(syncplayWaitingEventIsBuffering({ readyState: 2 })).toBe(true);
		expect(syncplayWaitingEventIsBuffering({ readyState: 3 })).toBe(false);
	});

	it("normalizes overlapping buffered ranges and only reports buffer at the playhead", () => {
		expect(
			normalizeBufferedRanges([
				[19.8, 192.5],
				[0, 109.2],
				[300, 301],
				[301.03, 302],
			]),
		).toEqual([
			[0, 192.5],
			[300, 302],
		]);
		expect(bufferedSecondsAhead([[0, 192.5]], 97.4)).toBeCloseTo(95.1);
		expect(bufferedSecondsAhead([[0, 192.5]], 250)).toBe(0);
		expect(
			normalizeBufferedRanges(
				[
					[-2, 20],
					[80, 140],
				],
				0.05,
				100,
			),
		).toEqual([
			[0, 20],
			[80, 100],
		]);
		expect(
			bufferedRangeForPosition(
				[
					[0, 20],
					[80, 100],
				],
				20.2,
			),
		).toEqual([0, 20]);
		expect(
			bufferedRangeForPosition(
				[
					[0, 20],
					[80, 100],
				],
				50,
			),
		).toBeNull();
	});

	it("does not reuse the previous episode's readiness for Next Up", () => {
		expect(
			syncplayItemIsLoading("episode-1", "episode-2", { readyState: 4 }),
		).toBe(true);
		expect(
			syncplayItemIsLoading("episode-2", "episode-2", { readyState: 4 }),
		).toBe(false);
	});

	it("accepts a late readiness signal only for the current media load", () => {
		expect(
			syncplayMediaLoadIsReady("episode-2", 12, "episode-2", 12, {
				readyState: 3,
			}),
		).toBe(true);
		expect(
			syncplayMediaLoadIsReady("episode-2", 12, "episode-2", 12, {
				readyState: 2,
			}),
		).toBe(false);
	});

	it("does not let a previous episode or load satisfy the readiness barrier", () => {
		expect(
			syncplayMediaLoadIsReady("episode-1", 11, "episode-2", 12, {
				readyState: 4,
			}),
		).toBe(false);
		expect(
			syncplayMediaLoadIsReady("episode-2", 11, "episode-2", 12, {
				readyState: 4,
			}),
		).toBe(false);
	});

	it("contains player overlays without creating a scrollbar", () => {
		const { container } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		expect(container.firstElementChild).toHaveClass("overflow-hidden");
	});

	it("does not show an unavailable preview notice without trickplay data", () => {
		const { container, queryByText } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						initialStreams={
							{
								source: { Id: "source", mode: "direct", url: "/movie.mp4" },
								audio: [],
								subtitles: [],
								qualities: [],
							} as never
						}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		const video = container.querySelector("video");
		const timeline = container.querySelector('input[aria-label="Seek"]');
		expect(video).not.toBeNull();
		expect(timeline).not.toBeNull();
		if (!video || !timeline) return;
		vi.spyOn(video, "play").mockResolvedValue(undefined);
		Object.defineProperty(video, "duration", {
			configurable: true,
			value: 120,
		});
		fireEvent.loadedMetadata(video);
		fireEvent.pointerMove(timeline, { clientX: 1 });

		expect(queryByText("Preview unavailable")).not.toBeInTheDocument();
	});

	it.each([false, true])(
		"toggles and remembers timer formats with minimized=%s",
		async (minimized) => {
			const item = {
				Id: "movie",
				Name: "Movie",
				Type: "Movie",
				RunTimeTicks: 1_500 * 10_000_000,
			} as MediaItem;
			const streams = {
				source: { Id: "source", mode: "direct", url: "/movie.mp4" },
				audio: [],
				subtitles: [],
				qualities: [],
			} as never;
			const renderPlayer = () =>
				render(
					<I18nProvider locale="en">
						<SubtitlePreferencesProvider>
							<VideoPlayer
								item={item}
								session={{ token: "token", userId: "user", username: "Alex" }}
								initialStreams={streams}
								minimized={minimized}
								onClose={vi.fn()}
							/>
						</SubtitlePreferencesProvider>
					</I18nProvider>,
				);

			const first = renderPlayer();
			const firstVideo = first.container.querySelector("video")!;
			Object.defineProperty(firstVideo, "duration", {
				configurable: true,
				value: 1_425,
			});
			Object.defineProperty(firstVideo, "currentTime", {
				configurable: true,
				writable: true,
				value: 83,
			});
			fireEvent.loadedMetadata(firstVideo);
			fireEvent.timeUpdate(firstVideo);

			const firstTimer = first.getByTestId("player-time");
			expect(firstTimer).toHaveTextContent("-22:22 / 23:45");
			expect(firstTimer).toHaveAccessibleName("Show elapsed time");
			expect(firstTimer).toHaveAttribute("aria-pressed", "false");
			expect(firstTimer).toHaveClass(
				"transition-colors",
				"hover:text-white/60",
				"focus-visible:text-white/60",
			);
			expect(firstTimer).not.toHaveClass(
				"rounded",
				"hover:bg-white/10",
				"focus:ring-2",
				"focus:ring-violet-300",
			);
			const timerClassName = firstTimer.className;

			fireEvent.click(firstTimer);
			expect(firstTimer).toHaveTextContent("1:23 / 23:45");
			expect(firstTimer).toHaveAccessibleName("Show remaining time");
			expect(firstTimer).toHaveAttribute("aria-pressed", "true");
			expect(firstTimer.className).toBe(timerClassName);
			expect(window.localStorage.getItem(PLAYER_TIME_DISPLAY_STORAGE_KEY)).toBe(
				"elapsed",
			);

			first.unmount();
			const second = renderPlayer();
			await act(async () => {
				await Promise.resolve();
			});
			const secondVideo = second.container.querySelector("video")!;
			Object.defineProperty(secondVideo, "duration", {
				configurable: true,
				value: 1_425,
			});
			Object.defineProperty(secondVideo, "currentTime", {
				configurable: true,
				writable: true,
				value: 83,
			});
			fireEvent.loadedMetadata(secondVideo);
			fireEvent.timeUpdate(secondVideo);

			const secondTimer = second.getByTestId("player-time");
			expect(secondTimer).toHaveTextContent("1:23 / 23:45");
		},
	);

	it("falls back to remaining mode for an invalid stored timer preference", () => {
		window.localStorage.setItem(PLAYER_TIME_DISPLAY_STORAGE_KEY, "invalid");
		const { getByTestId } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={
							{
								Id: "movie",
								Name: "Movie",
								Type: "Movie",
								RunTimeTicks: 1_425 * 10_000_000,
							} as MediaItem
						}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		const timer = getByTestId("player-time");
		expect(timer).toHaveTextContent("-23:45 / 23:45");
		expect(timer).toHaveAccessibleName("Show elapsed time");
	});

	it("restores and persists the separate video profile", () => {
		const item = {
			Id: "movie",
			Name: "Movie",
			Type: "Movie",
			RunTimeTicks: 1_425 * 10_000_000,
		} as MediaItem;
		const streams = {
			source: { Id: "source", mode: "direct", url: "/movie.mp4" },
			audio: [],
			subtitles: [],
			qualities: [],
		} as never;
		window.localStorage.setItem(
			AUDIO_PLAYER_PREFERENCES_STORAGE_KEY,
			JSON.stringify({
				volume: 0.2,
				muted: false,
				shuffle: true,
				loopMode: "single",
			}),
		);
		window.localStorage.setItem(
			VIDEO_PLAYER_PREFERENCES_STORAGE_KEY,
			JSON.stringify({ volume: 0.35, muted: true }),
		);
		const props = {
			item,
			session: { token: "token", userId: "user", username: "Alex" },
			initialStreams: streams,
			onClose: vi.fn(),
		};
		const renderPlayer = () =>
			render(
				<I18nProvider locale="en">
					<SubtitlePreferencesProvider>
						<VideoPlayer {...props} />
					</SubtitlePreferencesProvider>
				</I18nProvider>,
			);

		const first = renderPlayer();
		expect(first.getByRole("button", { name: "Unmute" })).toBeInTheDocument();
		const firstVolumeButton = first.getByRole("button", { name: "Unmute" });
		const firstSlider = first.getByRole("slider", { name: "Volume" });
		const volumeControl = firstVolumeButton.parentElement;
		expect(volumeControl).toHaveClass("group", "gap-2");
		expect(volumeControl?.firstElementChild).toBe(firstVolumeButton);
		expect(volumeControl).toContainElement(firstSlider);
		expect(firstSlider.parentElement).toHaveClass("group-hover:w-20");
		expect(firstSlider).toHaveValue("0");
		fireEvent.click(first.getByRole("button", { name: "Unmute" }));
		expect(firstSlider).toHaveValue("0.35");
		fireEvent.change(firstSlider, { target: { value: "0.6" } });
		fireEvent.click(first.getByRole("button", { name: "Mute" }));

		expect(
			JSON.parse(
				window.localStorage.getItem(VIDEO_PLAYER_PREFERENCES_STORAGE_KEY) ?? "",
			),
		).toEqual({ volume: 0.6, muted: true });
		expect(
			window.localStorage.getItem(AUDIO_PLAYER_PREFERENCES_STORAGE_KEY),
		).toBe(
			JSON.stringify({
				volume: 0.2,
				muted: false,
				shuffle: true,
				loopMode: "single",
			}),
		);

		first.unmount();
		const second = renderPlayer();
		expect(second.getByRole("button", { name: "Unmute" })).toBeInTheDocument();
		const secondSlider = second.getByRole("slider", { name: "Volume" });
		expect(secondSlider).toHaveValue("0");
		fireEvent.click(second.getByRole("button", { name: "Unmute" }));
		expect(secondSlider).toHaveValue("0.6");
		second.unmount();
	});

	it("keeps a native subtitle choice made during startup and retains the track after loading", async () => {
		const subtitle = {
			Index: 3,
			Type: "Subtitle",
			FileId: "subtitle-file",
			Language: "en",
			DisplayTitle: "English",
		};
		const streams = {
			source: {
				Id: "source",
				mode: "direct",
				url: "/movie.mp4",
				MediaStreams: [subtitle],
			},
			audio: [],
			subtitles: [subtitle],
			lyrics: [],
			qualities: [],
		} as never;
		vi.mocked(playbackStreams).mockReturnValue(streams);
		const request = Promise.withResolvers<Response>();
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockReturnValue(request.promise);
		const createObjectURL = vi.fn().mockReturnValue("blob:native-subtitles");
		const revokeObjectURL = vi.fn();
		vi.stubGlobal(
			"URL",
			class extends URL {
				static createObjectURL = createObjectURL;
				static revokeObjectURL = revokeObjectURL;
			},
		);

		try {
			const { container, getByRole, unmount } = render(
				<I18nProvider locale="en">
					<SubtitlePreferencesProvider>
						<VideoPlayer
							item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
							session={{ token: "token", userId: "user", username: "Alex" }}
							initialStreams={streams}
							onClose={vi.fn()}
						/>
					</SubtitlePreferencesProvider>
				</I18nProvider>,
			);
			fireEvent.click(getByRole("button", { name: "Subtitles" }));
			fireEvent.click(getByRole("button", { name: "English" }));
			expect(container.querySelector("track")).toBeNull();
			expect(fetchMock).toHaveBeenCalledWith(
				expect.stringContaining("/subtitles/subtitle-file.vtt"),
				expect.objectContaining({ credentials: "include" }),
			);

			await act(async () => {
				request.resolve(
					new Response("WEBVTT\n\n00:00:00.000 --> 00:00:10.000\nNative cue\n"),
				);
			});
			const track = container.querySelector("track");
			expect(track).toHaveAttribute("kind", "subtitles");
			expect(track).toHaveAttribute("src", "blob:native-subtitles");

			const video = container.querySelector("video")!;
			video.currentTime = 2;
			fireEvent.timeUpdate(video);
			fireEvent(window, new Event("resize"));
			fireEvent(document, new Event("fullscreenchange"));
			expect(container.querySelector("track")).toBe(track);
			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(createObjectURL).toHaveBeenCalledTimes(1);
			expect(revokeObjectURL).not.toHaveBeenCalled();

			unmount();
			expect(revokeObjectURL).toHaveBeenCalledWith("blob:native-subtitles");
		} finally {
			vi.unstubAllGlobals();
			fetchMock.mockRestore();
		}
	});

	it("keeps the selected overlay and displays a short cue between time updates", async () => {
		const streams = {
			source: {
				Id: "source",
				mode: "direct",
				url: "/movie.mp4",
				MediaStreams: [
					{
						Index: 3,
						Type: "Subtitle",
						FileId: "subtitle-file",
						Language: "en",
						DisplayTitle: "English",
					},
				],
			},
			audio: [],
			subtitles: [
				{
					Index: 3,
					Type: "Subtitle",
					FileId: "subtitle-file",
					Language: "en",
					DisplayTitle: "English",
				},
			],
			qualities: [],
		} as never;
		vi.mocked(playbackStreams).mockReturnValue(streams);
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(
				new Response(
					"WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nStill here\n\n" +
						"00:00:01.100 --> 00:00:01.200\nBrief cue\n",
				),
			);

		let frame: FrameRequestCallback | undefined;
		const animationFrame = vi
			.spyOn(window, "requestAnimationFrame")
			.mockImplementation((callback) => {
				frame = callback;
				return 1;
			});

		try {
			window.localStorage.setItem(
				SUBTITLE_STYLE_STORAGE_KEY,
				JSON.stringify({ ...DEFAULT_SUBTITLE_STYLE, renderer: "overlay" }),
			);
			const view = render(
				<I18nProvider locale="en">
					<SubtitlePreferencesProvider>
						<VideoPlayer
							item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
							session={{ token: "token", userId: "user", username: "Alex" }}
							initialSubtitleStreamIndex={3}
							initialStreams={streams}
							onClose={vi.fn()}
						/>
					</SubtitlePreferencesProvider>
				</I18nProvider>,
			);

			await flushPlayerEffects();
			expect(view.getByTestId("subtitle-cue")).toHaveTextContent("Still here");

			const subtitleOverlay = view.getByTestId("subtitle-overlay");
			const controlsGradient = view.container.querySelector(".bg-gradient-to-b");
			const controls = view.container.querySelector(".zenstream-player-controls");
			expect(subtitleOverlay).not.toHaveClass("z-10");
			expect(controlsGradient).not.toBeNull();
			expect(controls).not.toBeNull();
			expect(
				subtitleOverlay.compareDocumentPosition(controlsGradient!) &
					Node.DOCUMENT_POSITION_FOLLOWING,
			).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
			expect(
				controlsGradient!.compareDocumentPosition(controls!) &
					Node.DOCUMENT_POSITION_FOLLOWING,
			).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

			fireEvent.click(view.getByRole("button", { name: "Subtitles" }));
			fireEvent.click(view.getByRole("button", { name: "English" }));

			expect(view.getByTestId("subtitle-cue")).toHaveTextContent("Still here");

			const video = view.container.querySelector("video")!;
			Object.defineProperty(video, "paused", { configurable: true, value: false });
			fireEvent.play(video);
			video.currentTime = 1.15;
			expect(frame).toBeDefined();
			act(() => frame?.(16));
			expect(view.getByTestId("subtitle-cue")).toHaveTextContent("Brief cue");

			video.currentTime = 1.25;
			act(() => frame?.(32));
			expect(view.queryByTestId("subtitle-cue")).not.toBeInTheDocument();

			video.currentTime = 1.15;
			fireEvent.seeked(video);
			expect(view.getByTestId("subtitle-cue")).toHaveTextContent("Brief cue");
		} finally {
			animationFrame.mockRestore();
			fetchMock.mockRestore();
		}
	});

	it("applies initial audio and subtitle choices that arrive after mount", async () => {
		const source = {
			Id: "source",
			MediaStreams: [
				{ Index: 2, Type: "Audio", DisplayTitle: "Japanese" },
				{ Index: 4, Type: "Audio", DisplayTitle: "English" },
				{ Index: 3, Type: "Subtitle", FileId: "subtitle-file" },
			],
		};
		const streams = {
			source,
			audio: [
				{ Index: 2, Type: "Audio", DisplayTitle: "Japanese" },
				{ Index: 4, Type: "Audio", DisplayTitle: "English" },
			],
			subtitles: [{ Index: 3, Type: "Subtitle", FileId: "subtitle-file" }],
			qualities: [],
		} as never;
		vi.mocked(playbackStreams).mockReturnValue(streams);
		const props = {
			item: { Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem,
			session: { token: "token", userId: "user", username: "Alex" },
			initialStreams: streams,
			onClose: vi.fn(),
		};
		const view = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer {...props} />
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		await act(async () => {
			await Promise.resolve();
		});
		view.rerender(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						{...props}
						initialAudioStreamId={2}
						initialSubtitleStreamIndex={3}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);
		await act(async () => {
			await Promise.resolve();
		});

		fireEvent.click(view.getByRole("button", { name: "Audio" }));
		const japanese = view.getByRole("button", { name: "Japanese" });
		expect(japanese.querySelector("svg")).toBeInTheDocument();
		expect(view.container.querySelector("track")).toHaveAttribute(
			"src",
			expect.stringContaining("/subtitles/subtitle-file.vtt"),
		);

		view.rerender(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						{...props}
						initialAudioStreamId={2}
						initialSubtitleStreamIndex={null}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);
		await act(async () => {
			await Promise.resolve();
		});
		expect(view.container.querySelector("track")).not.toBeInTheDocument();
	});

	it.each(["popup close", "close button", "return"])(
		"hands off or stops a Desktop PiP session as appropriate on %s",
		(action) => {
			const frame = document.body.appendChild(document.createElement("iframe"));
			const popup = Object.assign(new EventTarget(), {
				document: frame.contentDocument!,
				closed: false,
				close: vi.fn(),
			});
			const capturedStream = new (class extends EventTarget {
				getTracks() {
					return [];
				}
				getVideoTracks() {
					return [];
				}
				getAudioTracks() {
					return [];
				}
			})();
			const captureDescriptor = Object.getOwnPropertyDescriptor(
				HTMLVideoElement.prototype,
				"captureStream",
			);
			Object.defineProperty(HTMLVideoElement.prototype, "captureStream", {
				configurable: true,
				value: () => capturedStream,
			});
			const open = vi
				.spyOn(window, "open")
				.mockReturnValue(popup as unknown as Window);
			const focus = vi.spyOn(window, "focus").mockImplementation(() => undefined);
			vi.stubGlobal("zenstreamDesktop", {});
			vi.stubGlobal("MediaStream", capturedStream.constructor);
			const onClose = vi.fn();
			const onExpand = vi.fn();
			const session = { token: "token", userId: "user", username: "Alex" };
			const player = (minimized: boolean) => (
				<I18nProvider locale="en">
					<SubtitlePreferencesProvider>
						<VideoPlayer
							item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
							session={session}
							minimized={minimized}
							onClose={onClose}
							onExpand={onExpand}
						/>
					</SubtitlePreferencesProvider>
				</I18nProvider>
			);
			const view = render(player(false));
			try {
				fireEvent.click(view.getByRole("button", { name: "Picture in Picture" }));
				view.rerender(player(true));
				const video = view.container.querySelector("video")!;
				Object.defineProperty(video, "duration", { value: 300 });
				video.currentTime = 123.25;

				if (action === "return") {
					fireEvent.click(
						within(popup.document.body).getByRole("button", {
							name: "Return to player",
						}),
					);
					expect(onExpand).toHaveBeenCalledOnce();
					view.rerender(player(false));
					expect(onClose).not.toHaveBeenCalled();
					expect(view.container.querySelector("video")).toBe(video);
					expect(popup.close).toHaveBeenCalledOnce();
				} else {
					if (action === "popup close") {
						act(() => {
							popup.dispatchEvent(new Event("pagehide"));
						});
					} else {
						fireEvent.click(
							within(popup.document.body).getByRole("button", { name: "Close" }),
						);
					}
					expect(onClose).toHaveBeenCalledOnce();
					expect(reportPlayback).toHaveBeenCalledWith(
						session,
						"movie",
						123.25,
						true,
						300,
					);
				}
			} finally {
				view.unmount();
				frame.remove();
				open.mockRestore();
				focus.mockRestore();
				vi.unstubAllGlobals();
				if (captureDescriptor)
					Object.defineProperty(
						HTMLVideoElement.prototype,
						"captureStream",
						captureDescriptor,
					);
				else Reflect.deleteProperty(HTMLVideoElement.prototype, "captureStream");
			}
		},
	);

	it("requests Picture in Picture when the browser supports it", () => {
		const requestPictureInPicture = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(document, "pictureInPictureEnabled", {
			configurable: true,
			value: true,
		});
		Object.defineProperty(HTMLVideoElement.prototype, "requestPictureInPicture", {
			configurable: true,
			value: requestPictureInPicture,
		});
		const { getByRole } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		fireEvent.click(getByRole("button", { name: "Picture in Picture" }));
		expect(requestPictureInPicture).toHaveBeenCalledOnce();
		delete (
			document as Omit<Document, "pictureInPictureEnabled"> & {
				pictureInPictureEnabled?: boolean;
			}
		).pictureInPictureEnabled;
		delete (
			HTMLVideoElement.prototype as Omit<
				HTMLVideoElement,
				"requestPictureInPicture"
			> & {
				requestPictureInPicture?: () => Promise<unknown>;
			}
		).requestPictureInPicture;
	});

	it("negotiates playback from the saved progress", async () => {
		const session = { token: "token", userId: "user", username: "Alex" };
		vi.mocked(getPlaybackInfo).mockClear();
		render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={
							{
								Id: "movie",
								Name: "Movie",
								Type: "Movie",
								UserData: { PlaybackPositionTicks: 420_000_000 },
							} as MediaItem
						}
						session={session}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		await act(async () => {
			await Promise.resolve();
		});
		expect(getPlaybackInfo).toHaveBeenCalledWith(
			session,
			"movie",
			expect.objectContaining({ startPositionSeconds: 42 }),
		);
	});

	it("can defer negotiation until the route supplies initial streams", async () => {
		const session = { token: "token", userId: "user", username: "Alex" };
		const streams = {
			source: { Id: "source", mode: "direct", url: "/movie.mkv" },
			audio: [],
			subtitles: [],
			qualities: [],
		} as never;
		vi.mocked(getPlaybackInfo).mockClear();
		vi.mocked(playbackStreams).mockReturnValue(streams);
		vi.mocked(playbackUrl).mockImplementation((source) => source?.url ?? "");
		const view = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={session}
						deferPlaybackNegotiation
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);
		await flushPlayerEffects();
		expect(getPlaybackInfo).not.toHaveBeenCalled();

		view.rerender(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={session}
						deferPlaybackNegotiation
						initialStreams={streams}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);
		await flushPlayerEffects();
		expect(getPlaybackInfo).not.toHaveBeenCalled();
		expect(view.container.querySelector("video")?.src).toContain("/movie.mkv");
	});

	it("renders movie names as the prominent player title", () => {
		const { container } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		expect(container.querySelector("h1")).toHaveTextContent("Movie");
		expect(container.querySelector("h1")).toHaveClass("font-semibold");
	});

	it("keeps the mobile toolbar controls touch-sized and responsive", () => {
		const { container } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		const controls = container.querySelector(".zenstream-player-controls");
		const toolbar = container.querySelector(".zenstream-player-toolbar");
		const toolbarButtons = toolbar
			? Array.from(toolbar.querySelectorAll("button"))
			: [];
		const timerButton = toolbar?.querySelector('[data-testid="player-time"]');
		const iconButtons = toolbar
			? Array.from(
					toolbar.querySelectorAll('button:not([data-testid="player-time"])'),
				)
			: [];

		expect(controls).toHaveClass("zenstream-player-controls");
		expect(toolbar).toHaveClass("zenstream-player-toolbar");
		expect(toolbarButtons.length).toBeGreaterThan(0);
		expect(
			iconButtons.every(
				(button) =>
					button.classList.contains("h-10") && button.classList.contains("w-10"),
			),
		).toBe(true);
		expect(timerButton).toHaveClass("h-10", "min-w-[5.5rem]");
	});

	it("does not toggle playback when the video is touched", () => {
		const { container } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);
		const video = container.querySelector("video")!;
		const pause = vi.spyOn(video, "pause");
		const play = vi.spyOn(video, "play").mockResolvedValue(undefined);

		fireEvent.pointerDown(video, { pointerType: "touch" });
		fireEvent.click(video);

		expect(pause).not.toHaveBeenCalled();
		expect(play).not.toHaveBeenCalled();
	});

	it("shows the Syncplay groups control in the player header", () => {
		const { container, getByRole } = render(
			<I18nProvider locale="en">
				<ToastProvider>
					<SyncplayProvider
						session={{ token: "token", userId: "user", username: "Alex" }}
					>
						<SubtitlePreferencesProvider>
							<VideoPlayer
								item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
								session={{ token: "token", userId: "user", username: "Alex" }}
								onClose={vi.fn()}
							/>
						</SubtitlePreferencesProvider>
					</SyncplayProvider>
				</ToastProvider>
			</I18nProvider>,
		);
		const groupButton = getByRole("button", { name: "Groups" });
		const groupContainer = groupButton.parentElement?.parentElement;
		expect(groupButton).toBeInTheDocument();
		expect(groupContainer).toHaveClass("opacity-100");

		fireEvent.pointerMove(container.firstElementChild!);
		act(() => vi.advanceTimersByTime(2501));
		expect(groupContainer).toHaveClass("pointer-events-none", "opacity-0");

		fireEvent.pointerMove(container.firstElementChild!);
		expect(groupContainer).toHaveClass("opacity-100");
	});

	it("locks document scrolling while the player is open and restores it on close", () => {
		document.documentElement.style.overflow = "auto";
		document.body.style.overflow = "scroll";
		const { unmount } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		expect(document.documentElement).toHaveStyle({ overflow: "hidden" });
		expect(document.body).toHaveStyle({ overflow: "hidden" });
		unmount();
		expect(document.documentElement).toHaveStyle({ overflow: "auto" });
		expect(document.body).toHaveStyle({ overflow: "scroll" });
		document.documentElement.style.overflow = "";
		document.body.style.overflow = "";
	});

	it("hides player controls after a fresh episode opens without input", () => {
		const { container } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={
							{ Id: "episode-2", Name: "Episode 2", Type: "Episode" } as MediaItem
						}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		const controls = container.querySelector(".zenstream-player-controls");
		const gradient = container.querySelector(".bg-gradient-to-b");
		expect(controls).toHaveClass("opacity-100");
		expect(gradient).toHaveClass("opacity-100");
		act(() => vi.advanceTimersByTime(2501));
		expect(controls).toHaveClass("pointer-events-none", "opacity-0");
		expect(gradient).toHaveClass("opacity-0");
	});

	it("keeps the loading indicator visible after controls time out", () => {
		vi.mocked(playbackUrl).mockReturnValue("/movie.mp4");
		const { container, getByTestId } = render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						initialStreams={
							{
								source: { Id: "source", mode: "direct", url: "/movie.mp4" },
								audio: [],
								subtitles: [],
								qualities: [],
							} as ReturnType<typeof playbackStreams>
						}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		fireEvent.pointerMove(container.firstElementChild!);
		act(() => vi.advanceTimersByTime(2501));

		expect(getByTestId("player-loading")).toBeVisible();
		const video = container.querySelector("video")!;
		Object.defineProperty(video, "readyState", {
			configurable: true,
			value: HTMLMediaElement.HAVE_FUTURE_DATA,
		});
		fireEvent.canPlay(video);
		expect(container.querySelector('[data-testid="player-loading"]')).toBeNull();
	});

	it("keeps the active skip intro action interactive independently of controls", () => {
		const onSkip = vi.fn();
		const { getByRole } = render(
			<>
				<Tooltip />
				<SkipMarkerActions
					markers={{ intro: { start: 10, end: 20 } }}
					currentTime={12}
					labelIntro="Skip intro"
					labelOutro="Skip outro"
					onSkip={onSkip}
				/>
			</>,
		);
		const skipButton = getByRole("button", { name: "Skip intro" });
		expect(skipButton).toHaveAttribute("aria-keyshortcuts", "I");
		expect(skipButton).toHaveClass("pointer-events-auto");

		fireEvent.pointerOver(skipButton, { pointerType: "mouse" });
		act(() => vi.advanceTimersByTime(350));
		act(() => vi.advanceTimersByTime(16));
		const tooltip = getByRole("tooltip");
		expect(tooltip).toHaveTextContent("Skip intro");
		expect(tooltip.querySelector("kbd")).toHaveTextContent("I");

		fireEvent.click(skipButton);
		expect(onSkip).toHaveBeenCalledOnce();
	});

	it("keeps Syncplay skip markers visible for viewers without room controls", () => {
		const { getByRole } = render(
			<SkipMarkerActions
				markers={{ outro: { start: 10, end: 20 } }}
				currentTime={12}
				labelIntro="Skip Intro"
				labelOutro="Skip Outro"
				onSkip={vi.fn()}
				disabled
			/>,
		);
		const skipButton = getByRole("button", { name: "Skip Outro" });
		expect(skipButton).toBeDisabled();
		expect(skipButton).not.toHaveAttribute("aria-keyshortcuts");
	});

	it("uses the next episode action without closing the player when Next Up is available", () => {
		const onNext = vi.fn();
		const onClose = vi.fn();

		advanceToNextEpisode(
			{ Id: "episode-2", Name: "Episode 2", Type: "Episode" } as MediaItem,
			onNext,
			onClose,
		);

		expect(onNext).toHaveBeenCalledWith(
			expect.objectContaining({ Id: "episode-2" }),
		);
		expect(onClose).not.toHaveBeenCalled();
	});

	it("closes the player when no next episode is available", () => {
		const onNext = vi.fn();
		const onClose = vi.fn();

		advanceToNextEpisode(null, onNext, onClose);

		expect(onNext).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalledOnce();
	});

	it("starts the next episode at the beginning for Syncplay", () => {
		expect(nextEpisodeSyncplayCommand({ Id: "episode-2" } as MediaItem)).toEqual({
			action: "media",
			itemId: "episode-2",
			position: 0,
			playing: true,
		});
	});

	it("navigates only after the Syncplay media command resolves", async () => {
		let resolveCommand!: (value: unknown) => void;
		const command = vi.fn(
			() => new Promise<unknown>((resolve) => (resolveCommand = resolve)),
		);
		const onNext = vi.fn();
		const onClose = vi.fn();
		const next = {
			Id: "episode-2",
			Name: "Episode 2",
			Type: "Episode",
		} as MediaItem;

		advanceToNextEpisodeWithSyncplay(next, command, onNext, onClose);

		expect(onNext).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		expect(command).toHaveBeenCalledWith(nextEpisodeSyncplayCommand(next));
		await act(async () => {
			resolveCommand({});
			await Promise.resolve();
		});
		expect(onNext).toHaveBeenCalledWith(next);
	});

	it("automatically advances to the next episode when enabled", async () => {
		const { view, onNext, onClose } = renderEpisodePlayer();
		await flushPlayerEffects();

		fireEvent.ended(view.container.querySelector("video")!);

		expect(onNext).toHaveBeenCalledWith(
			expect.objectContaining({ Id: "episode-2" }),
		);
		expect(onClose).not.toHaveBeenCalled();
	});

	it("draws Next Up progress between time updates and follows a paused seek", async () => {
		const { view } = renderEpisodePlayer();
		await flushPlayerEffects();
		const video = view.container.querySelector("video")!;
		let paused = false;
		Object.defineProperties(video, {
			duration: { configurable: true, value: 120 },
			currentTime: { configurable: true, writable: true, value: 113.75 },
			paused: { configurable: true, get: () => paused },
		});
		fireEvent.loadedMetadata(video);
		fireEvent.timeUpdate(video);

		const progress = view.getByTestId("next-up-progress");
		expect(progress).toHaveStyle({ transform: "scaleX(0.625)" });
		expect(view.getByText("In 7s")).toBeInTheDocument();

		video.currentTime = 114.25;
		act(() => vi.advanceTimersToNextFrame());
		expect(progress).toHaveStyle({ transform: "scaleX(0.575)" });
		expect(view.getByText("In 7s")).toBeInTheDocument();

		paused = true;
		fireEvent.pause(video);
		act(() => vi.advanceTimersToNextFrame());
		expect(progress).toHaveStyle({ transform: "scaleX(0.575)" });

		video.currentTime = 117.5;
		fireEvent.timeUpdate(video);
		expect(progress).toHaveStyle({ transform: "scaleX(0.25)" });
		expect(view.getByText("In 3s")).toBeInTheDocument();
	});

	it("lets the viewer finish the episode after dismissing Next Up", async () => {
		const { view, onNext, onClose } = renderEpisodePlayer();
		await flushPlayerEffects();
		const video = view.container.querySelector("video")!;
		Object.defineProperties(video, {
			duration: { configurable: true, value: 120 },
			currentTime: { configurable: true, writable: true, value: 113.4 },
		});
		fireEvent.loadedMetadata(video);
		fireEvent.timeUpdate(video);

		expect(view.getByText("In 7s")).toBeInTheDocument();
		fireEvent.click(view.getByRole("button", { name: "Keep watching" }));
		const player = view.container.firstElementChild as HTMLElement;
		player.focus();
		fireEvent.keyDown(player, { key: "N", shiftKey: true });
		expect(onNext).not.toHaveBeenCalled();
		expect(view.queryByTestId("next-up")).not.toBeInTheDocument();
		expect(onClose).not.toHaveBeenCalled();

		video.currentTime = 120;
		fireEvent.timeUpdate(video);
		fireEvent.ended(video);
		expect(onNext).not.toHaveBeenCalled();
		expect(onClose).toHaveBeenCalledOnce();
	});

	it("keeps Next Up manual when next-episode autoplay is disabled", async () => {
		const { view, onNext, onClose } = renderEpisodePlayer({
			autoplayNextEpisode: false,
		});
		await flushPlayerEffects();
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "duration", {
			configurable: true,
			value: 120,
		});
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 120,
		});
		fireEvent.loadedMetadata(video);
		fireEvent.timeUpdate(video);

		expect(view.getByTestId("next-up")).toBeInTheDocument();
		fireEvent.ended(video);
		expect(onNext).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();

		fireEvent.click(view.getByRole("button", { name: /Play next/i }));
		expect(onNext).toHaveBeenCalledWith(
			expect.objectContaining({ Id: "episode-2" }),
		);
	});

	it("closes at the end when no next episode exists", async () => {
		const { view, onClose } = renderEpisodePlayer({
			autoplayNextEpisode: false,
			withNext: false,
		});
		await flushPlayerEffects();

		fireEvent.ended(view.container.querySelector("video")!);

		expect(onClose).toHaveBeenCalledOnce();
	});

	it("holds a scheduled Syncplay start until its server timestamp", () => {
		const state = {
			id: "group",
			name: "Alex's group",
			hostUserId: "user",
			hostName: "Alex",
			allowViewerControls: false,
			itemId: "movie",
			position: 30,
			playing: true,
			resumeWhenReady: false,
			revision: 2,
			timelineRevision: 2,
			anchorPosition: 30,
			anchorServerTime: 110,
			effectiveAt: 110,
			playbackState: "playing" as const,
			updatedAt: 100,
			members: [],
		};

		expect(syncplayTimelineTarget(state, 109)).toEqual({
			position: 30,
			shouldPlay: false,
			startsAt: 110,
		});
		expect(syncplayTimelineTarget(state, 112)).toEqual({
			position: 32,
			shouldPlay: true,
			startsAt: 110,
		});
		const faster = { ...state, playbackRate: 1.5 };
		expect(syncplayTimelineTarget(faster, 109).position).toBe(30);
		expect(syncplayTimelineTarget(faster, 112).position).toBe(33);
		expect(
			syncplayTimelineTarget({ ...faster, playbackState: "paused" }, 112).position,
		).toBe(30);
	});

	it("keeps the seek initiator on their chosen position while the command is in flight", () => {
		expect(optimisticSeekTimelineTarget(45, false, 100, 102)).toEqual({
			position: 45,
			shouldPlay: false,
			startsAt: 100,
		});
		expect(optimisticSeekTimelineTarget(45, true, 100, 102)).toEqual({
			position: 47,
			shouldPlay: true,
			startsAt: 100,
		});
	});

	it("retries a rejected Syncplay start muted before blocking the group", async () => {
		const video = {
			muted: false,
			play: vi
				.fn()
				.mockRejectedValueOnce(new Error("Autoplay blocked"))
				.mockResolvedValueOnce(undefined),
		};
		const muted = vi.fn();
		const blocked = vi.fn();

		await expect(startSyncedMedia(video, muted, blocked)).resolves.toBe(true);
		expect(video.muted).toBe(true);
		expect(video.play).toHaveBeenCalledTimes(2);
		expect(muted).toHaveBeenCalledOnce();
		expect(blocked).not.toHaveBeenCalled();
	});

	it("blocks Syncplay readiness when playback still cannot start", async () => {
		const video = {
			muted: false,
			play: vi.fn().mockRejectedValue(new Error("No buffer")),
		};
		const muted = vi.fn();
		const blocked = vi.fn();

		await expect(startSyncedMedia(video, muted, blocked)).resolves.toBe(false);
		expect(video.play).toHaveBeenCalledTimes(2);
		expect(muted).toHaveBeenCalledOnce();
		expect(blocked).toHaveBeenCalledOnce();
	});

	it("uses locally stored subtitle preferences when playback opens", async () => {
		const style = {
			renderer: "native" as const,
			fontFamily: "sans",
			bold: false,
			textScale: 100,
			bottomSpacing: 48,
			fontColor: "#ffffff",
			borderSize: 0,
			borderColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 0,
		};
		window.localStorage.setItem(
			SUBTITLE_STYLE_STORAGE_KEY,
			JSON.stringify(style),
		);
		const fetchMock = vi.spyOn(globalThis, "fetch");
		render(
			<I18nProvider locale="en">
				<SubtitlePreferencesProvider>
					<VideoPlayer
						item={{ Id: "movie", Name: "Movie", Type: "Movie" } as MediaItem}
						session={{ token: "token", userId: "user", username: "Alex" }}
						onClose={vi.fn()}
					/>
				</SubtitlePreferencesProvider>
			</I18nProvider>,
		);

		await act(async () => {
			await Promise.resolve();
		});
		expect(
			fetchMock.mock.calls.filter(([url]) =>
				String(url).includes("/api/preferences/subtitles"),
			),
		).toHaveLength(0);
	});

	it("stacks active cues and applies the saved custom appearance", () => {
		const { getAllByTestId, getByTestId } = render(
			<CustomSubtitleCue
				cues={[
					{ start: 1, end: 3, text: "First line" },
					{ start: 1, end: 3, text: "Second line" },
					{ start: 3, end: 4, text: "Next line" },
				]}
				time={2}
				style={{
					renderer: "native",
					fontFamily: "serif",
					bold: true,
					textScale: 160,
					bottomSpacing: 48,
					fontColor: "#aabbcc",
					borderSize: 2,
					borderColor: "#112233",
					backgroundColor: "#445566",
					backgroundOpacity: 40,
				}}
			/>,
		);

		const cues = getAllByTestId("subtitle-cue");
		expect(cues).toHaveLength(2);
		expect(cues.map((cue) => cue.textContent)).toEqual([
			"First line",
			"Second line",
		]);
		expect(cues[0]).toHaveStyle({ color: "rgb(170, 187, 204)" });
		expect(cues[0].getAttribute("style")).toContain("font-weight: 700");
		expect(cues[0].getAttribute("style")).toContain(
			"background-color: rgba(68, 85, 102, 0.4)",
		);
		expect(getByTestId("subtitle-overlay")).toHaveStyle({ bottom: "48px" });
		expect(cues[0].style.fontFamily).toBe("Georgia, Times New Roman, serif");
		expect(
			nativeSubtitleCueCss({
				renderer: "native",
				fontFamily: "serif",
				bold: true,
				textScale: 160,
				bottomSpacing: 48,
				fontColor: "#aabbcc",
				borderSize: 2,
				borderColor: "#112233",
				backgroundColor: "#445566",
				backgroundOpacity: 40,
			}),
		).toContain("font-size: clamp(16px, 8vh, 72px)");
		expect(cues[0].getAttribute("style")).not.toContain("-webkit-text-stroke");
		expect(cues[0].style.textShadow).toContain("rgb(17, 34, 51) -2px -2px");
		expect(cues[0].style.textShadow).toContain("rgb(17, 34, 51) 2px 2px");
	});

	it("renders trickplay previews above subtitles", () => {
		const { getByAltText } = render(
			<TrickplayBubble
				preview={{
					url: "/trickplay.webp",
					width: 320,
					height: 180,
					tileIndex: 0,
					columns: 1,
					rows: 1,
					cellX: 0,
					cellY: 0,
					time: 70,
					left: 0.5,
				}}
				onError={vi.fn()}
			/>,
		);

		const preview = getByAltText("Timeline preview");
		expect(preview.parentElement?.parentElement).toHaveStyle({ width: "240px" });
		expect(preview.parentElement?.parentElement).toHaveClass("z-20");
	});

	it("uses a smaller trickplay preview while minimized", () => {
		const { getByAltText } = render(
			<TrickplayBubble
				compact
				preview={{
					url: "/trickplay.webp",
					width: 320,
					height: 180,
					tileIndex: 0,
					columns: 1,
					rows: 1,
					cellX: 0,
					cellY: 0,
					time: 70,
					left: 0.5,
				}}
				onError={vi.fn()}
			/>,
		);

		const image = getByAltText("Timeline preview");
		expect(image.parentElement?.parentElement).toHaveStyle({ width: "160px" });
		expect(image).toHaveStyle({ width: "160px", height: "90px" });
	});

	it("parses Jellyfin VTT with a BOM and cue settings", () => {
		expect(
			parseWebVttCues(
				"\uFEFFWEBVTT\n\n1\n00:00.000 --> 00:02.000 align:start\nHello",
			),
		).toEqual([{ start: 0, end: 2, text: "Hello" }]);
	});

	it("renders cue markup and escaped brackets as plain subtitle text", () => {
		const cues = parseWebVttCues(
			"WEBVTT\n\n00:00.000 --> 00:02.000\n<i>First</i><BR />Second {\\i1}line &amp; &lt;b&gt;text&lt;/b&gt;&nbsp;<",
		);
		const { getByTestId } = render(
			<CustomSubtitleCue cues={cues} time={1} style={DEFAULT_SUBTITLE_STYLE} />,
		);

		const cue = getByTestId("subtitle-cue");
		expect(cue.textContent).toBe("First\nSecond line & <b>text</b>");
		expect(cue.childElementCount).toBe(0);
	});

	it("does not show an ending cue at the next cue boundary", () => {
		const { queryByTestId } = render(
			<CustomSubtitleCue
				cues={[{ start: 1, end: 2, text: "Finished" }]}
				time={2}
				style={{
					renderer: "native",
					fontFamily: "sans",
					bold: false,
					textScale: 100,
					bottomSpacing: 48,
					fontColor: "#ffffff",
					borderSize: 0,
					borderColor: "#000000",
					backgroundColor: "#000000",
					backgroundOpacity: 0,
				}}
			/>,
		);
		expect(queryByTestId("subtitle-overlay")).not.toBeInTheDocument();
	});

	it("disables HLS and browser-native subtitle tracks", () => {
		expect(HLS_TEXT_TRACK_CONFIG).toMatchObject({
			enableWebVTT: false,
			enableCEA708Captions: false,
			renderTextTracksNatively: false,
			subtitleDisplay: false,
			maxBufferLength: 120,
			maxMaxBufferLength: 300,
			maxBufferSize: 128 * 1024 * 1024,
			backBufferLength: 60,
		});
		const xhr = { withCredentials: false } as XMLHttpRequest;
		HLS_TEXT_TRACK_CONFIG.xhrSetup(xhr);
		expect(xhr.withCredentials).toBe(true);
		const request = HLS_TEXT_TRACK_CONFIG.fetchSetup(
			{ url: "https://example.test/playlist.m3u8" },
			{},
		);
		expect(request.credentials).toBe("include");
		const tracks = [{ mode: "showing" }, { mode: "hidden" }];
		disableNativeSubtitleTracks({
			textTracks: tracks,
		} as unknown as HTMLVideoElement);
		expect(tracks).toEqual([{ mode: "disabled" }, { mode: "disabled" }]);
		const selected = { mode: "disabled" };
		disableNativeSubtitleTracks(
			{
				textTracks: [selected, { mode: "showing" }],
			} as unknown as HTMLVideoElement,
			selected as unknown as TextTrack,
		);
		expect(selected.mode).toBe("showing");
	});

	it("converts native subtitle spacing to bottom-counted WebVTT lines", () => {
		expect(nativeSubtitleLineNumber(1_000, 0, "", 50)).toBe(-1);
		expect(nativeSubtitleLineNumber(1_000, 48, "", 50)).toBe(-2);
		expect(nativeSubtitleLineNumber(1_000, 150, "", 50)).toBe(-4);
		expect(nativeSubtitleLineNumber(1_000, 300, "", 50)).toBe(-7);
		expect(nativeSubtitleLineNumber(1_000, 150, "First<br>Second", 50)).toBe(-5);
		expect(nativeSubtitleLineNumber(200, 300, "", 50)).toBe(-4);
		expect(nativeSubtitleLineNumber(0, 48, "", 50)).toBeNull();
		expect(nativeSubtitleTextLineCount("first<br />second")).toBe(2);
		expect(nativeSubtitleLineHeight(100, 1_000)).toBeCloseTo(57.5);
	});

	it("measures native spacing against the full player viewport", () => {
		const video = document.createElement("video");
		Object.defineProperties(video, {
			videoWidth: { configurable: true, value: 1_920 },
			videoHeight: { configurable: true, value: 1_080 },
		});
		video.style.objectFit = "contain";
		vi.spyOn(video, "getBoundingClientRect").mockReturnValue({
			width: 800,
			height: 900,
			top: 0,
			bottom: 900,
			left: 0,
			right: 800,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});

		expect(nativeSubtitleViewportHeight(video)).toBe(900);
		expect(
			nativeSubtitleLineNumber(nativeSubtitleViewportHeight(video), 150, "", 50),
		).toBe(-4);
	});

	it.each([
		[0, "line:-1"],
		[48, "line:-2"],
		[150, "line:-4"],
		[300, "line:-7"],
	])(
		"rewrites native WebVTT cues to %i pixels from the bottom",
		(bottomSpacing, lineSetting) => {
			const input =
				"WEBVTT\n\nfirst\n00:00:01.000 --> 00:00:02.000 line:80%,start position:50%\nFirst cue\n\n00:00:03.000 --> 00:00:04.000\nSecond cue\n\n00:00:05.000 --> 00:00:06.000 vertical:rl line:20%\nVertical cue";
			const result = nativeSubtitleVttWithBottomSpacing(
				input,
				1_000,
				bottomSpacing,
				100,
				50,
			);

			expect(result).toContain(
				`00:00:01.000 --> 00:00:02.000 ${lineSetting} position:50%`,
			);
			expect(result).toContain(`00:00:03.000 --> 00:00:04.000 ${lineSetting}`);
			expect(result).toContain(
				"00:00:05.000 --> 00:00:06.000 vertical:rl line:20%",
			);
			expect(result).toContain("First cue\n\n00:00:03.000");
		},
	);

	it("leaves native WebVTT unchanged until video geometry is available", () => {
		const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nCue";
		expect(nativeSubtitleVttWithBottomSpacing(vtt, 0, 48)).toBe(vtt);
	});

	it.each([0, 48, 150, 300])(
		"positions overlay subtitles %i pixels from the bottom",
		(bottomSpacing) => {
			const { getByTestId } = render(
				<CustomSubtitleCue
					cues={[{ start: 0, end: 2, text: "Visible subtitle" }]}
					time={1}
					style={{ ...DEFAULT_SUBTITLE_STYLE, bottomSpacing }}
				/>,
			);

			expect(getByTestId("subtitle-overlay")).toHaveStyle({
				bottom: `${bottomSpacing}px`,
			});
		},
	);

	it("reapplies native cue spacing after a resize and skips vertical cues", () => {
		let height = 1_000;
		const video = {
			get clientHeight() {
				return height;
			},
			getBoundingClientRect: () => ({ height }),
		} as unknown as HTMLVideoElement;
		const supported = {
			vertical: "",
			snapToLines: true,
			lineAlign: "start",
			line: "auto" as string | number,
		};
		const vertical = {
			vertical: "rl",
			snapToLines: true,
			lineAlign: "start",
			line: "auto" as string | number,
		};
		const unsupported = {
			vertical: "",
			snapToLines: true,
			line: "auto" as string | number,
		};
		const track = {
			cues: [supported, vertical, unsupported],
		} as unknown as TextTrack;

		applyNativeSubtitleBottomSpacing(video, track, 0, 100, 50);
		expect(supported).toMatchObject({ snapToLines: true, lineAlign: "start" });
		expect(supported.line).toBe(-1);

		applyNativeSubtitleBottomSpacing(video, track, 48, 100, 50);
		expect(supported).toMatchObject({
			snapToLines: true,
			lineAlign: "start",
		});
		expect(supported.line).toBe(-2);
		expect(unsupported).toMatchObject({
			snapToLines: true,
			line: -2,
		});

		applyNativeSubtitleBottomSpacing(video, track, 150, 100, 50);
		expect(supported.line).toBe(-4);

		applyNativeSubtitleBottomSpacing(video, track, 300, 100, 50);
		expect(supported.line).toBe(-7);
		expect(vertical).toMatchObject({
			snapToLines: true,
			lineAlign: "start",
			line: "auto",
		});
		expect(unsupported).toEqual({
			vertical: "",
			snapToLines: true,
			line: -7,
		});

		height = 500;
		applyNativeSubtitleBottomSpacing(video, track, 48, 100, 50);
		expect(supported.line).toBe(-2);

		height = 0;
		applyNativeSubtitleBottomSpacing(video, track, 48, 100, 50);
		expect(supported.line).toBe(-2);
	});

	it("renders every shared subtitle preference through native cue CSS", () => {
		const css = nativeSubtitleCueCss({
			...DEFAULT_SUBTITLE_STYLE,
			fontFamily: "serif",
			bold: true,
			textScale: 160,
			bottomSpacing: 48,
			fontColor: "#aabbcc",
			backgroundColor: "#445566",
			backgroundOpacity: 40,
			borderSize: 2,
			borderColor: "#112233",
		});
		expect(css).toContain("video.zenstream-video::cue {");
		expect(css).toContain("video.zenstream-video::cue(*) {");
		expect(css).toContain("color: #aabbcc");
		expect(css).toContain("font-family: Georgia, 'Times New Roman', serif");
		expect(css).toContain("font-size: clamp(16px, 8vh, 72px)");
		expect(css).toContain("font-weight: 700");
		expect(css).toContain("background-color: rgba(68, 85, 102, 0.4)");
		expect(css).toContain("text-shadow: -2px -2px 0 #112233");
	});

	it("renders the default subtitle outline and transparent background", () => {
		const css = nativeSubtitleCueCss(DEFAULT_SUBTITLE_STYLE);
		expect(css).toContain("color: #ffffff");
		expect(css).toContain("font-family: 'Noto Sans', Arial, sans-serif");
		expect(css).toContain("text-shadow: -2px -2px 0 #000000");
		expect(css).toContain("2px 2px 0 #000000");
		expect(css).toContain("background-color: rgba(0, 0, 0, 0)");

		const { getByTestId } = render(
			<CustomSubtitleCue
				cues={[{ start: 0, end: 2, text: "Default subtitle" }]}
				time={1}
				style={DEFAULT_SUBTITLE_STYLE}
			/>,
		);
		expect(getByTestId("subtitle-cue").style.textShadow).toContain(
			"rgb(0, 0, 0) -2px -2px",
		);
		expect(getByTestId("subtitle-cue").style.textShadow).toContain(
			"rgb(0, 0, 0) 2px 2px",
		);
	});

	it("ignores fullscreen exit failures when the document is no longer active", async () => {
		const exitFullscreen = vi
			.fn()
			.mockRejectedValue(new DOMException("Document not active"));
		Object.defineProperty(document, "exitFullscreen", {
			configurable: true,
			value: exitFullscreen,
		});

		exitFullscreenSafely();
		await expect(Promise.resolve()).resolves.toBeUndefined();
		delete (
			document as Omit<Document, "exitFullscreen"> & {
				exitFullscreen?: () => Promise<void>;
			}
		).exitFullscreen;
	});
});
