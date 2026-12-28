import { afterEach, describe, expect, it } from "vitest";
import {
	AUTH_IDENTITY_CHANGED,
	clearAuthCookies,
	getAuthSession,
	setAuthCookies,
} from "@/lib/session";

describe("auth cookies", () => {
	afterEach(() => {
		clearAuthCookies();
	});

	it("persists and reads the session", () => {
		setAuthCookies({ token: "token-1", userId: "user-1", username: "Alex" });

		expect(getAuthSession()).toEqual({
			token: "",
			userId: "user-1",
			username: "Alex",
		});
	});

	it("returns null when auth cookies are missing", () => {
		clearAuthCookies();

		expect(getAuthSession()).toBeNull();
	});

	it("notifies identity listeners after changing or clearing cookies", () => {
		const identities: Array<string | null> = [];
		const listener = () => identities.push(getAuthSession()?.userId ?? null);
		window.addEventListener(AUTH_IDENTITY_CHANGED, listener);
		try {
			setAuthCookies({ token: "", userId: "user-1", username: "Alex" });
			clearAuthCookies();
			expect(identities).toEqual(["user-1", null]);
		} finally {
			window.removeEventListener(AUTH_IDENTITY_CHANGED, listener);
		}
	});
});
