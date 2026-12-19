import { afterEach, describe, expect, it, vi } from "vitest";
import {
	artworkVariantUrl,
	changeAccountPassword,
	fetchArtistData,
	fetchHomeData,
	getAudioLyrics,
	getPlaybackInfo,
	getSearchItems,
	getSearchPage,
	refreshPlaybackAccess,
} from "@/lib/media-api";

const session = { token: "bearer-token", userId: "user-1", username: "Alex" };

afterEach(() => {
	vi.restoreAllMocks();
});

describe("changeAccountPassword", () => {
	it("posts the authenticated password payload and accepts 204", async () => {
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(new Response(null, { status: 204 }));

		await changeAccountPassword(
			session,
			"current-password",
			"new-password",
			"new-password",
		);

		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining("/api/account/password"),
			expect.objectContaining({
				method: "POST",
				credentials: "include",
				headers: expect.objectContaining({
					Accept: "application/json",
					Authorization: "Bearer bearer-token",
					"Content-Type": "application/json",
				}),
				body: JSON.stringify({
					currentPassword: "current-password",
					newPassword: "new-password",
					confirmNewPassword: "new-password",
				}),
			}),
		);
	});
});

describe("Home recommendations", () => {
	it("treats the optional recommendation section as empty when an older server rejects it", async () => {
		const userSession = { ...session, userId: "home-optional-recommendations" };
		const requestedUrls: string[] = [];
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (input) => {
				const url = String(input);
				requestedUrls.push(url);
				if (url.includes("section=recommendations"))
					return new Response(null, { status: 404 });
				if (url.includes("section=featured"))
					return Response.json({ latestItems: [] });
				if (url.includes("section=continueWatching"))
					return Response.json({ continueWatching: [] });
				if (url.includes("section=nextUp")) return Response.json({ nextUp: [] });
				if (url.includes("section=derived")) return Response.json({});
				if (url.endsWith("/api/catalog/libraries"))
					return Response.json({ libraries: [] });
				return new Response(null, { status: 404 });
			});

		const result = await fetchHomeData(userSession);

		expect(
			requestedUrls.some((url) => url.includes("section=recommendations")),
		).toBe(true);
		expect(result.recommendations).toEqual([]);
		expect(fetchMock).toHaveBeenCalled();
	});
});

it("keeps the requested resume time and worker segment start separate", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		Response.json({
			mode: "video-transcode",
			source: { id: "source-1" },
			sessionId: "worker",
			url: "/api/playback/sessions/worker/master.m3u8",
			startPositionSeconds: 31.99,
			actualStartPositionSeconds: 28,
			durationSeconds: 96,
		}),
	);

	const { source } = await getPlaybackInfo(session, "episode-1", {
		startPositionSeconds: 31.99,
	});
	expect(source).toMatchObject({
		startPositionSeconds: 31.99,
		actualStartPositionSeconds: 28,
		durationSeconds: 96,
	});
});

describe("video quality negotiation wire", () => {
	it("serializes a chosen profile only when supplied and exposes its acknowledgement", async () => {
		const fetch = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (_input, init) => {
				const request = JSON.parse(String(init?.body));
				return Response.json({
					mode: "video-transcode",
					source: { id: "source-7", streams: [] },
					url: "/playlist.m3u8",
					audioStreamId: 0,
					transport: "hls",
					videoStreamingProfile: request.videoStreamingProfile,
				});
			});
		const result = await getPlaybackInfo(session, "movie", {
			sourceId: "source-7",
			audioStreamId: 0,
			videoStreamingProfile: "video-480p-v1",
		});
		expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
			sourceId: "source-7",
			audioStreamId: 0,
			videoStreamingProfile: "video-480p-v1",
		});
		expect(result).toMatchObject({
			videoStreamingProfile: "video-480p-v1",
			audioStreamId: 0,
			transport: "hls",
		});
		await getPlaybackInfo(session, "movie", { maxStreamingBitrate: 4_000_000 });
		expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).not.toHaveProperty(
			"videoStreamingProfile",
		);
	});
});

