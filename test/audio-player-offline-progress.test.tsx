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
import type { MediaItem } from "@/lib/media-api";
import * as mediaApi from "@/lib/media-api";

const album: MediaItem = { Id: "album", Name: "Album", Type: "MusicAlbum" };
const track: MediaItem = {
	Id: "track",
	Name: "Track",
	Type: "Audio",
	DurationSeconds: 180,
	UserData: { PlaybackPositionTicks: 25 * 10_000_000 },
};
const url = "zenstream-local://downloads/file/track/media";
const checkpoint = vi.fn();

function Controls() {
	const player = useAudioPlayer();
	return <button onClick={() => player.playAlbum(album, [track])}>Play</button>;
}

// Desktop publishes a new snapshot, session and local playback object when a
// checkpoint is saved. The active source still belongs to the same track.
function player(snapshot: number, offline = true, sourceUrl = url) {
	return (
		<AudioPlayerProvider
			session={{ token: "", userId: "user", username: `User ${snapshot}` }}
			watchHistoryEnabled={false}
			localPlayback={
				offline
					? {
							source: (id) =>
								id === track.Id ? { url: sourceUrl, artwork: null } : undefined,
							checkpoint,
						}
					: undefined
			}
		>
			<Controls />
		</AudioPlayerProvider>
	);
}

describe("offline audio progress", () => {
	beforeEach(() => {
		checkpoint.mockClear();
		vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			this.currentTime = 0;
		});
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
		vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("resumes once and keeps advancing when checkpoints publish snapshots", async () => {
		const view = render(player(0));
		const audio = view.container.querySelector("audio")!;
		Object.defineProperty(audio, "duration", { configurable: true, value: 180 });
		await act(async () =>
			fireEvent.click(screen.getByRole("button", { name: "Play" })),
		);
		await waitFor(() => expect(audio).toHaveAttribute("src", url));
		fireEvent.loadedMetadata(audio);
		expect(audio.currentTime).toBe(25);
		const loads = vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length;
		const plays = vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;

		for (const position of [36, 48, 60]) {
			audio.currentTime = position;
			fireEvent.timeUpdate(audio);
			view.rerender(player(position));
			expect(audio.currentTime).toBe(position);
			expect(HTMLMediaElement.prototype.load).toHaveBeenCalledTimes(loads);
			expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(plays);
		}
		expect(checkpoint).toHaveBeenCalledWith(track.Id, 36, 180, false);
		// Some sources can emit metadata again without changing the track.
		fireEvent.loadedMetadata(audio);
		expect(audio.currentTime).toBe(60);
	});

	it("retries an unavailable initial seek and applies it only once", async () => {
		const view = render(player(0));
		const audio = view.container.querySelector("audio")!;
		await act(async () =>
			fireEvent.click(screen.getByRole("button", { name: "Play" })),
		);
		await waitFor(() => expect(audio).toHaveAttribute("src", url));
		let position = 0;
		let rejectSeek = true;
		Object.defineProperty(audio, "currentTime", {
			configurable: true,
			get: () => position,
			set: (value: number) => {
				if (rejectSeek) {
					rejectSeek = false;
					throw new Error("Metadata is not ready");
				}
				position = value;
			},
		});
		fireEvent.loadedMetadata(audio);
		expect(position).toBe(0);
		fireEvent.loadedMetadata(audio);
		expect(position).toBe(25);
		position = 47;
		fireEvent.loadedMetadata(audio);
		expect(position).toBe(47);
	});

	it("keeps a source selected before going offline stable across later snapshots", async () => {
		vi.spyOn(mediaApi, "getPlaybackInfo").mockResolvedValue({
			source: { url: "/api/playback/track", mode: "direct" },
			sessionId: undefined,
			startPositionSeconds: 0,
			viewerSessionId: undefined,
		});
		const view = render(player(0, false));
		const audio = view.container.querySelector("audio")!;
		Object.defineProperty(audio, "duration", { configurable: true, value: 180 });
		await act(async () =>
			fireEvent.click(screen.getByRole("button", { name: "Play" })),
		);
		await waitFor(() =>
			expect(audio).toHaveAttribute(
				"src",
				expect.stringContaining("/api/playback/track"),
			),
		);
		await act(async () => view.rerender(player(1)));
		await waitFor(() => expect(audio).toHaveAttribute("src", url));
		fireEvent.loadedMetadata(audio);
		const loads = vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length;
		const plays = vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;
		audio.currentTime = 44;
		fireEvent.timeUpdate(audio);
		await act(async () => view.rerender(player(2)));
		expect(audio.currentTime).toBe(44);
		expect(HTMLMediaElement.prototype.load).toHaveBeenCalledTimes(loads);
		expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(plays);

		const replacement = "zenstream-local://downloads/file/replacement/media";
		await act(async () => view.rerender(player(3, true, replacement)));
		await waitFor(() => expect(audio).toHaveAttribute("src", replacement));
	});
});
