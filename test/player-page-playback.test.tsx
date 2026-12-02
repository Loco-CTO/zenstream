import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	PlaybackBehaviorPreferencesProvider,
	playbackBehaviorStorageKey,
} from "@/components/playback-behavior-preferences-provider";
import { PlayerPage } from "@/components/pages/player-page";
import { SubtitlePreferencesProvider } from "@/components/subtitle-preferences-provider";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n";
import type {
	DetailData,
	MediaItem,
	MediaSource,
	PlaybackInfo,
} from "@/lib/media-api";
import type { SyncplayGroup } from "@/lib/syncplay";

const mocks = vi.hoisted(() => ({
	endPlaybackViewer: vi.fn(),
	heartbeatPlaybackViewer: vi.fn(),
	startupWorkerCancel: vi.fn(),
	getPlaybackInfo: vi.fn(),
	getPlaybackMarkers: vi.fn(),
	getPlaybackSource: vi.fn(),
	getTrickplayInfo: vi.fn(),
	waitForPlaybackReady: vi.fn(),
	getPlaybackPreference: vi.fn(),
	getEpisodes: vi.fn(),
	getSeasons: vi.fn(),
	presence: vi.fn(),
	setWatchingTogether: vi.fn(),
	serverNow: vi.fn(),
	replace: vi.fn(),
	searchParams: new URLSearchParams(),
	active: null as SyncplayGroup | null,
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({
		back: vi.fn(),
		push: vi.fn(),
		replace: mocks.replace,
	}),
	usePathname: () => "/play/item-1",
	useSearchParams: () => mocks.searchParams,
}));

vi.mock("@/lib/media-api", async () => {
	const actual =
		await vi.importActual<typeof import("@/lib/media-api")>("@/lib/media-api");
	return {
		...actual,
		endPlaybackViewer: mocks.endPlaybackViewer,
		heartbeatPlaybackViewer: mocks.heartbeatPlaybackViewer,
		cancelPlaybackSession: mocks.startupWorkerCancel,
		getEpisodes: mocks.getEpisodes,
		getPlaybackInfo: mocks.getPlaybackInfo,
		getPlaybackMarkers: mocks.getPlaybackMarkers,
		getPlaybackSource: mocks.getPlaybackSource,
		getSeasons: mocks.getSeasons,
		getTrickplayInfo: mocks.getTrickplayInfo,
		waitForPlaybackReady: mocks.waitForPlaybackReady,
	};
});

vi.mock("@/lib/preferences", async () => {
	const actual =
		await vi.importActual<typeof import("@/lib/preferences")>(
			"@/lib/preferences",
		);
	return { ...actual, getPlaybackPreference: mocks.getPlaybackPreference };
});

vi.mock("@/lib/player-navigation", () => ({
	getLastNonPlayerPath: () => "/",
}));

vi.mock("@/lib/syncplay", () => ({
	useSyncplay: () => ({
		active: mocks.active,
		canControl: true,
		command: vi.fn().mockResolvedValue(undefined),
		create: vi.fn().mockResolvedValue(undefined),
		currentMember: mocks.active?.members[0] ?? null,
		groups: mocks.active ? [mocks.active] : [],
		join: vi.fn().mockResolvedValue(undefined),
		leave: vi.fn().mockResolvedValue(undefined),
		presence: mocks.presence,
		refresh: vi.fn().mockResolvedValue(undefined),
		removeMember: vi.fn().mockResolvedValue(undefined),
		serverNow: mocks.serverNow,
		setControls: vi.fn().mockResolvedValue(undefined),
		setWatchingTogether: mocks.setWatchingTogether,
	}),
}));

vi.mock("@/components/syncplay/group-menu", () => ({
	SyncplayGroupMenu: () => null,
}));

