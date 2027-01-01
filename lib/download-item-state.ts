import type {
	DesktopDownloads,
	DownloadEntry,
	DownloadSnapshot,
} from "./desktop-downloads";
import type { MediaItem } from "./media-api";

/** Resolve the optional native writer while preserving its bridge receiver. */
export function downloadItemStateWriter(
	override?: DesktopDownloads["setItemState"],
) {
	if (override) return override;
	const bridge =
		typeof window === "undefined" ? undefined : window.zenstreamDesktop;
	return bridge?.setItemState?.bind(bridge);
}

/** Apply persisted local changes before building the saved catalogue. */
export function downloadEntryWithState(
	entry: DownloadEntry,
	states: DownloadSnapshot["itemStates"],
) {
	const state = states?.[entry.itemId];
	return state
		? {
				...entry,
				completed: state.played ?? entry.completed,
				favorite: state.favorite ?? entry.favorite,
				following: state.following ?? entry.following,
			}
		: entry;
}

/** Apply changes to derived catalogue nodes, including parent series. */
export function applyDownloadNodeStates(
	nodes: Map<string, MediaItem>,
	states: DownloadSnapshot["itemStates"],
) {
	for (const [id, state] of Object.entries(states ?? {})) {
		const item = nodes.get(id);
		if (!item) continue;
		item.UserData = {
			...item.UserData,
			...(state.played !== undefined && { Played: state.played }),
			...(state.favorite !== undefined && { IsFavorite: state.favorite }),
			...(state.following !== undefined && { IsFollowing: state.following }),
		};
	}
}

/** Combine the saved watchlist with pending local follow changes. */
export function downloadWatchlistIds(
	snapshot: DownloadSnapshot,
	saved: DownloadEntry[],
) {
	const ids = new Set(
		snapshot.lists?.watchlist ??
			saved.filter((entry) => entry.following).map((entry) => entry.itemId),
	);
	for (const [id, state] of Object.entries(snapshot.itemStates ?? {})) {
		if (state.following === true) ids.add(id);
		if (state.following === false) ids.delete(id);
	}
	return ids;
}
