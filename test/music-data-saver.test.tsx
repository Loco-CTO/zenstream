import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioPlayerBar } from "@/components/audio/audio-player-bar";
import {
	AudioPlayerProvider,
	useAudioPlayer,
} from "@/components/audio/audio-player-provider";
import {
	playbackBehaviorStorageKey,
	PlaybackBehaviorPreferencesProvider,
	usePlaybackBehaviorPreferences,
} from "@/components/playback-behavior-preferences-provider";
import { I18nProvider } from "@/lib/i18n";
import type { MediaItem } from "@/lib/media-api";
import type { AuthSession } from "@/lib/session";

vi.mock("@/lib/browser-device-profile", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/browser-device-profile")>()),
	shouldUseHlsJs: () => false,
}));

const userId = "music-data-saver-test";
const album: MediaItem = { Id: "album", Name: "Music", Type: "MusicAlbum" };
const tracks: MediaItem[] = [
	{ Id: "first", Name: "First track", Type: "Audio", DurationSeconds: 60 },
	{ Id: "second", Name: "Second track", Type: "Audio", DurationSeconds: 60 },
];

function Harness() {
	const player = useAudioPlayer();
	const { setMusicDataSaver } = usePlaybackBehaviorPreferences();
	return (
		<>
			<AudioPlayerBar />
			<button onClick={() => player.playAlbum(album, tracks)}>Start album</button>
			<button onClick={() => setMusicDataSaver(true)}>Enable Data Saver</button>
			<button onClick={() => player.playQueueItem(1)}>Select second</button>
			<output data-testid="queue">
				{JSON.stringify(player.queue.map(({ id }) => id))}
			</output>
		</>
	);
}

function setup(enabled = false) {
	const session: AuthSession = { token: "fixture", userId, username: "Fixture" };
	if (enabled)
		window.localStorage.setItem(
			playbackBehaviorStorageKey(userId),
			JSON.stringify({ musicDataSaver: true }),
		);
	const view = render(
		<I18nProvider locale="en">
			<PlaybackBehaviorPreferencesProvider userId={userId}>
				<AudioPlayerProvider session={session} watchHistoryEnabled={false}>
					<Harness />
				</AudioPlayerProvider>
			</PlaybackBehaviorPreferencesProvider>
		</I18nProvider>,
	);
	return {
		audio: view.container.querySelector("audio")!,
		click: (name: string) =>
			fireEvent.click(screen.getByRole("button", { name })),
		playerControl: (name: string) =>
			within(screen.getByTestId("audio-player-bar")).getAllByRole("button", {
				name,
			})[0],
		queue: () => screen.getByTestId("queue").textContent,
	};
}

function direct(track: string, fields: Record<string, unknown> = {}) {
	return Response.json({
		source: { id: "media-" + track, streams: [] },
		mode: "direct",
		url: "/fixtures/" + track + ".mp3",
		...fields,
	});
}

function acknowledged(
	track: string,
	transport: "direct" | "hls",
	viewer?: string,
) {
	const profile = {
		audioStreamingProfile: "data-saver-v1",
		transport,
		viewerSessionId: viewer,
	};
	return transport === "direct"
		? direct(track, profile)
		: direct(track, {
				...profile,
				mode: "audio-transcode",
				audioTargetBitrate: 128_000,
				url: "/fixtures/" + track + ".m3u8",
			});
}

const compatible = () =>
	Response.json({ audioStreamingProfiles: ["data-saver-v1"] });

