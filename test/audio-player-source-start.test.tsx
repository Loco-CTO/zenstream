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
import * as device from "@/lib/browser-device-profile";
import * as mediaApi from "@/lib/media-api";
import type { MediaItem, PlaybackInfo } from "@/lib/media-api";

const hls = vi.hoisted(() => ({
	manifestParsed: null as (() => void) | null,
	loadSource: vi.fn(),
	isSupported: vi.fn(),
}));

vi.mock("hls.js", () => ({
	default: class {
		static Events = { MANIFEST_PARSED: "manifestParsed", ERROR: "error" };
		static isSupported = hls.isSupported;
		loadSource = hls.loadSource;
		attachMedia() {}
		destroy() {}
		on(event: string, handler: () => void) {
			if (event === "manifestParsed") hls.manifestParsed = handler;
		}
		once(event: string, handler: () => void) {
			this.on(event, () => {
				hls.manifestParsed = null;
				handler();
			});
		}
	},
}));

const session = { token: "token", userId: "user", username: "Alex" };
const album: MediaItem = { Id: "album", Name: "Album", Type: "MusicAlbum" };
const tracks: MediaItem[] = [
	{ Id: "first", Name: "First", Type: "Audio" },
	{ Id: "second", Name: "Second", Type: "Audio" },
];
const nativeUrl = "/api/playback/audio/first/master.m3u8?access=fixture";
const directUrl = "/api/playback/audio/first/stream?access=fixture";

function playback(url: string): PlaybackInfo {
	return {
		source: { url, mode: url.includes(".m3u8") ? "audio-transcode" : "direct" },
		sessionId: undefined,
		startPositionSeconds: 0,
		viewerSessionId: undefined,
	};
}

function Harness() {
	const player = useAudioPlayer();
	return (
		<>
			<button onClick={() => player.playAlbum(album, tracks)}>Play album</button>
			<button onClick={() => player.playAlbum(album, tracks, "second")}>
				Play second
			</button>
			<button onClick={() => player.addAlbumToQueue(album, tracks)}>
				Add to queue
			</button>
			<button onClick={player.togglePlay}>Toggle playback</button>
			<button onClick={player.stop}>Stop</button>
			<button
				onClick={() => {
					const current = player.queue[player.currentIndex];
					if (current) player.removeQueueItem(current.id);
				}}
			>
				Remove current
			</button>
		</>
	);
}

function setup() {
	return render(
		<AudioPlayerProvider session={session}>
			<Harness />
		</AudioPlayerProvider>,
	);
}

function click(name: string) {
	fireEvent.click(screen.getByRole("button", { name }));
}

function deferredPlayback() {
	let resolve!: (result: PlaybackInfo) => void;
	const promise = new Promise<PlaybackInfo>((resolvePromise) => {
		resolve = resolvePromise;
	});
	return { promise, resolve };
}

