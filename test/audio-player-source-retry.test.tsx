import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioPlayerBar } from "@/components/audio/audio-player-bar";
import {
	AudioPlayerProvider,
	useAudioPlayer,
} from "@/components/audio/audio-player-provider";
import { I18nProvider } from "@/lib/i18n";
import * as mediaApi from "@/lib/media-api";
import type { MediaItem, PlaybackInfo } from "@/lib/media-api";

const session = { token: "fixture", userId: "fixture", username: "Fixture" };
const album: MediaItem = {
	Id: "album",
	Name: "Fixture album",
	Type: "MusicAlbum",
};
const tracks: MediaItem[] = [
	{ Id: "first", Name: "First track", Type: "Audio", DurationSeconds: 60 },
	{ Id: "second", Name: "Second track", Type: "Audio", DurationSeconds: 60 },
];

function source(track: string): PlaybackInfo {
	return {
		source: { url: "/api/playback/fixture/" + track, mode: "direct" },
		sessionId: undefined,
		startPositionSeconds: 0,
		viewerSessionId: undefined,
	};
}

function Harness() {
	const player = useAudioPlayer();
	return (
		<>
			<AudioPlayerBar />
			<button type="button" onClick={() => player.playAlbum(album, tracks)}>
				Seed queue
			</button>
			<button type="button" onClick={() => player.addAlbumToQueue(album, tracks)}>
				Queue only
			</button>
			<button type="button" onClick={() => player.resume()}>
				Request resume
			</button>
			<button
				type="button"
				onClick={() => {
					player.resume();
					player.playQueueItem(player.currentIndex);
				}}
			>
				Request twice
			</button>
			<button type="button" onClick={() => player.playQueueItem(1)}>
				Select second track
			</button>
			<output data-testid="state">
				{JSON.stringify({
					ids: player.queue.map(({ id }) => id),
					item: player.currentTrack?.Id,
				})}
			</output>
		</>
	);
}

