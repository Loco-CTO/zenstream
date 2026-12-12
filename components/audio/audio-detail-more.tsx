"use client";

import { CirclePlus, ListPlus, UserRound } from "lucide-react";
import { useRef } from "react";
import { PlaylistPicker } from "@/components/audio/playlist-picker";
import { useCopyShareAction } from "@/components/ui/copy-share-link-button";
import { DetailActionsMenu } from "@/components/ui/detail-actions-menu";
import { useI18n } from "@/lib/i18n";
import type { AuthSession } from "@/lib/session";

export function AudioDetailMore({
	session,
	entityId,
	entityName,
	trackIds,
	onQueue,
	queueDisabled,
	onOpenArtist,
	compact = false,
}: {
	session: AuthSession;
	entityId: string;
	entityName: string;
	trackIds?: string[];
	onQueue?: () => void;
	queueDisabled?: boolean;
	onOpenArtist?: () => void;
	compact?: boolean;
}) {
	const { t } = useI18n();
	const anchor = useRef<HTMLButtonElement>(null);
	const openPlaylist = useRef<(() => void) | null>(null);
	const share = useCopyShareAction();

	return (
		<>
			<DetailActionsMenu
				anchor={anchor}
				compact={compact}
				label={
					compact ? t("detailItemMoreActions", { title: entityName }) : undefined
				}
				actions={[
					compact ? null : share,
					{
						id: "playlist",
						label: t("addToPlaylist"),
						icon: <CirclePlus />,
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
					onOpenArtist
						? {
								id: "artist",
								label: t("artist"),
								icon: <UserRound />,
								onSelect: onOpenArtist,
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