describe("audio playback source startup", () => {
	beforeEach(() => {
		hls.manifestParsed = null;
		hls.loadSource.mockClear();
		hls.isSupported.mockReset().mockReturnValue(true);
		vi.spyOn(device, "shouldUseHlsJs").mockReturnValue(false);
		vi.spyOn(mediaApi, "getPlaybackInfo").mockResolvedValue(playback(nativeUrl));
		vi.spyOn(mediaApi, "reportPlayback").mockResolvedValue(undefined);
		vi.spyOn(mediaApi, "recordAudioPlayStart").mockResolvedValue(undefined);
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
		vi.restoreAllMocks();
	});

	it.each([
		["native HLS", nativeUrl, false, true],
		["HLS without MSE support", nativeUrl, true, false],
		["direct audio", directUrl, true, true],
	] as const)(
		"starts %s once after assigning the native src",
		async (_label, url, useHlsJs, supported) => {
			vi.mocked(device.shouldUseHlsJs).mockReturnValue(useHlsJs);
			hls.isSupported.mockReturnValue(supported);
			vi.mocked(mediaApi.getPlaybackInfo).mockResolvedValue(playback(url));
			const seenSources: Array<string | null> = [];
			vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(function (
				this: HTMLMediaElement,
			) {
				seenSources.push(this.getAttribute("src"));
				return Promise.resolve();
			});
			const { container } = setup();
			click("Play album");
			await waitFor(() => expect(seenSources).toHaveLength(1));
			expect(new URL(seenSources[0]!).pathname).toBe(url.split("?")[0]);
			expect(hls.loadSource).not.toHaveBeenCalled();
			fireEvent.loadedMetadata(container.querySelector("audio")!);
			expect(seenSources).toHaveLength(1);
		},
	);

	it("leaves hls.js startup to its manifest callback", async () => {
		vi.mocked(device.shouldUseHlsJs).mockReturnValue(true);
		const { container } = setup();
		click("Play album");
		await waitFor(() => expect(hls.loadSource).toHaveBeenCalledOnce());
		expect(container.querySelector("audio")).not.toHaveAttribute("src");
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
		act(() => hls.manifestParsed?.());
		expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
		act(() => hls.manifestParsed?.());
		expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
	});

	it("loads a queued native source without playing until requested", async () => {
		const { container } = setup();
		click("Add to queue");
		await waitFor(() =>
			expect(container.querySelector("audio")).toHaveAttribute(
				"src",
				expect.stringContaining(nativeUrl),
			),
		);
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
		click("Toggle playback");
		expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
	});

	it("ignores stopped or superseded native negotiations", async () => {
		const first = deferredPlayback();
		const second = deferredPlayback();
		vi
			.mocked(mediaApi.getPlaybackInfo)
			.mockReturnValueOnce(first.promise)
			.mockReturnValueOnce(second.promise);
		const { container } = setup();
		click("Play album");
		click("Play second");
		await waitFor(() =>
			expect(mediaApi.getPlaybackInfo).toHaveBeenCalledTimes(2),
		);
		await act(() => first.resolve(playback(nativeUrl)));
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
		expect(container.querySelector("audio")).not.toHaveAttribute("src");
		click("Stop");
		await act(() => second.resolve(playback(nativeUrl)));
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
		expect(container.querySelector("audio")).not.toHaveAttribute("src");
	});

	it("stays paused when a removed entry is replaced by native HLS", async () => {
		const replacement = nativeUrl.replace("/first/", "/second/");
		vi
			.mocked(mediaApi.getPlaybackInfo)
			.mockResolvedValueOnce(playback(directUrl))
			.mockResolvedValueOnce(playback(replacement));
		const { container } = setup();
		const audio = container.querySelector("audio")!;
		const paused = vi.spyOn(audio, "paused", "get").mockReturnValue(true);
		const plays = vi.mocked(HTMLMediaElement.prototype.play);
		click("Play album");
		await waitFor(() => expect(plays).toHaveBeenCalledOnce());
		paused.mockReturnValue(false);
		click("Toggle playback");
		paused.mockReturnValue(true);
		click("Remove current");
		await waitFor(() =>
			expect(audio).toHaveAttribute("src", expect.stringContaining(replacement)),
		);
		expect(plays).toHaveBeenCalledOnce();
		click("Toggle playback");
		await waitFor(() => expect(plays).toHaveBeenCalledTimes(2));
		expect(mediaApi.getPlaybackInfo).toHaveBeenCalledTimes(2);
	});

	it("attempts native HLS when the prior track naturally ends", async () => {
		const replacement = nativeUrl.replace("/first/", "/second/");
		vi
			.mocked(mediaApi.getPlaybackInfo)
			.mockResolvedValueOnce(playback(directUrl))
			.mockResolvedValueOnce(playback(replacement));
		const { container } = setup();
		const audio = container.querySelector("audio")!;
		const plays = vi.mocked(HTMLMediaElement.prototype.play);
		click("Play album");
		await waitFor(() => expect(plays).toHaveBeenCalledOnce());
		fireEvent.ended(audio);
		await waitFor(() =>
			expect(audio).toHaveAttribute("src", expect.stringContaining(replacement)),
		);
		expect(plays).toHaveBeenCalledTimes(2);
		expect(mediaApi.getPlaybackInfo).toHaveBeenCalledTimes(2);
	});

	it("does not play from a pending hls.js manifest after pause", async () => {
		vi.mocked(device.shouldUseHlsJs).mockReturnValue(true);
		setup();
		click("Play album");
		await waitFor(() => expect(hls.loadSource).toHaveBeenCalledOnce());
		const pauseState = vi
			.spyOn(HTMLMediaElement.prototype, "paused", "get")
			.mockReturnValue(false);
		click("Toggle playback");
		pauseState.mockReturnValue(true);
		act(() => hls.manifestParsed?.());
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
	});
});
