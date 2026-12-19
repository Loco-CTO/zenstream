import { useEffect, useRef } from "react";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioPlayerBar } from "@/components/audio/audio-player-bar";
import { clearAudioLyricsCache } from "@/components/audio/audio-lyrics-cache";
import {
	AudioPlayerProvider,
	useAudioPlayer,
} from "@/components/audio/audio-player-provider";
import { I18nProvider } from "@/lib/i18n";
import * as mediaApi from "@/lib/media-api";
import type { AudioLyrics, MediaItem } from "@/lib/media-api";
import {
	AUDIO_PLAYER_PREFERENCES_STORAGE_KEY,
	VIDEO_PLAYER_PREFERENCES_STORAGE_KEY,
} from "@/lib/player-preferences";

const session = { token: "token", userId: "user", username: "Alex" };
const album: MediaItem = {
	Id: "album-1",
	Name: "Album One",
	Type: "MusicAlbum",
	AlbumArtist: "Album Artist",
};
const tracks: MediaItem[] = [
	{
		Id: "track-1",
		Name: "Track One",
		Type: "Audio",
		AlbumId: album.Id,
		ArtistId: "artist-1",
		Album: album.Name,
		Artists: ["Track Artist"],
		AlbumArtist: album.AlbumArtist,
		DurationSeconds: 214,
		ImageTags: { Primary: "/api/catalog/items/track-1/images/Primary" },
		UserData: { IsFavorite: false },
	},
	{
		Id: "track-2",
		Name: "Track Two",
		Type: "Audio",
		AlbumId: album.Id,
		ArtistId: "artist-1",
		Album: album.Name,
		ContributingArtists: ["Second Artist"],
		ArtistCredits: [
			{ Id: "artist-1", Name: "Second Artist", JoinPhrase: " feat. " },
			{ Name: "Guest Artist", JoinPhrase: "" },
		],
		AlbumArtist: album.AlbumArtist,
		DurationSeconds: 185,
		ImageTags: { Primary: "/api/catalog/items/track-2/images/Primary" },
		UserData: { IsFavorite: false },
	},
];

function SeededBar({
	enablePagePlayPause,
}: { enablePagePlayPause?: boolean } = {}) {
	const player = useAudioPlayer();
	const seeded = useRef(false);

	useEffect(() => {
		if (seeded.current) return;
		seeded.current = true;
		player.playAlbum(album, tracks);
	}, [player]);

	return <AudioPlayerBar enablePagePlayPause={enablePagePlayPause} />;
}

function StopHarness() {
	const player = useAudioPlayer();
	const seeded = useRef(false);

	useEffect(() => {
		if (seeded.current) return;
		seeded.current = true;
		player.playAlbum(album, tracks);
	}, [player]);

	return (
		<>
			<AudioPlayerBar />
			<button type="button" onClick={() => player.playAlbum(album, tracks)}>
				Start fresh queue
			</button>
		</>
	);
}

function PlayerStateProbe() {
	const player = useAudioPlayer();
	return (
		<output
			data-testid="player-state"
			data-track-id={player.currentTrack?.Id ?? ""}
			data-playing={String(player.isPlaying)}
		/>
	);
}

function renderBarWithStateProbe(enablePagePlayPause?: boolean) {
	return render(
		<I18nProvider locale="en">
			<AudioPlayerProvider session={session}>
				<SeededBar enablePagePlayPause={enablePagePlayPause} />
				<PlayerStateProbe />
			</AudioPlayerProvider>
		</I18nProvider>,
	);
}

function renderBar() {
	return render(
		<I18nProvider locale="en">
			<AudioPlayerProvider session={session}>
				<SeededBar />
			</AudioPlayerProvider>
		</I18nProvider>,
	);
}

function installLocalStorage() {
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
}

