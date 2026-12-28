"use client";

import {
	createContext,
	useContext,
	useEffect,
	useState,
	type ReactNode,
} from "react";
import { orchestratorBaseUrl } from "@/lib/authenticated-request";
import {
	clearOwnAvatarCache,
	isOwnAvatarInvalidation,
	lastOwnAvatarServer,
	ownAvatarKey,
	OWN_AVATAR_INVALIDATED,
	readOwnAvatar,
	refreshOwnAvatar,
	type CachedOwnAvatar,
} from "@/lib/own-avatar-cache";
import type { AuthSession } from "@/lib/session";

const OwnAvatarContext = createContext<{
	userId: string;
	src: string | null;
} | null>(null);

export function useCachedOwnAvatar() {
	return useContext(OwnAvatarContext);
}

export function OwnAvatarProvider({
	userId,
	session,
	serverAvailable,
	children,
}: {
	userId?: string;
	session: AuthSession | null;
	serverAvailable: boolean;
	children: ReactNode;
}) {
	const ownSession = session?.userId === userId ? session : null;
	const savedServer =
		userId &&
		!ownSession &&
		typeof window !== "undefined" &&
		!window.__ZENSTREAM_RUNTIME_CONFIG__?.orchestratorUrl
			? lastOwnAvatarServer(userId)
			: null;
	const serverUrl = savedServer ?? orchestratorBaseUrl();
	const key = userId ? ownAvatarKey(serverUrl, userId) : null;
	const version = ownSession?.avatarVersion;
	const [cached, setCached] = useState<{
		key: string;
		entry: CachedOwnAvatar;
	} | null>(null);
	const [source, setSource] = useState<{
		key: string;
		src: string;
		blob: Blob;
	} | null>(null);
	const blob =
		cached?.key === key && version !== null ? cached.entry.blob : null;

	useEffect(() => {
		if (!key || !userId) return;
		const controller = new AbortController();
		let timer: number | undefined;
		let refreshing = false;
		const invalidate = () => {
			controller.abort();
			window.clearTimeout(timer);
			setCached(null);
		};
		const handleStorage = (event: StorageEvent) => {
			if (isOwnAvatarInvalidation(event)) invalidate();
		};
		window.addEventListener(OWN_AVATAR_INVALIDATED, invalidate);
		window.addEventListener("storage", handleStorage);

		const refresh = async () => {
			if (
				refreshing ||
				controller.signal.aborted ||
				!serverAvailable ||
				!navigator.onLine ||
				!ownSession ||
				typeof version !== "string"
			)
				return;
			refreshing = true;
			try {
				const entry = await refreshOwnAvatar(
					ownSession,
					version,
					controller.signal,
				);
				if (!controller.signal.aborted) setCached(entry ? { key, entry } : null);
			} catch {
				if (!controller.signal.aborted)
					timer = window.setTimeout(() => void refresh(), 30_000);
			} finally {
				refreshing = false;
			}
		};
		void readOwnAvatar(serverUrl, userId).then((entry) => {
			if (controller.signal.aborted) return;
			if (version === null) {
				if (entry) clearOwnAvatarCache();
				setCached(null);
				return;
			}
			if (entry) setCached({ key, entry });
			if (entry?.version !== version) void refresh();
		});
		const handleOnline = () => {
			window.clearTimeout(timer);
			void refresh();
		};
		window.addEventListener("online", handleOnline);
		return () => {
			controller.abort();
			window.clearTimeout(timer);
			window.removeEventListener(OWN_AVATAR_INVALIDATED, invalidate);
			window.removeEventListener("storage", handleStorage);
			window.removeEventListener("online", handleOnline);
		};
	}, [key, userId, serverUrl, ownSession, version, serverAvailable]);

	useEffect(() => {
		if (!blob || typeof URL.createObjectURL !== "function") return;
		let disposed = false;
		let src: string | undefined;
		void Promise.resolve().then(() => {
			if (disposed) return;
			src = URL.createObjectURL(blob);
			setSource({ key: key!, src, blob });
		});
		return () => {
			disposed = true;
			if (src) URL.revokeObjectURL(src);
		};
	}, [blob, key]);

	const value = userId
		? {
				userId,
				src: source?.key === key && source.blob === blob ? source.src : null,
			}
		: null;
	return (
		<OwnAvatarContext.Provider value={value}>
			{children}
		</OwnAvatarContext.Provider>
	);
}
