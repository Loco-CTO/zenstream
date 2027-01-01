import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadCatalogue } from "../lib/download-catalogue";
import type { DownloadSnapshot } from "../lib/desktop-downloads";
import { setFavorite, setFollowing, setPlayed } from "../lib/media-api";

const snapshot = {
	offline: true,
	profile: "account",
	entries: [
		{
			itemId: "episode",
			title: "Episode",
			type: "Episode",
			parentId: "series",
			parentTitle: "Series",
			seasonId: "season",
			season: 1,
			status: "saved",
			url: "zenstream-local://downloads/file/data",
			resumeAt: 0,
			completed: false,
			favorite: false,
		},
	],
	lists: { watchlist: ["series"] },
} as DownloadSnapshot;

afterEach(() => vi.restoreAllMocks());

describe("offline detail state", () => {
	it("routes each action to the desktop bridge without a network request", async () => {
		const fetch = vi.spyOn(globalThis, "fetch");
		const setItemState = vi.fn().mockResolvedValue(undefined);
		const session = {
			token: "",
			userId: "account",
			username: "Account",
			downloads: downloadCatalogue(snapshot, "en", setItemState),
		};

		await setPlayed(session, "episode", true);
		await setFavorite(session, "episode", true);
		await setFollowing(session, "series", false);

		expect(setItemState.mock.calls).toEqual([
			["episode", { played: true }],
			["episode", { favorite: true }],
			["series", { following: false }],
		]);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("rejects unavailable or failed offline writes without falling back to the network", async () => {
		const fetch = vi.spyOn(globalThis, "fetch");
		const session = {
			token: "",
			userId: "account",
			username: "Account",
			downloads: downloadCatalogue(snapshot),
		};
		await expect(setPlayed(session, "episode", true)).rejects.toThrow(
			"Offline item changes require an updated Desktop app.",
		);
		const failed = {
			...session,
			downloads: downloadCatalogue(snapshot, "en", async () => {
				throw new Error("Cannot save");
			}),
		};
		await expect(setFavorite(failed, "episode", true)).rejects.toThrow(
			"Cannot save",
		);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("applies persisted state to the local detail and watchlist", () => {
		const catalogue = downloadCatalogue({
			...snapshot,
			itemStates: {
				episode: { played: true, favorite: true },
				series: { following: false },
			},
		});
		expect(catalogue.detail("episode")?.item.UserData).toMatchObject({
			Played: true,
			IsFavorite: true,
		});
		expect(catalogue.nodes.get("series")?.UserData?.IsFollowing).toBe(false);
		expect(catalogue.watchlist).toEqual([]);
		expect(catalogue.favorites.map((item) => item.Id)).toContain("episode");
	});
});
