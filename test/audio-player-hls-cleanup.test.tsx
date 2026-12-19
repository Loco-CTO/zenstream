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
import type { MediaItem } from "@/lib/media-api";

const hls = vi.hoisted(() => {
	class Hls {
		static Events = { MANIFEST_PARSED: "manifestParsed", ERROR: "error" };
		static isSupported() {
			return true;
		}
		events = new Map<string, (event: string, data: { fatal: boolean }) => void>();
		loadSource = vi.fn();
		attachMedia = vi.fn();
		destroy = vi.fn(() => {
			// Also test synchronous callbacks produced during third-party teardown.
			this.emit("manifestParsed");
			this.emit("error");
		});

		constructor() {
			instances.push(this);
		}
		on(
			event: string,
			handler: (event: string, data: { fatal: boolean }) => void,
		) {
			this.events.set(event, handler);
		}
		once(
			event: string,
			handler: (event: string, data: { fatal: boolean }) => void,
		) {
			this.on(event, (...args) => {
				this.events.delete(event);
				handler(...args);
			});
		}
		emit(event: string) {
			this.events.get(event)?.(event, { fatal: true });
		}
	}
	const instances: Hls[] = [];
	return { Hls, instances };
});
vi.mock("hls.js", () => ({ default: hls.Hls }));

const session = { token: "token", userId: "user", username: "Tester" };
const album: MediaItem = { Id: "album", Name: "Album", Type: "MusicAlbum" };
const tracks: MediaItem[] = [
	{ Id: "first", Name: "First track", Type: "Audio" },
	{ Id: "second", Name: "Second track", Type: "Audio" },
];

function Controls() {
	const player = useAudioPlayer();
	return (
		<>
			<button onClick={() => player.playAlbum(album, tracks)}>Play album</button>
			<button onClick={() => player.playAlbum(album, tracks, "second")}>
				Play second
			</button>
			<button onClick={player.stop}>Stop</button>
			<output data-testid="audio-error">{player.error}</output>
		</>
	);
}

function mount() {
	return render(
		<AudioPlayerProvider session={session}>
			<Controls />
		</AudioPlayerProvider>,
	);
}

function click(name: string) {
	fireEvent.click(screen.getByRole("button", { name }));
}

describe("audio HLS lifetime", () => {
	beforeEach(() => {
		hls.instances.length = 0;
		vi.spyOn(device, "shouldUseHlsJs").mockReturnValue(true);
		vi
			.spyOn(mediaApi, "getPlaybackInfo")
			.mockImplementation(async (_session, id) => ({
				source: {
					Id: id,
					url: `/api/playback/audio/${id}/master.m3u8?access=initial`,
					mode: "audio-transcode",
				},
				accessExpiresIn: 75,
				startPositionSeconds: 0,
			}));
		vi.spyOn(mediaApi, "recordAudioPlayStart").mockResolvedValue(undefined);
		vi.spyOn(mediaApi, "reportPlayback").mockResolvedValue(undefined);
		vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
		vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	});

	afterEach(() => {
		cleanup();
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("destroys the provider-owned HLS instance on unmount without playing or recording a late manifest", async () => {
		const view = mount();
		click("Play album");
		await waitFor(() => expect(hls.instances).toHaveLength(1));
		const [source] = hls.instances;
		expect(source.attachMedia).toHaveBeenCalledOnce();

		view.unmount();
		expect(source.destroy).toHaveBeenCalledOnce();
		await act(async () => {
			source.emit("manifestParsed");
			source.emit("error");
		});
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
		expect(mediaApi.recordAudioPlayStart).not.toHaveBeenCalled();
	});

	it("destroys each replaced or stopped source exactly once", async () => {
		const view = mount();
		click("Play album");
		await waitFor(() => expect(hls.instances).toHaveLength(1));
		click("Play second");
		await waitFor(() => expect(hls.instances).toHaveLength(2));
		const [first, second] = hls.instances;
		expect(first.destroy).toHaveBeenCalledOnce();
		expect(second.destroy).not.toHaveBeenCalled();

		await act(async () => {
			first.emit("manifestParsed");
			first.emit("error");
			second.emit("manifestParsed");
		});
		expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
		expect(screen.getByTestId("audio-error")).toBeEmptyDOMElement();
		click("Stop");
		expect(second.destroy).toHaveBeenCalledOnce();
		view.unmount();
		expect(first.destroy).toHaveBeenCalledOnce();
		expect(second.destroy).toHaveBeenCalledOnce();
	});

	it("ignores callbacks from HLS replaced by ticket renewal within the same load", async () => {
		vi.useFakeTimers();
		vi.spyOn(mediaApi, "refreshPlaybackAccess").mockResolvedValue({
			ticket: "renewed",
			expiresIn: 75,
		});
		const view = mount();
		click("Play album");
		await act(async () => {});
		expect(hls.instances).toHaveLength(1);
		await act(async () => vi.advanceTimersByTimeAsync(15_000));
		expect(hls.instances).toHaveLength(2);
		const [first, renewed] = hls.instances;
		expect(first.destroy).toHaveBeenCalledOnce();
		expect(renewed.loadSource).toHaveBeenCalledWith(
			expect.stringContaining("access=renewed"),
		);

		await act(async () => {
			first.emit("manifestParsed");
			first.emit("error");
		});
		expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
		expect(screen.getByTestId("audio-error")).toBeEmptyDOMElement();

		act(() => renewed.emit("error"));
		expect(screen.getByTestId("audio-error")).toHaveTextContent(
			"Audio stream could not be loaded.",
		);
		view.unmount();
		expect(first.destroy).toHaveBeenCalledOnce();
		expect(renewed.destroy).toHaveBeenCalledOnce();
	});
});
