import { afterEach, describe, expect, it, vi } from "vitest";
import {
	initialVideoProfile,
	supportsInitialVideoProfile,
} from "@/lib/initial-video-quality";

describe("initial video link hints", () => {
	it.each([
		[undefined, undefined],
		[{}, undefined],
		[{ downlink: 0, effectiveType: "4g" }, undefined],
		[{ downlink: -1, effectiveType: "unknown" }, undefined],
		[{ downlink: 5 }, undefined],
		[{ downlink: 15, effectiveType: "3g" }, undefined],
		[{ downlink: 4.5, effectiveType: "4g" }, "video-720p-v1"],
		[{ downlink: 3 }, "video-720p-v1"],
		[{ downlink: 2.9 }, "video-480p-v1"],
		[{ effectiveType: "3g" }, "video-480p-v1"],
		[{ effectiveType: "2g" }, "video-480p-v1"],
		[{ effectiveType: "slow-2g" }, "video-480p-v1"],
	])(
		"selects using only a meaningful initial hint from %j",
		(hint, expected) => {
			expect(initialVideoProfile(hint)).toBe(expected);
		},
	);
});

describe("optional initial video capability", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it("bounds a stuck public configuration read without waiting for its late body", async () => {
		vi.useFakeTimers();
		const response = Promise.withResolvers<Response>();
		const request = vi
			.spyOn(globalThis, "fetch")
			.mockReturnValue(response.promise);
		const result = supportsInitialVideoProfile(
			"video-480p-v1",
			new AbortController().signal,
		);
		await vi.advanceTimersByTimeAsync(600);
		expect(await result).toBe(false);
		expect(request).toHaveBeenCalledWith(
			expect.stringMatching(/\/api\/config$/),
			expect.objectContaining({ credentials: "omit", cache: "no-store" }),
		);
		expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
		response.resolve(
			Response.json({ videoStreamingProfiles: ["video-480p-v1"] }),
		);
	});
});
