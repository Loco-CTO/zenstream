import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
	explicitSignIn,
	DesktopScopeClearError,
	DesktopLogoutBarrier,
	desktopLogoutBarrier,
	explicitDesktopLogout,
} from "@/lib/explicit-sign-in";
import { authenticateByName } from "@/lib/media-api";
import { LoginPage } from "@/components/pages/login-page";
import { ProgressProvider } from "@/components/status/progress-indicator";

vi.mock("@/lib/media-api", () => ({ authenticateByName: vi.fn() }));
afterEach(() => vi.resetAllMocks());

describe("explicit desktop sign-in", () => {
	it.each(["invalid credentials", "temporary network failure"])(
		"retains the previously authorized offline scope after %s",
		async (reason) => {
			const prior = { profile: "owner", cookiePresent: true };
			const signIn = vi.fn().mockRejectedValue(new Error(reason));
			await expect(
				explicitSignIn("owner", "password", { signIn }),
			).rejects.toThrow(reason);
			expect(authenticateByName).not.toHaveBeenCalled();
			expect(prior).toEqual({ profile: "owner", cookiePresent: true });
		},
	);
	it("blocks unsafe fallback when the staged Desktop bridge is unavailable", async () => {
		await expect(
			explicitSignIn("new-user", "password", {}),
		).rejects.toBeInstanceOf(DesktopScopeClearError);
		expect(authenticateByName).not.toHaveBeenCalled();
	});
	it("waits for staged sign-in and never submits credentials from the renderer", async () => {
		const gate = Promise.withResolvers<void>();
		const signIn = vi.fn(async () => {
			await gate.promise;
			return true;
		});
		const request = explicitSignIn("new-user", "password", { signIn });
		expect(authenticateByName).not.toHaveBeenCalled();
		gate.resolve();
		await expect(request).resolves.toBeNull();
		expect(signIn).toHaveBeenCalledWith("new-user", "password");
	});
	it("waits for the previous delayed logout lock before new credentials", async () => {
		const revoke = Promise.withResolvers<void>();
		const oldLock = Promise.withResolvers<void>();
		const barrier = new DesktopLogoutBarrier();
		const lock = vi
			.fn()
			.mockImplementationOnce(() => oldLock.promise)
			.mockResolvedValue(undefined);
		barrier.track(revoke.promise.then(() => lock()));
		const signIn = vi.fn().mockResolvedValue(true);
		const next = explicitSignIn("new-user", "password", { signIn }, barrier);
		expect(lock).not.toHaveBeenCalled();
		expect(authenticateByName).not.toHaveBeenCalled();
		revoke.resolve();
		await Promise.resolve();
		expect(lock).toHaveBeenCalledTimes(1);
		expect(authenticateByName).not.toHaveBeenCalled();
		oldLock.resolve();
		await next;
		expect(lock).toHaveBeenCalledTimes(1);
		expect(signIn).toHaveBeenCalledOnce();
		expect(authenticateByName).not.toHaveBeenCalled();
	});
	it("blocks new credentials if the pending logout lock fails", async () => {
		const gate = Promise.withResolvers<void>();
		const barrier = new DesktopLogoutBarrier();
		barrier.track(gate.promise);
		const signIn = vi.fn();
		const next = explicitSignIn("new-user", "password", { signIn }, barrier);
		gate.reject(new Error("write failure"));
		await expect(next).rejects.toBeInstanceOf(DesktopScopeClearError);
		expect(signIn).not.toHaveBeenCalled();
		expect(authenticateByName).not.toHaveBeenCalled();
	});
	it("does not revoke remotely or report logout when durable preparation fails", async () => {
		const bridge = {
			prepareLogout: vi.fn().mockRejectedValue(new Error("disk")),
			lock: vi.fn(),
		};
		const done = vi.fn();
		const revoke = vi.fn();
		await expect(
			explicitDesktopLogout(bridge, done, revoke),
		).rejects.toBeInstanceOf(DesktopScopeClearError);
		expect(done).not.toHaveBeenCalled();
		expect(revoke).not.toHaveBeenCalled();
		expect(bridge.lock).not.toHaveBeenCalled();
	});
	it("serializes logout before sign-in and suppresses duplicate logout", async () => {
		const pending = Promise.withResolvers<void>();
		const order: string[] = [];
		const bridge = {
			prepareLogout: vi.fn(async () => {
				order.push("prepare");
			}),
			lock: vi.fn(async () => {
				order.push("lock");
			}),
			signIn: vi.fn(async () => {
				order.push("login");
				return true;
			}),
		};
		const revoke = vi.fn(async () => {
			order.push("revoke");
			await pending.promise;
		});
		const done = vi.fn(() => order.push("done"));
		const first = explicitDesktopLogout(bridge, done, revoke);
		const duplicate = explicitDesktopLogout(bridge, done, revoke);
		const login = explicitSignIn("new", "pass", bridge, desktopLogoutBarrier);
		await Promise.resolve();
		await Promise.resolve();
		expect(authenticateByName).not.toHaveBeenCalled();
		pending.resolve();
		await Promise.all([first, duplicate, login]);
		expect(bridge.prepareLogout).toHaveBeenCalledOnce();
		expect(revoke).toHaveBeenCalledOnce();
		expect(order).toEqual(["prepare", "done", "revoke", "lock", "login"]);
	});
	it("does not require the desktop bridge for browser login", async () => {
		vi.mocked(authenticateByName).mockResolvedValue({} as never);
		await explicitSignIn("user", "password");
		expect(authenticateByName).toHaveBeenCalledOnce();
	});
	it("reports the storage failure rather than suggesting wrong credentials", async () => {
		const onLogin = vi.fn().mockRejectedValue(new DesktopScopeClearError());
		const { container } = render(
			<ProgressProvider>
				<LoginPage onLogin={onLogin} />
			</ProgressProvider>,
		);
		fireEvent.change(container.querySelector('input[autocomplete="username"]')!, {
			target: { value: "user" },
		});
		fireEvent.change(
			container.querySelector('input[autocomplete="current-password"]')!,
			{ target: { value: "secret" } },
		);
		fireEvent.click(screen.getByRole("button", { name: "Login" }));
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Check storage access and try again",
		);
	});
});
