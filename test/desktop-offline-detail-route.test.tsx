import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import { ProgressProvider } from "@/components/status/progress-indicator";

const { desktop, setItemState } = vi.hoisted(() => {
	const setItemState = vi.fn().mockResolvedValue(undefined);
	return {
		setItemState,
		desktop: {
			api: { setItemState },
			snapshot: {
				profile: "Account",
				accountId: "account",
				offline: true,
				connected: false,
				entries: [
					{
						itemId: "movie-1",
						title: "Saved movie",
						type: "Movie",
						status: "saved",
						url: "zenstream-local://downloads/file/data",
						resumeAt: 0,
						completed: false,
					},
				],
				itemStates: {} as Record<string, { played?: boolean }>,
			},
			notify: vi.fn(),
		},
	};
});

vi.mock("next/navigation", () => ({
	usePathname: () => "/show/movie-1",
	useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }),
	useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => desktop,
}));
vi.mock("@/components/layout/mobile-nav", () => ({ MobileNav: () => null }));
vi.mock("@/components/layout/navbar", () => ({ Navbar: () => null }));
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

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	desktop.snapshot.itemStates = {};
	delete window.zenstreamDesktop;
});

it("sends a detail action through the desktop bridge and displays the saved state", async () => {
	window.zenstreamDesktop = desktop.api as never;
	const shell = () => (
		<ProgressProvider>
			<AppShell />
		</ProgressProvider>
	);
	const view = render(shell());
	const more = await screen.findByRole("button", { name: "More actions" });
	fireEvent.click(more);
	fireEvent.click(
		await screen.findByRole("menuitem", { name: "Mark as watched" }),
	);
	await waitFor(() =>
		expect(setItemState).toHaveBeenCalledExactlyOnceWith("movie-1", {
			played: true,
		}),
	);
	desktop.snapshot.itemStates = { "movie-1": { played: true } };
	view.rerender(shell());
	fireEvent.click(await screen.findByRole("button", { name: "More actions" }));
	expect(
		await screen.findByRole("menuitem", { name: "Mark as unwatched" }),
	).toBeVisible();
});
