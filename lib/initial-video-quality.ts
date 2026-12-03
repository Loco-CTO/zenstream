import { orchestratorBaseUrl } from "@/lib/authenticated-request";
import type { PlaybackInfo } from "@/lib/media-api";

export type InitialVideoProfile = "video-480p-v1" | "video-720p-v1";

type ConnectionHint = {
	downlink?: number;
	effectiveType?: string;
};

export function initialVideoProfile(
	connection: ConnectionHint | undefined,
): InitialVideoProfile | undefined {
	if (!connection) return undefined;
	const { downlink, effectiveType } = connection;
	if (
		typeof downlink === "number" &&
		Number.isFinite(downlink) &&
		downlink > 0
	) {
		// Use rough link estimates only to avoid starting an unnecessarily heavy
		// source. These are conservative start thresholds, not ABR or a speed test.
		if (downlink >= 5) return undefined;
		return downlink < 3 ? "video-480p-v1" : "video-720p-v1";
	}
	return effectiveType === "slow-2g" ||
		effectiveType === "2g" ||
		effectiveType === "3g"
		? "video-480p-v1"
		: undefined;
}

export function browserInitialVideoProfile() {
	const browser = navigator as Navigator & { connection?: ConnectionHint };
	return initialVideoProfile(browser.connection);
}

const CAPABILITY_TIMEOUT_MS = 600;
const CAPABILITY_TTL_MS = 60_000;
let advertised:
	{ origin: string; profiles: unknown[]; expiresAt: number } | undefined;

export async function supportsInitialVideoProfile(
	profile: InitialVideoProfile,
	signal: AbortSignal,
): Promise<boolean> {
	if (signal.aborted) return false;
	const origin = orchestratorBaseUrl();
	if (advertised?.origin === origin && advertised.expiresAt > Date.now())
		return advertised.profiles.includes(profile);

	// /api/config is public. Do not send session credentials or trigger an
	// account refresh to learn an optional, server-wide playback capability.
	const controller = new AbortController();
	let finish: () => void;
	const deadline = new Promise<false>((resolve) => {
		finish = () => {
			controller.abort();
			resolve(false);
		};
	});
	const stop = () => finish();
	signal.addEventListener("abort", stop, { once: true });
	const timeout = window.setTimeout(stop, CAPABILITY_TIMEOUT_MS);
	const capability = (async () => {
		try {
			const response = await fetch(`${origin}/api/config`, {
				signal: controller.signal,
				credentials: "omit",
				cache: "no-store",
			});
			if (!response.ok) return false;
			const data = (await response.json()) as {
				videoStreamingProfiles?: unknown;
			} | null;
			const profiles = data?.videoStreamingProfiles;
			if (controller.signal.aborted || !Array.isArray(profiles)) return false;
			if (profiles.length)
				advertised = {
					origin,
					profiles,
					expiresAt: Date.now() + CAPABILITY_TTL_MS,
				};
			return profiles.includes(profile);
		} catch {
			return false;
		}
	})();
	try {
		return await Promise.race([deadline, capability]);
	} finally {
		window.clearTimeout(timeout);
		signal.removeEventListener("abort", stop);
	}
}

export function confirmsInitialVideoProfile(
	playback: PlaybackInfo,
	profile: InitialVideoProfile,
	sourceId: string,
	audioStreamId: number | undefined,
	url: string,
): boolean {
	return (
		playback.videoStreamingProfile === profile &&
		playback.transport === "hls" &&
		playback.source?.mode === "video-transcode" &&
		playback.source.Id === sourceId &&
		(audioStreamId === undefined || playback.audioStreamId === audioStreamId) &&
		new URL(url).pathname.toLowerCase().endsWith(".m3u8")
	);
}
