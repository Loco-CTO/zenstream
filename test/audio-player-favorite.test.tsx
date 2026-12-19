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
const track: MediaItem = {
	Id: "track-1",
	Name: "Track One",
	Type: "Audio",
	DurationSeconds: 214,
	UserData: { IsFavorite: false },
};
const album: MediaItem = {
	Id: "album-1",
	Name: "Album One",
	Type: "MusicAlbum",
};

function PlayerControls() {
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

function player(authSession: AuthSession = session) {
	return (
		<I18nProvider locale="en">
			<AudioPlayerProvider session={authSession} watchHistoryEnabled={false}>
				<PlayerControls />
			</AudioPlayerProvider>
		</I18nProvider>
	);
}

async function startTrack() {
	const view = render(player());
	const audio = view.container.querySelector("audio");
	if (!audio) throw new Error("audio element was not rendered");
	fireEvent.click(screen.getByRole("button", { name: "Play album" }));
	await waitFor(() => expect(audio).toHaveAttribute("src"));
	await waitFor(() =>
		expect(screen.getAllByRole("button", { name: "Pause" })[0]).toBeEnabled(),
	);
	return { view, audio };
}

function favoriteButton(favorite = false) {
	return screen.getAllByRole("button", {
		name: favorite ? "Remove from favorites" : "Add to favorites",
	})[0];
}

function mediaCalls() {
	return {
		requests: vi.mocked(mediaApi.getPlaybackInfo).mock.calls.length,
		loads: vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length,
		pauses: vi.mocked(HTMLMediaElement.prototype.pause).mock.calls.length,
		plays: vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length,
	};
}

describe("audio playback when changing a favorite", () => {
	beforeEach(() => {
		vi.stubEnv("ZENSTREAM_ORCHESTRATOR_URL", "http://127.0.0.1:19271");
		const playing = new WeakSet<HTMLMediaElement>();
		vi
			.spyOn(HTMLMediaElement.prototype, "paused", "get")
			.mockImplementation(function (this: HTMLMediaElement) {
				return !playing.has(this);
			});
		vi.spyOn(mediaApi, "getPlaybackInfo").mockResolvedValue({
			source: { url: "/api/catalog/audio/track-1", mode: "direct" },
			sessionId: undefined,
			startPositionSeconds: 0,
			viewerSessionId: undefined,
		});
		vi.spyOn(mediaApi, "setFavorite").mockResolvedValue(undefined);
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

	it("does not reload or rewind a playing track when favoriting it", async () => {
		const { audio } = await startTrack();
		const before = mediaCalls();
		audio.currentTime = 42;
		const source = audio.getAttribute("src");

		await act(async () => fireEvent.click(favoriteButton()));

		expect(mediaApi.setFavorite).toHaveBeenCalledWith(session, track.Id, true);
		expect(favoriteButton(true)).toBeEnabled();
		expect(mediaCalls()).toEqual(before);
		expect(audio).toHaveAttribute("src", source);
		expect(audio.currentTime).toBe(42);
		expect(screen.getAllByRole("button", { name: "Pause" })[0]).toBeEnabled();
	});

	it("rolls back a failed favorite without reloading or resuming a paused track", async () => {
		const { audio } = await startTrack();
		let rejectFavorite!: (reason: Error) => void;
		vi.mocked(mediaApi.setFavorite).mockReturnValueOnce(
			new Promise<void>((_resolve, reject) => {
				rejectFavorite = reject;
			}),
		);
		fireEvent.click(screen.getAllByRole("button", { name: "Pause" })[0]);
		const before = mediaCalls();
		audio.currentTime = 42;
		const source = audio.getAttribute("src");

		await act(async () => fireEvent.click(favoriteButton()));
		expect(favoriteButton(true)).toBeEnabled();
		expect(mediaCalls()).toEqual(before);
		await act(async () => rejectFavorite(new Error("Favorite update failed")));

		expect(favoriteButton()).toBeEnabled();
		expect(mediaCalls()).toEqual(before);
		expect(audio).toHaveAttribute("src", source);
		expect(audio.currentTime).toBe(42);
		expect(screen.getAllByRole("button", { name: "Play" })[0]).toBeEnabled();
	});

	it("still loads for an explicit restart of the same track or a new session", async () => {
		const { view, audio } = await startTrack();
		audio.currentTime = 42;
		fireEvent.click(screen.getByRole("button", { name: "Play album" }));
		await waitFor(() =>
			expect(mediaApi.getPlaybackInfo).toHaveBeenCalledTimes(2),
		);
		expect(audio.currentTime).toBe(0);

		const newSession = { ...session, token: "new-session" };
		view.rerender(player(newSession));
		await waitFor(() =>
			expect(mediaApi.getPlaybackInfo).toHaveBeenLastCalledWith(
				newSession,
				track.Id,
				{ startPositionSeconds: 0 },
			),
		);
		expect(mediaApi.getPlaybackInfo).toHaveBeenCalledTimes(3);
	});
});