describe("playback lease renewal", () => {
	it("refreshes login credentials and retries lease renewal without rotating its handle", async () => {
		let accessRequests = 0;
		let refreshRequests = 0;
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async (input) => {
				const url = String(input);
				if (url.endsWith("/api/auth/refresh")) {
					refreshRequests += 1;
					return new Response(null, { status: 200 });
				}
				if (url.endsWith("/api/playback/items/episode-1/access")) {
					accessRequests += 1;
					if (accessRequests === 1) return new Response(null, { status: 401 });
					return new Response(
						JSON.stringify({
							playbackAccessMode: "lease-v1",
							expiresIn: 900,
							expiresAt: "2026-09-28T12:00:00+00:00",
						}),
						{ status: 200, headers: { "Content-Type": "application/json" } },
					);
				}
				return new Response(null, { status: 404 });
			});

		await expect(
			refreshPlaybackAccess(
				session,
				"episode-1",
				"source-1",
				"worker-1",
				"lease-v1",
				"pl1_opaque",
			),
		).resolves.toMatchObject({
			playbackAccessMode: "lease-v1",
			expiresIn: 900,
			expiresAt: "2026-09-28T12:00:00+00:00",
			ticket: undefined,
		});

		expect(accessRequests).toBe(2);
		expect(refreshRequests).toBe(1);
		const accessBodies = fetchMock.mock.calls
			.filter(([input]) =>
				String(input).endsWith("/api/playback/items/episode-1/access"),
			)
			.map(([, init]) => JSON.parse(String(init?.body)));
		expect(accessBodies).toHaveLength(2);
		for (const body of accessBodies) {
			expect(body).toMatchObject({
				sourceId: "source-1",
				sessionId: "worker-1",
				playbackAccessMode: "lease-v1",
				playbackLeaseToken: "pl1_opaque",
			});
		}
	});
});

describe("artwork variant URLs", () => {
	it("preserves the source version and access parameters", () => {
		const url = artworkVariantUrl(
			"https://server.test/api/catalog/items/movie/images/Primary?language=en&v=revision-1&access=ticket",
			320,
		);
		const parsed = new URL(url);

		expect(parsed.searchParams.get("language")).toBe("en");
		expect(parsed.searchParams.get("v")).toBe("revision-1");
		expect(parsed.searchParams.get("access")).toBe("ticket");
		expect(parsed.searchParams.get("w")).toBe("320");
		expect(parsed.searchParams.get("av")).toBeNull();
	});
});

describe("search pagination requests", () => {
	it("includes page, page size, and card view in result requests", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					items: [],
					total: 41,
					page: 2,
					pageSize: 20,
					facets: { all: 41, movie: 10, series: 31 },
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);

		await expect(
			getSearchPage(session, "paged-search", { page: 2, pageSize: 20 }),
		).resolves.toMatchObject({
			items: [],
			total: 41,
			page: 2,
			pageSize: 20,
			facets: { all: 41, movie: 10, series: 31 },
		});

		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining(
				"/api/catalog/search?query=paged-search&page=2&pageSize=20&view=card",
			),
			expect.anything(),
		);
	});

	it("sends the selected server-side type filter", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					items: [],
					total: 3,
					page: 1,
					pageSize: 20,
					facets: { all: 41, movie: 10, series: 3 },
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);

		await expect(
			getSearchPage(session, "paged-search", {
				page: 1,
				pageSize: 20,
				type: "series",
			}),
		).resolves.toMatchObject({
			total: 3,
			facets: { all: 41, series: 3 },
		});

		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining(
				"/api/catalog/search?query=paged-search&page=1&pageSize=20&view=card&type=series",
			),
			expect.anything(),
		);
	});

	it("uses one eight-item request for overlay search results", async () => {
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(
				new Response(
					JSON.stringify({ items: [], total: 41, page: 1, pageSize: 8 }),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				),
			);

		await getSearchItems(session, "overlay-search", { limit: 8 });

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining(
				"/api/catalog/search?query=overlay-search&page=1&pageSize=8&view=card",
			),
			expect.anything(),
		);
	});
});

