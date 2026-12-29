import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DownloadsPage } from "@/components/desktop/downloads-page";
import type { DownloadEntry, DownloadSnapshot } from "@/lib/desktop-downloads";

const desktop = vi.hoisted(() => ({
	api: { action: vi.fn(), removeAll: vi.fn() },
	search: "tab=transfers",
	notify: vi.fn(),
	snapshot: null as DownloadSnapshot | null,
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
	useSearchParams: () => new URLSearchParams(desktop.search),
}));
vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => desktop,
}));
vi.mock("@/components/desktop/downloaded-playback", () => ({
	DownloadedAudio: () => null,
	DownloadedVideo: () => null,
}));
vi.mock("@/components/layout/navbar", () => ({ Navbar: () => null }));
vi.mock("@/components/layout/mobile-nav", () => ({ MobileNav: () => null }));

function transfer(
	id: string,
	title: string,
	status: DownloadEntry["status"],
): DownloadEntry {
	return {
		id,
		itemId: id,
		title,
		status,
		type: "Episode",
		parentId: "show-1",
		parentTitle: "Series title",
		overview: "",
		year: null,
		season: 1,
		index: null,
		quality: "original",
		total: 0,
		received: 0,
		resumeAt: 0,
		url: null,
		artwork: null,
		subtitles: [],
	};
}

afterEach(() => {
	cleanup();
	desktop.search = "tab=transfers";
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

it("shows active transfers first, keeps queued items in order and falls back to series artwork", () => {
	desktop.snapshot = {
		profile: "Viewer",
		offline: false,
		connected: true,
		authenticated: true,
		quality: "original",
		followedSeries: [],
		entries: [
			transfer("fourth", "Queued later", "queued"),
			transfer("third", "Queued first", "queued"),
			transfer("second", "Preparing", "preparing"),
			transfer("first", "Downloading", "downloading"),
		],
	};
	vi.stubGlobal("zenstreamDesktop", {});
	render(
		<DownloadsPage
			session={{ userId: "viewer", username: "Viewer", token: "" }}
			metadataLanguage="ja"
			avatarVersion={null}
			onLogout={() => {}}
		/>,
	);
	const rows = screen.getAllByRole("heading", { level: 2 });
	expect(rows.map((row) => row.textContent)).toEqual([
		"Downloading",
		"Preparing",
		"Queued first",
		"Queued later",
	]);

	const row = rows[1].closest("article")!;
	const image = row.querySelector("img")!;
	const source = new URL(image.src);
	expect(source.pathname).toBe("/api/catalog/items/second/images/Primary");
	expect(source.searchParams.get("language")).toBe("ja");
	fireEvent.error(image);
	expect(new URL(row.querySelector("img")!.src).pathname).toBe(
		"/api/catalog/items/show-1/images/Primary",
	);
});

function show(entries: DownloadEntry[]) {
	desktop.snapshot = {
		profile: "Viewer",
		pendingSync: 2,
		offline: true,
		connected: false,
		authenticated: false,
		quality: "original",
		followedSeries: [],
		entries,
	};
	vi.stubGlobal("zenstreamDesktop", {});
	render(
		<DownloadsPage
			session={undefined}
			metadataLanguage="en"
			avatarVersion={null}
			onLogout={() => {}}
		/>,
	);
}

it("shows watched markers for saved videos and counts unwatched episodes in groups", () => {
	desktop.search = "";
	show([
		{ ...transfer("one", "First", "saved"), completed: true },
		{ ...transfer("two", "Second", "saved"), completed: false },
		{
			...transfer("movie", "Movie", "saved"),
			type: "Movie",
			parentId: "",
			parentTitle: "",
			completed: true,
		},
	]);
	expect(screen.getByLabelText("1 unwatched")).toBeTruthy();
	expect(screen.getByLabelText("Watched")).toBeTruthy();
	cleanup();
	desktop.search = "group=show-1";
	show(desktop.snapshot!.entries);
	expect(screen.getByLabelText("1 unwatched")).toBeTruthy();
	expect(screen.getByLabelText("Watched")).toBeTruthy();
});
it("finds a full-width episode and resumes it without a server", () => {
	desktop.search = "";
	show([
		{ ...transfer("one", "Ｆｏｏ", "saved"), resumeAt: 18 },
		transfer("two", "Other", "saved"),
	]);
	expect(screen.getByText(/waiting to sync: 2/)).toBeTruthy();
	fireEvent.change(screen.getByRole("searchbox"), { target: { value: "foo" } });
	fireEvent.click(screen.getByRole("button", { name: /In progress/ }));
	expect(screen.getByText("Ｆｏｏ").closest("a")?.getAttribute("href")).toBe(
		"/downloads?play=one",
	);
	expect(screen.queryByText("Other")).toBeNull();
});
it("limits bulk actions to active transfers and prevents offline retries", async () => {
	show([transfer("one", "First", "queued"), transfer("two", "Other", "failed")]);
	expect(
		screen.getByRole("button", { name: /Retry failed/ }).hasAttribute("disabled"),
	).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: /Pause active/ }));
	expect(desktop.api.action).toHaveBeenCalledWith("one", "pause");
	expect(desktop.api.action).toHaveBeenCalledTimes(1);
});

it("requires confirmation before deleting the entire active account inventory", () => {
	desktop.search = "";
	show([transfer("one", "Saved", "saved"), transfer("two", "Queued", "queued")]);
	desktop.snapshot!.accountId = "viewer";
	const showModal = vi.fn();
	Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
		configurable: true,
		value: showModal,
	});
	// Render again with the account identity available from the native snapshot.
	cleanup();
	render(
		<DownloadsPage
			session={undefined}
			metadataLanguage="en"
			avatarVersion={null}
			onLogout={() => {}}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Delete all downloads" }));
	expect(showModal).toHaveBeenCalledOnce();
	expect(desktop.api.removeAll).not.toHaveBeenCalled();
	const dialog = document
		.getElementById("delete-all-downloads-title")!
		.closest("dialog")!;
	dialog.returnValue = "keep";
	fireEvent(dialog, new Event("close"));
	expect(desktop.api.removeAll).not.toHaveBeenCalled();
	dialog.returnValue = "delete";
	fireEvent(dialog, new Event("close"));
	expect(desktop.api.removeAll).toHaveBeenCalledWith("viewer");
	Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
});