function setup() {
	const { container } = render(
		<I18nProvider locale="en">
			<AudioPlayerProvider session={session} watchHistoryEnabled={false}>
				<Harness />
			</AudioPlayerProvider>
		</I18nProvider>,
	);
	return {
		audio: container.querySelector("audio")!,
		button: (name: string) =>
			within(screen.getByTestId("audio-player-bar")).getAllByRole("button", {
				name,
			})[0],
		action: (name: string) =>
			fireEvent.click(screen.getByRole("button", { name })),
		state: () => JSON.parse(screen.getByTestId("state").textContent ?? "{}"),
	};
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

describe("audio source retry", () => {
	let paused: boolean;
	let attemptedSources: Array<string | null>;
	beforeEach(() => {
		paused = true;
		attemptedSources = [];
		vi
			.spyOn(HTMLMediaElement.prototype, "paused", "get")
			.mockImplementation(() => paused);
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			paused = true;
			this.dispatchEvent(new Event("pause"));
		});
		vi
			.spyOn(HTMLMediaElement.prototype, "load")
			.mockImplementation(() => undefined);
		vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			attemptedSources.push(this.getAttribute("src"));
			paused = false;
			return Promise.resolve();
		});
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("retries only upon an explicit Play, preserving the queue and reusing a healthy paused source", async () => {
		const negotiate = vi
			.spyOn(mediaApi, "getPlaybackInfo")
			.mockRejectedValueOnce(new Error("First network failure"))
			.mockResolvedValue(source("first"));
		const view = setup();
		view.action("Seed queue");
		await screen.findAllByText("First network failure");
		const before = view.state();
		expect(negotiate).toHaveBeenCalledTimes(1);
		expect(view.audio).not.toHaveAttribute("src");
		expect(attemptedSources).toEqual([]);

		fireEvent.click(view.button("Play"));
		await waitFor(() => expect(view.button("Pause")).toBeEnabled());
		expect(view.state()).toEqual(before);
		expect(
			negotiate.mock.calls.map(([, id, options]) => [
				id,
				options?.startPositionSeconds,
			]),
		).toEqual([
			["first", 0],
			["first", 0],
		]);
		expect(attemptedSources).toEqual([expect.stringContaining("/fixture/first")]);

		fireEvent.click(view.button("Pause"));
		fireEvent.click(view.button("Play"));
		await waitFor(() => expect(view.button("Pause")).toBeEnabled());
		expect(negotiate).toHaveBeenCalledTimes(2);
		expect(attemptedSources).toHaveLength(2);
	});

	it("coalesces duplicate actions, lets a second failure retry, and does not play while there is no source", async () => {
		const third = deferred<PlaybackInfo>();
		const negotiate = vi
			.spyOn(mediaApi, "getPlaybackInfo")
			.mockRejectedValueOnce(new Error("First failure"))
			.mockRejectedValueOnce(new Error("Second failure"))
			.mockReturnValue(third.promise);
		const view = setup();
		view.action("Seed queue");
		await screen.findAllByText("First failure");
		view.action("Request twice");
		await screen.findAllByText("Second failure");
		expect(negotiate).toHaveBeenCalledTimes(2);
		expect(attemptedSources).toEqual([]);
		view.action("Request resume");
		await waitFor(() => expect(negotiate).toHaveBeenCalledTimes(3));
		view.action("Request twice");
		expect(negotiate).toHaveBeenCalledTimes(3);
		expect(attemptedSources).toEqual([]);
		await act(async () => {
			third.resolve(source("first"));
			await third.promise;
		});
		await waitFor(() => expect(view.button("Pause")).toBeEnabled());
		expect(attemptedSources).toEqual([expect.stringContaining("/fixture/first")]);
	});

	it("retains queue-only intent through negotiation and rejects late retry results after switching and stopping", async () => {
		const retry = deferred<PlaybackInfo>();
		const stopped = deferred<PlaybackInfo>();
		const negotiate = vi
			.spyOn(mediaApi, "getPlaybackInfo")
			.mockRejectedValueOnce(new Error("First failure"))
			.mockReturnValueOnce(retry.promise)
			.mockRejectedValueOnce(new Error("Second track failure"))
			.mockReturnValueOnce(stopped.promise);
		const view = setup();
		view.action("Queue only");
		await screen.findAllByText("First failure");
		expect(attemptedSources).toEqual([]);
		view.action("Request resume");
		await waitFor(() => expect(negotiate).toHaveBeenCalledTimes(2));
		view.action("Select second track");
		await screen.findAllByText("Second track failure");
		await act(async () => {
			retry.resolve(source("first"));
			await retry.promise;
		});
		expect(view.state().item).toBe("second");
		expect(view.audio).not.toHaveAttribute("src");
		expect(attemptedSources).toEqual([]);
		fireEvent.click(view.button("Play"));
		await waitFor(() => expect(negotiate).toHaveBeenCalledTimes(4));
		fireEvent.click(view.button("Stop playing"));
		await act(async () => {
			stopped.resolve(source("second"));
			await stopped.promise;
		});
		expect(view.state()).toEqual({ ids: [] });
		expect(view.audio).not.toHaveAttribute("src");
		expect(attemptedSources).toEqual([]);
	});

	it.each([
		["NotAllowedError", "Resume audio"],
		["NotSupportedError", "Play"],
	])(
		"offers the right transport after %s without renegotiating an assigned source",
		async (name, control) => {
			const negotiate = vi
				.spyOn(mediaApi, "getPlaybackInfo")
				.mockResolvedValue(source("first"));
			const play = vi.mocked(HTMLMediaElement.prototype.play);
			play.mockRejectedValueOnce(
				new DOMException("Initial playback rejected", name),
			);
			const view = setup();
			view.action("Seed queue");
			await within(screen.getByTestId("audio-player-bar")).findAllByRole("alert");
			expect(view.button(control)).toBeEnabled();
			fireEvent.click(view.button(control));
			await waitFor(() => expect(view.button("Pause")).toBeEnabled());
			expect(negotiate).toHaveBeenCalledTimes(1);
			expect(play).toHaveBeenCalledTimes(2);
		},
	);
});
