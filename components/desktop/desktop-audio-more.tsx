"use client";

import { CirclePlus, ListPlus, Share2 } from "lucide-react";
import { useRef } from "react";
import { PlaylistPicker } from "@/components/audio/playlist-picker";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import {
	useDetailDownload,
	type DownloadSelection,
} from "@/components/desktop/detail-download";
import { copyCurrentShareLink } from "@/components/ui/copy-share-link-button";
import { DetailActionsMenu } from "@/components/ui/detail-actions-menu";
import { useI18n } from "@/lib/i18n";
import type { AuthSession } from "@/lib/session";

export function DesktopAudioMore({
	selection,
	session,
	entityId,
	entityName,
	trackIds,
	onQueue,
	queueDisabled,
	compact = false,
}: {
	selection: DownloadSelection;
	session: AuthSession;
	entityId: string;
	entityName: string;
	trackIds?: string[];
	onQueue?: () => void;
	queueDisabled?: boolean;
	compact?: boolean;
}) {
	const desktop = useDesktopDownloads();
	const { t } = useI18n();
	const anchor = useRef<HTMLButtonElement>(null);
	const openPlaylist = useRef<(() => void) | null>(null);
	const download = useDetailDownload(selection);

	return (
		<>
			{download.saved && <Checkmark label={t("downloadCompleted")} />}
			<DetailActionsMenu
				anchor={anchor}
				compact={compact}
				label={
					compact ? t("detailItemMoreActions", { title: entityName }) : undefined
				}
				actions={[
					download.action,
					!compact && desktop
						? {
								id: "share",
								label: t("copyShareLink"),
								icon: <Share2 />,
								onSelect: () =>
									void copyCurrentShareLink().then(
										() => desktop.notify("linkCopied"),
										() => desktop.notify("copyLinkFailed", true),
									),
							}
						: null,
					{
						id: "playlist",
						label: t("addToPlaylist"),
						icon: <CirclePlus />,
						disabled: queueDisabled,
						onSelect: () => openPlaylist.current?.(),
					},
					onQueue
						? {
								id: "queue",
								label: t("addToQueue"),
								icon: <ListPlus />,
								disabled: queueDisabled,
								onSelect: onQueue,
							}
						: null,
				]}
			/>
			<PlaylistPicker
				session={session}
				entityId={entityId}
				entityName={entityName}
				trackIds={trackIds}
				externalTrigger={{ anchor, open: openPlaylist }}
			/>
		</>
	);
}

function Checkmark({ label }: { label: string }) {
	return (
		<span
			className="text-xs text-violet-200"
			aria-label={label}
			title={label}
			role="img"
		>
			✓
		</span>
	);
}
