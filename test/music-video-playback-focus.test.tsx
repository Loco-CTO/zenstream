import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	AudioPlayerProvider,
	useAudioPlayer,
} from "@/components/audio/audio-player-provider";
import * as mediaApi from "@/lib/media-api";
import type { MediaItem, PlaybackInfo } from "@/lib/media-api";
import { notifyVideoPlaybackStarted } from "@/lib/video-playback-events";

const session = { token: "fixture", userId: "fixture", username: "Fixture" };
const album: MediaItem = { Id: "album", Name: "Album", Type: "MusicAlbum" };
const tracks: MediaItem[] = [{ Id: "track", Name: "Track", Type: "Audio" }];
const playback = {
	source: { url: "/audio/track", mode: "direct" },
	sessionId: undefined,
	startPositionSeconds: 0,
	viewerSessionId: undefined,
} satisfies PlaybackInfo;

function Harness({ name = "Music" }: { name?: string }) {
	const player = useAudioPlayer();
	return (
		<>
			<button onClick={() => player.playAlbum(album, tracks)}>{name} play</button>
			<button onClick={player.togglePlay}>{name} toggle</button>
			<button onClick={player.stop}>{name} stop</button>
			<output data-testid={name}>{String(player.isPlaying)}</output>
		</>
	);
}

function renderPlayer(local = false) {
	const localPlayback = local
		? {
				source: () => ({ url: "zenstream-local://downloads/track", artwork: null }),
				checkpoint: vi.fn(),
			}
		: undefined;
	const view = render(
		<AudioPlayerProvider
			session={session}
			localPlayback={localPlayback}
			watchHistoryEnabled={false}
		>
			<Harness />
		</AudioPlayerProvider>,
	);
	return view.container.querySelector("audio")!;
}

function click(name: string) {
	fireEvent.click(screen.getByRole("button", { name }));
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

describe("music when video starts", () => {
	let playing: WeakSet<HTMLMediaElement>;
	beforeEach(() => {
		playing = new WeakSet();
		vi
			.spyOn(HTMLMediaElement.prototype, "paused", "get")
			.mockImplementation(function (this: HTMLMediaElement) {
				return !playing.has(this);
			});
		vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			playing.add(this);
			this.dispatchEvent(new Event("play"));
			return Promise.resolve();
		});
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			if (playing.delete(this)) this.dispatchEvent(new Event("pause"));
		});
		vi
			.spyOn(HTMLMediaElement.prototype, "load")
			.mockImplementation(() => undefined);
		vi.spyOn(mediaApi, "getPlaybackInfo").mockResolvedValue(playback);
		vi.spyOn(mediaApi, "recordAudioPlayStart").mockResolvedValue(undefined);
	});
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it.each([false, true])(
		"pauses %s local playback and resumes only on request",
		async (local) => {
			const audio = renderPlayer(local);
			click("Music play");
			await waitFor(() =>
				expect(screen.getByTestId("Music")).toHaveTextContent("true"),
			);
			const plays = vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;
			act(() => notifyVideoPlaybackStarted());
			expect(audio.paused).toBe(true);
			expect(screen.getByTestId("Music")).toHaveTextContent("false");
			fireEvent.loadedMetadata(audio);
			expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(plays);
			click("Music toggle");
			await waitFor(() => expect(audio.paused).toBe(false));
			expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(plays + 1);
		},
	);

	it("does not start a source that finishes negotiating after video starts", async () => {
		const pending = deferred<PlaybackInfo>();
		vi.mocked(mediaApi.getPlaybackInfo).mockReturnValueOnce(pending.promise);
		const audio = renderPlayer();
		click("Music play");
		await waitFor(() => expect(mediaApi.getPlaybackInfo).toHaveBeenCalledOnce());
		act(() => notifyVideoPlaybackStarted());
		await act(async () => pending.resolve(playback));
		expect(audio.paused).toBe(true);
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
		click("Music toggle");
		await waitFor(() => expect(audio.paused).toBe(false));
	});

	it("cancels a pending album request and rejects a late play event", async () => {
		const pending =
			deferred<Awaited<ReturnType<typeof mediaApi.fetchAudioAlbumData>>>();
		vi
			.spyOn(mediaApi, "fetchAudioAlbumData")
			.mockReturnValueOnce(pending.promise);
		function RequestAlbum() {
			const player = useAudioPlayer();
			return (
				<button onClick={() => void player.playAudioItem(album)}>
					Request album
				</button>
			);
		}
		const view = render(
			<AudioPlayerProvider session={session} watchHistoryEnabled={false}>
				<RequestAlbum />
			</AudioPlayerProvider>,
		);
		const audio = view.container.querySelector("audio")!;
		click("Request album");
		act(() => notifyVideoPlaybackStarted());
		await act(async () =>
			pending.resolve({ album, tracks, artist: null, relatedAlbums: [] }),
		);
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
		playing.add(audio);
		fireEvent.play(audio);
		expect(audio.paused).toBe(true);
	});

	it("pauses both a shared player and the separate Desktop download player", async () => {
		const view = render(
			<>
				<AudioPlayerProvider session={session} watchHistoryEnabled={false}>
					<Harness name="Shared" />
				</AudioPlayerProvider>
				<AudioPlayerProvider
					session={session}
					watchHistoryEnabled={false}
					localPlayback={{
						source: () => ({
							url: "zenstream-local://downloads/track",
							artwork: null,
						}),
						checkpoint: vi.fn(),
					}}
				>
					<Harness name="Downloaded" />
				</AudioPlayerProvider>
			</>,
		);
		click("Shared play");
		click("Downloaded play");
		await waitFor(() =>
			expect(view.container.querySelectorAll("audio")[1].paused).toBe(false),
		);
		await waitFor(() =>
			expect(view.container.querySelectorAll("audio")[0].paused).toBe(false),
		);
		act(() => notifyVideoPlaybackStarted());
		expect(
			[...view.container.querySelectorAll("audio")].every((audio) => audio.paused),
		).toBe(true);
		click("Shared stop");
		click("Downloaded stop");
		act(() => notifyVideoPlaybackStarted());
		expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
	});
});
