import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DownloadsPage } from "@/components/desktop/downloads-page";
import type { DownloadEntry, DownloadSnapshot } from "@/lib/desktop-downloads";

const desktop = vi.hoisted(() => ({
	api: {},
	notify: vi.fn(),
	snapshot: null as DownloadSnapshot | null,
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
	useSearchParams: () => new URLSearchParams("tab=transfers"),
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
