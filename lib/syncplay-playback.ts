"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { getSeriesEpisodes, type MediaItem } from "@/lib/media-api";
import type { AuthSession } from "@/lib/session";
import { useSyncplay } from "@/lib/syncplay";

export function syncplayMediaStartCommand(itemId: string) {
	return { action: "media" as const, itemId, position: 0, playing: true };
}

export async function resolvePlaybackTarget(
	session: AuthSession,
	item: MediaItem,
) {
	if (item.Type !== "Series") return item;
	const episodes = await getSeriesEpisodes(session, item.Id);
	const ordered = [...episodes].sort(
		(a, b) =>
			(a.ParentIndexNumber ?? 0) - (b.ParentIndexNumber ?? 0) ||
			(a.IndexNumber ?? 0) - (b.IndexNumber ?? 0),
	);
	return (
		ordered.find((episode) => !episode.UserData?.Played) ?? ordered[0] ?? null
	);
}

export function useSyncplayPlayback(session?: AuthSession) {
	const router = useRouter();
	const { active, canControl, command } = useSyncplay();
	const canStartPlayback = !active || canControl;

	const startPlayback = useCallback(
		async (item: MediaItem, signal?: AbortSignal) => {
			if (!session || !canStartPlayback) return false;
			const target =
				item.Type === "Series" ? await resolvePlaybackTarget(session, item) : item;
			if (!target?.Id || signal?.aborted) return false;
			if (active) await command(syncplayMediaStartCommand(target.Id));
			if (signal?.aborted) return false;
			router.push(`/play/${encodeURIComponent(target.Id)}`);
			return true;
		},
		[active, canStartPlayback, command, router, session],
	);

	return { active, canStartPlayback, startPlayback };
}
