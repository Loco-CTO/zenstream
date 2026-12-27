"use client";

import {
	createContext,
	useContext,
	useEffect,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { translate, type TranslationKey } from "@/lib/i18n";
import { getStoredLocale } from "@/lib/preferences";
import type {
	DesktopDownloads,
	DownloadSnapshot,
} from "@/lib/desktop-downloads";

type DesktopContext = {
	api: DesktopDownloads;
	snapshot: DownloadSnapshot | null;
	snapshotFailed: boolean;
	retrySnapshot: () => void;
	notify: (message: TranslationKey, error?: boolean) => void;
};

const Context = createContext<DesktopContext | null>(null);
const subscribeBridge = () => () => {};
const browserBridge = () => window.zenstreamDesktop;
const serverBridge = () => undefined;

export function useDesktopDownloads() {
	return useContext(Context);
}

export function DesktopDownloadsProvider({
	children,
}: {
	children: ReactNode;
}) {
	const api = useSyncExternalStore(subscribeBridge, browserBridge, serverBridge);
	const [dismissed, setDismissed] = useState(false);
	const [snapshot, setSnapshot] = useState<DownloadSnapshot | null>(null);
	const [snapshotFailed, setSnapshotFailed] = useState(false);
	const [snapshotAttempt, setSnapshotAttempt] = useState(0);
	const [notice, setNotice] = useState<{
		message: TranslationKey;
		error: boolean;
	}>();
	const pathname = usePathname();
	useEffect(() => {
		if (!api) return;
		let received = false;
		let mounted = true;
		const unsubscribe = api.onChange((next) => {
			if (!mounted) return;
			received = true;
			if (!next.unavailable || next.offline || !next.profile) setDismissed(false);
			setSnapshotFailed(false);
			setSnapshot(next);
		});
		const unsubscribeError = api.onInventoryError?.((detail) => {
			if (!mounted) return;
			received = true;
			if (detail?.preserve !== true) setSnapshot(null);
			setSnapshotFailed(true);
		});
		void api
			.snapshot()
			.then((next) => {
				if (mounted && !received) {
					setSnapshotFailed(false);
					setSnapshot(next);
				}
			})
			.catch(() => {
				if (mounted && !received) setSnapshotFailed(true);
			});
		return () => {
			mounted = false;
			unsubscribe();
			unsubscribeError?.();
		};
	}, [api, snapshotAttempt]);

	useEffect(() => {
		if (!notice || notice.error) return;
		const timer = window.setTimeout(() => setNotice(undefined), 3500);
		return () => window.clearTimeout(timer);
	}, [notice]);

	const [busy, setBusy] = useState(false);
	const outage = Boolean(
		snapshot?.profile && snapshot.unavailable && !snapshot.offline,
	);

	const choose = async (offline: boolean) => {
		if (!api || busy) return;
		setBusy(true);
		try {
			await api.offline(offline);
		} catch {
			setNotice({
				message: offline ? "downloadOfflineFailed" : "downloadReconnectFailed",
				error: true,
			});
		} finally {
			setBusy(false);
		}
	};
	const locale = getStoredLocale() ?? "en";
	return (
		<Context.Provider
			value={
				api
					? {
							api,
							snapshot,
							snapshotFailed,
							retrySnapshot: () => {
								setSnapshotFailed(false);
								setSnapshotAttempt((value) => value + 1);
							},
							notify: (message, error = false) => setNotice({ message, error }),
						}
					: null
			}
		>
			{children}
			{outage && !dismissed && (
				<div
					role="alert"
					className="fixed bottom-20 left-1/2 z-100 flex w-max max-w-[94vw] -translate-x-1/2 flex-wrap gap-4 rounded-xl border border-white/10 bg-neutral-900 px-4 py-3 text-sm text-white shadow-xl"
				>
					{translate(locale, "downloadServerUnavailable")}
					<button disabled={busy} onClick={() => void choose(false)}>
						{translate(locale, "retry")}
					</button>
					<button disabled={busy} onClick={() => void choose(true)}>
						{translate(locale, "downloadGoOffline")}
					</button>
					<button onClick={() => setDismissed(true)}>
						{translate(locale, "downloadDismiss")}
					</button>
				</div>
			)}
			{notice && (
				<div
					role={notice.error ? "alert" : "status"}
					className="fixed bottom-6 left-1/2 z-100 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 gap-4 rounded-xl border border-white/10 bg-neutral-900 px-4 py-3 text-sm text-white shadow-xl"
				>
					{translate(locale, notice.message)}
					{notice.error && (
						<button
							type="button"
							onClick={() => setNotice(undefined)}
							className="text-white/65 hover:text-white"
						>
							{translate(locale, "downloadDismiss")}
						</button>
					)}
					{!notice.error && pathname !== "/downloads" && (
						<Link
							href="/downloads?tab=transfers"
							className="font-semibold text-violet-200 hover:underline"
						>
							{translate(locale, "downloadView")}
						</Link>
					)}
				</div>
			)}
		</Context.Provider>
	);
}
