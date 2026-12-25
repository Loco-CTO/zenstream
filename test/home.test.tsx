import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/page";
import { ProgressProvider } from "@/components/status/progress-indicator";
import { startCatalogEvents } from "@/lib/catalog-events";
import * as jellyfin from "@/lib/media-api";
import * as session from "@/lib/session";

// Shell fixtures use synthetic sessions; SyncPlay suites cover transport recovery.
vi.mock("@/lib/syncplay", async () => {
	const actual =
		await vi.importActual<typeof import("@/lib/syncplay")>("@/lib/syncplay");
	return {
		...actual,
		SyncplayProvider: ({
			children,
		}: Parameters<typeof actual.SyncplayProvider>[0]) => children,
	};
});

describe("home screen", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		// Other shell reads must not authenticate these fake sessions with a real server.
		vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async () => new Response("{}"));
		vi
			.spyOn(jellyfin, "validateBrowserSession")
			.mockImplementation(async (value) => value);
	});

	it("shows login when no session exists", async () => {
		vi.spyOn(session, "getAuthSession").mockReturnValue(null);

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		expect(
			await screen.findByRole("heading", { name: /welcome back/i }),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /login/i })).toHaveClass(
			"bg-white",
			"text-black",
		);
		expect(
			screen.getByRole("button", { name: /login/i }).className,
		).not.toContain("bg-gradient");
	});

	it("validates a restored session before loading authenticated data", async () => {
		const hinted = { token: "", userId: "user", username: "Alex" };
		vi.spyOn(session, "getAuthSession").mockReturnValue(hinted);
		const validate = vi
			.spyOn(jellyfin, "validateBrowserSession")
			.mockResolvedValue(null);
		const fetchHomeData = vi.spyOn(jellyfin, "fetchHomeData");

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		expect(
			await screen.findByRole("heading", { name: /welcome back/i }),
		).toBeInTheDocument();
		expect(validate).toHaveBeenCalledWith(hinted);
		expect(fetchHomeData).not.toHaveBeenCalled();
	});

	it("restores an administrator session without a Web identity hint", async () => {
		const verified = {
			token: "",
			userId: "owner",
			username: "Owner",
			canAdminister: true,
		};
		vi.spyOn(session, "getAuthSession").mockReturnValue(null);
		const validate = vi
			.spyOn(jellyfin, "validateBrowserSession")
			.mockResolvedValue(verified);
		const fetchHomeData = vi.spyOn(jellyfin, "fetchHomeData");

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		await waitFor(() => expect(fetchHomeData).toHaveBeenCalled());
		expect(validate).toHaveBeenCalledWith(null);
	});

	it("shows a retryable bootstrap error without mounting authenticated services", async () => {
		vi.spyOn(session, "getAuthSession").mockReturnValue({
			token: "",
			userId: "user",
			username: "Alex",
		});
		vi
			.spyOn(jellyfin, "validateBrowserSession")
			.mockRejectedValue(new Error("Orchestrator unavailable"));
		const fetchHomeData = vi.spyOn(jellyfin, "fetchHomeData");

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		expect(
			await screen.findByRole("heading", {
				name: "Could not connect to ZenStream",
			}),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
		expect(fetchHomeData).not.toHaveBeenCalled();
	});

	it("loads and renders populated home rows", async () => {
		vi.spyOn(session, "getAuthSession").mockReturnValue({
			token: "token",
			userId: "user",
			username: "Alex",
		});
		vi.spyOn(jellyfin, "fetchHomeData").mockResolvedValue({
			latestItems: [
				item("latest-1", "Latest Feature"),
				item("latest-2", "Second Feature"),
			],
			newlyAdded: [
				{
					libraryId: "anime",
					libraryName: "Anime",
					items: [item("added-1", "Newly Added Movie")],
				},
			],
			libraryRows: [
				{
					libraryId: "anime",
					libraryName: "Anime",
					titleKey: "newlyAddedOn",
					stackEpisodes: true,
					items: [item("added-1", "Newly Added Movie")],
				},
				{
					libraryId: "anime",
					libraryName: "Anime",
					titleKey: "topRated",
					items: [item("top-1", "Top Rated")],
				},
				{
					libraryId: "music-first",
					libraryName: "Music First",
					titleKey: "newlyAddedOn",
					variant: "square",
					items: [item("music-first-1", "First Album", "MusicAlbum")],
				},
				{
					libraryId: "music-second",
					libraryName: "Music Second",
					titleKey: "newlyAddedOn",
					variant: "square",
					items: [item("music-second-1", "Second Album", "MusicAlbum")],
				},
			],
			continueWatching: [item("resume-1", "Resume Show")],
			nextUp: [item("next-1", "Next Episode")],
			recommendations: [item("recommendation-1", "Recommended Movie")],
			topRated: [item("top-1", "Top Rated")],
			newReleases: [item("new-1", "New Release")],
			movies: [item("movie-1", "Movie")],
			myList: [item("list-1", "Favorite")],
			favoriteMusic: [
				item("favorite-artist", "Favorite Artist", "MusicArtist"),
				item("favorite-album", "Favorite Album", "MusicAlbum"),
				item("favorite-track", "Favorite Track", "Audio"),
			],
			recentlyPlayed: [item("recent-1", "Recently Played Title")],
			audioRows: [
				{
					key: "newAlbums",
					titleKey: "newAlbums",
					variant: "square",
					items: [item("legacy-album", "Legacy New Album", "MusicAlbum")],
				},
			],
			genreRows: [{ genre: "Drama", items: [item("drama-1", "Drama Title")] }],
		});

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		expect(
			await screen.findByRole("heading", { name: "Latest Feature" }),
		).toBeInTheDocument();
		const hero = screen.getByRole("region", { name: /featured title/i });
		const heroPlayButton = within(hero).getByRole("button", {
			name: /^play$/i,
		});

		expect(heroPlayButton).toHaveClass("bg-white", "text-black");
		expect(heroPlayButton.className).not.toContain("bg-gradient");
		expect(
			screen.getByRole("button", { name: /show slide 2: second feature/i }),
		).toBeInTheDocument();
		expect(screen.queryByText("New Release")).not.toBeInTheDocument();
		expect(screen.getByText("Newly Added on Anime")).toBeInTheDocument();
		expect(screen.getByText("Newly Added Movie")).toBeInTheDocument();
		expect(screen.getByText("Top Rated on Anime")).toBeInTheDocument();
		expect(screen.getByText("Top Rated")).toBeInTheDocument();
		expect(screen.getByText("Newly Added on Music First")).toBeInTheDocument();
		expect(screen.getByText("First Album")).toBeInTheDocument();
		expect(screen.getByText("Newly Added on Music Second")).toBeInTheDocument();
		expect(screen.getByText("Second Album")).toBeInTheDocument();
		expect(
			within(
				screen.getByText("Newly Added on Anime").closest("section")!,
			).queryByRole("link", { name: /all/i }),
		).not.toBeInTheDocument();
		expect(screen.getByText("Continue watching")).toBeInTheDocument();
		expect(screen.getByText("Next Up")).toBeInTheDocument();
		expect(screen.getByText("Recommended for you")).toBeInTheDocument();
		expect(screen.getByText("Recommended Movie")).toBeInTheDocument();
		expect(screen.getByText("Favorite Music")).toBeInTheDocument();
		expect(screen.getByText("Favorite Artist")).toBeInTheDocument();
		expect(screen.getByText("Favorite Album")).toBeInTheDocument();
		expect(screen.getByText("Favorite Track")).toBeInTheDocument();
		expect(
			screen.getByRole("heading", { name: "Favorites" }),
		).toBeInTheDocument();
		expect(screen.queryByText("My List")).not.toBeInTheDocument();
		expect(screen.queryByText("Recently Played")).not.toBeInTheDocument();
		expect(screen.queryByText("New Albums")).not.toBeInTheDocument();
		expect(screen.queryByText("Recently Played Audio")).not.toBeInTheDocument();
		expect(screen.queryByText("Favorite Audio")).not.toBeInTheDocument();
		expect(screen.getByText("Drama")).toBeInTheDocument();
		expect(screen.getByText("Favorite")).toBeInTheDocument();
		expect(screen.queryByText("Recently Played Title")).not.toBeInTheDocument();
		expect(
			within(
				screen.getByRole("heading", { name: "Favorites" }).closest("section")!,
			).getByRole("link", {
				name: /all/i,
			}),
		).toHaveAttribute("href", "/favorites");

		const sectionHeadings = screen
			.getAllByRole("heading")
			.map((heading) => heading.textContent);
		expect(sectionHeadings.indexOf("Continue watching")).toBeLessThan(
			sectionHeadings.indexOf("Newly Added on Anime"),
		);
		expect(sectionHeadings.indexOf("Next Up")).toBeLessThan(
			sectionHeadings.indexOf("Recommended for you"),
		);
		expect(sectionHeadings.indexOf("Recommended for you")).toBeLessThan(
			sectionHeadings.indexOf("Newly Added on Anime"),
		);
		expect(sectionHeadings.indexOf("Newly Added on Anime")).toBeLessThan(
			sectionHeadings.indexOf("Top Rated on Anime"),
		);
		expect(sectionHeadings.indexOf("Top Rated on Anime")).toBeLessThan(
			sectionHeadings.indexOf("Newly Added on Music First"),
		);
		expect(sectionHeadings.indexOf("Newly Added on Music First")).toBeLessThan(
			sectionHeadings.indexOf("Newly Added on Music Second"),
		);
		expect(sectionHeadings.indexOf("Newly Added on Music Second")).toBeLessThan(
			sectionHeadings.indexOf("Favorite Music"),
		);
		expect(sectionHeadings.indexOf("Favorite Music")).toBeLessThan(
			sectionHeadings.indexOf("Favorites"),
		);
		expect(sectionHeadings.indexOf("Favorites")).toBeLessThan(
			sectionHeadings.indexOf("Drama"),
		);

		const resumeCard = screen.getByText("Resume Show").closest("article");
		expect(screen.getByText("Continue watching").closest("section")).toHaveClass(
			"select-none",
		);
		expect(resumeCard).toHaveClass("select-none");
		expect(screen.getByRole("img", { name: "Resume Show" })).toHaveAttribute(
			"draggable",
			"false",
		);
	});

	it("renders error and retries home loading", async () => {
		const auth = { token: "token", userId: "user", username: "Alex" };
		vi.spyOn(session, "getAuthSession").mockReturnValue(auth);
		const fetchHomeData = vi
			.spyOn(jellyfin, "fetchHomeData")
			.mockRejectedValueOnce(new Error("Nope"))
			.mockResolvedValueOnce({
				latestItems: [],
				newlyAdded: [],
				libraryRows: [
					{
						libraryId: "anime",
						libraryName: "Anime",
						titleKey: "newlyAddedOn",
						items: [item("top-1", "Recovered")],
					},
				],
				continueWatching: [],
				nextUp: [],
				topRated: [item("top-1", "Recovered")],
				newReleases: [],
				movies: [],
				myList: [],
			});

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		await screen.findByText("Could not load your library");
		fireEvent.click(screen.getByRole("button", { name: /retry/i }));

		await waitFor(() => expect(fetchHomeData).toHaveBeenCalledTimes(2));
		expect(await screen.findAllByText("Recovered")).toHaveLength(2);
	});

	it("falls back to legacy newly added rows when canonical rows are absent", async () => {
		vi.spyOn(session, "getAuthSession").mockReturnValue({
			token: "token",
			userId: "user",
			username: "Alex",
		});
		vi.spyOn(jellyfin, "fetchHomeData").mockResolvedValue({
			latestItems: [],
			newlyAdded: [
				{
					libraryId: "movies",
					libraryName: "Movies",
					items: [item("legacy-new", "Legacy Newly Added")],
				},
			],
			libraryRows: [
				{
					libraryId: "movies",
					libraryName: "Movies",
					titleKey: "topRated",
					items: [item("legacy-top", "Legacy Top Rated")],
				},
			],
			continueWatching: [],
			nextUp: [],
			myList: [],
		});

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		expect(await screen.findByText("Newly Added on Movies")).toBeInTheDocument();
		expect(screen.getByText("Legacy Newly Added")).toBeInTheDocument();
		expect(screen.getByText("Top Rated on Movies")).toBeInTheDocument();
		expect(screen.getByText("Legacy Top Rated")).toBeInTheDocument();
	});

	it("retries an invalidated in-flight home load without showing its abort error", async () => {
		vi.spyOn(session, "getAuthSession").mockReturnValue({
			token: "token",
			userId: "user",
			username: "Alex",
		});
		let rejectFirst!: (reason: unknown) => void;
		const fetchHomeData = vi
			.spyOn(jellyfin, "fetchHomeData")
			.mockImplementationOnce(
				() =>
					new Promise((_resolve, reject) => {
						rejectFirst = reject;
					}),
			)
			.mockResolvedValueOnce({
				latestItems: [],
				libraryRows: [
					{
						libraryId: "anime",
						libraryName: "Anime",
						titleKey: "newlyAddedOn",
						items: [item("fresh", "Fresh Home")],
					},
				],
				continueWatching: [],
				nextUp: [],
			});

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		await waitFor(() => expect(fetchHomeData).toHaveBeenCalledTimes(1));
		await act(async () => {
			window.dispatchEvent(
				new CustomEvent("zenstream:catalog-changed", {
					detail: { libraryId: "anime" },
				}),
			);
			rejectFirst(
				new DOMException("This signal is aborted without reason", "AbortError"),
			);
		});

		await waitFor(() => expect(fetchHomeData).toHaveBeenCalledTimes(2));
		expect(await screen.findByText("Fresh Home")).toBeInTheDocument();
		expect(
			screen.queryByText("This signal is aborted without reason"),
		).not.toBeInTheDocument();
	});

	it("keeps the first hero slide in rotation when the catalog socket connects", async () => {
		const auth = { token: "token", userId: "hero-startup", username: "Alex" };
		vi.spyOn(session, "getAuthSession").mockReturnValue(auth);
		const candidates = Array.from({ length: 6 }, (_, index) => ({
			id: `hero-${index + 1}`,
			type: "movie",
			name: `Feature ${index + 1}`,
			metadata: { images: { Backdrop: { url: `/backdrop-${index + 1}` } } },
		}));
		let featuredRequests = 0;
		vi
			.spyOn(Math, "random")
			.mockImplementation(() => (featuredRequests === 1 ? 0.99 : 0));
		vi.mocked(fetch).mockImplementation(async (input) => {
			const url = new URL(String(input));
			if (url.pathname === "/api/auth/socket-ticket")
				return Response.json({ ticket: "socket-ticket" });
			if (url.searchParams.get("section") === "featured") {
				featuredRequests += 1;
				return Response.json({ latestItems: candidates });
			}
			return Response.json({});
		});
		const socket = {
			onmessage: vi.fn<(message: { data: string }) => void>(),
			close: vi.fn(),
		};
		const connect = vi.fn(function () {
			return socket;
		});
		vi.stubGlobal("WebSocket", connect);
		const stop = startCatalogEvents(auth);
		try {
			render(
				<ProgressProvider>
					<Page />
				</ProgressProvider>,
			);

			const hero = within(
				await screen.findByRole("region", { name: /featured title/i }),
			);
			expect(hero.getByRole("heading", { name: "Feature 6" })).toBeVisible();
			const indicators = () =>
				hero.getAllByRole("button", { name: /show slide/i });
			const initialSlides = indicators().map((button) =>
				button.getAttribute("aria-label"),
			);
			expect(initialSlides).toHaveLength(5);
			expect(connect).toHaveBeenCalledTimes(1);

			vi.useFakeTimers();
			await act(async () => {
				socket.onmessage({
					data: JSON.stringify({
						type: "catalog.status",
						libraries: [{ id: "movies", catalogGeneration: 7 }],
					}),
				});
				await vi.advanceTimersByTimeAsync(250);
			});

			expect(
				indicators().map((button) => button.getAttribute("aria-label")),
			).toEqual(initialSlides);
			expect(featuredRequests).toBe(1);
			expect(hero.getByRole("heading", { name: "Feature 6" })).toBeVisible();
			fireEvent.click(
				hero.getByRole("button", { name: /show previous featured slide/i }),
			);
			expect(hero.getByRole("heading", { name: "Feature 4" })).toBeVisible();
			fireEvent.click(
				hero.getByRole("button", { name: /show next featured slide/i }),
			);
			expect(hero.getByRole("heading", { name: "Feature 6" })).toBeVisible();
		} finally {
			stop();
			vi.useRealTimers();
			vi.unstubAllGlobals();
		}
	});

	it("ignores intermediate scan catalog updates and refreshes when idle", async () => {
		vi.spyOn(session, "getAuthSession").mockReturnValue({
			token: "token",
			userId: "user",
			username: "Alex",
		});
		const fetchHomeData = vi.spyOn(jellyfin, "fetchHomeData").mockResolvedValue({
			latestItems: [],
			libraryRows: [],
			continueWatching: [],
			nextUp: [],
		});

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		await waitFor(() => expect(fetchHomeData).toHaveBeenCalledTimes(1));
		await act(async () => {
			window.dispatchEvent(
				new CustomEvent("zenstream:catalog-changed", {
					detail: { libraryId: "anime", reason: "scan" },
				}),
			);
		});
		expect(fetchHomeData).toHaveBeenCalledTimes(1);

		await act(async () => {
			window.dispatchEvent(
				new CustomEvent("zenstream:catalog-changed", {
					detail: { libraryId: "anime", reason: "refresh" },
				}),
			);
		});
		await waitFor(() => expect(fetchHomeData).toHaveBeenCalledTimes(2));
	});

	it("does not show the empty-library state while home data is loading", async () => {
		vi.spyOn(session, "getAuthSession").mockReturnValue({
			token: "token",
			userId: "user",
			username: "Alex",
		});
		let resolveHome!: (data: jellyfin.HomeData) => void;
		vi.spyOn(jellyfin, "fetchHomeData").mockReturnValue(
			new Promise((resolve) => {
				resolveHome = resolve;
			}),
		);

		render(
			<ProgressProvider>
				<Page />
			</ProgressProvider>,
		);

		await waitFor(() => expect(jellyfin.fetchHomeData).toHaveBeenCalled());
		expect(screen.queryByText("Your library is empty")).not.toBeInTheDocument();

		resolveHome({
			latestItems: [],
			newlyAdded: [],
			libraryRows: [],
			continueWatching: [],
			nextUp: [],
			topRated: [],
			newReleases: [],
			movies: [],
			myList: [],
		});

		expect(await screen.findByText("Your library is empty")).toBeInTheDocument();
	});
});

function item(id: string, name: string, type = "Series"): jellyfin.MediaItem {
	return {
		Id: id,
		Name: name,
		Type: type,
		ProductionYear: 2024,
		Overview: "Overview",
		ImageTags: {
			Primary: `/api/catalog/items/${id}/images/Primary?language=en&v=primary`,
		},
		BackdropImageTags: [
			`/api/catalog/items/${id}/images/Backdrop?language=en&v=backdrop`,
		],
		LocalTrailerCount: 0,
	};
}
