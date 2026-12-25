import { afterEach, describe, expect, it, vi } from "vitest";
import {
	catalogRequest,
	toMediaItem,
	toMediaStreams,
	type CatalogItem,
} from "@/lib/catalog";
import {
	authenticateByName,
	fetchDetailData,
	fetchHomeData,
	getEpisodes,
	getInitialSeason,
	getPlaybackInfo,
	getPlaybackMarkers,
	getPlaybackSource,
	waitForStoredDetailTracks,
	catalogImage,
	getTrickplayInfo,
	primeArtworkTicket,
	trickplayPreview,
	type MediaSource,
} from "@/lib/media-api";

const session = { token: "opaque-token", userId: "user-1", username: "Alex" };
const chromeOnWindows =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36";

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("catalog client", () => {
	it("refreshes pending track metadata through the stored header only", async () => {
		vi.useFakeTimers();
		try {
			const fetchMock = vi
				.spyOn(globalThis, "fetch")
				.mockResolvedValueOnce(Response.json({ playbackSourcePending: true }))
				.mockResolvedValueOnce(
					Response.json({ playbackSource: { id: "stored", streams: [] } }),
				);
			const tracks = waitForStoredDetailTracks(
				session,
				"movie/1",
				new AbortController().signal,
			);
			expect(fetchMock).toHaveBeenCalledTimes(0);
			await vi.advanceTimersByTimeAsync(5000);
			expect((await tracks)?.Id).toBe("stored");
			expect(fetchMock).toHaveBeenCalledTimes(2);
			for (const [url] of fetchMock.mock.calls)
				expect(String(url)).toContain(
					"/api/catalog/items/movie%2F1/detail?section=header",
				);
		} finally {
			vi.useRealTimers();
		}
	});

	it("stops waiting when the viewer leaves the detail page", async () => {
		const controller = new AbortController();
		const fetchMock = vi.spyOn(globalThis, "fetch");
		const tracks = waitForStoredDetailTracks(
			session,
			"movie-1",
			controller.signal,
		);
		controller.abort();
		await expect(tracks).rejects.toMatchObject({ name: "AbortError" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("bounds pending checks and leaves probing to a manual retry", async () => {
		vi.useFakeTimers();
		try {
			const fetchMock = vi
				.spyOn(globalThis, "fetch")
				.mockImplementation(async () =>
					Response.json({ playbackSourcePending: true }),
				);
			const tracks = waitForStoredDetailTracks(
				session,
				"movie-1",
				new AbortController().signal,
			);
			await vi.advanceTimersByTimeAsync(60000);
			expect(await tracks).toBeUndefined();
			expect(fetchMock).toHaveBeenCalledTimes(3);
			expect(
				fetchMock.mock.calls.every(
					([url]) => !String(url).includes("/api/playback/"),
				),
			).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});

	it("preserves lyric stream kinds separately from subtitle streams", () => {
		const streams = toMediaStreams([
			{ codec_type: "subtitle", kind: "lyrics" },
			{ codec_type: "subtitle", kind: "subtitle" },
		]);

		expect(streams[0]?.Kind).toBe("lyrics");
		expect(streams[1]?.Kind).toBe("subtitle");
	});

	it("uses a stable direct artwork URL for the session capability", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({ ticket: "artwork-ticket", expiresIn: 604800 }),
				{
					status: 200,
				},
			),
		);
		const browserSession = { token: "", userId: "user-1", username: "Alex" };
		vi
			.spyOn(document, "cookie", "get")
			.mockReturnValue(`userId=${browserSession.userId}`);

		await primeArtworkTicket(browserSession);
		const first = catalogImage(
			"/api/catalog/items/movie-1/images/Primary?language=en&v=version-1",
		);
		await primeArtworkTicket(browserSession);
		const second = catalogImage(
			"/api/catalog/items/movie-1/images/Primary?language=en&v=version-1",
		);

		expect(first?.src).toBe(second?.src);
		expect(first?.src).toContain("/api/catalog/items/movie-1/images/Primary");
		expect(first?.src).toContain("access=artwork-ticket");
		expect(first?.src).not.toContain("/api/artwork/");
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("loads full metadata for featured hero items while keeping other home sections compact", async () => {
		const featuredRequests: URL[] = [];
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (input) => {
				const url = String(input);
				const parsed = new URL(url);
				if (parsed.pathname === "/api/catalog/home") {
					if (parsed.searchParams.get("section") === "featured") {
						featuredRequests.push(parsed);
						return new Response(
							JSON.stringify({
								latestItems: [
									{
										id: "hero-1",
										libraryId: "movies",
										type: "movie",
										name: "Hero Movie",
										metadata: {
											title: "Hero Movie",
											overview: "Hero synopsis",
											images: {
												Backdrop: { url: "/backdrop" },
												Logo: { url: "/logo" },
											},
										},
									},
								],
							}),
							{ status: 200 },
						);
					}
					return new Response(JSON.stringify({}), { status: 200 });
				}
				if (parsed.pathname === "/api/catalog/libraries") {
					return new Response(JSON.stringify({ libraries: [] }), { status: 200 });
				}
				return new Response(null, { status: 404 });
			});

		const data = await fetchHomeData(session);

		expect(data.latestItems[0]).toMatchObject({
			Overview: "Hero synopsis",
			ImageTags: { Logo: "/logo" },
			BackdropImageTags: ["/backdrop"],
		});
		const homeRequests = fetchMock.mock.calls
			.map(([input]) => new URL(String(input)))
			.filter((url) => url.pathname === "/api/catalog/home");
		expect(featuredRequests).toHaveLength(1);
		expect(featuredRequests[0].searchParams.get("limit")).toBe("25");
		expect(
			homeRequests
				.filter((url) => url.searchParams.get("section") === "featured")
				.every((url) => url.searchParams.get("view") === "full"),
		).toBe(true);
		expect(
			homeRequests
				.filter((url) => url.searchParams.get("section") !== "featured")
				.every((url) => url.searchParams.get("view") === "card"),
		).toBe(true);
	});

	it("loads episode descriptions from the full detail projection", async () => {
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (input) => {
				const url = String(input);
				if (url.includes("section=header")) {
					return new Response(
						JSON.stringify({
							item: {
								id: "series-1",
								libraryId: "shows",
								type: "series",
								name: "Example Show",
								metadata: { title: "Example Show" },
							},
							seasons: [
								{
									id: "season-1",
									libraryId: "shows",
									type: "season",
									name: "Season 1",
									seasonNumber: 1,
									metadata: { title: "Season 1" },
								},
							],
						}),
						{ status: 200 },
					);
				}
				if (url.includes("section=episodes")) {
					const page = new URL(url).searchParams.get("page");
					return new Response(
						JSON.stringify({
							episodes: [
								{
									id: page === "2" ? "episode-2" : "episode-1",
									libraryId: "shows",
									type: "episode",
									name: page === "2" ? "Episode 2" : "Episode 1",
									seasonId: "season-1",
									seasonNumber: 1,
									episodeNumber: page === "2" ? 2 : 1,
									metadata:
										page === "2"
											? { title: "Episode 2", description: "Fallback description" }
											: { title: "Episode 1", overview: "Localized overview" },
								},
							],
							total: 41,
						}),
						{ status: 200 },
					);
				}
				if (url.includes("section=similar")) {
					return new Response(JSON.stringify({ similar: [] }), { status: 200 });
				}
				if (url.includes("section=credits")) {
					return new Response(JSON.stringify({ credits: { cast: [], crew: [] } }), {
						status: 200,
					});
				}
				return new Response(null, { status: 404 });
			});

		const data = await fetchDetailData(session, "series-1");

		expect(data.episodes.map((episode) => episode.Overview)).toEqual([
			"Localized overview",
			"Fallback description",
		]);
		const episodeRequests = fetchMock.mock.calls
			.map(([input]) => String(input))
			.filter((url) => url.includes("section=episodes"));
		expect(episodeRequests).toHaveLength(2);
		expect(episodeRequests.every((url) => url.includes("view=full"))).toBe(true);
		expect(episodeRequests.some((url) => url.includes("page=2"))).toBe(true);
	});

	it("loads switched-season episodes with full metadata", async () => {
		const seasonId = "season-switched-full";
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (input) => {
				const url = new URL(String(input));
				if (url.pathname === `/api/catalog/items/${seasonId}`) {
					return new Response(
						JSON.stringify({
							id: seasonId,
							libraryId: "shows",
							type: "season",
							name: "Season 2",
							seasonNumber: 2,
							metadata: { title: "Season 2" },
						}),
						{ status: 200 },
					);
				}
				if (
					url.pathname === "/api/catalog/items" &&
					url.searchParams.get("parentId") === seasonId
				) {
					return new Response(
						JSON.stringify({
							items: [
								{
									id: "episode-switched-full",
									libraryId: "shows",
									type: "episode",
									name: "Second Season Premiere",
									seasonId,
									seasonNumber: 2,
									episodeNumber: 1,
									metadata: {
										title: "Second Season Premiere",
										overview: "Second season overview",
									},
								},
							],
						}),
						{ status: 200 },
					);
				}
				return new Response(null, { status: 404 });
			});

		const episodes = await getEpisodes(session, "series-1", seasonId);

		expect(episodes[0]?.Overview).toBe("Second season overview");
		const childrenRequest = fetchMock.mock.calls
			.map(([input]) => new URL(String(input)))
			.find(
				(url) =>
					url.pathname === "/api/catalog/items" &&
					url.searchParams.get("parentId") === seasonId,
			);
		expect(childrenRequest?.searchParams.get("view")).toBe("full");
	});

	it("loads every child across catalog pages", async () => {
		const seasonId = "season-many-episodes";
		const allEpisodes = Array.from({ length: 250 }, (_, index) => ({
			id: `episode-${index + 1}`,
			libraryId: "shows",
			type: "episode",
			name: `Episode ${index + 1}`,
			seasonId,
			episodeNumber: index + 1,
			metadata: { title: `Episode ${index + 1}` },
		}));
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation((input) => {
				const url = new URL(String(input));
				if (url.pathname === `/api/catalog/items/${seasonId}`) {
					return Promise.resolve(
						new Response(
							JSON.stringify({
								id: seasonId,
								libraryId: "shows",
								type: "season",
								name: "Season 1",
								metadata: { title: "Season 1" },
							}),
							{ status: 200 },
						),
					);
				}
				if (
					url.pathname === "/api/catalog/items" &&
					url.searchParams.get("parentId") === seasonId
				) {
					const page = Number(url.searchParams.get("page"));
					const pageSize = Number(url.searchParams.get("pageSize"));
					const offset = (page - 1) * pageSize;
					return Promise.resolve(
						new Response(
							JSON.stringify({
								items: allEpisodes.slice(offset, offset + pageSize),
								page,
								pageSize,
								total: allEpisodes.length,
							}),
							{ status: 200 },
						),
					);
				}
				return Promise.resolve(new Response(null, { status: 404 }));
			});

		const episodes = await getEpisodes(session, "series-1", seasonId);
		const childRequests = fetchMock.mock.calls
			.map(([input]) => new URL(String(input)))
			.filter(
				(url) =>
					url.pathname === "/api/catalog/items" &&
					url.searchParams.get("parentId") === seasonId,
			);

		expect(episodes).toHaveLength(250);
		expect(episodes[0]?.Id).toBe("episode-1");
		expect(episodes[249]?.Id).toBe("episode-250");
		expect(childRequests.map((url) => url.searchParams.get("page"))).toEqual([
			"1",
			"2",
			"3",
		]);
		expect(
			childRequests.every((url) => url.searchParams.get("pageSize") === "100"),
		).toBe(true);
	});

	it("loads source-specific intro and outro markers from the Orchestrator", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					segments: [
						{ type: "intro", startSeconds: 5, endSeconds: 35 },
						{ type: "outro", startSeconds: 1200, endSeconds: 1260 },
					],
				}),
				{ status: 200 },
			),
		);
		await expect(
			getPlaybackMarkers(session, "episode-1", "source-1"),
		).resolves.toEqual({
			intro: { start: 5, end: 35 },
			outro: { start: 1200, end: 1260 },
		});
		expect(fetch).toHaveBeenCalledWith(
			expect.stringContaining(
				"/api/playback/items/episode-1/segments?sourceId=source-1",
			),
			expect.any(Object),
		);
	});

	it("maps catalog metadata, state, and canonical artwork", () => {
		const item = toMediaItem({
			id: "movie-1",
			libraryId: "movies",
			type: "movie",
			name: "Fallback",
			metadata: {
				title: "Dune",
				officialRating: "PG-13",
				runtimeMinutes: 155,
				images: {
					Primary: {
						url: "/api/catalog/items/movie-1/images/Primary?language=en",
					},
					Backdrop: {
						url: "/api/catalog/items/movie-1/images/Backdrop?language=en",
					},
				},
			},
			userState: {
				favorite: true,
				played: false,
				unplayedItemCount: 3,
				playCount: 2,
				durationSeconds: 120,
				lastPlayedAt: "2026-07-26T00:00:00Z",
				positionSeconds: 42,
			},
		} satisfies CatalogItem);

		expect(item.Name).toBe("Dune");
		expect(item.ImageTags).toEqual({
			Primary: "/api/catalog/items/movie-1/images/Primary?language=en",
			Logo: undefined,
		});
		expect(item.BackdropImageTags).toEqual([
			"/api/catalog/items/movie-1/images/Backdrop?language=en",
		]);
		expect(item.UserData?.PlaybackPositionTicks).toBe(420_000_000);
		expect(item.OfficialRating).toBe("PG-13");
		expect(item.UserData).toMatchObject({
			UnplayedItemCount: 3,
			PlayCount: 2,
			DurationSeconds: 120,
			LastPlayedAt: "2026-07-26T00:00:00Z",
		});
	});

	it("maps artist follow state into the web media model", () => {
		const item = toMediaItem({
			id: "artist-1",
			libraryId: "music",
			type: "artist",
			name: "Artist One",
			metadata: {},
			userState: { following: true },
		} satisfies CatalogItem);

		expect(item.Type).toBe("MusicArtist");
		expect(item.UserData?.IsFollowing).toBe(true);
	});

	it("preserves and deduplicates music artist credits", () => {
		const item = toMediaItem({
			id: "track-1",
			libraryId: "music",
			artistId: "artist-main",
			type: "track",
			name: "Track",
			metadata: {
				artists: [
					{ id: "artist-main", name: "Main Artist", joinPhrase: "×" },
					{ name: "Guest Artist" },
				],
				contributingArtists: [
					{
						id: "artist-guest",
						name: "Guest Artist",
						joinPhrase: " & ",
					},
					{ id: "artist-third", name: "Third Artist", joinPhrase: "" },
				],
			},
		} satisfies CatalogItem);

		expect(item.ArtistCredits).toEqual([
			{ Id: "artist-main", Name: "Main Artist", JoinPhrase: "×" },
			{ Id: "artist-guest", Name: "Guest Artist", JoinPhrase: " & " },
			{ Id: "artist-third", Name: "Third Artist", JoinPhrase: "" },
		]);
	});

	it("derives the production year from the metadata date", () => {
		const item = toMediaItem({
			id: "series-1",
			libraryId: "shows",
			type: "series",
			name: "Example Show",
			metadata: { date: "2026-04-01" },
		} satisfies CatalogItem);

		expect(item.ProductionYear).toBe(2026);
	});

	it("maps separate cast and crew credits with authenticated portrait paths", () => {
		const item = toMediaItem({
			id: "movie-1",
			libraryId: "movies",
			type: "movie",
			name: "Fallback",
			metadata: {
				credits: {
					cast: [
						{
							id: "person-1",
							name: "Actor",
							character: "Lead",
							image: {
								url: "/api/catalog/items/movie-1/people/person-1/image",
								blurHash: "hash",
							},
						},
					],
					crew: [
						{
							id: "person-2",
							name: "Director",
							job: "Director",
							department: "Directing",
						},
					],
				},
			},
		} satisfies CatalogItem);

		expect(item.People).toEqual([
			expect.objectContaining({
				Id: "person-1",
				Name: "Actor",
				Role: "Lead",
				CreditType: "cast",
				PrimaryImageTag: "/api/catalog/items/movie-1/people/person-1/image",
			}),
			expect.objectContaining({
				Id: "person-2",
				Name: "Director",
				Role: "Director",
				Type: "Directing",
				CreditType: "crew",
			}),
		]);
	});

	it("maps URL-based TVDB trailers into remote trailers", () => {
		const item = toMediaItem({
			id: "series-1",
			libraryId: "shows",
			type: "series",
			name: "Fallback",
			metadata: {
				title: "Example Show",
				trailers: [
					{
						id: 123,
						language: "eng",
						name: "Official trailer",
						url: "https://www.youtube.com/watch?v=tvdb-trailer",
						runtime: 120,
					},
				],
			},
		} satisfies CatalogItem);

		expect(item.RemoteTrailers).toEqual([
			{ Url: "https://www.youtube.com/watch?v=tvdb-trailer" },
		]);
	});

	it("restores a missing YouTube trailer URL from its video key", () => {
		const item = toMediaItem({
			id: "movie-1",
			libraryId: "movies",
			type: "movie",
			name: "Example Movie",
			metadata: {
				trailers: [{ provider: "YouTube", videoId: "youtube-trailer" }],
			},
		} satisfies CatalogItem);

		expect(item.RemoteTrailers).toEqual([
			{ Url: "https://www.youtube.com/watch?v=youtube-trailer" },
		]);
	});

	it("prefers season 1 over specials when opening a series", () => {
		const seasons = [
			toMediaItem({
				id: "specials",
				libraryId: "shows",
				type: "season",
				name: "Specials",
				seasonNumber: 0,
				metadata: {},
			} satisfies CatalogItem),
			toMediaItem({
				id: "season-1",
				libraryId: "shows",
				type: "season",
				name: "Season 1",
				seasonNumber: 1,
				metadata: {},
			} satisfies CatalogItem),
		];

		expect(
			getInitialSeason({ Id: "series", Name: "Example", Type: "Series" }, seasons)
				?.Id,
		).toBe("season-1");
	});

	it("uses a Bearer token for catalog requests", async () => {
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(
				new Response(JSON.stringify({ libraries: [] }), { status: 200 }),
			);
		await catalogRequest(session, "/api/catalog/libraries");
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining("/api/catalog/libraries"),
			expect.objectContaining({
				headers: expect.objectContaining({
					Authorization: "Bearer opaque-token",
				}),
			}),
		);
	});

	it("sends JSON credentials to the account login endpoint", async () => {
		vi.spyOn(navigator, "userAgent", "get").mockReturnValue(chromeOnWindows);
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					user: { id: "u", username: "alex" },
				}),
				{ status: 200 },
			),
		);
		await authenticateByName(" alex ", "password-123");
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining("/api/auth/browser-login"),
			expect.objectContaining({
				method: "POST",
			}),
		);
		const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
		expect(body).toMatchObject({ username: "alex", password: "password-123" });
		expect(body.device).toMatchObject({
			deviceType: "browser",
			clientName: "ZenStream Web",
			browser: "Chrome",
			operatingSystem: "Windows",
			deviceName: "Chrome on Windows",
		});
	});

	it("negotiates playback through the catalog playback endpoint", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					mode: "direct",
					url: "/api/playback/items/movie-1/stream",
					source: { id: "source-1", container: "mp4", streams: [] },
				}),
				{ status: 200 },
			),
		);
		const playback = await getPlaybackInfo(session, "movie-1");
		expect(playback.source?.mode).toBe("direct");
		expect(playback.source?.url).toContain("/api/playback/items/movie-1/stream");
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining("/api/playback/items/movie-1/negotiate"),
			expect.objectContaining({ method: "POST" }),
		);
	});

	it("uses the packaged Desktop identity for login and playback with the existing device key", async () => {
		vi.spyOn(navigator, "userAgent", "get").mockReturnValue(chromeOnWindows);
		const resolveDeviceId = vi.fn().mockResolvedValue("existing-desktop-id");
		vi.stubGlobal("zenstreamDesktop", {
			build: { desktopVersion: "1.13.0-rc.4", platform: "win32" },
			resolveDeviceId,
		});
		let rendererDeviceId = "existing-desktop-id";
		const readStorage = Storage.prototype.getItem;
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
			this: Storage,
			key,
		) {
			return key === "zenstream.device-id"
				? rendererDeviceId
				: readStorage.call(this, key);
		});
		const writeStorage = vi.spyOn(Storage.prototype, "setItem");
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(
				Response.json({ user: { id: "u", username: "alex" } }),
			)
			.mockResolvedValueOnce(
				Response.json({
					mode: "direct",
					url: "/api/playback/items/movie-1/stream",
					source: { id: "source-1", container: "mp4", streams: [] },
				}),
			);

		await authenticateByName("alex", "password-123");
		rendererDeviceId = "new-loopback-origin";
		await getPlaybackInfo(session, "movie-1");

		expect(resolveDeviceId).toHaveBeenNthCalledWith(1, "existing-desktop-id");
		expect(resolveDeviceId).toHaveBeenNthCalledWith(2, "new-loopback-origin");
		expect(writeStorage).toHaveBeenCalledWith(
			"zenstream.device-id",
			"existing-desktop-id",
		);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		for (const [, init] of fetchMock.mock.calls) {
			const { device } = JSON.parse(String(init?.body));
			expect(device).toEqual({
				deviceId: "existing-desktop-id",
				deviceType: "desktop",
				deviceName: "ZenStream Desktop",
				clientName: "ZenStream Desktop",
				clientVersion: "1.13.0-rc.4",
				operatingSystem: "Windows",
			});
		}
	});

	it("loads playback source metadata without negotiating playback", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					id: "source-1",
					streams: [{ index: 2, codec_type: "audio" }],
				}),
				{ status: 200 },
			),
		);
		const source = await getPlaybackSource(session, "movie-1");
		expect(source.Id).toBe("source-1");
		expect(source.MediaStreams).toHaveLength(1);
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining("/api/playback/items/movie-1/source"),
			expect.objectContaining({
				headers: expect.objectContaining({ Authorization: "Bearer opaque-token" }),
			}),
		);
		expect(fetchMock).not.toHaveBeenCalledWith(
			expect.stringContaining("/negotiate"),
			expect.anything(),
		);
	});

	it("loads ready trickplay manifests for the selected playback source", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					state: "ready",
					sourceId: "source-1",
					frameWidth: 320,
					frameHeight: 180,
					intervalSeconds: 5,
					columns: 10,
					rows: 10,
					frameCount: 103,
					sheets: [
						{
							index: 0,
							frameCount: 100,
							url: "/api/playback/trickplay/0.webp?access=ticket",
						},
					],
				}),
				{ status: 200 },
			),
		);

		const trickplay = await getTrickplayInfo(session, "movie-1", "source-1");
		expect(trickplay).toMatchObject({
			frameWidth: 320,
			frameHeight: 180,
			sheets: [{ index: 0 }],
		});
		expect(trickplay?.sheets?.[0]?.url).toMatch(
			/^https?:\/\/.*\/api\/playback\/trickplay\/0\.webp\?access=ticket$/,
		);
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining(
				"/api/playback/items/movie-1/trickplay?sourceId=source-1",
			),
			expect.objectContaining({
				headers: expect.objectContaining({
					Authorization: "Bearer opaque-token",
				}),
			}),
		);
	});

	it("uses the manifest sheet URL and crops the requested timeline frame", () => {
		const source: MediaSource = {
			Id: "source-1",
			Trickplay: {
				"320": {
					state: "ready",
					frameWidth: 320,
					frameHeight: 180,
					intervalSeconds: 5,
					columns: 2,
					rows: 2,
					frameCount: 7,
					sheets: [
						{ index: 0, url: "/trickplay/0.webp?access=ticket" },
						{ index: 1, url: "/trickplay/1.webp?access=ticket" },
					],
				},
			},
		};

		expect(trickplayPreview(session, "movie-1", source, 22)).toEqual({
			url: "/trickplay/1.webp?access=ticket",
			width: 320,
			height: 180,
			tileIndex: 1,
			cellX: 0,
			cellY: 0,
			columns: 2,
			rows: 2,
		});
		expect(trickplayPreview(session, "movie-1", source, 35)).toBeNull();
	});
});
