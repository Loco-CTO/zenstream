"use client";

import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useState,
	type ReactNode,
} from "react";

export type PlaybackBehaviorPreferences = {
	initialVideoAutoQuality: boolean;
	continueVideoInMiniPlayer: boolean;
	autoplayNextEpisode: boolean;
	autoplayBrowse: boolean;
	useHeroTrailer: boolean;
	musicDataSaver: boolean;
};

type PlaybackBehaviorPreferencesContext = PlaybackBehaviorPreferences & {
	heroPreferenceRevision: number;
	setInitialVideoAutoQuality: (value: boolean) => void;
	setContinueVideoInMiniPlayer: (value: boolean) => void;
	setAutoplayNextEpisode: (value: boolean) => void;
	setAutoplayBrowse: (value: boolean) => void;
	setUseHeroTrailer: (value: boolean) => void;
	setMusicDataSaver: (value: boolean) => void;
};

export const DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES: PlaybackBehaviorPreferences =
	{
		initialVideoAutoQuality: false,
		continueVideoInMiniPlayer: true,
		autoplayNextEpisode: true,
		autoplayBrowse: true,
		useHeroTrailer: true,
		musicDataSaver: false,
	};

export function playbackBehaviorStorageKey(userId: string) {
	return `zenstream:${userId}:playback:behavior`;
}

function parsePreferences(value: string | null) {
	if (!value) return DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES;
	try {
		const parsed: unknown = JSON.parse(value);
		if (typeof parsed !== "object" || parsed === null)
			return DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES;
		const candidate = parsed as Partial<PlaybackBehaviorPreferences>;
		return {
			initialVideoAutoQuality: candidate.initialVideoAutoQuality === true,
			continueVideoInMiniPlayer:
				typeof candidate.continueVideoInMiniPlayer === "boolean"
					? candidate.continueVideoInMiniPlayer
					: true,
			autoplayNextEpisode:
				typeof candidate.autoplayNextEpisode === "boolean"
					? candidate.autoplayNextEpisode
					: DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES.autoplayNextEpisode,
			autoplayBrowse:
				typeof candidate.autoplayBrowse === "boolean"
					? candidate.autoplayBrowse
					: DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES.autoplayBrowse,
			musicDataSaver: candidate.musicDataSaver === true,
			useHeroTrailer:
				typeof candidate.useHeroTrailer === "boolean"
					? candidate.useHeroTrailer
					: DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES.useHeroTrailer,
		};
	} catch {
		return DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES;
	}
}

function readPreferences(userId: string) {
	if (typeof window === "undefined")
		return DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES;
	try {
		return parsePreferences(
			window.localStorage.getItem(playbackBehaviorStorageKey(userId)),
		);
	} catch {
		return DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES;
	}
}

function writePreferences(
	userId: string,
	preferences: PlaybackBehaviorPreferences,
) {
	try {
		const { musicDataSaver, initialVideoAutoQuality, ...existing } = preferences;
		window.localStorage.setItem(
			playbackBehaviorStorageKey(userId),
			JSON.stringify({
				...existing,
				...(musicDataSaver ? { musicDataSaver } : {}),
				...(initialVideoAutoQuality ? { initialVideoAutoQuality } : {}),
			}),
		);
	} catch {
		// The in-memory preference remains usable when browser storage is unavailable.
	}
}

const Context = createContext<PlaybackBehaviorPreferencesContext>({
	...DEFAULT_PLAYBACK_BEHAVIOR_PREFERENCES,
	heroPreferenceRevision: 0,
	setInitialVideoAutoQuality: () => undefined,
	setContinueVideoInMiniPlayer: () => undefined,
	setAutoplayNextEpisode: () => undefined,
	setAutoplayBrowse: () => undefined,
	setUseHeroTrailer: () => undefined,
	setMusicDataSaver: () => undefined,
});

export function PlaybackBehaviorPreferencesProvider({
	userId,
	children,
}: {
	userId: string;
	children: ReactNode;
}) {
	const [preferences, setPreferences] = useState(() => readPreferences(userId));
	const [heroPreferenceRevision, setHeroPreferenceRevision] = useState(0);

	useEffect(() => {
		const key = playbackBehaviorStorageKey(userId);
		const handleStorage = (event: StorageEvent) => {
			if (event.key !== key) return;
			const next = parsePreferences(event.newValue);
			if (next.useHeroTrailer !== preferences.useHeroTrailer) {
				setHeroPreferenceRevision((revision) => revision + 1);
			}
			setPreferences(next);
		};
		window.addEventListener("storage", handleStorage);
		return () => window.removeEventListener("storage", handleStorage);
	}, [preferences.useHeroTrailer, userId]);

	const update = useCallback(
		(field: keyof PlaybackBehaviorPreferences, value: boolean) => {
			setPreferences((current) => {
				const next = { ...current, [field]: value };
				writePreferences(userId, next);
				return next;
			});
		},
		[userId],
	);
	const setInitialVideoAutoQuality = useCallback(
		(value: boolean) => update("initialVideoAutoQuality", value),
		[update],
	);
	const setContinueVideoInMiniPlayer = useCallback(
		(value: boolean) => update("continueVideoInMiniPlayer", value),
		[update],
	);
	const setAutoplayNextEpisode = useCallback(
		(value: boolean) => update("autoplayNextEpisode", value),
		[update],
	);
	const setAutoplayBrowse = useCallback(
		(value: boolean) => update("autoplayBrowse", value),
		[update],
	);
	const setUseHeroTrailer = useCallback(
		(value: boolean) => {
			setHeroPreferenceRevision((revision) => revision + 1);
			update("useHeroTrailer", value);
		},
		[update],
	);

	const setMusicDataSaver = useCallback(
		(value: boolean) => update("musicDataSaver", value),
		[update],
	);

	return (
		<Context.Provider
			value={{
				...preferences,
				heroPreferenceRevision,
				setInitialVideoAutoQuality,
				setContinueVideoInMiniPlayer,
				setAutoplayNextEpisode,
				setAutoplayBrowse,
				setUseHeroTrailer,
				setMusicDataSaver,
			}}
		>
			{children}
		</Context.Provider>
	);
}

export function usePlaybackBehaviorPreferences() {
	return useContext(Context);
}
