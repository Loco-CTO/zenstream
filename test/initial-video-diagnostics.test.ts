import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createVideoStartupDiagnostics,
	writeVideoDiagnosticsEnabled,
} from "@/lib/initial-video-diagnostics";

describe("initial video startup diagnostic bounds", () => {
	afterEach(() => {
		writeVideoDiagnosticsEnabled(false);
		vi.restoreAllMocks();
	});

	it("ignores inactive attempts and caps durations without persistent measurements", () => {
		const diagnostics = createVideoStartupDiagnostics();
		const clock = vi.spyOn(performance, "now").mockReturnValue(10);
		expect(diagnostics.begin()).toBeUndefined();
		expect(clock).not.toHaveBeenCalled();

		writeVideoDiagnosticsEnabled(true);
		const prior = diagnostics.begin()!;
		prior.negotiating();
		const current = diagnostics.begin()!;
		prior.negotiated();
		prior.finish("negotiation failed");
		expect(diagnostics.getSnapshot()).toEqual({ outcome: "pending" });

		current.negotiating();
		clock.mockReturnValue(150_000);
		current.negotiated();
		clock.mockReturnValue(200_000);
		current.ready();
		current.finish("media failed");
		expect(diagnostics.getSnapshot()).toEqual({
			negotiationMs: 120_000,
			readinessMs: 50_000,
			outcome: "media failed",
		});
		current.finish("replaced");
		expect(diagnostics.getSnapshot()?.outcome).toBe("media failed");
		expect(window.sessionStorage.length).toBe(1);
		diagnostics.clear();
		expect(diagnostics.getSnapshot()).toBeNull();
	});

	it("reschedules a queued frame submitted before this transport was attached", () => {
		const diagnostics = createVideoStartupDiagnostics();
		const clock = vi.spyOn(performance, "now").mockReturnValue(10);
		writeVideoDiagnosticsEnabled(true);
		const attempt = diagnostics.begin()!;
		const video = document.createElement("video");
		const frames: VideoFrameRequestCallback[] = [];
		video.requestVideoFrameCallback = (fn) => frames.push(fn);
		video.cancelVideoFrameCallback = vi.fn();
		clock.mockReturnValue(100);
		attempt.observe(video, "hls.js", () => true);
		frames[0](101, { presentationTime: 99 } as VideoFrameCallbackMetadata);
		expect(frames).toHaveLength(2);
		expect(diagnostics.getSnapshot()?.outcome).toBe("pending");
		frames[1](145, { presentationTime: 140 } as VideoFrameCallbackMetadata);
		expect(diagnostics.getSnapshot()).toEqual({
			transport: "hls.js",
			firstFrameMs: 130,
			frameSignal: "presented",
			outcome: "started",
		});
	});
});
