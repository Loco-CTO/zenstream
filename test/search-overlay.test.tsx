import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { useRef, useState } from "react";
import { Navbar } from "@/components/layout/navbar";
import { SearchOverlay } from "@/components/layout/search-overlay";
import * as lumi from "@/lib/lumi";
import * as mediaApi from "@/lib/media-api";
import type { MediaItem } from "@/lib/media-api";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
	usePathname: () => "/library",
	useRouter: () => router,
	useSearchParams: () => new URLSearchParams(),
}));

const session = { token: "token", userId: "user-1", username: "Alex" };

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
}

function item(id: string, name: string, type: MediaItem["Type"] = "Movie") {
	return { Id: id, Name: name, Type: type } satisfies MediaItem;
}

function renderOverlay() {
	return render(<SearchOverlay session={session} onClose={() => undefined} />);
}

// jsdom does not implement modal dialogs. Real browser checks cover native tab
// movement, Escape, and background inertness; these shims expose open state.
const dialogMethods = {
	showModal(this: HTMLDialogElement) {
		this.open = true;
	},
	close(this: HTMLDialogElement) {
		this.open = false;
	},
};
const stubbedDialogMethods: string[] = [];
beforeAll(() => {
	for (const [name, value] of Object.entries(dialogMethods)) {
		if (name in HTMLDialogElement.prototype) continue;
		Object.defineProperty(HTMLDialogElement.prototype, name, {
			configurable: true,
			value,
		});
		stubbedDialogMethods.push(name);
	}
});
afterAll(() => {
	for (const name of stubbedDialogMethods)
		Reflect.deleteProperty(HTMLDialogElement.prototype, name);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	router.push.mockReset();
});

