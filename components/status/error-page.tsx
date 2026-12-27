"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import { Home } from "lucide-react";
import { ErrorContent } from "./error-content";
import { Navbar } from "@/components/layout/navbar";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import { explicitDesktopLogout } from "@/lib/explicit-sign-in";
import { revokeAuthSession } from "@/lib/media-api";
import {
	I18nProvider,
	type Locale,
	type TranslationKey,
	useI18n,
} from "@/lib/i18n";
import { getStoredLocale } from "@/lib/preferences";
import {
	clearAuthCookies,
	getAuthSession,
	type AuthSession,
} from "@/lib/session";

type ErrorPageSnapshot = {
	hydrated: boolean;
	locale: Locale;
	session: AuthSession | null;
};

const serverErrorPageSnapshot: ErrorPageSnapshot = {
	hydrated: false,
	locale: "en",
	session: null,
};
const errorPageListeners = new Set<() => void>();
let browserErrorPageSnapshot: ErrorPageSnapshot | null = null;
let browserErrorPageSnapshotKey: string | null = null;

function getBrowserErrorPageSnapshot(): ErrorPageSnapshot {
	const locale = getStoredLocale() ?? "en";
	const session = getAuthSession();
	const key = JSON.stringify([
		locale,
		session?.token ?? null,
		session?.userId ?? null,
		session?.username ?? null,
		session?.avatarVersion ?? null,
	]);
	if (browserErrorPageSnapshot && browserErrorPageSnapshotKey === key) {
		return browserErrorPageSnapshot;
	}
	browserErrorPageSnapshotKey = key;
	browserErrorPageSnapshot = { hydrated: true, locale, session };
	return browserErrorPageSnapshot;
}

function subscribeToErrorPage(listener: () => void) {
	errorPageListeners.add(listener);
	return () => errorPageListeners.delete(listener);
}

function getServerErrorPageSnapshot() {
	return serverErrorPageSnapshot;
}

function refreshBrowserErrorPageSnapshot() {
	browserErrorPageSnapshot = null;
	browserErrorPageSnapshotKey = null;
	getBrowserErrorPageSnapshot();
	for (const listener of errorPageListeners) listener();
}

export function ErrorPage({
	statusCode,
	titleKey,
	messageKey,
	onRetry,
}: {
	statusCode?: string;
	titleKey: TranslationKey;
	messageKey: TranslationKey;
	onRetry?: () => void;
}) {
	const { hydrated, locale, session } = useSyncExternalStore(
		subscribeToErrorPage,
		getBrowserErrorPageSnapshot,
		getServerErrorPageSnapshot,
	);

	const desktop = useDesktopDownloads();
	const [logoutFailed, setLogoutFailed] = useState(false);
	const handleLogout = () => {
		const clear = () => {
			clearAuthCookies();
			refreshBrowserErrorPageSnapshot();
		};
		const bridge = window.zenstreamDesktop;
		if (!bridge) {
			clear();
			return;
		}
		setLogoutFailed(false);
		void explicitDesktopLogout(bridge, clear, () =>
			desktop?.snapshot?.offline === false && session
				? revokeAuthSession(session)
				: Promise.resolve(),
		).catch(() => setLogoutFailed(true));
	};

	return (
		<I18nProvider locale={locale}>
			<ErrorPageFrame
				hydrated={hydrated}
				session={session}
				statusCode={statusCode}
				titleKey={titleKey}
				messageKey={messageKey}
				onRetry={onRetry}
				onLogout={handleLogout}
				logoutFailed={logoutFailed}
			/>
		</I18nProvider>
	);
}

function ErrorPageFrame({
	hydrated,
	session,
	statusCode,
	titleKey,
	messageKey,
	onRetry,
	onLogout,
	logoutFailed,
}: {
	hydrated: boolean;
	session: AuthSession | null;
	statusCode?: string;
	titleKey: TranslationKey;
	messageKey: TranslationKey;
	onRetry?: () => void;
	onLogout: () => void;
	logoutFailed: boolean;
}) {
	const { t } = useI18n();

	return (
		<div className="relative min-h-screen overflow-hidden bg-background text-foreground">
			{hydrated && session ? (
				<Navbar
					displayName={session.username}
					userId={session.userId}
					onLogout={onLogout}
				/>
			) : (
				<IconOnlyTopbar />
			)}
			<main>
				{logoutFailed && (
					<p
						role="alert"
						className="relative z-40 mx-auto max-w-md px-4 pt-24 text-center text-red-300"
					>
						{t("downloadSignOutFailed")}
					</p>
				)}
				<ErrorContent
					kind={statusCode === "404" ? "not-found" : "server-unavailable"}
					onRetry={onRetry}
					statusCode={statusCode}
					title={t(titleKey)}
					message={t(messageKey)}
					action={
						hydrated && session ? (
							<Link
								href="/"
								className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-white px-5 text-sm font-semibold tracking-normal text-black shadow-lg shadow-black/30 transition hover:bg-white/90"
							>
								<Home className="h-4 w-4" />
								{t("returnHome")}
							</Link>
						) : null
					}
				/>
			</main>
		</div>
	);
}

function IconOnlyTopbar() {
	return (
		<nav className="absolute left-0 right-0 top-0 z-50 flex h-16 items-center px-4 md:h-20 md:px-12">
			<Link href="/" aria-label="ZenStream" className="flex shrink-0 items-center">
				<Image
					src="/icon.png"
					alt="ZenStream"
					width={40}
					height={40}
					loading="eager"
					className="h-9 w-9 object-contain md:h-10 md:w-10"
				/>
			</Link>
		</nav>
	);
}
