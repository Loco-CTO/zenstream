"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SyncplayPlaybackFollower } from "@/components/syncplay/playback-follower";
import { fetchPlayData } from "@/lib/media-api";
import { PlayerPage } from "@/components/pages/player-page";
import { MiniPlayerFrame } from "@/components/player/mini-player-frame";
import { VideoPlaybackLoading } from "@/components/player/video-card-playback";
import { exitFullscreenSafely } from "@/components/player/video-player";
import { usePlaybackBehaviorPreferences } from "@/components/playback-behavior-preferences-provider";
import { getLastNonPlayerPath } from "@/lib/player-navigation";
import type { DetailData } from "@/lib/media-api";
import type { AuthSession } from "@/lib/session";

export function VideoPlaybackHost({
	playId,
	stop = false,
	data,
	ready,
	search,
	session,
	fullscreenHostRef,
	watchHistoryEnabled,
	watchHistoryLoaded,
}: {
	playId: string | null;
	stop?: boolean;
	data: DetailData | null;
	ready: boolean;
	search: string;
	session: AuthSession;
	fullscreenHostRef: { current: HTMLDivElement | null };
	watchHistoryEnabled: boolean;
	watchHistoryLoaded: boolean;
}) {
	const router = useRouter();
	const { continueVideoInMiniPlayer } = usePlaybackBehaviorPreferences();
	const [playback, setPlayback] = useState<{
		data: DetailData;
		search: string;
	} | null>(null);
	const [closedRoute, setClosedRoute] = useState<string | null>(null);
	const [desktopPipItem, setDesktopPipItem] = useState<string | null>(null);
	const desktopPipActive = Boolean(
		playback && desktopPipItem === playback.data.item.Id,
	);
	const onDesktopPipChange = useCallback((itemId: string, active: boolean) => {
		setDesktopPipItem((current) =>
			active ? itemId : current === itemId ? null : current,
		);
	}, []);
	if (!playId && closedRoute) setClosedRoute(null);
	if (
		playId &&
		playId !== closedRoute &&
		ready &&
		data?.item.Id === playId &&
		playback?.data.item.Id !== playId
	)
		setPlayback({ data, search });
	if (
		playback &&
		(stop || (!playId && !continueVideoInMiniPlayer && !desktopPipActive))
	)
		setPlayback(null);
	const minimized = !playId;
	const requests = useRef({ generation: 0 });
	const followItem = useCallback(
		(itemId: string) => {
			const request = ++requests.current.generation;
			void fetchPlayData(session, itemId)
				.then((data) => {
					if (request === requests.current.generation)
						setPlayback({ data, search: "" });
				})
				.catch(() => undefined);
		},
		[session],
	);
	useEffect(() => {
		if (minimized && document.fullscreenElement) exitFullscreenSafely();
		const pending = requests.current;
		return () => {
			pending.generation++;
		};
	}, [minimized]);
	const follower = (
		<SyncplayPlaybackFollower
			viewingItemId={playback?.data.item.Id}
			onFollowItem={minimized && playback ? followItem : undefined}
		/>
	);

	if (stop || (!playback && (!playId || playId === closedRoute)))
		return follower;

	return (
		<>
			{follower}
			<MiniPlayerFrame
				minimized={minimized}
				hiddenForPictureInPicture={minimized && desktopPipActive}
			>
				<div
					ref={fullscreenHostRef}
					data-testid="player-fullscreen-host"
					className="absolute inset-0"
				>
					{playback && (
						<PlayerPage
							key={playback.data.item.Id}
							initialData={playback.data}
							session={session}
							fullscreenHostRef={fullscreenHostRef}
							watchHistoryEnabled={watchHistoryEnabled}
							watchHistoryLoaded={watchHistoryLoaded}
							initialSearch={playback.search}
							minimized={minimized}
							onDesktopPipChange={onDesktopPipChange}
							onNextItem={
								minimized
									? followItem
									: (itemId) => router.replace(`/play/${encodeURIComponent(itemId)}`)
							}
							onBack={() => {
								if (document.fullscreenElement) exitFullscreenSafely();
								router.replace(getLastNonPlayerPath());
							}}
							onExpand={() =>
								router.push(
									`/play/${encodeURIComponent(playback.data.item.Id)}${playback.search}`,
								)
							}
							onDismiss={() => {
								requests.current.generation++;
								setPlayback(null);
								setClosedRoute(playId);
								if (playId) router.replace(getLastNonPlayerPath());
							}}
						/>
					)}
					{(!playback || (playId && playback.data.item.Id !== playId)) && (
						<VideoPlaybackLoading />
					)}
				</div>
			</MiniPlayerFrame>
		</>
	);
}