describe("PlayerPage playback startup", () => {
	const session = { token: "token", userId: "user", username: "Alex" };
	const source = {
		Id: "source-1",
		MediaStreams: [
			{ Index: 1, Type: "Audio", Language: "en", IsDefault: true },
			{ Index: 1000, Type: "Subtitle", Language: "en", IsDefault: true },
		],
	} satisfies MediaSource;
	const negotiatedSource = {
		...source,
		mode: "direct" as const,
		url: "/media/item-1.mp4",
	};

	beforeEach(() => {
		mocks.searchParams = new URLSearchParams("subtitle=off");
		mocks.active = {
			id: "group-1",
			name: "Alex's group",
			hostUserId: session.userId,
			hostName: session.username,
			allowViewerControls: false,
			itemId: "item-1",
			position: 0,
			playing: false,
			resumeWhenReady: false,
			revision: 1,
			mediaGeneration: 1,
			timelineRevision: 1,
			updatedAt: 0,
			members: [
				{
					userId: session.userId,
					username: session.username,
					viewing: true,
					loading: true,
					readyGeneration: -1,
					role: "host",
				},
			],
		};
		mocks.endPlaybackViewer.mockReset().mockResolvedValue({ stopWorker: false });
		mocks.startupWorkerCancel.mockReset().mockResolvedValue(undefined);
		mocks.heartbeatPlaybackViewer.mockReset().mockResolvedValue({ commands: [] });
		mocks.getPlaybackSource.mockReset().mockResolvedValue(source);
		mocks.getPlaybackInfo
			.mockReset()
			.mockResolvedValue({ source: negotiatedSource } satisfies PlaybackInfo);
		mocks.getPlaybackPreference
			.mockReset()
			.mockRejectedValue(new DOMException("request aborted", "AbortError"));
		mocks.getPlaybackMarkers.mockReset().mockResolvedValue(null);
		mocks.getTrickplayInfo.mockReset().mockResolvedValue(undefined);
		mocks.waitForPlaybackReady
			.mockReset()
			.mockResolvedValue({ sessionState: "ready" });
		mocks.getEpisodes.mockReset().mockResolvedValue([]);
		mocks.getSeasons.mockReset().mockResolvedValue([]);
		mocks.presence.mockReset().mockResolvedValue(undefined);
		mocks.setWatchingTogether.mockReset().mockResolvedValue(undefined);
		mocks.serverNow.mockReset().mockReturnValue(0);
		mocks.replace.mockReset();
		vi
			.spyOn(HTMLMediaElement.prototype, "load")
			.mockImplementation(() => undefined);
		vi
			.spyOn(HTMLMediaElement.prototype, "pause")
			.mockImplementation(() => undefined);
		vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
	});

	let restoreFrameApi: (() => void) | undefined;
	function installFrameApi() {
		const prototype = HTMLVideoElement.prototype;
		const methods = [
			"requestVideoFrameCallback",
			"cancelVideoFrameCallback",
		] as const;
		const original = methods.map((method) =>
			Object.getOwnPropertyDescriptor(prototype, method),
		);
		methods.forEach((method) =>
			Object.defineProperty(prototype, method, {
				value: () => 0,
				configurable: true,
				writable: true,
			}),
		);
		restoreFrameApi = () =>
			methods.forEach((method, i) => {
				const descriptor = original[i];
				if (descriptor) Object.defineProperty(prototype, method, descriptor);
				else Reflect.deleteProperty(prototype, method);
			});
	}
	let restoreFullscreenApi: (() => void) | undefined;

	afterEach(() => {
		restoreFullscreenApi?.();
		restoreFullscreenApi = undefined;
		window.localStorage.removeItem(playbackBehaviorStorageKey(session.userId));
		Reflect.deleteProperty(window, "__ZENSTREAM_RUNTIME_CONFIG__");
		Reflect.deleteProperty(navigator, "connection");
		window.sessionStorage.clear();
		vi.restoreAllMocks();
		restoreFrameApi?.();
		restoreFrameApi = undefined;
	});

	function mockFullscreenApi() {
		const fullscreenElementDescriptor = Object.getOwnPropertyDescriptor(
			document,
			"fullscreenElement",
		);
		const exitFullscreenDescriptor = Object.getOwnPropertyDescriptor(
			document,
			"exitFullscreen",
		);
		const requestFullscreenDescriptor = Object.getOwnPropertyDescriptor(
			HTMLElement.prototype,
			"requestFullscreen",
		);
		let activeElement: Element | null = null;
		let requestedElement: Element | null = null;
		const requestFullscreen = vi.fn(() => {
			activeElement = requestedElement;
			document.dispatchEvent(new Event("fullscreenchange"));
			return Promise.resolve();
		});
		const exitFullscreen = vi.fn(() => {
			activeElement = null;
			document.dispatchEvent(new Event("fullscreenchange"));
			return Promise.resolve();
		});
		Object.defineProperty(document, "fullscreenElement", {
			configurable: true,
			get: () => activeElement,
		});
		Object.defineProperty(document, "exitFullscreen", {
			configurable: true,
			value: exitFullscreen,
		});
		Object.defineProperty(HTMLElement.prototype, "requestFullscreen", {
			configurable: true,
			value: requestFullscreen,
		});
		return {
			get activeElement() {
				return activeElement;
			},
			exitFullscreen,
			setTarget(element: Element) {
				requestedElement = element;
			},
			restore() {
				if (fullscreenElementDescriptor)
					Object.defineProperty(
						document,
						"fullscreenElement",
						fullscreenElementDescriptor,
					);
				else Reflect.deleteProperty(document, "fullscreenElement");
				if (exitFullscreenDescriptor)
					Object.defineProperty(
						document,
						"exitFullscreen",
						exitFullscreenDescriptor,
					);
				else Reflect.deleteProperty(document, "exitFullscreen");
				if (requestFullscreenDescriptor)
					Object.defineProperty(
						HTMLElement.prototype,
						"requestFullscreen",
						requestFullscreenDescriptor,
					);
				else Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
			},
		};
	}

	const retryMovie = {
		Id: "item-1",
		Name: "Movie",
		Type: "Movie",
		RunTimeTicks: 120 * 10_000_000,
		UserData: { PlaybackPositionTicks: 12 * 10_000_000 },
	} as MediaItem;

	function playbackPage() {
		return (
			<I18nProvider locale="en">
				<ToastProvider>
					<PlaybackBehaviorPreferencesProvider userId={session.userId}>
						<SubtitlePreferencesProvider>
							<PlayerPage
								initialData={{
									item: retryMovie,
									seasons: [],
									episodes: [],
									similar: [],
								}}
								session={session}
							/>
						</SubtitlePreferencesProvider>
					</PlaybackBehaviorPreferencesProvider>
				</ToastProvider>
			</I18nProvider>
		);
	}

	let profileFixtureId = 0;

	function mockConnection(downlink: number) {
		Object.defineProperty(navigator, "connection", {
			configurable: true,
			value: { downlink, effectiveType: "4g" },
		});
	}

	function mockVideoAuto(
		downlink: number,
		payload: unknown = {
			videoStreamingProfiles: ["video-480p-v1", "video-720p-v1"],
		},
		optedIn = true,
	) {
		mocks.active = null;
		mocks.searchParams = new URLSearchParams("audio=3&subtitle=off");
		window.localStorage.setItem(
			playbackBehaviorStorageKey(session.userId),
			JSON.stringify({ initialVideoAutoQuality: optedIn }),
		);
		window.__ZENSTREAM_RUNTIME_CONFIG__ = {
			orchestratorUrl: `http://fixture-${++profileFixtureId}.invalid`,
		};
		mockConnection(downlink);
		return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			if (String(input).endsWith("/api/config")) return Response.json(payload);
			return new Response(null, { status: 404 });
		});
	}

	function profiledPlayback(profile = "video-480p-v1"): PlaybackInfo {
		return {
			videoStreamingProfile: profile,
			transport: "hls",
			audioStreamId: 3,
			source: {
				...negotiatedSource,
				MediaStreams: [
					...negotiatedSource.MediaStreams,
					{ Index: 3, Type: "Audio", Language: "ja" },
				],
				mode: "video-transcode",
				url: "/media/suggested.m3u8",
				sessionState: "starting",
				sessionId: "profile-worker",
				viewerSessionId: "profile-viewer",
			},
		};
	}

	it.each([
		{
			label: "opt-in is off",
			downlink: 1.8,
			on: false,
			requests: 0,
			payload: {},
		},
		{ label: "link is fast", downlink: 8, on: true, requests: 0, payload: {} },
		{ label: "link is unknown", downlink: 0, on: true, requests: 0, payload: {} },
		{
			label: "a server has the old response",
			downlink: 1.8,
			on: true,
			requests: 1,
			payload: { apiVersion: 2 },
		},
		{
			label: "a server only supports a different profile",
			downlink: 1.8,
			on: true,
			requests: 1,
			payload: { videoStreamingProfiles: ["video-720p-v1"] },
		},
	])(
		"keeps the original decision when $label",
		async ({ downlink, on, requests, payload }) => {
			const fetch = mockVideoAuto(downlink, payload, on);
			const view = render(playbackPage());
			await waitFor(() =>
				expect(view.container.querySelector("video")?.src).toContain(
					"/media/item-1.mp4",
				),
			);
			expect(mocks.getPlaybackInfo).toHaveBeenCalledExactlyOnceWith(
				session,
				retryMovie.Id,
				{
					audioStreamId: 3,
					startPositionSeconds: 12,
				},
			);
			expect(
				fetch.mock.calls.filter(([url]) => String(url).endsWith("/api/config")),
			).toHaveLength(requests);
		},
	);

	it.each([
		{ downlink: 2.2, profile: "video-480p-v1" },
		{ downlink: 4.2, profile: "video-720p-v1" },
	])(
		"starts only the acknowledged $profile, without restarting on changed hints or settings",
		async ({ downlink, profile }) => {
			mockVideoAuto(downlink);
			mocks.getPlaybackInfo.mockResolvedValueOnce(profiledPlayback(profile));
			const view = render(playbackPage());
			await waitFor(() =>
				expect(view.container.querySelector("video")?.src).toContain(
					"/media/suggested.m3u8",
				),
			);
			expect(mocks.getPlaybackInfo).toHaveBeenCalledExactlyOnceWith(
				session,
				retryMovie.Id,
				{
					audioStreamId: 3,
					startPositionSeconds: 12,
					sourceId: "source-1",
					videoStreamingProfile: profile,
				},
			);
			expect(mocks.waitForPlaybackReady).toHaveBeenCalledExactlyOnceWith(
				session,
				"profile-worker",
				{ signal: expect.any(AbortSignal) },
			);
			const key = playbackBehaviorStorageKey(session.userId);
			window.localStorage.setItem(
				key,
				JSON.stringify({ initialVideoAutoQuality: false }),
			);
			mockConnection(10);
			await act(async () => {
				window.dispatchEvent(
					new StorageEvent("storage", {
						key,
						newValue: window.localStorage.getItem(key),
					}),
				);
			});
			expect(mocks.getPlaybackInfo).toHaveBeenCalledOnce();
			expect(view.container.querySelector("video")?.src).toContain(
				"/media/suggested.m3u8",
			);

			// A fixed choice stays on the existing manual request, even after a profiled start.
			fireEvent.click(view.getByRole("button", { name: "Settings" }));
			fireEvent.click(view.getByRole("button", { name: "Quality" }));
			fireEvent.click(await view.findByRole("button", { name: "4 Mbps" }));
			await waitFor(() => expect(mocks.getPlaybackInfo).toHaveBeenCalledTimes(2));
			expect(mocks.getPlaybackInfo).toHaveBeenLastCalledWith(
				session,
				retryMovie.Id,
				{
					maxStreamingBitrate: 4_000_000,
					sourceId: "source-1",
					audioStreamId: 3,
				},
			);
		},
	);

	it.each([
		"negotiation",
		"acknowledgement",
		"missing acknowledgement",
		"worker readiness",
	] as const)(
		"waits for an explicit unprofiled retry after a failed %s",
		async (failure) => {
			mockVideoAuto(2.2);
			const response = profiledPlayback();
			if (failure === "negotiation") {
				mocks.getPlaybackInfo.mockRejectedValueOnce(
					new Error("Request failed with 429."),
				);
			} else {
				if (failure === "acknowledgement") response.audioStreamId = 7;
				if (failure === "missing acknowledgement")
					delete response.videoStreamingProfile;
				mocks.getPlaybackInfo.mockResolvedValueOnce(response);
			}
			if (failure === "worker readiness")
				mocks.waitForPlaybackReady.mockRejectedValueOnce(
					new Error("Worker failed."),
				);
			const view = render(playbackPage());
			const retry = await view.findByRole("button", {
				name: "Retry with default quality",
			});
			expect(view.getByRole("alert")).toHaveTextContent(
				"The suggested video quality could not be started.",
			);
			expect(view.container.querySelector("video")).not.toHaveAttribute("src");
			expect(mocks.getPlaybackInfo).toHaveBeenCalledOnce();
			if (failure !== "negotiation")
				expect(mocks.endPlaybackViewer).toHaveBeenCalledExactlyOnceWith(
					session,
					"profile-viewer",
				);
			expect(mocks.startupWorkerCancel).not.toHaveBeenCalled();
			fireEvent.click(retry);
			await waitFor(() =>
				expect(view.container.querySelector("video")?.src).toContain(
					"/media/item-1.mp4",
				),
			);
			expect(mocks.getPlaybackInfo).toHaveBeenCalledTimes(2);
			expect(mocks.getPlaybackInfo).toHaveBeenLastCalledWith(
				session,
				retryMovie.Id,
				{
					audioStreamId: 3,
					startPositionSeconds: 12,
					sourceId: "source-1",
				},
			);
			expect(view.queryByRole("alert")).toBeNull();
		},
	);

	it("retires the route-owned viewer when navigation aborts profiled HLS readiness", async () => {
		mockVideoAuto(2);
		mocks.getPlaybackInfo.mockResolvedValueOnce(profiledPlayback());
		const readiness = Promise.withResolvers<{ sessionState: string }>();
		mocks.waitForPlaybackReady.mockReturnValueOnce(readiness.promise);
		const view = render(playbackPage());
		await waitFor(() =>
			expect(mocks.waitForPlaybackReady).toHaveBeenCalledOnce(),
		);
		const signal = mocks.waitForPlaybackReady.mock.calls[0]?.[2]?.signal;
		view.unmount();
		expect(signal?.aborted).toBe(true);
		expect(mocks.endPlaybackViewer).toHaveBeenCalledExactlyOnceWith(
			session,
			"profile-viewer",
		);
		await act(async () => readiness.resolve({ sessionState: "ready" }));
		expect(mocks.endPlaybackViewer).toHaveBeenCalledOnce();
		expect(mocks.startupWorkerCancel).not.toHaveBeenCalled();
	});

	it("does not apply a suggested quality if SyncPlay starts while capability is pending", async () => {
		const room = mocks.active;
		const fetch = mockVideoAuto(2);
		const capability = Promise.withResolvers<Response>();
		fetch.mockReturnValueOnce(capability.promise);
		const view = render(playbackPage());
		expect(fetch).toHaveBeenCalled();
		mocks.active = room;
		view.rerender(playbackPage());
		await act(async () =>
			capability.resolve(
				Response.json({ videoStreamingProfiles: ["video-480p-v1"] }),
			),
		);
		await waitFor(() =>
			expect(view.container.querySelector("video")?.src).toContain(
				"/media/item-1.mp4",
			),
		);
		expect(mocks.getPlaybackInfo).toHaveBeenCalledExactlyOnceWith(
			session,
			retryMovie.Id,
			{
				audioStreamId: 3,
				startPositionSeconds: 12,
			},
		);
	});

	function frameCallbacks() {
		installFrameApi();
		const callbacks: VideoFrameRequestCallback[] = [];
		const request = vi
			.spyOn(HTMLVideoElement.prototype, "requestVideoFrameCallback")
			.mockImplementation((callback) => {
				callbacks.push(callback);
				return callbacks.length;
			});
		const cancel = vi
			.spyOn(HTMLVideoElement.prototype, "cancelVideoFrameCallback")
			.mockImplementation(() => undefined);
		return { callbacks, request, cancel };
	}

	function diagnosticsMenu(view: ReturnType<typeof render>, show: boolean) {
		fireEvent.click(view.getByRole("button", { name: "Settings" }));
		fireEvent.click(
			view.getByRole("button", {
				name: show ? "Show diagnostics" : "Hide diagnostics",
			}),
		);
	}

	it("does not collect after a late opt-in until the next new start, and only stores the toggle", async () => {
		mocks.active = null;
		const frame = frameCallbacks();
		const view = render(playbackPage());
		await waitFor(() =>
			expect(view.container.querySelector("video")?.src).toContain(
				"/media/item-1.mp4",
			),
		);
		expect(view.queryByTestId("player-debug-panel")).toBeNull();
		expect(frame.request).not.toHaveBeenCalled();
		diagnosticsMenu(view, true);
		expect(view.getByTestId("player-debug-panel")).toHaveTextContent(
			"Startup timings will be available on the next start or retry",
		);
		expect(frame.request).not.toHaveBeenCalled();

		view.unmount();
		const next = render(playbackPage());
		await waitFor(() => expect(frame.request).toHaveBeenCalledOnce());
		const panel = next.getByTestId("player-startup-diagnostics");
		expect(panel).toHaveTextContent("Startup outcomepending");
		expect(panel).toHaveTextContent("Startup transportnative media");
		expect(panel).toHaveTextContent(/Negotiation\d+ ms/);
		expect(panel).toHaveTextContent(/Source readiness\d+ ms/);
		fireEvent.loadedData(next.container.querySelector("video")!);
		expect(panel).toHaveTextContent(
			"First presented frame (browser callback)Unavailable",
		);
		const now = performance.now();
		act(() =>
			frame.callbacks[0]?.(now, {
				presentationTime: now,
				presentedFrames: 1,
			} as VideoFrameCallbackMetadata),
		);
		expect(panel).toHaveTextContent("Startup outcomestarted");
		expect(panel).toHaveTextContent(
			/First presented frame \(browser callback\)\d+ ms/,
		);
		expect(panel).not.toHaveTextContent(/item-1|source-1|\.mp4|Alex|token/);
		expect(
			[...Array(window.sessionStorage.length)].map((_, i) =>
				window.sessionStorage.getItem(window.sessionStorage.key(i)!),
			),
		).toEqual(["1"]);
	});

	it("measures a profiled HLS worker wait in the route before handing over to the video", async () => {
		mockVideoAuto(2);
		window.sessionStorage.setItem("zenstream:video-diagnostics:enabled", "1");
		const frame = frameCallbacks();
		const readiness = Promise.withResolvers<{ sessionState: string }>();
		mocks.getPlaybackInfo.mockResolvedValueOnce(profiledPlayback());
		mocks.waitForPlaybackReady.mockReturnValueOnce(readiness.promise);
		const view = render(playbackPage());
		await waitFor(() =>
			expect(mocks.waitForPlaybackReady).toHaveBeenCalledOnce(),
		);
		const panel = view.getByTestId("player-startup-diagnostics");
		expect(panel).toHaveTextContent(/Negotiation\d+ ms/);
		expect(panel).toHaveTextContent("Source readinessUnavailable");
		expect(frame.request).not.toHaveBeenCalled();
		await act(async () => readiness.resolve({ sessionState: "ready" }));
		await waitFor(() => expect(frame.request).toHaveBeenCalledOnce());
		expect(panel).toHaveTextContent(/Source readiness\d+ ms/);
	});

	it("labels loadeddata as a fallback rather than a presented frame", async () => {
		mocks.active = null;
		installFrameApi();
		const disabled = vi
			.spyOn(HTMLVideoElement.prototype, "requestVideoFrameCallback")
			.mockImplementation(() => {
				throw new Error("unavailable");
			});
		window.sessionStorage.setItem("zenstream:video-diagnostics:enabled", "1");
		const view = render(playbackPage());
		await waitFor(() => expect(disabled).toHaveBeenCalledOnce());
		fireEvent.loadedData(view.container.querySelector("video")!);
		const panel = view.getByTestId("player-startup-diagnostics");
		expect(panel).toHaveTextContent(
			/First loaded frame \(fallback; not presentation\)\d+ ms/,
		);
		expect(panel).not.toHaveTextContent("First presented frame");
	});

	it("records a safe HLS readiness failure without loading its video", async () => {
		mocks.active = null;
		window.sessionStorage.setItem("zenstream:video-diagnostics:enabled", "1");
		const frame = frameCallbacks();
		mocks.getPlaybackInfo.mockResolvedValueOnce({
			source: {
				...negotiatedSource,
				url: "/media/private-name.m3u8?access=synthetic-secret",
				sessionId: "private-worker",
				sessionState: "starting",
				mode: "video-transcode",
			},
		});
		mocks.waitForPlaybackReady.mockRejectedValueOnce(
			new Error("Server path was /private/file.mkv"),
		);
		const view = render(playbackPage());
		await waitFor(() =>
			expect(view.getByTestId("player-startup-diagnostics")).toHaveTextContent(
				"Startup outcomesource readiness failed",
			),
		);
		const panel = view.getByTestId("player-startup-diagnostics");
		expect(panel).toHaveTextContent(/Source readiness\d+ ms/);
		expect(panel).toHaveTextContent(
			"First presented frame (browser callback)Unavailable",
		);
		expect(panel).not.toHaveTextContent(/private|secret/);
		expect(frame.request).not.toHaveBeenCalled();
	});

	it("cleans up the first-frame callback on a new media generation and ignores its late invocation", async () => {
		mocks.active = null;
		window.sessionStorage.setItem("zenstream:video-diagnostics:enabled", "1");
		const frame = frameCallbacks();
		const view = render(playbackPage());
		await waitFor(() => expect(frame.request).toHaveBeenCalledOnce());
		mocks.searchParams = new URLSearchParams("audio=3&subtitle=off");
		view.rerender(playbackPage());
		await waitFor(() => expect(frame.request).toHaveBeenCalledTimes(2));
		expect(frame.cancel).toHaveBeenCalledWith(1);

		act(() =>
			frame.callbacks[0]?.(performance.now(), {
				presentationTime: performance.now(),
			} as VideoFrameCallbackMetadata),
		);
		expect(view.getByTestId("player-startup-diagnostics")).toHaveTextContent(
			"Startup outcomepending",
		);
		diagnosticsMenu(view, false);
		expect(frame.cancel).toHaveBeenCalledWith(2);
		expect(view.queryByTestId("player-debug-panel")).toBeNull();
		expect(
			window.sessionStorage.getItem("zenstream:video-diagnostics:enabled"),
		).toBeNull();
	});

	it.each(["source lookup", "negotiation"])(
		"lets Retry recover the same saved position and explicit track after failed %s",
		async (failure) => {
			mocks.active = null;
			mocks.searchParams = new URLSearchParams("audio=3&subtitle=off");
			const error = new Error("Request failed with 503.");
			if (failure === "source lookup")
				mocks.getPlaybackSource.mockRejectedValueOnce(error);
			else mocks.getPlaybackInfo.mockRejectedValueOnce(error);
			const view = render(playbackPage());

			const retry = await view.findByRole("button", { name: "Retry" });
			expect(view.getByRole("alert")).toHaveTextContent(
				"This media could not be played.",
			);
			expect(view.queryByTestId("player-loading")).toBeNull();
			expect(mocks.getPlaybackInfo).toHaveBeenCalledTimes(
				failure === "source lookup" ? 0 : 1,
			);
			fireEvent.click(retry);
			await waitFor(() =>
				expect(view.container.querySelector("video")?.src).toContain(
					"/media/item-1.mp4",
				),
			);
			expect(view.queryByRole("alert")).toBeNull();
			expect(mocks.getPlaybackSource).toHaveBeenCalledTimes(2);
			expect(mocks.getPlaybackInfo).toHaveBeenCalledTimes(
				failure === "source lookup" ? 1 : 2,
			);
			for (const call of mocks.getPlaybackInfo.mock.calls)
				expect(call).toEqual([
					session,
					retryMovie.Id,
					{ audioStreamId: 3, startPositionSeconds: 12 },
				]);
		},
	);

	it("does not negotiate an old route after its aborted source lookup resolves", async () => {
		mocks.active = null;
		const stale = Promise.withResolvers<MediaSource>();
		mocks.getPlaybackSource.mockReturnValueOnce(stale.promise);
		const view = render(playbackPage());
		await waitFor(() => expect(mocks.getPlaybackSource).toHaveBeenCalledTimes(1));
		const abortSignal = mocks.getPlaybackSource.mock.calls[0]?.[2];
		mocks.searchParams = new URLSearchParams("audio=3&subtitle=off");
		view.rerender(playbackPage());
		await waitFor(() => expect(mocks.getPlaybackInfo).toHaveBeenCalledOnce());
		expect(abortSignal?.aborted).toBe(true);

		await act(async () => stale.resolve(source));
		expect(mocks.getPlaybackInfo).toHaveBeenCalledOnce();
		expect(mocks.getPlaybackInfo).toHaveBeenCalledWith(session, retryMovie.Id, {
			audioStreamId: 3,
			startPositionSeconds: 12,
		});
	});

	it("releases only the viewer of a late negotiated result on a superseded route", async () => {
		mocks.active = null;
		const stale = Promise.withResolvers<PlaybackInfo>();
		mocks.getPlaybackInfo.mockReturnValueOnce(stale.promise);
		const view = render(playbackPage());
		await waitFor(() => expect(mocks.getPlaybackInfo).toHaveBeenCalledOnce());
		mocks.searchParams = new URLSearchParams("audio=3&subtitle=off");
		view.rerender(playbackPage());
		await waitFor(() =>
			expect(view.container.querySelector("video")?.src).toContain(
				"/media/item-1.mp4",
			),
		);
		await act(async () =>
			stale.resolve({
				viewerSessionId: "late-viewer",
				sessionId: "possibly-shared-worker",
				source: {
					...negotiatedSource,
					url: "/media/stale.m3u8",
					mode: "video-transcode",
				},
			}),
		);
		expect(mocks.endPlaybackViewer).toHaveBeenCalledExactlyOnceWith(
			session,
			"late-viewer",
		);
		expect(mocks.startupWorkerCancel).not.toHaveBeenCalled();
		expect(view.container.querySelector("video")?.src).toContain(
			"/media/item-1.mp4",
		);
		expect(view.queryByRole("alert")).toBeNull();
	});

	it("hands off an accepted viewer and closes it once on player exit", async () => {
		mocks.active = null;
		mocks.getPlaybackInfo.mockResolvedValueOnce({
			source: { ...negotiatedSource, viewerSessionId: "active-viewer" },
		});
		const view = render(playbackPage());
		await waitFor(() =>
			expect(mocks.heartbeatPlaybackViewer).toHaveBeenCalledWith(
				session,
				"active-viewer",
				expect.anything(),
			),
		);
		view.unmount();
		expect(mocks.endPlaybackViewer).toHaveBeenCalledExactlyOnceWith(
			session,
			"active-viewer",
		);
		expect(mocks.startupWorkerCancel).not.toHaveBeenCalled();
	});

	it("retires an accepted viewer before attaching a new route selection", async () => {
		mocks.active = null;
		const pending = Promise.withResolvers<PlaybackInfo>();
		mocks.getPlaybackInfo
			.mockResolvedValueOnce({
				source: { ...negotiatedSource, viewerSessionId: "previous-viewer" },
			})
			.mockReturnValueOnce(pending.promise);
		const view = render(playbackPage());
		await waitFor(() =>
			expect(mocks.heartbeatPlaybackViewer).toHaveBeenCalledWith(
				session,
				"previous-viewer",
				expect.anything(),
			),
		);
		mocks.searchParams = new URLSearchParams("audio=3&subtitle=off");
		view.rerender(playbackPage());
		expect(view.container.querySelector("video")).not.toHaveAttribute("src");
		expect(mocks.endPlaybackViewer).toHaveBeenCalledExactlyOnceWith(
			session,
			"previous-viewer",
		);

		await act(async () =>
			pending.resolve({
				source: { ...negotiatedSource, url: "/media/current-selection.mp4" },
			}),
		);
		await waitFor(() =>
			expect(view.container.querySelector("video")?.src).toContain(
				"/media/current-selection.mp4",
			),
		);
		expect(mocks.startupWorkerCancel).not.toHaveBeenCalled();
	});

	it("retains the resolved automatic track if playback preferences change before Retry", async () => {
		mocks.active = null;
		const alternate = {
			...source,
			MediaStreams: [
				...source.MediaStreams,
				{ Index: 7, Type: "Audio", Language: "ja", IsDefault: false },
			],
		};
		mocks.getPlaybackSource.mockResolvedValue(alternate);
		mocks.getPlaybackPreference
			.mockResolvedValueOnce({ audioLanguage: "ja" })
			.mockResolvedValueOnce({ audioLanguage: "en" });
		mocks.getPlaybackInfo
			.mockRejectedValueOnce(new Error("Request failed with 503."))
			.mockResolvedValueOnce({ source: { ...negotiatedSource, ...alternate } });
		const view = render(playbackPage());
		fireEvent.click(await view.findByRole("button", { name: "Retry" }));
		await waitFor(() =>
			expect(view.container.querySelector("video")?.src).toContain(
				"/media/item-1.mp4",
			),
		);
		expect(mocks.getPlaybackInfo).toHaveBeenCalledTimes(2);
		for (const call of mocks.getPlaybackInfo.mock.calls)
			expect(call).toEqual([
				session,
				retryMovie.Id,
				{ audioStreamId: 7, startPositionSeconds: 12 },
			]);
	});

	it.each([
		{ label: "automatic next episode playback", autoplayNextEpisode: true },
		{ label: "manual Next Up playback", autoplayNextEpisode: false },
	])("keeps fullscreen during $label", async ({ autoplayNextEpisode }) => {
		mocks.active = null;
		const episode2 = {
			Id: "episode-2",
			Name: "Episode 2",
			Type: "Episode",
			SeriesId: "series-1",
			ParentIndexNumber: 1,
			IndexNumber: 2,
			RunTimeTicks: 120 * 10_000_000,
		} as MediaItem;
		const episode3 = {
			...episode2,
			Id: "episode-3",
			Name: "Episode 3",
			IndexNumber: 3,
		} as MediaItem;
		mocks.getSeasons.mockResolvedValue([
			{ Id: "season-1", Type: "Season", IndexNumber: 1 } as MediaItem,
		]);
		mocks.getEpisodes.mockResolvedValue([episode2, episode3]);
		mocks.getPlaybackPreference.mockResolvedValue({
			audioLanguage: null,
			subtitleLanguage: null,
			audioLanguages: [],
			subtitleLanguages: [],
		});
		mocks.getPlaybackInfo.mockImplementation(async (_session, itemId) => ({
			source: { ...negotiatedSource, url: `/media/${itemId}.mp4` },
		}));
		window.localStorage.setItem(
			playbackBehaviorStorageKey(session.userId),
			JSON.stringify({ autoplayNextEpisode, autoplayBrowse: true }),
		);
		const fullscreen = mockFullscreenApi();
		restoreFullscreenApi = fullscreen.restore;
		const episodeData = {
			item: episode2,
			seasons: [],
			episodes: [],
			similar: [],
		} satisfies DetailData;
		const view = render(
			<I18nProvider locale="en">
				<ToastProvider>
					<PlaybackBehaviorPreferencesProvider userId={session.userId}>
						<SubtitlePreferencesProvider>
							<PlayerPage initialData={episodeData} session={session} />
						</SubtitlePreferencesProvider>
					</PlaybackBehaviorPreferencesProvider>
				</ToastProvider>
			</I18nProvider>,
		);
		const fullscreenHost = view.getByTestId("player-fullscreen-host");
		fullscreen.setTarget(fullscreenHost);
		await waitFor(() => expect(mocks.getPlaybackInfo).toHaveBeenCalled());
		fireEvent.click(view.getByRole("button", { name: "Fullscreen" }));
		await waitFor(() => expect(fullscreen.activeElement).toBe(fullscreenHost));

		const video = view.container.querySelector("video");
		if (!video) throw new Error("The player did not render a video element.");
		Object.defineProperty(video, "duration", {
			configurable: true,
			value: 120,
		});
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			writable: true,
			value: 119,
		});
		fireEvent.loadedMetadata(video);
		fireEvent.timeUpdate(video);
		await waitFor(() => expect(view.getByTestId("next-up")).toBeInTheDocument());

		if (autoplayNextEpisode) {
			Object.defineProperty(video, "currentTime", {
				configurable: true,
				writable: true,
				value: 120,
			});
			fireEvent.ended(video);
		} else {
			fireEvent.click(view.getByRole("button", { name: /Play next/i }));
		}

		await waitFor(() =>
			expect(view.getByRole("heading", { name: "Episode 3" })).toBeInTheDocument(),
		);
		expect(view.getByTestId("player-fullscreen-host")).toBe(fullscreenHost);
		expect(fullscreen.activeElement).toBe(fullscreenHost);
		expect(fullscreen.exitFullscreen).not.toHaveBeenCalled();
		expect(
			view.getByRole("button", { name: "Exit fullscreen" }),
		).toBeInTheDocument();

		view.unmount();
		expect(fullscreen.exitFullscreen).toHaveBeenCalledOnce();
	});

	function renderPlaybackPage(item: MediaItem) {
		const initialData = { item, seasons: [], episodes: [], similar: [] };
		return render(
			<I18nProvider locale="en">
				<ToastProvider>
					<PlaybackBehaviorPreferencesProvider userId={session.userId}>
						<SubtitlePreferencesProvider>
							<PlayerPage initialData={initialData} session={session} />
						</SubtitlePreferencesProvider>
					</PlaybackBehaviorPreferencesProvider>
				</ToastProvider>
			</I18nProvider>,
		);
	}

	function hoverTimeline(timeline: HTMLElement) {
		vi.spyOn(timeline, "getBoundingClientRect").mockReturnValue({
			left: 0,
			width: 120,
			top: 0,
			right: 120,
			bottom: 20,
			height: 20,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});
		fireEvent(
			timeline,
			new MouseEvent("pointermove", { bubbles: true, clientX: 15 }),
		);
	}

	const trickplay = {
		frameWidth: 120,
		frameHeight: 68,
		columns: 10,
		rows: 6,
		intervalSeconds: 2,
		frameCount: 60,
		sheets: [{ index: 0, url: "/timeline-sheet.webp" }],
	};

	it("starts video and loads markers and timeline previews independently", async () => {
		mocks.active = null;
		const markers = Promise.withResolvers<{
			intro: { start: number; end: number };
		}>();
		const previews = Promise.withResolvers<typeof trickplay>();
		mocks.getPlaybackMarkers.mockReturnValueOnce(markers.promise);
		mocks.getTrickplayInfo.mockReturnValueOnce(previews.promise);
		const view = renderPlaybackPage({
			Id: "item-1",
			Name: "Movie",
			Type: "Movie",
			RunTimeTicks: 120 * 10_000_000,
		} as MediaItem);
		const video = view.container.querySelector("video")!;

		// Neither optional request can resolve until after media attaches.
		await waitFor(() => expect(video.src).toContain("/media/item-1.mp4"));
		expect(mocks.getPlaybackMarkers).toHaveBeenCalledOnce();
		expect(mocks.getTrickplayInfo).toHaveBeenCalledOnce();
		const loadCalls = vi.mocked(HTMLMediaElement.prototype.load).mock.calls
			.length;
		expect(loadCalls).toBeGreaterThan(0);
		Object.defineProperty(video, "duration", { configurable: true, value: 120 });
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			value: 15,
		});
		fireEvent.loadedMetadata(video);
		fireEvent.timeUpdate(video);
		expect(view.queryByRole("button", { name: "Skip intro" })).toBeNull();

		await act(async () => previews.resolve(trickplay));
		hoverTimeline(view.getByRole("slider", { name: "Seek" }));
		expect(view.getByAltText("Timeline preview")).toHaveAttribute(
			"src",
			"/timeline-sheet.webp",
		);
		expect(view.queryByRole("button", { name: "Skip intro" })).toBeNull();

		await act(async () => markers.resolve({ intro: { start: 10, end: 20 } }));
		expect(view.getByRole("button", { name: "Skip intro" })).toBeInTheDocument();
		expect(video.src).toContain("/media/item-1.mp4");
		expect(HTMLMediaElement.prototype.load).toHaveBeenCalledTimes(loadCalls);
		expect(mocks.getPlaybackInfo).toHaveBeenCalledOnce();
	});

	it("aborts old optional requests at Next Up and ignores late results", async () => {
		mocks.active = null;
		const episode = {
			Id: "episode-1",
			Name: "Episode 1",
			Type: "Episode",
			SeriesId: "series-1",
			ParentIndexNumber: 1,
			IndexNumber: 1,
			RunTimeTicks: 120 * 10_000_000,
		} as MediaItem;
		const next = {
			...episode,
			Id: "episode-2",
			Name: "Episode 2",
			IndexNumber: 2,
		};
		const markers = Promise.withResolvers<{
			intro: { start: number; end: number };
		}>();
		const previews = Promise.withResolvers<typeof trickplay>();
		mocks.getSeasons.mockResolvedValue([
			{ Id: "season-1", Type: "Season", IndexNumber: 1 },
		]);
		mocks.getEpisodes.mockResolvedValue([episode, next]);
		mocks.getPlaybackInfo.mockImplementation(async (_session, itemId) => ({
			source: { ...negotiatedSource, url: `/media/${itemId}.mp4` },
		}));
		mocks.getPlaybackMarkers.mockReturnValueOnce(markers.promise);
		mocks.getTrickplayInfo.mockReturnValueOnce(previews.promise);
		const view = renderPlaybackPage(episode);
		const video = view.container.querySelector("video")!;

		await waitFor(() => expect(video.src).toContain("/media/episode-1.mp4"));
		const markerSignal = mocks.getPlaybackMarkers.mock.calls[0]?.[3];
		const previewSignal = mocks.getTrickplayInfo.mock.calls[0]?.[3];
		expect(markerSignal?.aborted).toBe(false);
		expect(previewSignal?.aborted).toBe(false);
		Object.defineProperty(video, "duration", { configurable: true, value: 120 });
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			value: 119,
		});
		fireEvent.loadedMetadata(video);
		fireEvent.timeUpdate(video);
		await waitFor(() => expect(view.getByTestId("next-up")).toBeInTheDocument());
		fireEvent.click(view.getByRole("button", { name: /Play next/i }));

		const nextVideo = view.container.querySelector("video")!;
		await waitFor(() => expect(nextVideo.src).toContain("/media/episode-2.mp4"));
		expect(markerSignal.aborted).toBe(true);
		expect(previewSignal.aborted).toBe(true);
		// The stale mock ignores abort and completes anyway.
		await act(async () => {
			markers.resolve({ intro: { start: 10, end: 20 } });
			previews.resolve(trickplay);
		});
		Object.defineProperty(nextVideo, "duration", {
			configurable: true,
			value: 120,
		});
		Object.defineProperty(nextVideo, "currentTime", {
			configurable: true,
			value: 15,
		});
		fireEvent.loadedMetadata(nextVideo);
		fireEvent.timeUpdate(nextVideo);
		hoverTimeline(view.getByRole("slider", { name: "Seek" }));
		expect(view.queryByRole("button", { name: "Skip intro" })).toBeNull();
		expect(view.queryByAltText("Timeline preview")).toBeNull();
		expect(nextVideo.src).toContain("/media/episode-2.mp4");
	});

	it("negotiates direct media and clears SyncPlay loading after an aborted preference request", async () => {
		const item = {
			Id: "item-1",
			Name: "Movie",
			Type: "Movie",
			RunTimeTicks: 120 * 10_000_000,
		} as MediaItem;
		const initialData = {
			item,
			seasons: [],
			episodes: [],
			similar: [],
		} satisfies DetailData;
		const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		const view = render(
			<I18nProvider locale="en">
				<ToastProvider>
					<PlaybackBehaviorPreferencesProvider userId={session.userId}>
						<SubtitlePreferencesProvider>
							<PlayerPage initialData={initialData} session={session} />
						</SubtitlePreferencesProvider>
					</PlaybackBehaviorPreferencesProvider>
				</ToastProvider>
			</I18nProvider>,
		);

		await waitFor(() => expect(mocks.getPlaybackInfo).toHaveBeenCalledOnce());
		expect(mocks.getPlaybackInfo).toHaveBeenCalledWith(
			session,
			item.Id,
			expect.objectContaining({
				audioStreamId: 1,
				startPositionSeconds: 0,
			}),
		);
		expect(warning).toHaveBeenCalledWith(
			"[Player] playback preference fallback",
			expect.objectContaining({
				itemId: item.Id,
				reason: expect.stringContaining("AbortError"),
				tracks: "default/first",
			}),
		);

		const video = view.container.querySelector("video");
		if (!video) throw new Error("The player did not render a video element.");
		await waitFor(() => expect(video.src).toContain("/media/item-1.mp4"));
		expect(HTMLMediaElement.prototype.load).toHaveBeenCalled();

		Object.defineProperty(video, "readyState", {
			configurable: true,
			value: HTMLMediaElement.HAVE_FUTURE_DATA,
		});
		await act(async () => {
			fireEvent.canPlay(video);
			await Promise.resolve();
		});
		await waitFor(() =>
			expect(mocks.presence).toHaveBeenCalledWith(true, false, 1, 1),
		);
	});
});
