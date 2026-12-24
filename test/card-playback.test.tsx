import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SquareAudioCard, WideCard } from "@/components/home/media-card";
import { AudioPlayerProvider } from "@/components/audio/audio-player-provider";
import { AudioPlayerBar } from "@/components/audio/audio-player-bar";
import { VideoCardPlaybackProvider } from "@/components/player/video-card-playback";
import * as api from "@/lib/media-api";
import type { AudioAlbumData, MediaItem, PlaybackInfo } from "@/lib/media-api";

const router = vi.hoisted(() => ({ push: vi.fn() }));
const desktop = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => (desktop.enabled ? {} : null),
}));
const sync = vi.hoisted(() => ({
	active: null as { id: string } | null,
	canControl: true,
	command: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/syncplay", () => ({ useSyncplay: () => sync }));

const session = { token: "token", userId: "user", username: "Alex" };
const album = {
	Id: "album",
	Type: "MusicAlbum",
	Name: "Test Album",
} satisfies MediaItem;
const artist = {
	Id: "artist",
	Type: "MusicArtist",
	Name: "Test Artist",
} satisfies MediaItem;
const track = {
	Id: "track",
	Type: "Audio",
	Name: "First Track",
	DurationSeconds: 214,
	AlbumId: album.Id,
} satisfies MediaItem;
const secondTrack = { ...track, Id: "track-2", Name: "Second Track" };
const series = {
	Id: "series",
	Type: "Series",
	Name: "Test Series",
} satisfies MediaItem;
const episode = {
	Id: "episode",
	Type: "Episode",
	Name: "Episode",
	SeriesId: series.Id,
} satisfies MediaItem;
const movie = {
	Id: "movie",
	Type: "Movie",
	Name: "Test Movie",
} satisfies MediaItem;
const albumData = {
	album,
	artist: null,
	tracks: [track, secondTrack],
	relatedAlbums: [],
} satisfies AudioAlbumData;

beforeEach(() => {
	router.push.mockClear();
	desktop.enabled = false;
	sync.active = null;
	sync.command.mockReset();
	Object.defineProperties(HTMLDialogElement.prototype, {
		showModal: {
			configurable: true,
			value(this: HTMLDialogElement) {
				this.open = true;
			},
		},
		close: {
			configurable: true,
			value(this: HTMLDialogElement) {
				this.open = false;
			},
		},
	});
	vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

function renderAudioCards(...items: MediaItem[]) {
	return render(
		<AudioPlayerProvider session={session}>
			{items.map((item) => (
				<SquareAudioCard key={item.Id} item={item} session={session} />
			))}
			<AudioPlayerBar />
		</AudioPlayerProvider>,
	);
}

function videoCard(item: MediaItem, pathname = "/library") {
	return (
		<VideoCardPlaybackProvider pathname={pathname}>
			<WideCard item={item} session={session} />
		</VideoCardPlaybackProvider>
	);
}

function clickPlay(item: MediaItem) {
	fireEvent.click(screen.getByRole("button", { name: "Play " + item.Name }));
}

it.each([
	{ item: album, selected: track },
	{ item: secondTrack, selected: secondTrack },
])(
	"keeps the audio controls visible while $item.Name loads",
	async ({ item, selected }) => {
		const response = Promise.withResolvers<AudioAlbumData>();
		vi.spyOn(api, "fetchAudioAlbumData").mockReturnValue(response.promise);
		const playback = Promise.withResolvers<PlaybackInfo>();
		const negotiate = vi
			.spyOn(api, "getPlaybackInfo")
			.mockReturnValue(playback.promise);
		vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
		renderAudioCards(item);
		clickPlay(item);

		const element = screen.getByTestId("audio-player-bar");
		const bar = within(element);
		expect(bar.getAllByText(item.Name)).toHaveLength(2);
		expect(bar.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
		expect(bar.getAllByText("--")).toHaveLength(4);
		const seekControls = bar.getAllByTestId("audio-seek");
		expect(seekControls).toHaveLength(2);
		for (const seek of seekControls) expect(seek).toBeDisabled();
		for (const next of bar.getAllByRole("button", { name: "Next" })) {
			expect(next).toBeDisabled();
		}
		for (const cancel of bar.getAllByRole("button", { name: "Cancel" })) {
			expect(cancel).toBeEnabled();
		}
		expect(negotiate).not.toHaveBeenCalled();

		await act(async () => {
			response.resolve(albumData);
		});
		expect(negotiate.mock.calls[0]?.[1]).toBe(selected.Id);
		expect(screen.getByTestId("audio-player-bar")).toBe(element);
		expect(bar.getAllByRole("link", { name: selected.Name })).toHaveLength(2);
		expect(bar.queryByRole("button", { name: "Cancel" })).toBeNull();
		expect(bar.getAllByText("--")).toHaveLength(4);
		for (const seek of seekControls) expect(seek).toBeDisabled();

		await act(async () => {
			playback.resolve({
				source: { url: "/api/catalog/audio/track", mode: "direct" },
				sessionId: undefined,
				startPositionSeconds: 0,
				viewerSessionId: undefined,
			});
		});
		expect(bar.queryByRole("status", { name: "Loading…" })).toBeNull();
		expect(bar.getAllByText("0:00")).toHaveLength(2);
		expect(bar.getAllByText("3:34")).toHaveLength(2);
		expect(bar.getAllByTestId("audio-seek")).toEqual(seekControls);
		for (const seek of seekControls) expect(seek).toBeEnabled();
	},
);

it("opens the audio bar immediately while an artist card fetches its tracks", async () => {
	const response = Promise.withResolvers<MediaItem[]>();
	vi.spyOn(api, "fetchArtistTracks").mockReturnValue(response.promise);
	const negotiate = vi
		.spyOn(api, "getPlaybackInfo")
		.mockReturnValue(Promise.withResolvers<PlaybackInfo>().promise);
	renderAudioCards(artist);
	clickPlay(artist);

	const bar = within(screen.getByTestId("audio-player-bar"));
	expect(bar.getAllByText(artist.Name)).toHaveLength(2);
	expect(bar.getByRole("status", { name: "Loading…" })).toBeVisible();

	await act(async () => {
		response.resolve([track]);
	});
	expect(negotiate.mock.calls[0]?.[1]).toBe(track.Id);
});

it("does not start a cancelled album after its request completes", async () => {
	const response = Promise.withResolvers<AudioAlbumData>();
	vi.spyOn(api, "fetchAudioAlbumData").mockReturnValue(response.promise);
	const negotiate = vi.spyOn(api, "getPlaybackInfo");
	renderAudioCards(album);
	clickPlay(album);
	fireEvent.click(screen.getAllByRole("button", { name: "Cancel" })[0]);
	await act(async () => {
		response.resolve(albumData);
	});

	expect(screen.queryByTestId("audio-player-bar")).toBeNull();
	expect(negotiate).not.toHaveBeenCalled();
});

it("lets an album lookup failure be retried in the audio bar", async () => {
	vi
		.spyOn(api, "fetchAudioAlbumData")
		.mockRejectedValueOnce(new Error("offline"))
		.mockResolvedValueOnce(albumData);
	const negotiate = vi
		.spyOn(api, "getPlaybackInfo")
		.mockReturnValue(Promise.withResolvers<PlaybackInfo>().promise);
	renderAudioCards(album);
	clickPlay(album);

	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Audio could not be played.",
	);
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
	});
	expect(negotiate.mock.calls[0]?.[1]).toBe(track.Id);
});

it("shows the video player loading before the episode lookup and until navigation commits", async () => {
	const response = Promise.withResolvers<MediaItem[]>();
	vi.spyOn(api, "getSeriesEpisodes").mockReturnValue(response.promise);
	const view = render(videoCard(series));
	clickPlay(series);

	expect(screen.queryByRole("dialog", { name: "Playback" })).toBeNull();
	expect(screen.getByRole("status", { name: "Loading…" })).toBeVisible();
	expect(router.push).not.toHaveBeenCalled();

	await act(async () => {
		response.resolve([episode]);
	});
	expect(router.push).toHaveBeenCalledWith("/play/episode");
	expect(screen.getByRole("status", { name: "Loading…" })).toBeVisible();

	view.rerender(videoCard(series, "/play/episode"));
	expect(screen.queryByRole("status", { name: "Loading…" })).toBeNull();
	view.rerender(videoCard(series));
	expect(screen.queryByRole("status", { name: "Loading…" })).toBeNull();
});

it("lets desktop users cancel playback without covering the browse screen", async () => {
	desktop.enabled = true;
	const response = Promise.withResolvers<MediaItem[]>();
	vi.spyOn(api, "getSeriesEpisodes").mockReturnValue(response.promise);
	render(videoCard(series));
	clickPlay(series);

	expect(screen.queryByRole("dialog")).toBeNull();
	expect(screen.getByRole("status")).toHaveTextContent("Loading…");
	expect(
		screen.getByRole("button", { name: "Play " + series.Name }),
	).toBeVisible();
	fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
	await act(async () => response.resolve([episode]));

	expect(screen.queryByRole("status")).toBeNull();
	expect(router.push).not.toHaveBeenCalled();
});

it("keeps feedback visible while a SyncPlay movie command is in flight", async () => {
	sync.active = { id: "group" };
	const response = Promise.withResolvers<void>();
	sync.command.mockReturnValue(response.promise);
	render(videoCard(movie));
	clickPlay(movie);

	expect(screen.getByRole("status", { name: "Loading…" })).toBeVisible();
	expect(sync.command).toHaveBeenCalledWith({
		action: "media",
		itemId: movie.Id,
		position: 0,
		playing: true,
	});
	expect(router.push).not.toHaveBeenCalled();
	await act(async () => {
		response.resolve();
	});
	expect(router.push).toHaveBeenCalledWith("/play/movie");
});

it("cancels a pending series launch without navigating when the episode arrives", async () => {
	const response = Promise.withResolvers<MediaItem[]>();
	vi.spyOn(api, "getSeriesEpisodes").mockReturnValue(response.promise);
	render(videoCard(series));
	clickPlay(series);
	fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
	await act(async () => {
		response.resolve([episode]);
	});

	expect(screen.queryByRole("status", { name: "Loading…" })).toBeNull();
	expect(router.push).not.toHaveBeenCalled();
});
