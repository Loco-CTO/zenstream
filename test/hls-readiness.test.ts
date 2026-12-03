import { afterEach, describe, expect, it, vi } from "vitest";
import { waitForPlaybackReady } from "@/lib/media-api";

const session = { token: "fixture", userId: "viewer", username: "Viewer" };
const worker = "short-fixture";
const status = (sessionState: string, playlistReady?: unknown) =>
	Response.json({ sessionId: worker, sessionState, playlistReady });

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("HLS startup readiness", () => {
	it("accepts a completed short transcode when polling missed the ready state", async () => {
		vi.useFakeTimers();
		const fetch = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(status("starting", false))
			.mockImplementation(async () => status("completed", true));
		const pending = waitForPlaybackReady(session, worker, { timeoutMs: 1_050 });
		const result = expect(pending).resolves.toMatchObject({
			sessionState: "completed",
			playlistReady: true,
		});
		await vi.runAllTimersAsync();
		await result;
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it.each([undefined, true])(
		"preserves ready with a legacy or positive playlist flag (%s)",
		async (playlistReady) => {
			const fetch = vi
				.spyOn(globalThis, "fetch")
				.mockResolvedValueOnce(status("ready", playlistReady));
			await expect(waitForPlaybackReady(session, worker)).resolves.toMatchObject({
				sessionState: "ready",
			});
			expect(fetch).toHaveBeenCalledOnce();
		},
	);

	it.each([undefined, false, "true"])(
		"rejects completed without explicit boolean playlist availability (%s)",
		async (playlistReady) => {
			vi.useFakeTimers();
			const fetch = vi
				.spyOn(globalThis, "fetch")
				.mockImplementation(async () => status("completed", playlistReady));
			const pending = waitForPlaybackReady(session, worker, { timeoutMs: 1_050 });
			const result = expect(pending).rejects.toThrow(
				"Playback session failed before becoming ready.",
			);
			await vi.runAllTimersAsync();
			await result;
			expect(fetch).toHaveBeenCalledOnce();
		},
	);

	it.each(["failed", "expired", "stopping"])(
		"does not accept %s despite a visible playlist",
		async (sessionState) => {
			const fetch = vi
				.spyOn(globalThis, "fetch")
				.mockImplementation(async () => status(sessionState, true));
			await expect(waitForPlaybackReady(session, worker)).rejects.toThrow(
				"Playback session failed before becoming ready.",
			);
			expect(fetch).toHaveBeenCalledOnce();
		},
	);

	it("continues to wait when a running ready worker explicitly has no playlist", async () => {
		vi.useFakeTimers();
		const fetch = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(status("ready", false))
			.mockResolvedValueOnce(status("ready", true));
		const pending = waitForPlaybackReady(session, worker);
		await vi.advanceTimersByTimeAsync(350);
		await expect(pending).resolves.toMatchObject({ playlistReady: true });
		expect(fetch).toHaveBeenCalledTimes(2);
	});
});
