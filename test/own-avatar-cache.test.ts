import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	activateOwnAvatarCache,
	clearOwnAvatarCache,
	lastOwnAvatarServer,
	readOwnAvatar,
	refreshOwnAvatar,
} from "@/lib/own-avatar-cache";

const fetchAvatar = vi.fn();

// The cache uses only these IndexedDB operations. Keep their callbacks asynchronous.
function installAvatarDatabase() {
	const values = new Map<string, unknown>();
	const db = {
		objectStoreNames: { contains: () => true },
		transaction: () => {
			const transaction = {
				oncomplete: undefined as (() => void) | undefined,
				objectStore: () => ({
					get: (key: string) => {
						const request = {
							result: values.get(key),
							onsuccess: undefined as (() => void) | undefined,
						};
						queueMicrotask(() => request.onsuccess?.());
						return request;
					},
					put: (value: unknown, key: string) => {
						values.set(key, value);
						queueMicrotask(() => transaction.oncomplete?.());
					},
					delete: (key: string) => {
						values.delete(key);
						queueMicrotask(() => transaction.oncomplete?.());
					},
					clear: () => {
						values.clear();
						queueMicrotask(() => transaction.oncomplete?.());
					},
				}),
			};
			return transaction;
		},
	};
	Object.defineProperty(window, "indexedDB", {
		configurable: true,
		value: {
			open: () => {
				const request = {
					result: db,
					onsuccess: undefined as (() => void) | undefined,
				};
				queueMicrotask(() => request.onsuccess?.());
				return request;
			},
		},
	});
	return values;
}

const session = { token: "", userId: "user-1", username: "Alex" };
const server = "https://server.example";
const blob = new Blob(["avatar"], { type: "image/webp" });
const response = () =>
	({ ok: true, status: 200, blob: async () => blob }) as Response;

describe("own avatar storage", () => {
	beforeEach(() => {
		fetchAvatar.mockReset();
		vi.stubGlobal("fetch", fetchAvatar);
		vi.stubEnv("ZENSTREAM_ORCHESTRATOR_URL", "https://server.example");
		installAvatarDatabase();
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	it("stores the authenticated avatar for its server and account only", async () => {
		fetchAvatar.mockResolvedValue(response());
		const result = await refreshOwnAvatar(
			session,
			"v1",
			new AbortController().signal,
		);
		expect(result).toEqual({ version: "v1", blob });
		expect(fetchAvatar).toHaveBeenCalledWith(
			"https://server.example/api/users/user-1/avatar?v=v1",
			expect.objectContaining({ cache: "no-store", credentials: "include" }),
		);
		expect(await readOwnAvatar(server, "user-1")).toEqual(result);
		expect(await readOwnAvatar(server, "user-2")).toBeNull();
		expect(await readOwnAvatar("https://other.example", "user-1")).toBeNull();
	});

	it("discards a response that arrives after logout", async () => {
		let finish!: (value: Response) => void;
		fetchAvatar.mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		const pending = refreshOwnAvatar(session, "v1", new AbortController().signal);
		clearOwnAvatarCache();
		finish(response());
		expect(await pending).toBeNull();
		expect(await readOwnAvatar(server, "user-1")).toBeNull();
	});

	it("only recovers the last verified server for the same account", () => {
		activateOwnAvatarCache("user-1", "user-1");
		expect(lastOwnAvatarServer("user-1")).toBe(server);
		expect(lastOwnAvatarServer("user-2")).toBeNull();
	});
});
