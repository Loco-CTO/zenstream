import { expect, it } from "vitest";
import { downloadCatalogue } from "../lib/download-catalogue";
import type { DownloadSnapshot } from "../lib/desktop-downloads";
import {
	getLibraryViews,
	getEpisodes,
	getLibraryItems,
	getSearchPage,
	getFavoriteItems,
	heroImage,
	posterImage,
} from "../lib/media-api";
import { fetchWatchlist, fetchPlaylist } from "../lib/playlists";
const entry = {
	status: "saved",
	url: "zenstream-local://downloads/file/data",
	resumeAt: 0,
};
const episode = {
	...entry,
	type: "Episode",
	parentId: "show",
	parentTitle: "Series",
	libraryId: "series",
	title: "Episode",
};
const track = {
	...entry,
	type: "Audio",
	parentId: "album",
	parentTitle: "Light",
	libraryId: "music",
	artistId: "artist",
	artist: "海",
	title: "Sunset",
};
const snapshot = {
	offline: true,
	profile: "test",
	entries: [
		{ ...episode, itemId: "s2", season: 2, seasonId: "two", index: 1 },
		{
			...episode,
			itemId: "s1",
			season: 1,
			seasonId: "one",
			index: 1,
			resumeAt: 30,
			duration: 60,
			favorite: true,
		},
		{ ...track, itemId: "t2", index: 2 },
		{ ...track, itemId: "t1", index: 1 },
		{ ...episode, itemId: "missing", status: "queued", season: 3 },
	],
	lists: {
		libraries: [
			{ id: "music", name: "Albums", type: "music" },
			{ id: "series", name: "Series", type: "tv_series" },
		],
		nextUp: ["missing", "s2"],
		watchlist: ["show"],
		playlists: [{ id: "mix", name: "Mix", ids: ["t2", "absent", "t1"] }],
	},
} as DownloadSnapshot;
const downloads = downloadCatalogue(snapshot);
const session = { token: "", userId: "test", username: "test", downloads };
it("preserves watched status for downloaded episodes, seasons and series", () => {
	const saved = downloadCatalogue({
		...snapshot,
		entries: snapshot.entries.map((row) => ({
			...row,
			completed: row.itemId === "s1",
		})),
	});
	expect(saved.nodes.get("s1")?.UserData?.Played).toBe(true);
	expect(saved.nodes.get("show")?.UserData?.UnplayedItemCount).toBe(1);
	expect(saved.nodes.get("one")?.UserData?.UnplayedItemCount).toBe(0);
	expect(saved.nodes.get("two")?.UserData?.UnplayedItemCount).toBe(1);
});
it("uses ordinary library and detail contracts for both hierarchies", async () => {
	expect((await getLibraryViews(session)).map((v) => v.Name)).toEqual([
		"Albums",
		"Series",
	]);
	const page = await getLibraryItems(session, {
		parentId: "series",
		sortBy: "title",
		sortOrder: "Ascending",
		startIndex: 0,
	});
	expect(page.items.map((i) => i.Id)).toEqual(["show"]);
	expect(downloads.detail("show")?.seasons.map((s) => s.Id)).toEqual([
		"one",
		"two",
	]);
	expect((await getEpisodes(session, "show", "two")).map((i) => i.Id)).toEqual([
		"s2",
	]);
	expect(downloads.album("album")?.tracks.map((i) => i.Id)).toEqual([
		"t1",
		"t2",
	]);
	expect(downloads.artist("artist")?.albums[0].Id).toBe("album");
	expect((await getSearchPage(session, "海", { type: "track" })).total).toBe(2);
});
it("keeps personal relationships and episode eligibility independent", async () => {
	expect(downloads.home.nextUp.map((i) => i.Id)).toEqual(["s2"]);
	expect(downloads.home.continueWatching[0].UserData?.PlayedPercentage).toBe(50);
	expect((await fetchWatchlist(session)).map((i) => i.Id)).toEqual(["show"]);
	expect((await getFavoriteItems(session)).map((i) => i.Id)).toEqual(["s1"]);
	expect(
		(await fetchPlaylist(session, "mix")).items.map((i) => i.item.Id),
	).toEqual(["t2", "t1"]);
	expect(downloadCatalogue({ ...snapshot, lists: null }).home.nextUp).toEqual(
		[],
	);
});

it("uses the saved series poster and backdrop without replacing episode artwork", () => {
	const image = (name: string) => `zenstream-local://downloads/file/${name}`;
	const saved = downloadCatalogue({
		...snapshot,
		lists: null,
		entries: [
			{
				...snapshot.entries[1],
				libraryId: "a419260e-99cb-4164-a599-efcfe5338ec8",
				libraryName: "Anime",
				parentTitle: "Saved series title",
				parentOverview: "Saved series overview",
				parentDetails: { year: 2013, duration: 1300, genres: ["Animation"] },
				parentArtwork: image("parent-artwork"),
				parentBackdrop: image("parent-backdrop"),
				artwork: image("artwork"),
				seasonName: "First season",
			},
		],
	});
	const featured = saved.home.latestItems[0];
	expect(saved.views[0].Name).toBe("Anime");
	expect(featured.Name).toBe("Saved series title");
	expect(featured.Overview).toBe("Saved series overview");
	expect(featured.ProductionYear).toBe(2013);
	expect(featured.DurationSeconds).toBe(1300);
	expect(featured.Genres).toEqual(["Animation"]);
	expect(posterImage(featured)?.src).toBe(image("parent-artwork"));
	expect(heroImage(featured)?.src).toBe(image("parent-backdrop"));
	expect(saved.detail("show")?.seasons[0].Name).toBe("First season");
	expect(posterImage(saved.home.continueWatching[0])?.src).toBe(
		image("artwork"),
	);
});

it("does not turn an old episode without parent metadata into a fake series", () => {
	const saved = downloadCatalogue({
		...snapshot,
		lists: null,
		entries: [
			{ ...snapshot.entries[1], parentTitle: "", libraryId: "opaque-id" },
		],
	});
	expect(saved.home.latestItems[0].Type).toBe("Episode");
	expect(saved.views[0].Name).toBe("Series");
	expect(heroImage(saved.home.latestItems[0])).toBeNull();
});

it("uses a saved episode backdrop for the series only when its own backdrop is unavailable", () => {
	const image = (name: string) => `zenstream-local://downloads/file/${name}`;
	const episode = {
		...snapshot.entries[1],
		artwork: image("episode-poster"),
		backdrop: image("episode-backdrop"),
	};
	const catalogue = (entries: DownloadSnapshot["entries"]) =>
		downloadCatalogue({ ...snapshot, entries, lists: null });
	const fallback = catalogue([episode]);
	expect(heroImage(fallback.home.latestItems[0])?.src).toBe(
		image("episode-backdrop"),
	);
	expect(posterImage(fallback.home.continueWatching[0])?.src).toBe(
		image("episode-poster"),
	);
	const parent = catalogue([
		episode,
		{
			...episode,
			id: "another",
			itemId: "another",
			parentBackdrop: image("series-backdrop"),
		},
	]);
	expect(heroImage(parent.home.latestItems[0])?.src).toBe(
		image("series-backdrop"),
	);
	const portraitOnly = catalogue([{ ...episode, backdrop: null }]);
	expect(heroImage(portraitOnly.home.latestItems[0])).toBeNull();
});
