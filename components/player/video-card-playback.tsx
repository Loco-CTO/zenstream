"use client";

import {
	createContext,
	useCallback,
	useContext,
	useLayoutEffect,
	useRef,
	useState,
	type ReactNode,
} from "react";
import { useI18n } from "@/lib/i18n";

type StartPlayback = (signal: AbortSignal) => Promise<boolean>;
type LaunchStatus = "loading" | "navigating" | "failed";
const VideoCardPlaybackContext = createContext<
	((start: StartPlayback) => Promise<void>) | null
>(null);

export function useVideoCardPlayback() {
	return useContext(VideoCardPlaybackContext);
}

export function VideoCardPlaybackProvider({
	pathname,
	children,
}: {
	pathname: string;
	children: ReactNode;
}) {
	const request = useRef<AbortController | null>(null);
	const [pending, setPending] = useState<{
		pathname: string;
		status: LaunchStatus;
	} | null>(null);
	if (pending && pending.pathname !== pathname) setPending(null);

	const cancel = useCallback(() => {
		request.current?.abort();
		request.current = null;
		setPending(null);
	}, []);

	useLayoutEffect(
		() => () => {
			request.current?.abort();
			request.current = null;
		},
		[pathname],
	);

	const launch = useCallback(
		async (start: StartPlayback) => {
			if (request.current) return;
			const controller = new AbortController();
			request.current = controller;
			setPending({ pathname, status: "loading" });
			try {
				// Keep the loading surface up until navigation commits and the player takes over.
				if (await start(controller.signal)) {
					if (!controller.signal.aborted)
						setPending({ pathname, status: "navigating" });
					return;
				}
			} catch {
				// Keep the error in the player so the card can be tried again after closing it.
			}
			if (!controller.signal.aborted) {
				request.current = null;
				setPending({ pathname, status: "failed" });
			}
		},
		[pathname],
	);

	return (
		<VideoCardPlaybackContext.Provider value={launch}>
			{children}
			{pending?.pathname === pathname && (
				<VideoCardPlaybackNotice status={pending.status} onClose={cancel} />
			)}
		</VideoCardPlaybackContext.Provider>
	);
}

function VideoCardPlaybackNotice({
	status,
	onClose,
}: {
	status: LaunchStatus;
	onClose: () => void;
}) {
	const { t } = useI18n();
	const failed = status === "failed";
	return (
		<div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-[90] flex max-w-[calc(100%-2rem)] items-center gap-3 rounded-lg border border-white/10 bg-card px-4 py-2 text-sm shadow-xl md:bottom-24">
			<span
				role={failed ? "alert" : "status"}
				aria-label={failed ? undefined : t("loading")}
			>
				{t(failed ? "mediaPlaybackFailed" : "loading")}
			</span>
			{status !== "navigating" && (
				<button
					type="button"
					onClick={onClose}
					className="min-h-8 shrink-0 rounded px-2 text-white/65 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-300"
				>
					{t(failed ? "close" : "cancel")}
				</button>
			)}
		</div>
	);
}

export function VideoPlaybackLoading() {
	const { t } = useI18n();
	return (
		<div
			data-testid="player-route-loading"
			role="status"
			aria-label={t("loading")}
			className="absolute inset-0 z-50 flex items-center justify-center bg-black"
		>
			<span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
		</div>
	);
}
