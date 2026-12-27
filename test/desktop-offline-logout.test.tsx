import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import { ErrorPage } from "@/components/status/error-page";
import { ProgressProvider } from "@/components/status/progress-indicator";
import * as session from "@/lib/session";
import * as api from "@/lib/media-api";

const fixture = vi.hoisted(() => ({ desktop: null as unknown }));
vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => fixture.desktop,
}));
vi.mock("next/navigation", () => ({
	usePathname: () => "/settings",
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

describe("offline Desktop logout entry points", () => {
	it("prepares and locks the offline Settings logout without contacting the server", async () => {
		const prepareLogout = vi.fn().mockResolvedValue(undefined);
		const lock = vi.fn().mockResolvedValue(undefined);
		window.zenstreamDesktop = { prepareLogout, lock } as never;
		fixture.desktop = {
			api: window.zenstreamDesktop,
			snapshot: {
				profile: "server",
				offline: true,
				accountId: "owner",
				username: "Owner",
				entries: [],
			},
			notify: vi.fn(),
		};
		vi.spyOn(session, "getAuthSession").mockReturnValue(null);
		const revoke = vi
			.spyOn(api, "revokeAuthSession")
			.mockResolvedValue(undefined);
		render(
			<ProgressProvider>
				<AppShell />
			</ProgressProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: /log out/i }));
		await waitFor(() => expect(lock).toHaveBeenCalledOnce());
		expect(prepareLogout).toHaveBeenCalledOnce();
		expect(revoke).not.toHaveBeenCalled();
	});
	it("keeps error-page authentication when durable preparation fails", async () => {
		const prepareLogout = vi.fn().mockRejectedValue(new Error("disk failure"));
		const lock = vi.fn().mockResolvedValue(undefined);
		window.zenstreamDesktop = { prepareLogout, lock } as never;
		fixture.desktop = {
			api: window.zenstreamDesktop,
			snapshot: { offline: true },
			notify: vi.fn(),
		};
		vi
			.spyOn(session, "getAuthSession")
			.mockReturnValue({ token: "token", userId: "owner", username: "Owner" });
		const clear = vi.spyOn(session, "clearAuthCookies");
		const revoke = vi
			.spyOn(api, "revokeAuthSession")
			.mockResolvedValue(undefined);
		render(
			<ErrorPage
				statusCode="404"
				titleKey="pageNotFoundTitle"
				messageKey="pageNotFoundMessage"
			/>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Profile" }));
		fireEvent.click(screen.getByRole("button", { name: "Log out" }));
		await waitFor(() => expect(prepareLogout).toHaveBeenCalledOnce());
		expect(clear).not.toHaveBeenCalled();
		expect(lock).not.toHaveBeenCalled();
		expect(revoke).not.toHaveBeenCalled();
		expect(
			await screen.findByText("Could not sign out. Try again."),
		).toHaveAttribute("role", "alert");
	});
	it("locks error-page logout without a network request while offline", async () => {
		const prepareLogout = vi.fn().mockResolvedValue(undefined);
		const lock = vi.fn().mockResolvedValue(undefined);
		window.zenstreamDesktop = { prepareLogout, lock } as never;
		fixture.desktop = {
			api: window.zenstreamDesktop,
			snapshot: { offline: true },
			notify: vi.fn(),
		};
		vi
			.spyOn(session, "getAuthSession")
			.mockReturnValue({ token: "token", userId: "owner", username: "Owner" });
		const clear = vi.spyOn(session, "clearAuthCookies");
		const revoke = vi
			.spyOn(api, "revokeAuthSession")
			.mockResolvedValue(undefined);
		render(
			<ErrorPage
				statusCode="404"
				titleKey="pageNotFoundTitle"
				messageKey="pageNotFoundMessage"
			/>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Profile" }));
		fireEvent.click(screen.getByRole("button", { name: "Log out" }));
		await waitFor(() => expect(lock).toHaveBeenCalledOnce());
		expect(prepareLogout).toHaveBeenCalledOnce();
		expect(clear).toHaveBeenCalledOnce();
		expect(revoke).not.toHaveBeenCalled();
	});

	it.each([
		{ label: "online", snapshot: { offline: false }, shouldRevoke: true },
		{ label: "unknown", snapshot: null, shouldRevoke: false },
	])(
		"handles error-page logout when host state is $label",
		async ({ snapshot, shouldRevoke }) => {
			const prepareLogout = vi.fn().mockResolvedValue(undefined);
			const lock = vi.fn().mockResolvedValue(undefined);
			window.zenstreamDesktop = { prepareLogout, lock } as never;
			fixture.desktop = {
				api: window.zenstreamDesktop,
				snapshot,
				notify: vi.fn(),
			};
			vi
				.spyOn(session, "getAuthSession")
				.mockReturnValue({ token: "token", userId: "owner", username: "Owner" });
			const revoke = vi
				.spyOn(api, "revokeAuthSession")
				.mockResolvedValue(undefined);
			render(
				<ErrorPage
					statusCode="404"
					titleKey="pageNotFoundTitle"
					messageKey="pageNotFoundMessage"
				/>,
			);
			fireEvent.click(await screen.findByRole("button", { name: "Profile" }));
			fireEvent.click(screen.getByRole("button", { name: "Log out" }));
			await waitFor(() => expect(lock).toHaveBeenCalledOnce());
			expect(prepareLogout).toHaveBeenCalledOnce();
			expect(revoke).toHaveBeenCalledTimes(shouldRevoke ? 1 : 0);
		},
	);

	it("keeps the offline Settings session when preparation fails", async () => {
		const prepareLogout = vi.fn().mockRejectedValue(new Error("disk failure"));
		const lock = vi.fn().mockResolvedValue(undefined);
		const notify = vi.fn();
		window.zenstreamDesktop = { prepareLogout, lock } as never;
		fixture.desktop = {
			api: window.zenstreamDesktop,
			snapshot: {
				profile: "server",
				offline: true,
				accountId: "owner",
				username: "Owner",
				entries: [],
			},
			notify,
		};
		vi.spyOn(session, "getAuthSession").mockReturnValue(null);
		const clear = vi.spyOn(session, "clearAuthCookies");
		const revoke = vi
			.spyOn(api, "revokeAuthSession")
			.mockResolvedValue(undefined);
		render(
			<ProgressProvider>
				<AppShell />
			</ProgressProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: /log out/i }));
		await waitFor(() =>
			expect(notify).toHaveBeenCalledWith("downloadSignOutFailed", true),
		);
		expect(clear).not.toHaveBeenCalled();
		expect(lock).not.toHaveBeenCalled();
		expect(revoke).not.toHaveBeenCalled();
		expect(screen.getByRole("button", { name: /log out/i })).toBeInTheDocument();
	});
	it("revokes an online Settings session after durable preparation", async () => {
		const snapshot = { offline: false, entries: [] };
		const prepareLogout = vi.fn().mockResolvedValue(undefined);
		const lock = vi.fn().mockResolvedValue(undefined);
		window.zenstreamDesktop = { prepareLogout, lock } as never;
		fixture.desktop = { api: window.zenstreamDesktop, snapshot, notify: vi.fn() };
		const auth = { token: "token", userId: "owner", username: "Owner" };
		vi.spyOn(session, "getAuthSession").mockReturnValue(auth);
		vi.spyOn(api, "validateBrowserSession").mockResolvedValue(auth);
		vi.spyOn(api, "fetchHomeData").mockResolvedValue({} as never);
		const revoke = vi
			.spyOn(api, "revokeAuthSession")
			.mockResolvedValue(undefined);
		render(
			<ProgressProvider>
				<AppShell />
			</ProgressProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: /log out/i }));
		await waitFor(() => expect(lock).toHaveBeenCalledOnce());
		expect(prepareLogout).toHaveBeenCalledOnce();
		expect(revoke).toHaveBeenCalledOnce();
	});

	it("preserves browser-only error-page logout behavior", async () => {
		delete window.zenstreamDesktop;
		vi
			.spyOn(session, "getAuthSession")
			.mockReturnValue({ token: "token", userId: "owner", username: "Owner" });
		const clear = vi.spyOn(session, "clearAuthCookies");
		const revoke = vi
			.spyOn(api, "revokeAuthSession")
			.mockResolvedValue(undefined);
		render(
			<ErrorPage
				statusCode="404"
				titleKey="pageNotFoundTitle"
				messageKey="pageNotFoundMessage"
			/>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Profile" }));
		fireEvent.click(screen.getByRole("button", { name: "Log out" }));
		expect(clear).toHaveBeenCalledOnce();
		expect(revoke).not.toHaveBeenCalled();
	});
});
