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
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { WifiOff } from "lucide-react";
import { translate, type TranslationKey } from "@/lib/i18n";
import { getStoredLocale } from "@/lib/preferences";
import type {
	DesktopDownloads,
	DownloadSnapshot,
} from "@/lib/desktop-downloads";

type DesktopContext = {
	api: DesktopDownloads;
	snapshot: DownloadSnapshot | null;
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
	const [snapshot, setSnapshot] = useState<DownloadSnapshot | null>(null);
	const [notice, setNotice] = useState<{
		message: TranslationKey;
		error: boolean;
	}>();
	const pathname = usePathname();
	const tab = useSearchParams().get("tab");
	const router = useRouter();

	useEffect(() => {
		if (!api) return;
		let received = false;
		let mounted = true;
		const unsubscribe = api.onChange((next) => {
			received = true;
			setSnapshot(next);
		});
		void api
			.snapshot()
			.then((next) => {
				if (mounted && !received) setSnapshot(next);
			})
			.catch(() => {
				if (mounted && !received)
					setNotice({
						message: "downloadStartFailed",
						error: true,
					});
			});
		return () => {
			mounted = false;
			unsubscribe();
		};
	}, [api]);

	useEffect(() => {
		if (pathname === "/settings" && tab === "downloads") return;
		if (snapshot?.offline && pathname !== "/downloads" && pathname !== "/connect")
			router.replace("/downloads");
	}, [pathname, router, snapshot?.offline, tab]);

	useEffect(() => {
		if (!notice || notice.error) return;
		const timer = window.setTimeout(() => setNotice(undefined), 3500);
		return () => window.clearTimeout(timer);
	}, [notice]);

	const locale = getStoredLocale() ?? "en";
	return (
		<Context.Provider
			value={
				api
					? {
							api,
							snapshot,
							notify: (message, error = false) => setNotice({ message, error }),
						}
					: null
			}
		>
			{children}
			{snapshot?.profile &&
				!snapshot.connected &&
				!snapshot.offline &&
				pathname !== "/downloads" && (
					<div className="fixed right-4 bottom-5 z-40 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl border border-white/10 bg-neutral-900 px-4 py-3 text-xs shadow-xl">
						<WifiOff className="size-4 shrink-0 text-white/50" />
						<span>{translate(locale, "downloadServerUnavailable")}</span>
						<Link
							href="/downloads"
							className="font-semibold text-violet-200 hover:underline"
						>
							{translate(locale, "downloadOpen")}
						</Link>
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
