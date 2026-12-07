import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryPage } from "@/components/pages/library-page";
import { ProgressProvider } from "@/components/status/progress-indicator";
import { I18nProvider } from "@/lib/i18n";
import { getLibraryItems, getLibraryViews } from "@/lib/media-api";
import type { MediaItem } from "@/lib/media-api";

const navigationMock = vi.hoisted(() => ({
	useWindowSearch: false,
	useRouterReplace: false,
	routerReplace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({
		push: vi.fn(),
		back: vi.fn(),
		replace: navigationMock.useRouterReplace
			? navigationMock.routerReplace
			: undefined,
	}),
	usePathname: () => "/",
	useSearchParams: () =>
		new URLSearchParams(
			useSyncExternalStore(
				(listener) => {
					window.addEventListener("popstate", listener);
					return () => window.removeEventListener("popstate", listener);
				},
				() => (navigationMock.useWindowSearch ? window.location.search : ""),
			),
		),
}));

vi.mock("@/lib/media-api", async (importOriginal) => {
	const mediaApi = await importOriginal<typeof import("@/lib/media-api")>();
	return {
		...mediaApi,
		getLibraryItems: vi.fn(),
		getLibraryViews: vi.fn(),
	};
});

const session = {
	token: "token",
	userId: "url-refresh-test-user",
	username: "Alex",
};

function libraryTree() {
	return (
		<ProgressProvider>
			<I18nProvider locale="en">
				<LibraryPage session={session} />
			</I18nProvider>
		</ProgressProvider>
	);
}

function makeItems(count: number, offset = 0): MediaItem[] {
	return Array.from({ length: count }, (_, index) => ({
		Id: `item-${offset + index}`,
		Name: `Title ${offset + index}`,
		Type: "Series",
		ProductionYear: 2024,
	}));
}

function installIntersectionObserver() {
	let trigger: (() => void) | null = null;
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			private active = true;

			constructor(private readonly callback: IntersectionObserverCallback) {}

			observe(element: Element) {
				this.active = true;
				if (element.getAttribute("data-testid") !== "library-load-more-sentinel")
					return;
				trigger = () => {
					if (!this.active) return;
					this.callback(
						[{ isIntersecting: true } as IntersectionObserverEntry],
						this as unknown as IntersectionObserver,
					);
				};
			}

			disconnect() {
				this.active = false;
			}
		},
	);
	return () => trigger?.();
}