describe("AudioPlayerBar", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		clearAudioLyricsCache();
		installLocalStorage();
		vi.spyOn(mediaApi, "getPlaybackInfo").mockResolvedValue({
			source: { url: "/api/catalog/audio/track-1", mode: "direct" },
			sessionId: undefined,
			startPositionSeconds: 0,
			viewerSessionId: undefined,
		});
		vi.spyOn(mediaApi, "recordAudioPlayStart").mockResolvedValue(undefined);
		vi.spyOn(mediaApi, "reportPlayback").mockResolvedValue(undefined);
		vi.spyOn(mediaApi, "setFavorite").mockResolvedValue(undefined);
		vi.spyOn(mediaApi, "getAudioLyrics").mockResolvedValue(null);
		vi
			.spyOn(HTMLMediaElement.prototype, "load")
			.mockImplementation(() => undefined);
		vi
			.spyOn(HTMLMediaElement.prototype, "pause")
			.mockImplementation(() => undefined);
		vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
	});

	afterEach(() => {
		cleanup();
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("toggles audio from the page and consumes repeated Space without toggling again", async () => {
		renderBarWithStateProbe();
		await waitFor(() => {
			for (const control of screen.getAllByRole("button", { name: "Pause" })) {
				expect(control).toBeEnabled();
			}
		});
		const audio = document.querySelector("audio")!;
		const isPaused = vi.spyOn(audio, "paused", "get").mockReturnValue(false);
		const pause = vi.mocked(HTMLMediaElement.prototype.pause);
		const play = vi.mocked(HTMLMediaElement.prototype.play);
		const pauseCount = pause.mock.calls.length;
		const playCount = play.mock.calls.length;

		expect(fireEvent.keyDown(document.body, { key: " " })).toBe(false);
		expect(pause).toHaveBeenCalledTimes(pauseCount + 1);
		isPaused.mockReturnValue(true);
		expect(fireEvent.keyDown(document.body, { key: " ", repeat: true })).toBe(
			false,
		);
		expect(play).toHaveBeenCalledTimes(playCount);
		expect(fireEvent.keyDown(document.body, { key: "k" })).toBe(true);
		expect(play).toHaveBeenCalledTimes(playCount);
		expect(fireEvent.keyDown(document.body, { key: " " })).toBe(false);
		expect(play).toHaveBeenCalledTimes(playCount + 1);
	});

	it("moves focus from Play all so Space controls music instead of restarting the album", async () => {
		render(
			<div data-start-audio="">
				<button type="button">Play all</button>
			</div>,
		);
		screen.getByText("Play all").focus();
		renderBarWithStateProbe();
		const bar = await screen.findByTestId("audio-player-bar");
		await waitFor(() => expect(bar).toHaveFocus());
		expect(fireEvent.keyDown(bar, { key: " " })).toBe(false);
	});
	it("moves focus from a downloaded track to the bar when playback starts", async () => {
		render(
			<a href="/downloads?play=1" data-play-download="track-1">
				Play download
			</a>,
		);
		screen.getByText("Play download").focus();
		renderBarWithStateProbe();
		const bar = await screen.findByTestId("audio-player-bar");
		await waitFor(() => expect(bar).toHaveFocus());
		fireEvent.keyDown(bar, { key: "?", shiftKey: true });
		expect(screen.getByRole("dialog")).toHaveTextContent("Music player");
	});
	it("shows keyboard help from music playback and returns focus to the bar", async () => {
		renderBarWithStateProbe();
		const bar = await screen.findByTestId("audio-player-bar");
		await screen.findAllByRole("button", { name: "Pause" });
		bar.focus();
		fireEvent.keyDown(bar, { key: "?", shiftKey: true });
		expect(screen.getByRole("dialog")).toHaveTextContent("Shift + P / Shift + N");
		fireEvent.keyDown(document.activeElement!, { key: "Escape" });
		expect(bar).toHaveFocus();
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});
	it("leaves Space to native controls, dialogs, and the video frame", async () => {
		renderBarWithStateProbe();
		await waitFor(() =>
			expect(screen.getByTestId("player-state")).toHaveAttribute(
				"data-playing",
				"true",
			),
		);
		const audio = document.querySelector("audio")!;
		vi.spyOn(audio, "paused", "get").mockReturnValue(false);
		const pause = vi.mocked(HTMLMediaElement.prototype.pause);
		const pauseCount = pause.mock.calls.length;
		render(
			<>
				<button type="button">Another action</button>
				<input aria-label="Search titles" />
				<input aria-label="Other volume" type="range" />
				<div data-testid="editor" contentEditable="plaintext-only" />
				<div data-testid="video-frame" data-video-playback-frame />
			</>,
		);

		const ignored = [
			screen.getByRole("button", { name: "Another action" }),
			screen.getByRole("textbox", { name: "Search titles" }),
			screen.getByRole("slider", { name: "Other volume" }),
			screen.getByTestId("editor"),
			screen.getByTestId("video-frame"),
			screen.getAllByRole("button", { name: "Pause" })[0],
		];
		for (const element of ignored) {
			expect(fireEvent.keyDown(element, { key: " " })).toBe(true);
		}
		expect(
			fireEvent.keyDown(document.body, { key: " ", isComposing: true }),
		).toBe(true);
		expect(fireEvent.keyDown(document.body, { key: " ", shiftKey: true })).toBe(
			true,
		);

		const nativeDialog = render(<dialog open aria-label="Search" />);
		expect(fireEvent.keyDown(document.body, { key: " " })).toBe(true);
		nativeDialog.unmount();
		render(<div role="dialog" aria-modal="true" aria-label="Settings" />);
		expect(fireEvent.keyDown(document.body, { key: " " })).toBe(true);
		expect(pause).toHaveBeenCalledTimes(pauseCount);
	});

	it("does not install the page shortcut when the full video route owns it", async () => {
		renderBarWithStateProbe(false);
		await waitFor(() =>
			expect(screen.getByTestId("player-state")).toHaveAttribute(
				"data-playing",
				"true",
			),
		);
		const audio = document.querySelector("audio")!;
		vi.spyOn(audio, "paused", "get").mockReturnValue(false);
		const pause = vi.mocked(HTMLMediaElement.prototype.pause);
		const pauseCount = pause.mock.calls.length;
		expect(fireEvent.keyDown(document.body, { key: " " })).toBe(true);
		expect(pause).toHaveBeenCalledTimes(pauseCount);
	});

	it("renders primary artwork, track metadata, and only supported controls", async () => {
		const view = renderBar();
		const bar = await screen.findByTestId("audio-player-bar");

		expect(bar).toHaveTextContent("Track One");
		expect(bar).toHaveTextContent("Track Artist");
		expect(bar).toHaveTextContent("Album One");
		for (const [name, href] of [
			["Track One", "/album/album-1?trackId=track-1"],
			["Track Artist", "/artist/artist-1"],
			["Album One", "/album/album-1"],
		] as const) {
			const links = screen.getAllByRole("link", { name });
			expect(links.length).toBe(2);
			for (const link of links) {
				expect(link).toHaveAttribute("href", href);
				expect(link).toHaveClass("hover:underline");
			}
		}
		expect(
			bar.querySelectorAll('img[src*="/images/Primary"]').length,
		).toBeGreaterThan(0);
		expect(
			bar.querySelector('img[src*="/images/Backdrop"]'),
		).not.toBeInTheDocument();
		expect(
			Array.from(bar.children).some(
				(element) => element.getAttribute("aria-hidden") === "true",
			),
		).toBe(false);
		expect(bar).toHaveClass("zenstream-audio-player-bar");
		expect(screen.getAllByRole("slider", { name: "Volume" })[0]).toHaveClass(
			"zenstream-audio-volume-slider",
		);
		expect(
			Array.from(bar.querySelectorAll("p")).some((element) =>
				element.classList.contains("text-[18px]"),
			),
		).toBe(true);
		expect(
			Array.from(bar.querySelectorAll("p")).filter((element) =>
				element.classList.contains("text-[14px]"),
			).length,
		).toBeGreaterThanOrEqual(2);
		expect(
			screen.getAllByRole("button", { name: "Shuffle" }).length,
		).toBeGreaterThan(0);
		expect(screen.getAllByRole("button", { name: "Shuffle" })[0]).toHaveClass(
			"[&>svg]:icon-muted",
		);
		expect(
			screen.getAllByRole("button", { name: "Previous" }).length,
		).toBeGreaterThan(0);
		expect(
			screen.getAllByRole("button", { name: "Next" }).length,
		).toBeGreaterThan(0);
		expect(
			screen.getAllByRole("button", { name: "Stop playing" }).length,
		).toBeGreaterThan(0);
		expect(
			screen.getAllByRole("button", { name: "Queue" }).length,
		).toBeGreaterThan(0);
		const queueButton = screen.getAllByRole("button", { name: "Queue" })[0];
		const favoriteButton = screen.getAllByRole("button", {
			name: /add to favorites/i,
		})[0];
		expect(
			favoriteButton.compareDocumentPosition(queueButton) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		const volumeSlider = screen.getAllByRole("slider", { name: "Volume" })[0];
		expect(
			queueButton.compareDocumentPosition(volumeSlider) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(
			screen.getAllByRole("button", { name: "Loop off" }).length,
		).toBeGreaterThan(0);
		expect(screen.getAllByRole("button", { name: "Loop off" })[0]).toHaveClass(
			"[&>svg]:icon-muted",
		);
		expect(
			screen.queryByRole("button", {
				name: /star|rating|timer|auto dj/i,
			}),
		).not.toBeInTheDocument();
		expect(
			screen.getAllByRole("button", { name: "Open lyrics" }).length,
		).toBeGreaterThan(0);
		view.unmount();
	});

	it("keeps the active audio source and playback state stable after lease renewal", async () => {
		vi.useFakeTimers();
		vi.mocked(mediaApi.getPlaybackInfo).mockResolvedValue({
			source: {
				Id: "source-track-1",
				url: "/api/playback/items/track-1/stream?sourceId=source-track-1&access=pl1_opaque",
				mode: "direct",
				accessExpiresIn: 90,
				playbackAccessMode: "lease-v1",
				playbackLeaseToken: "pl1_opaque",
			},
			accessExpiresIn: 90,
			playbackAccessMode: "lease-v1",
			playbackLeaseToken: "pl1_opaque",
		});
		const refresh = vi
			.spyOn(mediaApi, "refreshPlaybackAccess")
			.mockResolvedValue({ playbackAccessMode: "lease-v1", expiresIn: 900 });
		const view = renderBarWithStateProbe();
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		const audio = view.container.querySelector("audio")!;
		Object.defineProperty(audio, "currentTime", {
			configurable: true,
			writable: true,
			value: 37,
		});
		Object.defineProperty(audio, "paused", {
			configurable: true,
			value: false,
		});
		const initialSource = audio.src;
		const initialLoadCalls = vi.mocked(HTMLMediaElement.prototype.load).mock.calls
			.length;
		const initialPauseCalls = vi.mocked(HTMLMediaElement.prototype.pause).mock
			.calls.length;

		await act(async () => {
			vi.advanceTimersByTime(30_000);
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(refresh).toHaveBeenCalledOnce();
		expect(refresh).toHaveBeenCalledWith(
			session,
			"track-1",
			"source-track-1",
			undefined,
			"lease-v1",
			"pl1_opaque",
		);
		expect(audio.src).toBe(initialSource);
		expect(audio.currentTime).toBe(37);
		expect(vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length).toBe(
			initialLoadCalls,
		);
		expect(vi.mocked(HTMLMediaElement.prototype.pause).mock.calls.length).toBe(
			initialPauseCalls,
		);
		expect(view.getByTestId("player-state")).toHaveAttribute(
			"data-playing",
			"true",
		);
	});

	it("wires transport, seek, volume, shuffle, favorite, and queue actions", async () => {
		renderBar();
		await screen.findByTestId("audio-player-bar");

		fireEvent.click(screen.getAllByRole("button", { name: "Shuffle" })[0]);
		expect(screen.getAllByRole("button", { name: "Shuffle" })[0]).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		fireEvent.click(screen.getAllByRole("button", { name: "Loop off" })[0]);
		expect(
			screen.getAllByRole("button", { name: "Loop queue" }).length,
		).toBeGreaterThan(0);
		fireEvent.click(screen.getAllByRole("button", { name: "Loop queue" })[0]);
		expect(
			screen.getAllByRole("button", { name: "Loop current track" }).length,
		).toBeGreaterThan(0);
		fireEvent.click(
			screen.getAllByRole("button", { name: "Loop current track" })[0],
		);
		expect(
			screen.getAllByRole("button", { name: "Loop off" }).length,
		).toBeGreaterThan(0);

		fireEvent.change(screen.getAllByRole("slider", { name: "Volume" })[0], {
			target: { value: "0.4" },
		});
		expect(screen.getAllByRole("slider", { name: "Volume" })[0]).toHaveValue(
			"0.4",
		);
		fireEvent.click(screen.getAllByRole("button", { name: "Mute" })[0]);
		expect(
			screen.getAllByRole("button", { name: "Unmute" }).length,
		).toBeGreaterThan(0);

		fireEvent.change(screen.getAllByRole("slider", { name: "Duration" })[0], {
			target: { value: "42" },
		});
		expect(screen.getAllByRole("slider", { name: "Duration" })[0]).toHaveValue(
			"42",
		);

		fireEvent.click(
			screen.getAllByRole("button", { name: /add to favorites/i })[0],
		);
		await waitFor(() =>
			expect(mediaApi.setFavorite).toHaveBeenCalledWith(session, "track-1", true),
		);

		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		expect(screen.getByTestId("audio-lyrics-overlay")).toBeInTheDocument();
		expect(screen.getByTestId("audio-next-up-panel")).toBeInTheDocument();
		expect(screen.getByRole("tab", { name: "Queue" })).toHaveAttribute(
			"aria-selected",
			"true",
		);

		fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
		await waitFor(() =>
			expect(screen.getAllByText("Track Two").length).toBeGreaterThan(0),
		);
		fireEvent.click(screen.getAllByRole("button", { name: "Previous" })[0]);
		await waitFor(() =>
			expect(screen.getAllByText("Track One").length).toBeGreaterThan(0),
		);
		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		await waitFor(() =>
			expect(screen.getByTestId("audio-lyrics-overlay")).toHaveAttribute(
				"data-open",
				"false",
			),
		);
	});

	it("restores and persists the separate audio profile", async () => {
		window.localStorage.setItem(
			AUDIO_PLAYER_PREFERENCES_STORAGE_KEY,
			JSON.stringify({
				volume: 0.4,
				muted: true,
				shuffle: true,
				loopMode: "single",
			}),
		);
		window.localStorage.setItem(
			VIDEO_PLAYER_PREFERENCES_STORAGE_KEY,
			JSON.stringify({ volume: 0.8, muted: false }),
		);

		const first = renderBar();
		await screen.findByTestId("audio-player-bar");
		expect(screen.getAllByRole("button", { name: "Shuffle" })[0]).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		expect(
			screen.getAllByRole("button", { name: "Loop current track" }).length,
		).toBeGreaterThan(0);
		expect(
			screen.getAllByRole("button", { name: "Unmute" }).length,
		).toBeGreaterThan(0);

		fireEvent.click(screen.getAllByRole("button", { name: "Unmute" })[0]);
		const volume = screen.getAllByRole("slider", { name: "Volume" })[0];
		expect(volume).toHaveValue("0.4");
		fireEvent.change(volume, { target: { value: "0.7" } });
		fireEvent.click(screen.getAllByRole("button", { name: "Shuffle" })[0]);
		fireEvent.click(
			screen.getAllByRole("button", { name: "Loop current track" })[0],
		);

		expect(
			JSON.parse(
				window.localStorage.getItem(AUDIO_PLAYER_PREFERENCES_STORAGE_KEY) ?? "",
			),
		).toEqual({ volume: 0.7, muted: false, shuffle: false, loopMode: "off" });
		expect(
			window.localStorage.getItem(VIDEO_PLAYER_PREFERENCES_STORAGE_KEY),
		).toBe(JSON.stringify({ volume: 0.8, muted: false }));

		first.unmount();
		const second = renderBar();
		await screen.findByTestId("audio-player-bar");
		expect(screen.getAllByRole("slider", { name: "Volume" })[0]).toHaveValue(
			"0.7",
		);
		expect(
			screen.getAllByRole("button", { name: "Shuffle" })[0],
		).not.toHaveAttribute("aria-pressed");
		expect(
			screen.getAllByRole("button", { name: "Loop off" }).length,
		).toBeGreaterThan(0);
		second.unmount();
	});

	it("keeps the loop preference when Stop clears the current queue", async () => {
		window.localStorage.setItem(
			AUDIO_PLAYER_PREFERENCES_STORAGE_KEY,
			JSON.stringify({
				volume: 1,
				muted: false,
				shuffle: false,
				loopMode: "queue",
			}),
		);
		render(
			<I18nProvider locale="en">
				<AudioPlayerProvider session={session}>
					<StopHarness />
				</AudioPlayerProvider>
			</I18nProvider>,
		);
		await screen.findByTestId("audio-player-bar");

		fireEvent.click(screen.getAllByRole("button", { name: "Stop playing" })[0]);
		await waitFor(() =>
			expect(screen.queryByTestId("audio-player-bar")).not.toBeInTheDocument(),
		);
		fireEvent.click(screen.getByRole("button", { name: "Start fresh queue" }));
		await screen.findByTestId("audio-player-bar");
		expect(
			screen.getAllByRole("button", { name: "Loop queue" }).length,
		).toBeGreaterThan(0);
	});

	it("keeps the final queue item inside the queue page", async () => {
		renderBar();
		await screen.findByTestId("audio-player-bar");

		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		const queue = screen.getByTestId("audio-next-up-panel");

		expect(
			queue.querySelector(".min-h-0.flex-1.overflow-y-auto"),
		).toBeInTheDocument();
		expect(queue).not.toHaveClass("bg-black", "bg-[#151419]/[0.98]");
		expect(queue.querySelector('[data-track-id="track-1"]')).toHaveClass(
			"bg-white/[0.08]",
		);
		const firstItem = queue.querySelector('[data-track-id="track-1"]');
		if (!firstItem) throw new Error("first queue item was not rendered");
		expect(
			within(firstItem as HTMLElement).getByRole("button", {
				name: "Play Track One",
			}),
		).toHaveTextContent("Track One");
		const firstArtist = within(firstItem as HTMLElement).getByRole("link", {
			name: "Track Artist",
		});
		expect(firstArtist).toHaveAttribute("href", "/artist/artist-1");
		expect(firstArtist).toHaveClass("hover:underline");
		expect(
			within(queue).queryByRole("button", { name: "Move up" }),
		).not.toBeInTheDocument();
		expect(
			within(queue).queryByRole("button", { name: "Move down" }),
		).not.toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Play Track Two" }),
		).toBeInTheDocument();
	});

	it("reorders queue items by dragging them directly", async () => {
		renderBar();
		await screen.findByTestId("audio-player-bar");

		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		const queue = screen.getByTestId("audio-next-up-panel");
		expect(queue).not.toHaveTextContent("Next Up");
		const list = queue.querySelector('[data-testid="audio-queue-list"]');
		if (!list) throw new Error("queue list was not rendered");
		const items = Array.from(list.querySelectorAll("[data-track-id]"));
		expect(items).toHaveLength(2);

		const [first, second] = items;
		if (!(first instanceof HTMLElement) || !(second instanceof HTMLElement)) {
			throw new Error("queue items were not rendered as elements");
		}
		vi
			.spyOn(first, "getBoundingClientRect")
			.mockReturnValue(new DOMRect(0, 0, 320, 48));
		vi
			.spyOn(second, "getBoundingClientRect")
			.mockReturnValue(new DOMRect(0, 48, 320, 48));

		const originalElementFromPoint = document.elementFromPoint;
		Object.defineProperty(document, "elementFromPoint", {
			configurable: true,
			value: vi.fn(() => second),
		});
		const originalRequestAnimationFrame = window.requestAnimationFrame;
		const originalCancelAnimationFrame = window.cancelAnimationFrame;
		window.requestAnimationFrame = ((callback) => {
			callback(performance.now());
			return 1;
		}) as typeof window.requestAnimationFrame;
		window.cancelAnimationFrame =
			(() => {}) as typeof window.cancelAnimationFrame;

		try {
			fireEvent.pointerDown(first, {
				button: 0,
				clientX: 10,
				clientY: 24,
				isPrimary: true,
				pointerId: 7,
				pointerType: "mouse",
			});
			fireEvent.pointerMove(window, {
				clientX: 10,
				clientY: 90,
				pointerId: 7,
				pointerType: "mouse",
			});
			fireEvent.pointerUp(window, {
				clientX: 10,
				clientY: 90,
				pointerId: 7,
				pointerType: "mouse",
			});

			await waitFor(() => {
				const orderedItems = Array.from(
					list.querySelectorAll("[data-track-id]"),
				).sort(
					(a, b) =>
						Number(a.getAttribute("data-queue-index")) -
						Number(b.getAttribute("data-queue-index")),
				);
				expect(orderedItems[0]).toHaveAttribute("data-track-id", "track-2");
				expect(orderedItems[1]).toHaveAttribute("data-track-id", "track-1");
			});
		} finally {
			if (typeof originalElementFromPoint === "function") {
				Object.defineProperty(document, "elementFromPoint", {
					configurable: true,
					value: originalElementFromPoint,
				});
			} else {
				Reflect.deleteProperty(document, "elementFromPoint");
			}
			window.requestAnimationFrame = originalRequestAnimationFrame;
			window.cancelAnimationFrame = originalCancelAnimationFrame;
		}
	});

	it("fully clears the player and allows a fresh queue to start", async () => {
		render(
			<I18nProvider locale="en">
				<AudioPlayerProvider session={session}>
					<StopHarness />
				</AudioPlayerProvider>
			</I18nProvider>,
		);
		await screen.findByTestId("audio-player-bar");
		const audio = document.querySelector("audio");
		if (!audio) throw new Error("audio element was not rendered");

		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		expect(screen.getByTestId("audio-lyrics-overlay")).toBeInTheDocument();
		const pauseMock = vi.mocked(HTMLMediaElement.prototype.pause);
		const pauseCallsBeforeStop = pauseMock.mock.calls.length;

		fireEvent.click(screen.getAllByRole("button", { name: "Stop playing" })[0]);

		await waitFor(() =>
			expect(screen.queryByTestId("audio-player-bar")).not.toBeInTheDocument(),
		);
		expect(screen.queryByTestId("audio-lyrics-overlay")).not.toBeInTheDocument();
		expect(audio.getAttribute("src")).toBeNull();
		expect(pauseMock.mock.calls.length).toBeGreaterThan(pauseCallsBeforeStop);

		fireEvent.click(screen.getByRole("button", { name: "Start fresh queue" }));
		await screen.findByTestId("audio-player-bar");
		expect(screen.getAllByText("Track One").length).toBeGreaterThan(0);
	});

	it("advances and stops after every queue item has played when loop is off", async () => {
		renderBarWithStateProbe();
		await screen.findByTestId("audio-player-bar");
		const audio = document.querySelector("audio");
		if (!audio) throw new Error("audio element was not rendered");
		const state = screen.getByTestId("player-state");
		await waitFor(() => expect(state).toHaveAttribute("data-playing", "true"));

		fireEvent.ended(audio);
		await waitFor(() =>
			expect(state).toHaveAttribute("data-track-id", "track-2"),
		);
		await waitFor(() => expect(state).toHaveAttribute("data-playing", "true"));

		fireEvent.ended(audio);
		await waitFor(() => expect(state).toHaveAttribute("data-playing", "false"));
		expect(state).toHaveAttribute("data-track-id", "track-2");

		fireEvent.click(screen.getAllByRole("button", { name: "Loop off" })[0]);
		const playMock = vi.mocked(HTMLMediaElement.prototype.play);
		const playCallsBeforeQueueLoop = playMock.mock.calls.length;
		fireEvent.ended(audio);
		await waitFor(() =>
			expect(playMock.mock.calls.length).toBeGreaterThan(playCallsBeforeQueueLoop),
		);
		expect(screen.getAllByText("Track One").length).toBeGreaterThan(0);
	});

	it("selects shuffled queue entries once per pass and stops when the pass is complete", async () => {
		renderBarWithStateProbe();
		await screen.findByTestId("audio-player-bar");
		const audio = document.querySelector("audio");
		if (!audio) throw new Error("audio element was not rendered");
		const state = screen.getByTestId("player-state");
		await waitFor(() => expect(state).toHaveAttribute("data-playing", "true"));

		fireEvent.click(screen.getAllByRole("button", { name: "Shuffle" })[0]);
		fireEvent.ended(audio);
		await waitFor(() =>
			expect(state).toHaveAttribute("data-track-id", "track-2"),
		);
		await waitFor(() => expect(state).toHaveAttribute("data-playing", "true"));

		const playCallsAfterSecondTrack = vi.mocked(HTMLMediaElement.prototype.play)
			.mock.calls.length;
		fireEvent.ended(audio);
		await waitFor(() => expect(state).toHaveAttribute("data-playing", "false"));
		expect(state).toHaveAttribute("data-track-id", "track-2");
		expect(vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length).toBe(
			playCallsAfterSecondTrack,
		);
	});

	it.each([true, false])(
		"preserves playback (playing=%s) when removing the current queue item",
		async (playing) => {
			const view = renderBarWithStateProbe();
			const audio = view.container.querySelector("audio")!;
			const state = screen.getByTestId("player-state");
			const playMock = vi.mocked(HTMLMediaElement.prototype.play);
			const pauseMock = vi.mocked(HTMLMediaElement.prototype.pause);
			let paused = true;
			vi.spyOn(audio, "paused", "get").mockImplementation(() => paused);
			playMock.mockImplementation(async () => {
				paused = false;
			});
			pauseMock.mockImplementation(() => {
				paused = true;
				fireEvent.pause(audio);
			});
			await waitFor(() => expect(state).toHaveAttribute("data-playing", "true"));
			if (!playing) {
				fireEvent.click(screen.getAllByRole("button", { name: "Pause" })[0]);
				expect(state).toHaveAttribute("data-playing", "false");
			}
			fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
			fireEvent.click(
				within(screen.getByTestId("audio-queue-list")).getByRole("button", {
					name: "Remove from queue Track One",
				}),
			);
			await waitFor(() =>
				expect(mediaApi.getPlaybackInfo).toHaveBeenCalledWith(
					session,
					"track-2",
					expect.objectContaining({ startPositionSeconds: 0 }),
				),
			);
			expect(state).toHaveAttribute("data-track-id", "track-2");
			expect(state).toHaveAttribute("data-playing", String(playing));
			expect(playMock).toHaveBeenCalledTimes(playing ? 2 : 1);

			if (!playing) {
				fireEvent.click(
					within(screen.getByTestId("audio-queue-list")).getByRole("button", {
						name: "Play Track Two",
					}),
				);
				await waitFor(() => expect(state).toHaveAttribute("data-playing", "true"));
				expect(playMock).toHaveBeenCalledTimes(2);
			}

			fireEvent.click(
				within(screen.getByTestId("audio-queue-list")).getByRole("button", {
					name: "Remove from queue Track Two",
				}),
			);
			expect(state).toHaveAttribute("data-track-id", "");
			expect(state).toHaveAttribute("data-playing", "false");
			expect(playMock).toHaveBeenCalledTimes(2);
		},
	);

	it("leaves playback alone when removing a non-current queue item", async () => {
		renderBarWithStateProbe();
		const state = screen.getByTestId("player-state");
		await waitFor(() => expect(state).toHaveAttribute("data-playing", "true"));
		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		const queue = screen.getByTestId("audio-queue-list");
		fireEvent.click(
			within(queue).getByRole("button", { name: "Remove from queue Track Two" }),
		);

		expect(state).toHaveAttribute("data-track-id", "track-1");
		expect(state).toHaveAttribute("data-playing", "true");
		expect(mediaApi.getPlaybackInfo).toHaveBeenCalledOnce();
		expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
	});

	it("starts a different queue entry at zero after the previous entry was paused", async () => {
		renderBar();
		await screen.findByTestId("audio-player-bar");
		const audio = document.querySelector("audio");
		if (!audio) throw new Error("audio element was not rendered");
		audio.currentTime = 15;

		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		fireEvent.click(screen.getByRole("button", { name: "Play Track Two" }));
		await waitFor(() =>
			expect(mediaApi.getPlaybackInfo).toHaveBeenCalledWith(
				session,
				"track-2",
				expect.objectContaining({ startPositionSeconds: 0 }),
			),
		);
		fireEvent.loadedMetadata(audio);
		expect(audio.currentTime).toBe(0);
	});

	it("ignores an interrupted play request from a quickly replaced track", async () => {
		const playMock = vi.mocked(HTMLMediaElement.prototype.play);
		let rejectFirstPlay: ((reason?: unknown) => void) | undefined;
		playMock.mockReset();
		playMock
			.mockImplementationOnce(
				() =>
					new Promise<void>((_resolve, reject) => {
						rejectFirstPlay = reject;
					}),
			)
			.mockResolvedValue(undefined);

		renderBarWithStateProbe();
		await screen.findByTestId("audio-player-bar");
		await waitFor(() => expect(playMock).toHaveBeenCalledTimes(1));

		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		fireEvent.click(screen.getByRole("button", { name: "Play Track Two" }));
		const state = screen.getByTestId("player-state");
		await waitFor(() =>
			expect(state).toHaveAttribute("data-track-id", "track-2"),
		);
		await waitFor(() => expect(playMock.mock.calls.length).toBeGreaterThan(1));
		await waitFor(() => expect(state).toHaveAttribute("data-playing", "true"));

		await act(async () => {
			rejectFirstPlay?.(
				new DOMException(
					"The play() request was interrupted by a call to pause().",
					"AbortError",
				),
			);
			await Promise.resolve();
		});

		expect(state).toHaveAttribute("data-playing", "true");
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("shows playback errors without removing the bar", async () => {
		vi
			.mocked(mediaApi.getPlaybackInfo)
			.mockRejectedValueOnce(new Error("Audio failed"));
		renderBar();

		const bar = await screen.findByTestId("audio-player-bar");
		await waitFor(() => expect(bar).toHaveTextContent("Audio failed"));
		expect(bar).toBeInTheDocument();
	});

	it("switches between lyrics and queue without closing the overlay", async () => {
		vi.mocked(mediaApi.getAudioLyrics).mockResolvedValue({
			source: "sidecar",
			timed: false,
			language: null,
			lines: [{ text: "Plain lyrics" }],
		});
		renderBar();
		await screen.findByTestId("audio-player-bar");
		expect(mediaApi.getAudioLyrics).not.toHaveBeenCalled();
		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		const overlay = await screen.findByTestId("audio-lyrics-overlay");
		expect(mediaApi.getAudioLyrics).not.toHaveBeenCalled();

		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		expect(await screen.findByText("Plain lyrics")).toBeInTheDocument();
		expect(mediaApi.getAudioLyrics).toHaveBeenCalledWith(session, "track-1");
		expect(screen.getByRole("tab", { name: "Lyrics" })).toHaveAttribute(
			"aria-selected",
			"true",
		);
		expect(screen.getByRole("tab", { name: "Queue" })).toHaveAttribute(
			"aria-selected",
			"false",
		);
		expect(
			screen.getAllByRole("button", { name: "Open lyrics" })[0],
		).toHaveAttribute("aria-pressed", "true");

		fireEvent.click(screen.getAllByRole("button", { name: "Queue" })[0]);
		expect(overlay).toBeInTheDocument();
		expect(screen.getByRole("tab", { name: "Queue" })).toHaveAttribute(
			"aria-selected",
			"true",
		);
		expect(screen.getByRole("tab", { name: "Lyrics" })).toHaveAttribute(
			"aria-selected",
			"false",
		);
		expect(
			screen.getAllByRole("button", { name: "Open lyrics" })[0],
		).not.toHaveAttribute("aria-pressed");

		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		expect(overlay).toBeInTheDocument();
		expect(mediaApi.getAudioLyrics).toHaveBeenCalledTimes(1);
		expect(screen.getByRole("tab", { name: "Lyrics" })).toHaveAttribute(
			"aria-selected",
			"true",
		);
	});

	it("retries a temporary lyrics error from the visible panel", async () => {
		vi
			.mocked(mediaApi.getAudioLyrics)
			.mockRejectedValueOnce(new Error("503"))
			.mockResolvedValueOnce({
				source: "netease",
				timed: false,
				language: null,
				lines: [{ text: "Recovered lyrics" }],
			});
		const view = renderBarWithStateProbe();
		await screen.findByTestId("audio-player-bar");
		const playerState = screen.getByTestId("player-state");
		await waitFor(() =>
			expect(playerState).toHaveAttribute("data-playing", "true"),
		);
		const audio = view.container.querySelector("audio")!;
		const initialSource = audio.getAttribute("src");
		const playCalls = vi.mocked(HTMLMediaElement.prototype.play).mock.calls
			.length;
		const pauseCalls = vi.mocked(HTMLMediaElement.prototype.pause).mock.calls
			.length;

		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Could not load lyrics.",
		);
		expect(playerState).toHaveAttribute("data-playing", "true");
		expect(audio.getAttribute("src")).toBe(initialSource);
		expect(vi.mocked(HTMLMediaElement.prototype.play)).toHaveBeenCalledTimes(
			playCalls,
		);
		expect(vi.mocked(HTMLMediaElement.prototype.pause)).toHaveBeenCalledTimes(
			pauseCalls,
		);

		fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
		expect(await screen.findByText("Recovered lyrics")).toBeInTheDocument();
		expect(mediaApi.getAudioLyrics).toHaveBeenCalledTimes(2);
		expect(playerState).toHaveAttribute("data-playing", "true");
		expect(audio.getAttribute("src")).toBe(initialSource);
		expect(vi.mocked(HTMLMediaElement.prototype.play)).toHaveBeenCalledTimes(
			playCalls,
		);
		expect(vi.mocked(HTMLMediaElement.prototype.pause)).toHaveBeenCalledTimes(
			pauseCalls,
		);
	});

	it("ignores a late lyrics response after switching tracks", async () => {
		let resolveFirstLyrics!: (lyrics: AudioLyrics | null) => void;
		let resolveSecondLyrics!: (lyrics: AudioLyrics | null) => void;
		const firstLyrics = new Promise<AudioLyrics | null>((resolve) => {
			resolveFirstLyrics = resolve;
		});
		const secondLyrics = new Promise<AudioLyrics | null>((resolve) => {
			resolveSecondLyrics = resolve;
		});
		vi
			.mocked(mediaApi.getAudioLyrics)
			.mockImplementation((_session, trackId) =>
				trackId === "track-1" ? firstLyrics : secondLyrics,
			);
		renderBar();
		await screen.findByTestId("audio-player-bar");
		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		await waitFor(() =>
			expect(mediaApi.getAudioLyrics).toHaveBeenCalledWith(session, "track-1"),
		);

		fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
		await waitFor(() =>
			expect(mediaApi.getAudioLyrics).toHaveBeenCalledWith(session, "track-2"),
		);
		await act(async () => {
			resolveFirstLyrics({
				source: "netease",
				timed: false,
				language: null,
				lines: [{ text: "Stale track lyrics" }],
			});
			await firstLyrics;
		});
		expect(screen.queryByText("Stale track lyrics")).not.toBeInTheDocument();

		await act(async () => {
			resolveSecondLyrics({
				source: "netease",
				timed: false,
				language: null,
				lines: [{ text: "Current track lyrics" }],
			});
			await secondLyrics;
		});
		expect(await screen.findByText("Current track lyrics")).toBeInTheDocument();
	});

	it("seeks to the exact lyric and starts its transition before the timestamp", async () => {
		vi.mocked(mediaApi.getAudioLyrics).mockResolvedValue({
			source: "sidecar",
			timed: true,
			language: null,
			lines: [
				{ text: "First line", startSeconds: 0 },
				{ text: "Second line", startSeconds: 12.75 },
			],
		});
		const view = renderBar();
		await screen.findByTestId("audio-player-bar");
		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		const second = await screen.findByRole("button", {
			name: "Seek to lyric Second line",
		});
		const audio = view.container.querySelector("audio")!;
		fireEvent.click(second);
		expect(audio.currentTime).toBe(12.75);
		expect(second).toHaveAttribute("aria-current", "true");

		vi.useFakeTimers();
		fireEvent.pause(audio);
		audio.currentTime = 12.35;
		fireEvent.timeUpdate(audio);
		fireEvent.play(audio);
		expect(second).not.toHaveAttribute("aria-current");
		act(() => {
			vi.advanceTimersByTime(120);
		});
		expect(second).toHaveAttribute("aria-current", "true");
	});

	it("opens local lyrics, follows playback, and keeps the player bar mounted", async () => {
		vi.mocked(mediaApi.getAudioLyrics).mockResolvedValue({
			source: "sidecar",
			timed: true,
			language: null,
			lines: [
				{ text: "First line", startSeconds: 0, endSeconds: 4 },
				{ text: "Second line", startSeconds: 4, endSeconds: 8 },
			],
		});
		renderBar();
		await screen.findByTestId("audio-player-bar");

		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		const overlay = await screen.findByTestId("audio-lyrics-overlay");
		expect(overlay).toHaveAttribute("role", "dialog");
		expect(overlay).toHaveTextContent("First line");
		expect(overlay).toHaveTextContent("Second line");
		expect(overlay).toHaveClass("zenstream-audio-lyrics-overlay");
		expect(
			screen.getByRole("button", { name: "Seek to lyric First line" }),
		).toHaveClass(
			"zenstream-audio-lyrics-line",
			"transition-[color,transform,opacity,scale]",
			"scale-[1.08]",
			"text-white",
		);
		expect(overlay.querySelector(".zenstream-audio-lyrics-panel")).toHaveClass(
			"overflow-x-hidden",
		);
		expect(screen.getByTestId("audio-player-bar")).toBeInTheDocument();
		expect(
			overlay.querySelector('img[src*="/images/Backdrop"]'),
		).not.toBeInTheDocument();
		expect(screen.getByRole("tab", { name: "Queue" })).toHaveAttribute(
			"aria-selected",
			"false",
		);
		const lyricsPanel = overlay.querySelector<HTMLElement>(
			".zenstream-audio-lyrics-panel",
		);
		if (!lyricsPanel) throw new Error("lyrics panel was not rendered");
		fireEvent.scroll(lyricsPanel);
		expect(
			screen.queryByRole("button", { name: "Back to current lyric" }),
		).not.toBeInTheDocument();
		fireEvent.wheel(lyricsPanel, { deltaY: 120 });
		const returnButton = screen.getByRole("button", {
			name: "Back to current lyric",
		});
		expect(overlay).toContainElement(returnButton);
		expect(lyricsPanel).not.toContainElement(returnButton);
		const audio = document.querySelector("audio")!;
		audio.currentTime = 5;
		fireEvent.timeUpdate(audio);
		fireEvent.click(returnButton);
		expect(returnButton).not.toBeInTheDocument();
		expect(lyricsPanel).toHaveFocus();
		expect(audio.currentTime).toBe(5);
		fireEvent.click(screen.getByRole("tab", { name: "Queue" }));
		expect(screen.getByTestId("audio-next-up-panel")).toHaveTextContent(
			"Track Two",
		);
		fireEvent.click(screen.getByRole("tab", { name: "Lyrics" }));
		expect(overlay).toHaveTextContent("First line");

		fireEvent.keyDown(document, { key: "Escape" });
		await waitFor(() => expect(overlay).toHaveAttribute("data-open", "false"));
	});

	it.each([
		[
			"middle mouse",
			(panel: HTMLElement) => {
				fireEvent.mouseDown(
					within(panel).getByRole("button", { name: "Seek to lyric First line" }),
					{ button: 1 },
				);
			},
		],
		["touch", (panel: HTMLElement) => fireEvent.touchMove(panel)],
		[
			"keyboard",
			(panel: HTMLElement) => fireEvent.keyDown(panel, { key: "PageDown" }),
		],
	])("suspends lyric follow on %s scroll input", async (_input, scroll) => {
		vi.mocked(mediaApi.getAudioLyrics).mockResolvedValue({
			source: "sidecar",
			timed: true,
			language: null,
			lines: [{ text: "First line", startSeconds: 0 }],
		});
		renderBar();
		await screen.findByTestId("audio-player-bar");
		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		await screen.findByRole("button", { name: "Seek to lyric First line" });
		const panel = screen.getByLabelText("Lyrics", { selector: "div" });

		fireEvent.mouseDown(panel, { button: 0 });
		fireEvent.wheel(panel, { deltaX: 80 });
		fireEvent.wheel(panel, { deltaY: 80, ctrlKey: true });
		expect(
			screen.queryByRole("button", { name: "Back to current lyric" }),
		).not.toBeInTheDocument();

		scroll(panel);
		expect(
			screen.getByRole("button", { name: "Back to current lyric" }),
		).toBeInTheDocument();
	});

	it("preserves independent lyric scrolling across playback changes and resumes on request", async () => {
		vi.mocked(mediaApi.getAudioLyrics).mockResolvedValue({
			source: "sidecar",
			timed: true,
			language: null,
			lines: [
				{ text: "First line", startSeconds: 0 },
				{ text: "Second line", startSeconds: 4 },
				{ text: "Third line", startSeconds: 8 },
			],
		});
		const view = renderBar();
		await screen.findByTestId("audio-player-bar");
		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		const second = await screen.findByRole("button", {
			name: "Seek to lyric Second line",
		});
		const third = screen.getByRole("button", {
			name: "Seek to lyric Third line",
		});
		const panel = screen.getByLabelText("Lyrics", { selector: "div" });
		const audio = view.container.querySelector("audio")!;
		Object.defineProperties(panel, {
			clientHeight: { value: 200 },
			scrollHeight: { value: 1_200 },
		});
		vi
			.spyOn(second, "getBoundingClientRect")
			.mockImplementation(() => new DOMRect(0, 400 - panel.scrollTop, 300, 40));
		vi
			.spyOn(third, "getBoundingClientRect")
			.mockImplementation(() => new DOMRect(0, 800 - panel.scrollTop, 300, 40));

		vi.useFakeTimers();
		audio.currentTime = 4;
		fireEvent.timeUpdate(audio);
		act(() => vi.advanceTimersByTime(120));
		expect(panel.scrollTop).toBeGreaterThan(0);
		fireEvent.scroll(panel);
		expect(
			screen.queryByRole("button", { name: "Back to current lyric" }),
		).not.toBeInTheDocument();

		panel.scrollTop = 35;
		fireEvent.scroll(panel);
		expect(
			screen.getByRole("button", { name: "Back to current lyric" }),
		).toBeInTheDocument();
		audio.currentTime = 8;
		fireEvent.timeUpdate(audio);
		act(() => vi.advanceTimersByTime(800));
		expect(third).toHaveAttribute("aria-current", "true");
		expect(panel.scrollTop).toBe(35);

		fireEvent.click(
			screen.getByRole("button", { name: "Back to current lyric" }),
		);
		// Simulate movement while the follow animation is queued and its scroll event is pending.
		panel.scrollTop = 50;
		act(() => vi.advanceTimersByTime(32));
		expect(panel.scrollTop).toBe(50);
		fireEvent.scroll(panel);
		fireEvent.click(
			screen.getByRole("button", { name: "Back to current lyric" }),
		);
		act(() => vi.advanceTimersByTime(800));
		fireEvent.scroll(panel);
		expect(panel.scrollTop).toBe(720);
		expect(
			screen.queryByRole("button", { name: "Back to current lyric" }),
		).not.toBeInTheDocument();
	});

	it("keeps next-up rows stable and uses the album playing indicator", async () => {
		renderBar();
		await screen.findByTestId("audio-player-bar");

		fireEvent.click(screen.getAllByRole("button", { name: "Open lyrics" })[0]);
		const overlay = await screen.findByTestId("audio-lyrics-overlay");
		fireEvent.click(screen.getByRole("tab", { name: "Queue" }));

		const panel = within(overlay).getByTestId("audio-next-up-panel");
		expect(panel.querySelectorAll('span[style*="pulse"]')).toHaveLength(6);
		expect(
			panel.querySelector('span[aria-hidden="true"] > span.h-2'),
		).toHaveClass("w-4");
		expect(panel.querySelectorAll(".relative.h-10")).toHaveLength(3);
		const secondItem = panel.querySelector('[data-track-id="track-2"]');
		if (!secondItem) throw new Error("second queue item was not rendered");
		expect(secondItem).toHaveTextContent("Second Artist feat. Guest Artist");
		expect(
			within(secondItem as HTMLElement).getByRole("link", {
				name: "Second Artist feat. Guest Artist",
			}),
		).toHaveAttribute("href", "/artist/artist-1");
	});
});