describe("SearchOverlay", () => {
	it("dismisses Search with one Escape after opening it from the Profile menu", () => {
		vi.spyOn(lumi, "getLumiModels").mockResolvedValue({
			models: [],
			defaultModel: "",
			defaultThinking: false,
		});
		render(
			<Navbar
				displayName={session.username}
				userId={session.userId}
				onLogout={() => undefined}
				session={session}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Profile" }));
		expect(screen.getByTestId("profile-popup")).toBeInTheDocument();

		// Keyboard activation does not send the outside pointer event that
		// would otherwise dismiss Profile before Search opens.
		const search = screen.getByRole("button", { name: "Search" });
		search.focus();
		fireEvent.click(search);
		const dialog = screen.getByRole("dialog", { name: "Search" });
		expect(screen.queryByTestId("profile-popup")).not.toBeInTheDocument();

		const escape = new KeyboardEvent("keydown", {
			key: "Escape",
			bubbles: true,
			cancelable: true,
		});
		fireEvent(screen.getByRole("textbox", { name: "Search" }), escape);
		expect(escape.defaultPrevented).toBe(false);
		fireEvent(dialog, new Event("cancel", { cancelable: true }));
		expect(dialog).not.toBeInTheDocument();
		expect(search).toHaveFocus();
	});

	it("names the modal and restores focus to its trigger when dismissed", () => {
		function HeaderSearch() {
			const [open, setOpen] = useState(false);
			const trigger = useRef<HTMLButtonElement>(null);
			return (
				<>
					<button ref={trigger} type="button" onClick={() => setOpen(true)}>
						Open search
					</button>
					{open && (
						<SearchOverlay
							session={session}
							onClose={() => setOpen(false)}
							returnFocusRef={trigger}
						/>
					)}
				</>
			);
		}
		render(<HeaderSearch />);
		const trigger = screen.getByRole("button", { name: "Open search" });

		fireEvent.click(trigger);
		const dialog = screen.getByRole("dialog", { name: "Search" });
		expect(dialog).toHaveAttribute("open");
		expect(screen.getByRole("textbox", { name: "Search" })).toHaveFocus();
		fireEvent(dialog, new Event("cancel", { cancelable: true }));
		expect(dialog).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();

		fireEvent.click(trigger);
		fireEvent.click(screen.getByRole("button", { name: "Close" }));
		expect(trigger).toHaveFocus();
	});

	it("wraps Tab at the current first and last controls as results arrive", async () => {
		vi
			.spyOn(mediaApi, "getSearchItems")
			.mockResolvedValue([item("one", "Alpha")]);
		renderOverlay();
		const input = screen.getByRole("textbox", { name: "Search" });
		const close = screen.getByRole("button", { name: "Close" });

		fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
		expect(close).toHaveFocus();
		fireEvent.keyDown(close, { key: "Tab" });
		expect(input).toHaveFocus();

		fireEvent.change(input, { target: { value: "alpha" } });
		const result = await screen.findByRole("button", { name: /Alpha/ });
		input.focus();
		fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
		expect(result).toHaveFocus();
		fireEvent.keyDown(result, { key: "Tab" });
		expect(input).toHaveFocus();
	});

	it("closes without dropping the current filter for the same query", async () => {
		vi.spyOn(mediaApi, "getSearchItems").mockResolvedValue([]);
		const close = vi.fn();
		render(
			<SearchOverlay session={session} onClose={close} currentQuery="livid" />,
		);
		const input = screen.getByRole("textbox");
		fireEvent.change(input, { target: { value: "livid" } });
		fireEvent.submit(input.closest("form")!);
		expect(close).toHaveBeenCalledOnce();
		expect(router.push).not.toHaveBeenCalled();
	});

	it("starts a one-character search immediately", async () => {
		const search = vi.spyOn(mediaApi, "getSearchItems").mockResolvedValue([]);
		renderOverlay();
		const input = screen.getByRole("textbox", { name: "Search" });

		fireEvent.change(input, { target: { value: "a" } });
		await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
		expect(search).toHaveBeenCalledTimes(1);
		expect(search.mock.calls[0]?.[1]).toBe("a");
	});

	it("queues only the newest query while an active request is canceled", async () => {
		const first = deferred<MediaItem[]>();
		const second = deferred<MediaItem[]>();
		let firstSignal: AbortSignal | undefined;
		const search = vi
			.spyOn(mediaApi, "getSearchItems")
			.mockImplementationOnce((_session, _query, options) => {
				firstSignal = options?.signal;
				return first.promise;
			})
			.mockImplementationOnce(() => second.promise);
		renderOverlay();
		const input = screen.getByRole("textbox", { name: "Search" });

		fireEvent.change(input, { target: { value: "a" } });
		await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
		fireEvent.change(input, { target: { value: "ab" } });
		fireEvent.change(input, { target: { value: "abc" } });
		expect(firstSignal?.aborted).toBe(true);
		expect(search).toHaveBeenCalledTimes(1);

		first.reject(new DOMException("Aborted", "AbortError"));
		await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
		expect(search.mock.calls[1]?.[1]).toBe("abc");
		expect(
			screen.queryByText("Could not search your library"),
		).not.toBeInTheDocument();

		second.resolve([item("two", "About Time")]);
		await screen.findByText("About Time");
	});

	it("clears queued searches when the input is emptied", async () => {
		const first = deferred<MediaItem[]>();
		let firstSignal: AbortSignal | undefined;
		const search = vi
			.spyOn(mediaApi, "getSearchItems")
			.mockImplementationOnce((_session, _query, options) => {
				firstSignal = options?.signal;
				return first.promise;
			});
		renderOverlay();
		const input = screen.getByRole("textbox", { name: "Search" });

		fireEvent.change(input, { target: { value: "a" } });
		await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
		fireEvent.change(input, { target: { value: "ab" } });
		fireEvent.change(input, { target: { value: "" } });

		expect(firstSignal?.aborted).toBe(true);
		first.resolve([item("one", "Alpha")]);
		await waitFor(() =>
			expect(screen.queryByText("Alpha")).not.toBeInTheDocument(),
		);
		expect(search).toHaveBeenCalledTimes(1);
	});

	it("keeps the latest completed results visible while the next query loads", async () => {
		const first = deferred<MediaItem[]>();
		const second = deferred<MediaItem[]>();
		const search = vi
			.spyOn(mediaApi, "getSearchItems")
			.mockImplementationOnce(() => first.promise)
			.mockImplementationOnce(() => second.promise);
		renderOverlay();
		const input = screen.getByRole("textbox", { name: "Search" });

		fireEvent.change(input, { target: { value: "a" } });
		await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
		first.resolve([item("one", "Alpha")]);
		await screen.findByText("Alpha");
		expect(screen.queryByText("Search results · a")).not.toBeInTheDocument();

		fireEvent.change(input, { target: { value: "ab" } });
		await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
		expect(screen.getByText("Alpha")).toBeInTheDocument();
		expect(screen.queryByRole("status")).not.toBeInTheDocument();

		second.resolve([item("two", "About Time")]);
		await screen.findByText("About Time");
		expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
	});

	it("does not let an older response overwrite the newer query", async () => {
		const first = deferred<MediaItem[]>();
		const second = deferred<MediaItem[]>();
		const search = vi
			.spyOn(mediaApi, "getSearchItems")
			.mockImplementationOnce(() => first.promise)
			.mockImplementationOnce(() => second.promise);
		renderOverlay();
		const input = screen.getByRole("textbox", { name: "Search" });

		fireEvent.change(input, { target: { value: "a" } });
		await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
		fireEvent.change(input, { target: { value: "ab" } });
		fireEvent.change(input, { target: { value: "abc" } });
		first.resolve([item("one", "Alpha")]);
		await waitFor(() => expect(search).toHaveBeenCalledTimes(2));

		second.resolve([item("two", "About Time")]);
		await screen.findByText("About Time");

		await waitFor(() => {
			expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
		});
	});

	it("clears results and does not search when the input is emptied", async () => {
		const search = vi
			.spyOn(mediaApi, "getSearchItems")
			.mockResolvedValue([item("one", "Alpha")]);
		renderOverlay();
		const input = screen.getByRole("textbox", { name: "Search" });

		fireEvent.change(input, { target: { value: "a" } });
		await screen.findByText("Alpha");
		fireEvent.change(input, { target: { value: "" } });

		await waitFor(() =>
			expect(screen.queryByText("Alpha")).not.toBeInTheDocument(),
		);
		expect(search).toHaveBeenCalledTimes(1);
	});

	it("retains the last successful results when the next request fails", async () => {
		vi
			.spyOn(mediaApi, "getSearchItems")
			.mockResolvedValueOnce([item("one", "Alpha")])
			.mockRejectedValueOnce(new Error("search failed"));
		renderOverlay();
		const input = screen.getByRole("textbox", { name: "Search" });

		fireEvent.change(input, { target: { value: "a" } });
		await screen.findByText("Alpha");
		fireEvent.change(input, { target: { value: "ab" } });

		await waitFor(() =>
			expect(
				screen.getByText("Could not search your library"),
			).toBeInTheDocument(),
		);
		expect(screen.getByText("Alpha")).toBeInTheDocument();
		expect(screen.queryByText("Search results · a")).not.toBeInTheDocument();
	});

	it("labels music suggestions by type and uses square artwork", async () => {
		vi
			.spyOn(mediaApi, "getSearchItems")
			.mockResolvedValue([
				item("artist", "No Signal Love", "MusicArtist"),
				item("album", "No Signal Love", "MusicAlbum"),
				item("track", "No Signal Love", "Audio"),
			]);
		renderOverlay();
		fireEvent.change(screen.getByRole("textbox", { name: "Search" }), {
			target: { value: "no signal love" },
		});

		expect(await screen.findAllByText("Artist")).toHaveLength(1);
		expect(screen.getByText("Album")).toBeInTheDocument();
		expect(screen.getByText("Track")).toBeInTheDocument();
		expect(screen.queryByText("Movie")).not.toBeInTheDocument();

		const artistResult = screen.getAllByRole("button", {
			name: /No Signal LoveArtist/,
		})[0]!;
		expect(artistResult.querySelector(".w-12")).toBeInTheDocument();
		expect(artistResult.querySelector(".w-9")).not.toBeInTheDocument();
	});

	it("routes music suggestions to their music detail views", async () => {
		vi
			.spyOn(mediaApi, "getSearchItems")
			.mockResolvedValue([
				item("artist", "The Artist", "MusicArtist"),
				item("album", "The Album", "MusicAlbum"),
				{ ...item("track", "The Track", "Audio"), AlbumId: "album" },
			]);
		renderOverlay();
		fireEvent.change(screen.getByRole("textbox", { name: "Search" }), {
			target: { value: "the" },
		});

		const artistButton = (await screen.findByText("The Artist")).closest(
			"button",
		);
		const albumButton = screen.getByText("The Album").closest("button");
		const trackButton = screen.getByText("The Track").closest("button");
		fireEvent.click(artistButton!);
		fireEvent.click(albumButton!);
		fireEvent.click(trackButton!);

		expect(router.push).toHaveBeenNthCalledWith(1, "/artist/artist");
		expect(router.push).toHaveBeenNthCalledWith(2, "/album/album");
		expect(router.push).toHaveBeenNthCalledWith(3, "/album/album?trackId=track");
	});
});
