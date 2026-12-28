import {
	authenticatedFetch,
	orchestratorBaseUrl,
} from "@/lib/authenticated-request";
import type { AuthSession } from "@/lib/session";

const DATABASE = "zenstream-own-avatars";
const STORE = "avatars";
const INVALIDATION_KEY = "zenstream.own-avatar-invalidation";
const OWNER_KEY = "zenstream.own-avatar-owner";
export const OWN_AVATAR_INVALIDATED = "zenstream:own-avatar-invalidated";
const MAX_AVATAR_BYTES = 20 * 1024 * 1024;
const AVATAR_TYPES = new Set([
	"image/webp",
	"image/gif",
	"image/png",
	"image/jpeg",
]);

export type CachedOwnAvatar = { version: string; blob: Blob };

let database: Promise<IDBDatabase> | null = null;
let generation = 0;

export function ownAvatarKey(serverUrl: string, userId: string) {
	return JSON.stringify([new URL(serverUrl).href.replace(/\/+$/, ""), userId]);
}

function openDatabase() {
	if (typeof window === "undefined" || !window.indexedDB)
		return Promise.reject(new Error("Avatar storage is unavailable."));
	if (!database) {
		const opening = new Promise<IDBDatabase>((resolve, reject) => {
			const request = window.indexedDB.open(DATABASE, 1);
			request.onupgradeneeded = () => {
				if (!request.result.objectStoreNames.contains(STORE))
					request.result.createObjectStore(STORE);
			};
			request.onsuccess = () => {
				const result = request.result;
				result.onversionchange = () => {
					result.close();
					if (database === opening) database = null;
				};
				resolve(result);
			};
			request.onerror = () => reject(request.error);
		});
		database = opening;
		void opening.catch(() => {
			if (database === opening) database = null;
		});
	}
	return database;
}

function storedGeneration() {
	try {
		return window.localStorage.getItem(INVALIDATION_KEY) ?? "";
	} catch {
		return "";
	}
}

function cacheGeneration() {
	return `${generation}:${storedGeneration()}`;
}

export function isOwnAvatarInvalidation(event: StorageEvent) {
	return event.key === INVALIDATION_KEY || event.key === null;
}

export async function readOwnAvatar(serverUrl: string, userId: string) {
	try {
		const db = await openDatabase();
		return await new Promise<CachedOwnAvatar | null>((resolve, reject) => {
			const transaction = db.transaction(STORE, "readonly");
			const request = transaction
				.objectStore(STORE)
				.get(ownAvatarKey(serverUrl, userId));
			request.onsuccess = () => {
				const entry = request.result as Partial<CachedOwnAvatar> | undefined;
				resolve(
					typeof entry?.version === "string" &&
						entry.blob instanceof Blob &&
						AVATAR_TYPES.has(entry.blob.type) &&
						entry.blob.size <= MAX_AVATAR_BYTES
						? (entry as CachedOwnAvatar)
						: null,
				);
			};
			request.onerror = () => reject(request.error);
		});
	} catch {
		return null;
	}
}

async function updateStore(update: (store: IDBObjectStore) => void) {
	const db = await openDatabase();
	await new Promise<void>((resolve, reject) => {
		const transaction = db.transaction(STORE, "readwrite");
		update(transaction.objectStore(STORE));
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}

export function clearOwnAvatarCache() {
	generation += 1;
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(
			INVALIDATION_KEY,
			`${Date.now()}:${Math.random()}`,
		);
	} catch {
		// The in-memory generation still invalidates requests in this tab.
	}
	window.dispatchEvent(new Event(OWN_AVATAR_INVALIDATED));
	void updateStore((store) => store.clear()).catch(() => undefined);
}

export function activateOwnAvatarCache(
	userId: string,
	previousUserId: string | null,
) {
	if (typeof window === "undefined") return;
	const owner = ownAvatarKey(orchestratorBaseUrl(), userId);
	try {
		const previousOwner = window.localStorage.getItem(OWNER_KEY);
		if (previousUserId !== userId || (previousOwner && previousOwner !== owner))
			clearOwnAvatarCache();
		window.localStorage.setItem(OWNER_KEY, owner);
	} catch {
		if (previousUserId !== userId) clearOwnAvatarCache();
	}
}

// The cached app shell may load without runtime configuration while offline.
// This scope is only for reading an existing image, never for network requests.
export function lastOwnAvatarServer(userId: string): string | null {
	if (typeof window === "undefined") return null;
	try {
		const owner = JSON.parse(
			window.localStorage.getItem(OWNER_KEY) ?? "null",
		) as unknown;
		if (
			!Array.isArray(owner) ||
			owner.length !== 2 ||
			owner[1] !== userId ||
			typeof owner[0] !== "string"
		)
			return null;
		const server = new URL(owner[0]);
		return (server.protocol === "https:" || server.protocol === "http:") &&
			!server.username &&
			!server.password
			? owner[0]
			: null;
	} catch {
		return null;
	}
}

export async function refreshOwnAvatar(
	session: AuthSession,
	version: string,
	signal: AbortSignal,
): Promise<CachedOwnAvatar | null> {
	const serverUrl = orchestratorBaseUrl();
	const started = cacheGeneration();
	const response = await authenticatedFetch(
		session,
		`/api/users/${encodeURIComponent(session.userId)}/avatar?v=${encodeURIComponent(version)}`,
		{ cache: "no-store", signal },
		{ notifyOnUnauthorized: false },
	);
	if (response.status === 404) {
		if (!signal.aborted && started === cacheGeneration()) {
			await updateStore((store) => {
				if (!signal.aborted && started === cacheGeneration())
					store.delete(ownAvatarKey(serverUrl, session.userId));
			}).catch(() => undefined);
		}
		return null;
	}
	if (!response.ok) throw new Error("Could not refresh the avatar.");
	const blob = await response.blob();
	if (!AVATAR_TYPES.has(blob.type) || !blob.size || blob.size > MAX_AVATAR_BYTES)
		throw new Error("Invalid avatar response.");
	if (signal.aborted || started !== cacheGeneration()) return null;
	const entry = { version, blob };
	await updateStore((store) => {
		if (!signal.aborted && started === cacheGeneration())
			store.put(entry, ownAvatarKey(serverUrl, session.userId));
	}).catch(() => undefined);
	return signal.aborted || started !== cacheGeneration() ? null : entry;
}