describe("LibraryPage URL updates", () => {
	let triggerIntersection: ReturnType<typeof installIntersectionObserver>;

	beforeEach(() => {
		vi.resetAllMocks();
		// jsdom has no layout, so the scroll fallback would treat the sentinel
		// as visible and race the refresh tests for the next mocked response.
		triggerIntersection = installIntersectionObserver();
		navigationMock.useWindowSearch = false;
		navigationMock.useRouterReplace = false;
		window.history.replaceState(null, "", "/library");
		const storage = new Map<string, string>();
		Object.defineProperty(window, "localStorage", {
			configurable: true,
			value: {
				clear: () => storage.clear(),
				getItem: (key: string) => storage.get(key) ?? null,
				setItem: (key: string, value: string) => storage.set(key, value),
			},
		});
		vi.stubGlobal(
			"ResizeObserver",
			class {
				private readonly observedElements = new Set<Element>();

				observe(element: Element) {
					this.observedElements.add(element);
				}

				disconnect() {
					this.observedElements.clear();
				}
			},
		);
		vi
			.mocked(getLibraryViews)
			.mockImplementation(() =>
				Promise.resolve([
					{ Id: "shows", Name: "Shows", CollectionType: "tvshows" },
				]),
			);
		vi.mocked(getLibraryItems).mockImplementation((_session, options) => {
			const startIndex = options.startIndex ?? 0;
			return Promise.resolve({
				items: makeItems(40, startIndex),
				totalRecordCount: 80,
			});
		});
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it("applies and clears video filters through the catalog URL", async () => {
		navigationMock.useRouterReplace = true;
		navigationMock.routerReplace.mockImplementation((url) => {
			window.history.replaceState(null, "", url);
			window.dispatchEvent(new PopStateEvent("popstate"));
		});
		navigationMock.useWindowSearch = true;
		window.history.replaceState(null, "", "/library?libraryId=shows");
		vi.mocked(getLibraryItems).mockImplementation(async () => ({
			items: makeItems(1),
			totalRecordCount: 1,
			filterOptions: {
				genres: ["Action", "Drama"],
				officialRatings: ["PG"],
				artists: [],
				albumArtists: [],
				albumTypes: [],
			},
		}));
		render(libraryTree());

		await waitFor(() =>
			expect(screen.getByRole("button", { name: "Genre" })).toBeEnabled(),
		);
		fireEvent.click(screen.getByRole("button", { name: "Genre" }));
		fireEvent.click(screen.getByRole("button", { name: "Action" }));
		fireEvent.click(screen.getByRole("button", { name: "Drama" }));
		await waitFor(() =>
			expect(getLibraryItems).toHaveBeenLastCalledWith(
				session,
				expect.objectContaining({ genres: ["Action", "Drama"] }),
			),
		);

		fireEvent.click(screen.getByRole("button", { name: "Release year" }));
		fireEvent.click(screen.getByRole("button", { name: "2010s" }));
		fireEvent.click(screen.getByRole("button", { name: "Watch status" }));
		fireEvent.click(screen.getByRole("button", { name: "Unwatched" }));
		fireEvent.click(screen.getByRole("button", { name: "More filters" }));
		fireEvent.click(screen.getByRole("button", { name: /Official rating/ }));
		fireEvent.click(screen.getByRole("button", { name: "PG" }));
		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		fireEvent.click(screen.getByRole("button", { name: /Favorites only/ }));
		fireEvent.click(screen.getByRole("button", { name: "Favorites only" }));
		await waitFor(() =>
			expect(getLibraryItems).toHaveBeenLastCalledWith(
				session,
				expect.objectContaining({
					genres: ["Action", "Drama"],
					yearFrom: 2010,
					yearTo: 2019,
					watchState: "unwatched",
					officialRatings: ["PG"],
					favoritesOnly: true,
				}),
			),
		);

		fireEvent.click(screen.getByRole("button", { name: "Remove Genre: Action" }));
		expect(new URLSearchParams(window.location.search).getAll("genre")).toEqual([
			"Drama",
		]);
		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await waitFor(() =>
			expect(getLibraryItems).toHaveBeenLastCalledWith(
				session,
				expect.objectContaining({
					genres: [],
					yearFrom: null,
					yearTo: null,
					watchState: null,
					officialRatings: [],
					favoritesOnly: false,
				}),
			),
		);
	});

	it("applies the three music-specific facets and preserves an exact year", async () => {
		navigationMock.useRouterReplace = true;
		navigationMock.routerReplace.mockImplementation((url) => {
			window.history.replaceState(null, "", url);
			window.dispatchEvent(new PopStateEvent("popstate"));
		});
		navigationMock.useWindowSearch = true;
		window.history.replaceState(null, "", "/library?libraryId=music");
		vi
			.mocked(getLibraryViews)
			.mockResolvedValue([
				{ Id: "music", Name: "Music", CollectionType: "music" },
			]);
		vi.mocked(getLibraryItems).mockResolvedValue({
			items: [],
			totalRecordCount: 0,
			filterOptions: {
				genres: ["Jazz"],
				officialRatings: ["PG"],
				artists: ["Fixture artist"],
				albumArtists: ["Fixture ensemble"],
				albumTypes: ["Album"],
			},
		});
		render(libraryTree());

		await waitFor(() =>
			expect(screen.getByRole("button", { name: "Artist" })).toBeEnabled(),
		);
		expect(
			screen.queryByRole("button", { name: "Watch status" }),
		).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Artist" }));
		fireEvent.click(screen.getByRole("button", { name: "Fixture artist" }));
		fireEvent.click(screen.getByRole("button", { name: "More filters" }));
		fireEvent.click(screen.getByRole("button", { name: /Album artist/ }));
		fireEvent.click(screen.getByRole("button", { name: "Fixture ensemble" }));
		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		fireEvent.click(screen.getByRole("button", { name: /Album type/ }));
		fireEvent.click(screen.getByRole("button", { name: "Album" }));
		fireEvent.click(screen.getByRole("button", { name: "Release year" }));
		fireEvent.change(screen.getByRole("spinbutton", { name: "From year" }), {
			target: { value: "1984" },
		});
		fireEvent.change(screen.getByRole("spinbutton", { name: "To year" }), {
			target: { value: "1984" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

		await waitFor(() =>
			expect(getLibraryItems).toHaveBeenLastCalledWith(
				session,
				expect.objectContaining({
					artists: ["Fixture artist"],
					albumArtists: ["Fixture ensemble"],
					albumTypes: ["Album"],
					yearFrom: 1984,
					yearTo: 1984,
					watchState: null,
					officialRatings: [],
				}),
			),
		);
	});

	it("shows an error when the initial library lookup fails", async () => {
		vi
			.mocked(getLibraryViews)
			.mockRejectedValueOnce(new Error("initial library lookup failed"));
		render(libraryTree());

		await screen.findByRole("button", { name: "Retry" });
		expect(getLibraryItems).not.toHaveBeenCalled();
		await act(async () => {
			screen.getByRole("button", { name: "Retry" }).click();
			await Promise.resolve();
		});
		await screen.findByText("Title 0");
		expect(getLibraryViews).toHaveBeenCalledTimes(2);
	});

	it("aborts a queued library lookup when the page unmounts", async () => {
		const view = render(libraryTree());

		await Promise.resolve();
		act(() => view.unmount());
		await act(async () => {
			await Promise.resolve();
		});

		expect(getLibraryViews).not.toHaveBeenCalled();
	});

	it("uses the router to replace the URL when it is available", async () => {
		navigationMock.useRouterReplace = true;
		render(libraryTree());

		await screen.findByText("Title 0");
		await waitFor(() =>
			expect(navigationMock.routerReplace).toHaveBeenCalledWith(
				expect.stringContaining("libraryId=shows"),
				{ scroll: false },
			),
		);
	});

	it("retries the initial page after the library loads but its first page fails", async () => {
		vi
			.mocked(getLibraryItems)
			.mockRejectedValueOnce(new Error("first page failed"))
			.mockResolvedValueOnce({ items: makeItems(40), totalRecordCount: 80 });
		render(libraryTree());

		await screen.findByRole("button", { name: "Retry" });
		await act(async () => {
			screen.getByRole("button", { name: "Retry" }).click();
			await Promise.resolve();
		});
		await screen.findByText("Title 0");
		expect(
			vi
				.mocked(getLibraryItems)
				.mock.calls.filter(([, options]) => options.startIndex === 0).length,
		).toBeGreaterThanOrEqual(2);
	});

	it("shows a recoverable error when the first page is empty but reports items", async () => {
		vi.mocked(getLibraryItems).mockResolvedValueOnce({
			items: [],
			totalRecordCount: 40,
		});
		render(libraryTree());

		await screen.findByRole("button", { name: "Retry" });
		expect(getLibraryItems).toHaveBeenCalledWith(
			session,
			expect.objectContaining({ startIndex: 0 }),
		);
	});

	it("ignores a resolved first-page request after switching libraries", async () => {
		let resolveShows!: (page: {
			items: MediaItem[];
			totalRecordCount: number;
		}) => void;
		vi.mocked(getLibraryViews).mockResolvedValueOnce([
			{ Id: "shows", Name: "Shows", CollectionType: "tvshows" },
			{ Id: "movies", Name: "Movies", CollectionType: "movies" },
		]);
		vi.mocked(getLibraryItems).mockImplementation((_session, options) =>
			options.parentId === "shows"
				? new Promise((resolve) => {
						resolveShows = resolve;
					})
				: Promise.resolve({ items: makeItems(1, 200), totalRecordCount: 1 }),
		);
		render(libraryTree());

		await screen.findByRole("button", { name: "Movies" });
		await waitFor(() => expect(resolveShows).toBeTypeOf("function"));
		fireEvent.click(screen.getByRole("button", { name: "Movies" }));
		await screen.findByText("Title 200");

		await act(async () => {
			resolveShows({ items: makeItems(1, 100), totalRecordCount: 1 });
			await Promise.resolve();
		});
		expect(screen.queryByText("Title 100")).not.toBeInTheDocument();
	});

	it("reloads a previously loaded library after interrupting a switch", async () => {
		const triggerIntersection = installIntersectionObserver();
		let moviesSignal: AbortSignal | undefined;
		vi.mocked(getLibraryViews).mockResolvedValueOnce([
			{ Id: "shows", Name: "Shows", CollectionType: "tvshows" },
			{ Id: "movies", Name: "Movies", CollectionType: "movies" },
		]);
		vi.mocked(getLibraryItems).mockImplementation((_session, options) => {
			if (options.parentId === "movies") {
				moviesSignal = options.signal;
				return new Promise(() => {});
			}
			return Promise.resolve({
				items: makeItems(40, options.startIndex ?? 0),
				totalRecordCount: 80,
			});
		});
		render(libraryTree());

		await screen.findByText("Title 0");
		fireEvent.click(screen.getByRole("button", { name: "Movies" }));
		await waitFor(() => {
			expect(moviesSignal).toBeDefined();
			expect(screen.queryByText("Title 0")).not.toBeInTheDocument();
		});
		fireEvent.click(screen.getByRole("button", { name: "Shows" }));

		await screen.findByText("Title 0");
		expect(moviesSignal?.aborted).toBe(true);
		act(() => triggerIntersection());
		await waitFor(() =>
			expect(getLibraryItems).toHaveBeenCalledWith(
				session,
				expect.objectContaining({ parentId: "shows", startIndex: 40 }),
			),
		);
	});

	it("cleans up a first-page refresh canceled before its request starts", async () => {
		const NativeAbortController = globalThis.AbortController;
		const controllers: AbortController[] = [];
		vi.stubGlobal(
			"AbortController",
			class extends NativeAbortController {
				constructor() {
					super();
					controllers.push(this);
				}
			},
		);
		vi.mocked(getLibraryItems).mockResolvedValue({
			items: makeItems(40),
			totalRecordCount: 80,
		});
		render(libraryTree());

		await screen.findByText("Title 0");
		const controllersBeforeRefresh = controllers.length;
		const itemRequestsBeforeRefresh =
			vi.mocked(getLibraryItems).mock.calls.length;
		await act(async () => {
			window.dispatchEvent(
				new CustomEvent("zenstream:catalog-changed", {
					detail: { libraryId: "shows", reason: "refresh" },
				}),
			);
			controllers
				.slice(controllersBeforeRefresh)
				.forEach((controller) => controller.abort());
			await Promise.resolve();
		});

		expect(controllers.length).toBeGreaterThan(controllersBeforeRefresh);
		expect(getLibraryItems).toHaveBeenCalledTimes(itemRequestsBeforeRefresh);
	});

	it("ignores a resolved next-page request after switching libraries", async () => {
		let resolveNextPage!: (page: {
			items: MediaItem[];
			totalRecordCount: number;
		}) => void;
		vi.mocked(getLibraryViews).mockResolvedValueOnce([
			{ Id: "shows", Name: "Shows", CollectionType: "tvshows" },
			{ Id: "movies", Name: "Movies", CollectionType: "movies" },
		]);
		vi.mocked(getLibraryItems).mockImplementation((_session, options) => {
			if (options.parentId === "movies") {
				return Promise.resolve({
					items: makeItems(1, 200),
					totalRecordCount: 1,
				});
			}
			if (options.startIndex === 0) {
				return Promise.resolve({ items: makeItems(40), totalRecordCount: 80 });
			}
			return new Promise((resolve) => {
				resolveNextPage = resolve;
			});
		});
		render(libraryTree());

		await screen.findByText("Title 0");
		await screen.findByTestId("library-load-more-sentinel");
		await act(async () => {
			triggerIntersection();
			await Promise.resolve();
		});
		await waitFor(() => expect(resolveNextPage).toBeTypeOf("function"));
		fireEvent.click(screen.getByRole("button", { name: "Movies" }));
		await screen.findByText("Title 200");
		await act(async () => {
			resolveNextPage({ items: makeItems(40, 40), totalRecordCount: 80 });
			await Promise.resolve();
		});
		expect(screen.queryByText("Title 40")).not.toBeInTheDocument();
	});

	it("retries a failed refresh and preserves loaded items", async () => {
		vi
			.mocked(getLibraryItems)
			.mockResolvedValueOnce({ items: makeItems(40), totalRecordCount: 80 })
			.mockRejectedValueOnce("refresh failed")
			.mockResolvedValueOnce({ items: makeItems(40), totalRecordCount: 80 });
		render(libraryTree());

		await screen.findByText("Title 0");
		await act(async () => {
			window.dispatchEvent(
				new CustomEvent("zenstream:catalog-changed", {
					detail: { libraryId: "shows", reason: "refresh" },
				}),
			);
			await Promise.resolve();
		});
		await screen.findByRole("button", { name: "Retry" });
		expect(getLibraryItems).toHaveBeenNthCalledWith(
			2,
			session,
			expect.objectContaining({ startIndex: 0, reuseLoadedPages: false }),
		);
		expect(screen.getByText("Title 0")).toBeInTheDocument();
		await act(async () => {
			screen.getByRole("button", { name: "Retry" }).click();
			await Promise.resolve();
		});
		await waitFor(() =>
			expect(
				screen.queryByRole("button", { name: "Retry" }),
			).not.toBeInTheDocument(),
		);
		expect(getLibraryItems).toHaveBeenNthCalledWith(
			3,
			session,
			expect.objectContaining({ startIndex: 0, reuseLoadedPages: false }),
		);
	});

	it("stops pagination when an empty page confirms there are no more items", async () => {
		vi
			.mocked(getLibraryItems)
			.mockResolvedValueOnce({ items: makeItems(40), totalRecordCount: 80 })
			.mockResolvedValueOnce({ items: [], totalRecordCount: 40 });
		render(libraryTree());

		await screen.findByText("Title 0");
		await screen.findByTestId("library-load-more-sentinel");
		await act(async () => {
			triggerIntersection();
			await Promise.resolve();
		});
		await waitFor(() =>
			expect(getLibraryItems).toHaveBeenCalledWith(
				session,
				expect.objectContaining({ startIndex: 40 }),
			),
		);
		await waitFor(() =>
			expect(
				screen.queryByRole("button", { name: "Retry" }),
			).not.toBeInTheDocument(),
		);
	});

	it("blocks a short page while more library items remain", async () => {
		vi
			.mocked(getLibraryItems)
			.mockResolvedValueOnce({ items: makeItems(40), totalRecordCount: 80 })
			.mockResolvedValueOnce({ items: makeItems(1, 40), totalRecordCount: 80 });
		render(libraryTree());

		await screen.findByText("Title 0");
		await screen.findByTestId("library-load-more-sentinel");
		await act(async () => {
			triggerIntersection();
			await Promise.resolve();
		});
		await waitFor(() =>
			expect(getLibraryItems).toHaveBeenCalledWith(
				session,
				expect.objectContaining({ startIndex: 40 }),
			),
		);
		await screen.findByRole("button", { name: "Retry" });
	});

	it("retries a rejected next-page request", async () => {
		vi
			.mocked(getLibraryItems)
			.mockResolvedValueOnce({ items: makeItems(40), totalRecordCount: 80 })
			.mockRejectedValueOnce(new Error("next page failed"))
			.mockResolvedValueOnce({ items: makeItems(40, 40), totalRecordCount: 80 });
		render(libraryTree());

		await screen.findByText("Title 0");
		await screen.findByTestId("library-load-more-sentinel");
		await act(async () => {
			triggerIntersection();
			await Promise.resolve();
		});
		await screen.findByRole("button", { name: "Retry" });
		await act(async () => {
			screen.getByRole("button", { name: "Retry" }).click();
			await Promise.resolve();
		});
		await waitFor(() =>
			expect(
				vi
					.mocked(getLibraryItems)
					.mock.calls.filter(([, options]) => options.startIndex === 40).length,
			).toBeGreaterThanOrEqual(2),
		);
		await waitFor(() =>
			expect(screen.getByTestId("virtual-media-grid").style.height).toBe(
				"28800px",
			),
		);
	});

	it("continues pagination after search params update to the current library", async () => {
		let rejectRefresh!: (error: Error) => void;
		vi
			.mocked(getLibraryViews)
			.mockResolvedValueOnce([
				{ Id: "shows", Name: "Shows", CollectionType: "tvshows" },
			])
			.mockImplementationOnce(
				() =>
					new Promise((_resolve, reject) => {
						rejectRefresh = reject;
					}),
			);
		const view = render(libraryTree());

		await screen.findByText("Title 0");
		await waitFor(() =>
			expect(window.location.search).toContain("libraryId=shows"),
		);

		navigationMock.useWindowSearch = true;
		act(() => view.rerender(libraryTree()));
		await waitFor(() => {
			expect(getLibraryViews).toHaveBeenCalledTimes(2);
			expect(rejectRefresh).toBeTypeOf("function");
		});
		await act(async () => {
			rejectRefresh(new Error("background library lookup failed"));
			await Promise.resolve();
		});
		expect(screen.getByText("Title 0")).toBeInTheDocument();
		await screen.findByTestId("library-load-more-sentinel");

		act(() => triggerIntersection());
		await waitFor(() =>
			expect(getLibraryItems).toHaveBeenCalledWith(
				session,
				expect.objectContaining({ startIndex: 40 }),
			),
		);
	});
});
