import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import { ProgressProvider } from "@/components/status/progress-indicator";
import * as session from "@/lib/session";
import * as api from "@/lib/media-api";

const fixture = vi.hoisted(() => ({ desktop: null as unknown }));
vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => fixture.desktop,
}));
vi.mock("next/navigation", () => ({
	usePathname: () => "/",
	useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
	useSearchParams: () => new URLSearchParams(),
}));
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
	vi.restoreAllMocks();
	fixture.desktop = null;
	delete window.zenstreamDesktop;
});

it.each(["offline", "handover"])(
	"does not use the old raw browser session for catalog refresh during %s",
	async (state) => {
		const auth = { token: "", userId: "candidate", username: "Candidate" };
		const desktop = {
			api: {},
			snapshot: {
				profile: "Candidate",
				accountId: "candidate",
				offline: false,
				connected: true,
				handoverPending: false,
				entries: [],
			},
			notify: vi.fn(),
		};
		fixture.desktop = desktop;
		window.zenstreamDesktop = {} as never;
		vi.spyOn(session, "getAuthSession").mockReturnValue(auth);
		vi.spyOn(api, "validateBrowserSession").mockResolvedValue(auth);
		const pending = Promise.withResolvers<never>();
		const library = vi.spyOn(api, "getLibraryViews").mockResolvedValue([]);
		const load = vi
			.spyOn(api, "fetchHomeData")
			.mockImplementationOnce(() => pending.promise)
			.mockImplementation(() => new Promise(() => {}));
		const renderShell = () => (
			<ProgressProvider>
				<AppShell />
			</ProgressProvider>
		);
		const view = render(renderShell());
		await waitFor(() => expect(load).toHaveBeenCalled());
		desktop.snapshot = {
			profile: "Previous",
			accountId: "previous-owner",
			offline: state === "offline",
			connected: true,
			handoverPending: state === "handover",
			entries: [],
		};
		view.rerender(renderShell());
		const before = load.mock.calls.length;
		const libraryBefore = library.mock.calls.length;
		const link = document.createElement("a");
		link.href = "/library";
		link.dataset.prefetchMedia = "true";
		document.body.append(link);
		fireEvent.pointerDown(link);
		expect(library).toHaveBeenCalledTimes(libraryBefore);
		link.remove();
		await act(async () => {
			window.dispatchEvent(new CustomEvent("zenstream:catalog-changed"));
			pending.reject(new Error("disconnected"));
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(load).toHaveBeenCalledTimes(before);
	},
);
