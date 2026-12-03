import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioPlayerBar } from "@/components/audio/audio-player-bar";
import {
	AudioPlayerProvider,
	useAudioPlayer,
} from "@/components/audio/audio-player-provider";
import { I18nProvider } from "@/lib/i18n";
import * as mediaApi from "@/lib/media-api";
import type { MediaItem } from "@/lib/media-api";
import type { AuthSession } from "@/lib/session";

const session = { token: "token", userId: "user", username: "Alex" };
const track: MediaItem = { Id: "track-1", Name: "Track One", Type: "Audio" };
const album: MediaItem = {
	Id: "album-1",
	Name: "Album One",
	Type: "MusicAlbum",
};

function Controls() {
	const { playAlbum } = useAudioPlayer();
	return (
		<>
			<button type="button" onClick={() => playAlbum(album, [track])}>
				Play album
			</button>
			<AudioPlayerBar />
		</>
	);
}

function player(
	watchHistoryEnabled: boolean,
	authSession: AuthSession = session,
) {
	return (
		<I18nProvider locale="en">
			<AudioPlayerProvider
				session={authSession}
				watchHistoryEnabled={watchHistoryEnabled}
			>
				<Controls />
			</AudioPlayerProvider>
		</I18nProvider>
	);
}

function setup(watchHistoryEnabled: boolean) {
	const view = render(player(watchHistoryEnabled));
	const audio = view.container.querySelector("audio");
	if (!audio) throw new Error("audio element was not rendered");
	fireEvent.click(screen.getByRole("button", { name: "Play album" }));
	return { view, audio };
}

function transport(name: "Play" | "Pause") {
	return screen.getAllByRole("button", { name })[0];
}

function playbackCalls() {
	return {
		negotiate: vi.mocked(mediaApi.getPlaybackInfo).mock.calls.length,
		load: vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length,
		play: vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length,
		pause: vi.mocked(HTMLMediaElement.prototype.pause).mock.calls.length,
	};
}

function holdNextPlay() {
	let resolve!: () => void;
	vi.mocked(HTMLMediaElement.prototype.play).mockReturnValueOnce(
		new Promise<void>((done) => {
			resolve = done;
		}),
	);
	return resolve;
}

describe("audio watch history preference", () => {
	beforeEach(() => {
		vi.stubEnv("ZENSTREAM_ORCHESTRATOR_URL", "http://127.0.0.1:19287");
		vi.spyOn(mediaApi, "getPlaybackInfo").mockResolvedValue({
			source: { url: "/api/catalog/audio/track-1", mode: "direct" },
			sessionId: undefined,
			startPositionSeconds: 0,
			viewerSessionId: undefined,
		});
		vi.spyOn(mediaApi, "recordAudioPlayStart").mockResolvedValue(undefined);
		vi.spyOn(mediaApi, "reportPlayback").mockResolvedValue(undefined);
		const playing = new WeakSet<HTMLMediaElement>();
		vi
			.spyOn(HTMLMediaElement.prototype, "paused", "get")
			.mockImplementation(function (this: HTMLMediaElement) {
				return !playing.has(this);
			});
		vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			this.currentTime = 0;
		});
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			playing.delete(this);
			this.dispatchEvent(new Event("pause"));
		});
		vi
			.spyOn(HTMLMediaElement.prototype, "play")
			.mockImplementation(async function (this: HTMLMediaElement) {
				playing.add(this);
				this.dispatchEvent(new Event("play"));
			});
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
	});

	it.each(["playing", "paused"] as const)(
		"preserves the source, position and transport when toggled in both directions with audio %s",
		async (state) => {
			const { view, audio } = setup(true);
			await waitFor(() => expect(transport("Pause")).toBeEnabled());
			if (state === "paused") fireEvent.click(transport("Pause"));
			audio.currentTime = 42;
			const source = audio.getAttribute("src");
			const before = playbackCalls();
			for (const enabled of [false, true]) {
				await act(async () => view.rerender(player(enabled)));
				expect(playbackCalls()).toEqual(before);
				expect(audio).toHaveAttribute("src", source);
				expect(audio.currentTime).toBe(42);
				expect(audio.paused).toBe(state === "paused");
				expect(transport(state === "paused" ? "Play" : "Pause")).toBeEnabled();
			}
		},
	);

	it("stops and restores progress reporting without recording another start for the same play", async () => {
		const now = vi.spyOn(Date, "now").mockReturnValue(20_000);
		const { view, audio } = setup(true);
		await waitFor(() => expect(transport("Pause")).toBeEnabled());
		expect(mediaApi.recordAudioPlayStart).toHaveBeenCalledTimes(1);

		audio.currentTime = 12;
		fireEvent.timeUpdate(audio);
		expect(mediaApi.reportPlayback).toHaveBeenLastCalledWith(
			session,
			track.Id,
			12,
			false,
			expect.any(Number),
		);
		vi.mocked(mediaApi.reportPlayback).mockClear();

		view.rerender(player(false));
		now.mockReturnValue(40_000);
		audio.currentTime = 42;
		fireEvent.timeUpdate(audio);
		fireEvent.click(transport("Pause"));
		await act(async () => fireEvent.click(transport("Play")));
		expect(mediaApi.reportPlayback).not.toHaveBeenCalled();
		expect(mediaApi.recordAudioPlayStart).toHaveBeenCalledTimes(1);

		view.rerender(player(true));
		audio.currentTime = 50;
		fireEvent.timeUpdate(audio);
		expect(mediaApi.reportPlayback).toHaveBeenCalledWith(
			session,
			track.Id,
			50,
			false,
			expect.any(Number),
		);
		fireEvent.click(transport("Pause"));
		await act(async () => fireEvent.click(transport("Play")));
		expect(mediaApi.recordAudioPlayStart).toHaveBeenCalledTimes(1);
	});

	it("uses the latest setting when an already-started play promise settles", async () => {
		const resolve = holdNextPlay();
		const { view, audio } = setup(true);
		await waitFor(() =>
			expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1),
		);

		view.rerender(player(false));
		await act(async () => resolve());
		expect(mediaApi.getPlaybackInfo).toHaveBeenCalledTimes(1);
		expect(mediaApi.recordAudioPlayStart).not.toHaveBeenCalled();
		view.rerender(player(true));
		expect(mediaApi.recordAudioPlayStart).not.toHaveBeenCalled();

		fireEvent.play(audio);
		expect(mediaApi.recordAudioPlayStart).toHaveBeenCalledWith(
			session,
			track.Id,
			expect.any(String),
		);
		expect(mediaApi.recordAudioPlayStart).toHaveBeenCalledTimes(1);
	});

	it("does not record an obsolete play promise under either session when access changes", async () => {
		const resolveOld = holdNextPlay();
		const { view, audio } = setup(true);
		await waitFor(() =>
			expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1),
		);

		const resolveNew = holdNextPlay();
		const replacement = { ...session, token: "replacement" };
		view.rerender(player(true, replacement));
		await waitFor(() =>
			expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2),
		);
		expect(mediaApi.getPlaybackInfo).toHaveBeenLastCalledWith(
			replacement,
			track.Id,
			{ startPositionSeconds: 0 },
		);
		await act(async () => resolveOld());
		expect(mediaApi.recordAudioPlayStart).not.toHaveBeenCalled();

		fireEvent.play(audio);
		await act(async () => resolveNew());
		expect(mediaApi.recordAudioPlayStart).toHaveBeenCalledExactlyOnceWith(
			replacement,
			track.Id,
			expect.any(String),
		);
	});
});
