"use client";

import { BellOff, Check, Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import type { DetailAction } from "@/components/ui/detail-actions-menu";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import type { MediaItem } from "@/lib/media-api";

export type DownloadSelection = { label: TranslationKey } & (
	| { item: MediaItem; load?: never; seriesId?: never }
	| {
			load: () => MediaItem[] | Promise<MediaItem[]>;
			item?: never;
			seriesId?: never;
	  }
	| { seriesId: string; item?: never; load?: never }
);

export function canDownloadItem(item: MediaItem) {
	return ["Movie", "Episode", "Audio"].includes(item.Type ?? "");
}

export function useDetailDownload(selection?: DownloadSelection) {
	const desktop = useDesktopDownloads();
	const { t } = useI18n();
	const router = useRouter();
	const [sending, setSending] = useState(false);
	const sendingRef = useRef(false);
	const entries = desktop?.snapshot?.entries;
	const existing = entries?.find(
		(entry) => entry.itemId === selection?.item?.Id,
	);
	const followed = desktop?.snapshot?.followedSeries?.some(
		(series) => series.id === selection?.seriesId,
	);
	const saved = existing?.status === "saved";

	async function download() {
		if (sendingRef.current || !desktop || !selection) return;
		sendingRef.current = true;
		setSending(true);
		try {
			if (selection.seriesId) {
				if (!followed) desktop.notify("downloadPreparing");
				await desktop.api.followSeries(selection.seriesId, !followed);
				desktop.notify(
					followed ? "downloadSeriesStopped" : "downloadSeriesFollowing",
				);
				return;
			}

			if (selection.load) desktop.notify("downloadPreparing");
			const candidates = selection.load
				? (await selection.load()).filter(canDownloadItem)
				: selection.item
					? [selection.item]
					: [];
			if (!candidates.length) {
				desktop.notify("downloadSelectionEmpty");
				return;
			}
			const known = new Map(entries?.map((entry) => [entry.itemId, entry]));
			const missing = candidates.filter(({ Id }) => !known.has(Id));
			if (missing.length) {
				await desktop.api.enqueue(missing);
				desktop.notify("downloadAdded");
			} else {
				const hasTransfer = candidates.some(
					({ Id }) => known.get(Id)?.status !== "saved",
				);
				router.push(hasTransfer ? "/downloads?tab=transfers" : "/downloads");
			}
		} catch {
			desktop.notify(
				followed
					? "downloadUpdateFailed"
					: desktop.snapshot?.connected === false
						? "downloadConnectToStart"
						: "downloadQueueFailed",
				true,
			);
		} finally {
			sendingRef.current = false;
			setSending(false);
		}
	}

	const action: DetailAction | null =
		desktop && selection && (!desktop.snapshot?.offline || followed)
			? {
					id: "download",
					label: t(
						sending
							? "loading"
							: followed
								? "downloadStopSeries"
								: saved
									? "downloadOpen"
									: existing
										? "downloadViewTransfer"
										: selection.label,
					),
					icon: followed ? <BellOff /> : saved ? <Check /> : <Download />,
					disabled: sending,
					divider: true,
					onSelect: () => {
						if (existing)
							router.push(saved ? "/downloads" : "/downloads?tab=transfers");
						else void download();
					},
				}
			: null;

	return { action, saved };
}