describe("Music Data Saver", () => {
	let paused: boolean;
	let playSources: Array<string | null>;
	let requests: Array<{ track: string; body: Record<string, unknown> }>;
	let checks: AbortSignal[];
	let endedViewers: string[];
	let config: () => Response | Promise<Response>;
	let negotiate: (track: string) => Response | Promise<Response>;

	beforeEach(() => {
		window.localStorage.removeItem(playbackBehaviorStorageKey(userId));
		paused = true;
		playSources = [];
		requests = [];
		checks = [];
		endedViewers = [];
		config = compatible;
		negotiate = (track) => direct(track);
		vi
			.spyOn(HTMLMediaElement.prototype, "paused", "get")
			.mockImplementation(() => paused);
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			paused = true;
			this.dispatchEvent(new Event("pause"));
		});
		vi
			.spyOn(HTMLMediaElement.prototype, "load")
			.mockImplementation(() => undefined);
		vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
			this: HTMLMediaElement,
		) {
			playSources.push(this.getAttribute("src"));
			paused = false;
			return Promise.resolve();
		});
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const path = new URL(String(input)).pathname;
			if (path === "/api/config") {
				checks.push(init?.signal as AbortSignal);
				return config();
			}
			const track = path.match(
				/^\/api\/playback\/items\/([^/]+)\/negotiate$/,
			)?.[1];
			if (track) {
				requests.push({ track, body: JSON.parse(String(init?.body)) });
				return negotiate(track);
			}
			const viewer = path.match(/^\/api\/playback\/viewers\/([^/]+)$/)?.[1];
			if (viewer && init?.method === "DELETE") {
				endedViewers.push(viewer);
				return Response.json({ stopWorker: false });
			}
			throw new Error("Unexpected playback test request: " + path);
		});
	});

	afterEach(() => {
		window.localStorage.removeItem(playbackBehaviorStorageKey(userId));
		vi.restoreAllMocks();
	});

	it("uses original playback by default without capability lookup or a profile", async () => {
		const view = setup();
		view.click("Start album");
		await waitFor(() => expect(playSources[0]).toContain("first.mp3"));
		expect(checks).toHaveLength(0);
		expect(requests).toHaveLength(1);
		expect(requests[0].body).not.toHaveProperty("audioStreamingProfile");
	});

	it.each([{}, { audioStreamingProfiles: [] }])(
		"blocks unsupported servers before negotiating (%j)",
		async (payload) => {
			config = () => Response.json(payload);
			const view = setup(true);
			view.click("Start album");
			await waitFor(() =>
				expect(screen.getAllByRole("alert")[0]).toHaveTextContent(
					"does not support Music Data Saver",
				),
			);
			expect(checks).toHaveLength(1);
			expect(requests).toHaveLength(0);
			expect(view.audio).not.toHaveAttribute("src");
		},
	);

	it("uses explicitly acknowledged eligible direct audio", async () => {
		negotiate = (track) => acknowledged(track, "direct");
		const view = setup(true);
		view.click("Start album");
		await waitFor(() => expect(playSources[0]).toContain("first.mp3"));
		expect(checks).toHaveLength(1);
		expect(requests[0].body.audioStreamingProfile).toBe("data-saver-v1");
	});

	it.each([
		["missing acknowledgement", {}],
		[
			"wrong AAC target",
			{
				audioStreamingProfile: "data-saver-v1",
				transport: "hls",
				mode: "audio-transcode",
				audioTargetBitrate: 192_000,
				url: "/fixtures/first.m3u8",
			},
		],
	])("does not load an unconfirmed stream (%s)", async (_label, fields) => {
		negotiate = (track) =>
			direct(track, { ...fields, viewerSessionId: "unconfirmed" });
		const view = setup(true);
		view.click("Start album");
		await waitFor(() =>
			expect(screen.getAllByRole("alert")[0]).toHaveTextContent(
				"did not confirm Music Data Saver",
			),
		);
		expect(view.audio).not.toHaveAttribute("src");
		expect(playSources).toHaveLength(0);
		expect(requests).toHaveLength(1);
		expect(endedViewers).toEqual(["unconfirmed"]);
	});

	it("does not silently fall back on capacity failure and Play retries the same queue entry with native HLS", async () => {
		negotiate = (track) =>
			requests.length === 1
				? Response.json({ detail: "No capacity" }, { status: 429 })
				: acknowledged(track, "hls");
		const view = setup(true);
		view.click("Start album");
		await waitFor(() =>
			expect(screen.getAllByRole("alert")[0]).toHaveTextContent(
				"Music Data Saver could not start",
			),
		);
		expect(requests).toHaveLength(1);
		expect(view.audio).not.toHaveAttribute("src");
		const ids = view.queue();
		fireEvent.click(view.playerControl("Play"));
		await waitFor(() => expect(playSources[0]).toContain("first.m3u8"));
		expect(checks).toHaveLength(1);
		expect(
			requests.map(({ track, body }) => [track, body.audioStreamingProfile]),
		).toEqual([
			["first", "data-saver-v1"],
			["first", "data-saver-v1"],
		]);
		expect(view.queue()).toBe(ids);
	});

	it("does not restart a paused source on setting change and applies the policy to the next natural track", async () => {
		negotiate = (track) =>
			track === "first" ? direct(track) : acknowledged(track, "direct");
		const view = setup();
		view.click("Start album");
		await waitFor(() => expect(playSources[0]).toContain("first.mp3"));
		fireEvent.click(view.playerControl("Pause"));
		view.audio.currentTime = 12;
		const ids = view.queue();
		view.click("Enable Data Saver");
		expect(view.audio.src).toContain("first.mp3");
		expect(view.audio.currentTime).toBe(12);
		expect(paused).toBe(true);
		expect(requests).toHaveLength(1);
		expect(checks).toHaveLength(0);
		fireEvent.click(view.playerControl("Play"));
		await waitFor(() => expect(playSources).toHaveLength(2));
		expect(requests).toHaveLength(1);
		fireEvent.ended(view.audio);
		await waitFor(() => expect(playSources[2]).toContain("second.mp3"));
		expect(requests[1].body.audioStreamingProfile).toBe("data-saver-v1");
		expect(view.queue()).toBe(ids);
	});

	it("aborts a rapid selection's old capability check before it can negotiate", async () => {
		const stale = Promise.withResolvers<Response>();
		config = () => (checks.length === 1 ? stale.promise : compatible());
		negotiate = (track) => acknowledged(track, "direct");
		const view = setup(true);
		view.click("Start album");
		await waitFor(() => expect(checks).toHaveLength(1));
		view.click("Select second");
		await waitFor(() => expect(playSources[0]).toContain("second.mp3"));
		expect(checks[0].aborted).toBe(true);
		await act(async () => stale.resolve(compatible()));
		expect(requests.map(({ track }) => track)).toEqual(["second"]);
	});

	it("ends only a late negotiation's viewer without replacing the newer source", async () => {
		const stale = Promise.withResolvers<Response>();
		negotiate = (track) =>
			track === "first" ? stale.promise : acknowledged(track, "direct");
		const view = setup(true);
		view.click("Start album");
		await waitFor(() =>
			expect(requests.map(({ track }) => track)).toEqual(["first"]),
		);
		view.click("Select second");
		await waitFor(() => expect(playSources[0]).toContain("second.mp3"));
		await act(async () =>
			stale.resolve(acknowledged("first", "hls", "late-viewer")),
		);
		expect(view.audio.src).toContain("second.mp3");
		expect(endedViewers).toEqual(["late-viewer"]);
	});
});
