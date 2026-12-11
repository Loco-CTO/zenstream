import type { PlaybackInfo } from "@/lib/media-api";

export const MUSIC_DATA_SAVER_PROFILE = "data-saver-v1";
const AAC_TARGET_BITRATE = 128_000;

export function confirmsMusicDataSaver(playback: PlaybackInfo, url: string) {
	if (playback.audioStreamingProfile !== MUSIC_DATA_SAVER_PROFILE) return false;
	const hls = /\.m3u8(?:\?|$)/i.test(url);
	if (playback.transport === "direct")
		return (
			playback.source?.mode === "direct" &&
			!hls &&
			playback.audioTargetBitrate === undefined
		);
	return (
		playback.transport === "hls" &&
		playback.source?.mode === "audio-transcode" &&
		hls &&
		playback.audioTargetBitrate === AAC_TARGET_BITRATE
	);
}
