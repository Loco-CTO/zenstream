import { expect, it } from "vitest";
import { downloadCatalogue } from "../lib/download-catalogue";
import type { DownloadSnapshot } from "../lib/desktop-downloads";
import {
	getLibraryViews,
	getEpisodes,
	getLibraryItems,
	getSearchPage,
	getFavoriteItems,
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