describe("audio lyrics requests", () => {
	it("converts timed lyric payloads and forwards the abort signal", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					trackId: "track-1",
					lyrics: {
						source: "netease",
						timed: true,
						language: null,
						lines: [
							{ text: "First", startSeconds: 1.25, endSeconds: 3.5 },
							{ text: "", startSeconds: 3.5, endSeconds: 4 },
						],
					},
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);
		const controller = new AbortController();

		await expect(
			getAudioLyrics(session, "track-1", controller.signal),
		).resolves.toEqual({
			source: "netease",
			timed: true,
			language: null,
			lines: [{ text: "First", startSeconds: 1.25, endSeconds: 3.5 }],
		});
		const [url, init] = fetchMock.mock.calls[0] ?? [];
		expect(String(url)).toContain(
			"/api/playback/items/track-1/lyrics?fallback=netease",
		);
		expect((init as RequestInit | undefined)?.signal).toBeDefined();
		expect((init as RequestInit | undefined)?.signal?.aborted).toBe(false);
	});

	it("keeps lyric subtitle streams out of the normal subtitle list", async () => {
		const { playbackStreams } = await import("@/lib/media-api");
		const result = playbackStreams({
			source: {
				MediaStreams: [
					{ Type: "Subtitle", Kind: "lyrics" },
					{ Type: "Subtitle", Kind: "subtitle" },
				],
			},
		});

		expect(result.subtitles).toHaveLength(1);
		expect(result.subtitles[0]?.Kind).toBe("subtitle");
		expect(result.lyrics).toHaveLength(1);
		expect(result.lyrics?.[0]?.Kind).toBe("lyrics");
	});
});

describe("audio artist requests", () => {
	it("converts credited tracks, appearances, and related artists", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					artist: {
						id: "artist-expanded",
						libraryId: "music-library",
						type: "artist",
						name: "Featured Artist",
						metadata: { title: "Featured Artist" },
					},
					albums: [],
					tracks: [
						{
							id: "track-1",
							libraryId: "music-library",
							type: "track",
							name: "Track 1",
							artistCredits: [
								{ id: "artist-expanded", name: "Featured Artist" },
								{ name: "Unindexed Artist" },
							],
							metadata: {
								title: "Track 1",
								artists: [
									{ id: "mb-featured", name: "Featured Artist" },
									{ id: "mb-unindexed", name: "Unindexed Artist" },
								],
							},
						},
					],
					appearsIn: [
						{
							id: "album-1",
							libraryId: "music-library",
							type: "release",
							name: "Album 1",
							metadata: { title: "Album 1", albumType: "Album" },
						},
					],
					relatedArtists: [
						{
							id: "artist-related",
							libraryId: "music-library",
							type: "artist",
							name: "Related Artist",
							metadata: { title: "Related Artist" },
						},
					],
					catalogGeneration: 7,
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);

		await expect(
			fetchArtistData(session, "artist-expanded"),
		).resolves.toMatchObject({
			artist: { Id: "artist-expanded", Type: "MusicArtist" },
			tracks: [
				{
					Id: "track-1",
					Type: "Audio",
					ArtistCredits: [
						{ Id: "artist-expanded", Name: "Featured Artist" },
						{ Name: "Unindexed Artist" },
					],
				},
			],
			appearsIn: [{ Id: "album-1", Type: "MusicAlbum" }],
			relatedArtists: [{ Id: "artist-related", Type: "MusicArtist" }],
			catalogGeneration: 7,
		});
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining("/api/catalog/music/artists/artist-expanded"),
			expect.anything(),
		);
	});
});
