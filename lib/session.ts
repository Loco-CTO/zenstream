import {
	activateOwnAvatarCache,
	clearOwnAvatarCache,
} from "@/lib/own-avatar-cache";

export interface AuthSession {
	readonly downloads?: ReturnType<
		typeof import("./download-catalogue").downloadCatalogue
	>;
	token: string;
	userId: string;
	username: string;
	avatarVersion?: string | null;
	canAdminister?: boolean;
	refreshToken?: string | null;
	accessExpiresAt?: string | null;
	refreshExpiresAt?: string | null;
}

const COOKIE_TOKEN = "token";
const COOKIE_USER_ID = "userId";
const COOKIE_USERNAME = "username";
const IDENTITY_COOKIE_MAX_AGE = 90 * 24 * 60 * 60;
export const AUTH_IDENTITY_CHANGED = "zenstream:auth-identity-changed";

function notifyIdentityChanged() {
	if (typeof window !== "undefined")
		window.dispatchEvent(new Event(AUTH_IDENTITY_CHANGED));
}

export function getAuthSession(): AuthSession | null {
	// Legacy token cookies are intentionally ignored; browser auth now uses the
	// Orchestrator's HttpOnly session cookie.
	deleteCookie(COOKIE_TOKEN);
	const token = null;
	const userId = readCookie(COOKIE_USER_ID);
	const username = readCookie(COOKIE_USERNAME);

	if (!userId) {
		return null;
	}

	return {
		token: token ?? "",
		userId,
		username: username || "ZenStream",
	};
}

export function setAuthCookies(session: AuthSession) {
	// The browser bearer is issued by the Orchestrator as an HttpOnly cookie.
	// Keep only non-sensitive identity metadata client-readable for hydration.
	activateOwnAvatarCache(session.userId, readCookie(COOKIE_USER_ID));
	deleteCookie(COOKIE_TOKEN);
	writeCookie(COOKIE_USER_ID, session.userId);
	writeCookie(COOKIE_USERNAME, session.username);
	notifyIdentityChanged();
}

export function clearAuthCookies() {
	clearOwnAvatarCache();
	deleteCookie(COOKIE_TOKEN);
	deleteCookie(COOKIE_USER_ID);
	deleteCookie(COOKIE_USERNAME);
	notifyIdentityChanged();
}

function readCookie(name: string) {
	if (typeof document === "undefined") return null;

	const prefix = `${name}=`;
	const cookie = document.cookie
		.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith(prefix));

	return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null;
}

function writeCookie(name: string, value: string) {
	document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${IDENTITY_COOKIE_MAX_AGE}; samesite=strict`;
}

function deleteCookie(name: string) {
	if (typeof document === "undefined") return;
	document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; samesite=lax`;
}
