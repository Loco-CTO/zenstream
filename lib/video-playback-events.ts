const VIDEO_PLAYBACK_STARTED = "zenstream:video-playback-started";

export function notifyVideoPlaybackStarted() {
	window.dispatchEvent(new Event(VIDEO_PLAYBACK_STARTED));
}

export function subscribeToVideoPlaybackStarted(listener: () => void) {
	window.addEventListener(VIDEO_PLAYBACK_STARTED, listener);
	return () => window.removeEventListener(VIDEO_PLAYBACK_STARTED, listener);
}
