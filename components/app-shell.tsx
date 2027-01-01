"use client";

import { CatalogResponseError } from "@/lib/catalog";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { sessionFromAuth } from "@/lib/auth";
import { OwnAvatarProvider } from "@/components/account/own-avatar-provider";
import { UserAvatar } from "@/components/account/user-avatar";
import {
	clearOwnAvatarCache,
	isOwnAvatarInvalidation,
} from "@/lib/own-avatar-cache";
import {
	fetchDetailData,
	fetchPlayData,
	fetchHomeData,
	fetchAudioAlbumData,
	fetchArtistData,
	getLibraryViews,
	prefetchDetailHeader,
	clearMediaClientCache,
	clearMediaClientSession,
	clearWatchHistory,
	primeArtworkTicket,
	primeResourceTicket,
	revokeAuthSession,
	validateBrowserSession,
	orchestratorBaseUrl,
	type AudioAlbumData,
	type DetailData,
	type HomeData,
	type ArtistData,
} from "@/lib/media-api";
import {
	AUTH_IDENTITY_CHANGED,
	clearAuthCookies,
	getAuthSession,
	setAuthCookies,
	type AuthSession,
} from "@/lib/session";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Navbar } from "@/components/layout/navbar";
import { useNavigationPrefetch } from "@/components/layout/use-navigation-prefetch";
import { needsServerSetup } from "@/lib/server-setup";
import { useRouteScrollRestoration } from "@/components/layout/use-route-scroll-restoration";
const HomePage = dynamic(
	() => import("@/components/pages/home-page").then((m) => m.HomePage),
	{ ssr: false },
);
import { downloadCatalogue } from "@/lib/download-catalogue";
import { useMemo } from "react";
const DownloadsPage = dynamic(() =>
	import("@/components/desktop/downloads-page").then((mod) => mod.DownloadsPage),
);
const DownloadedAudio = dynamic(() =>
	import("@/components/desktop/downloaded-playback").then(
		(mod) => mod.DownloadedAudio,
	),
);
const DownloadedVideoHost = dynamic(() =>
	import("@/components/desktop/downloaded-playback").then(
		(mod) => mod.DownloadedVideoHost,
	),
);
const LoginPage = dynamic(
	() => import("@/components/pages/login-page").then((m) => m.LoginPage),
	{ ssr: false },
);
const DownloadSettingsPage = dynamic(() =>
	import("@/components/pages/settings-page").then((m) => m.DownloadSettingsPage),
);
const SettingsPage = dynamic(
	() => import("@/components/pages/settings-page").then((m) => m.SettingsPage),
	{ ssr: false },
);
const LazyDetailPage = dynamic(
	() => import("@/components/pages/detail-page").then((m) => m.DetailPage),
	{ ssr: false },
);

const LibraryPage = dynamic(
	() => import("@/components/pages/library-page").then((m) => m.LibraryPage),
	{ ssr: false },
);
const LumiPage = dynamic(
	() => import("@/components/pages/lumi-page").then((m) => m.LumiPage),
	{ ssr: false },
);
const FavoritesPage = dynamic(
	() => import("@/components/pages/favorites-page").then((m) => m.FavoritesPage),
	{ ssr: false },
);
const CalendarPage = dynamic(
	() => import("@/components/pages/calendar-page").then((m) => m.CalendarPage),
	{ ssr: false },
);
const NotificationsPage = dynamic(
	() =>
		import("@/components/pages/notifications-page").then(
			(m) => m.NotificationsPage,
		),
	{ ssr: false },
);
const SearchPage = dynamic(
	() => import("@/components/pages/search-page").then((m) => m.SearchPage),
	{ ssr: false },
);
const CollectionPage = dynamic(
	() =>
		import("@/components/pages/collection-page").then((m) => m.CollectionPage),
	{ ssr: false },
);
const AudioAlbumPage = dynamic(
	() =>
		import("@/components/pages/audio-album-page").then((m) => m.AudioAlbumPage),
	{ ssr: false },
);
const ArtistPage = dynamic(
	() => import("@/components/pages/artist-page").then((m) => m.ArtistPage),
	{ ssr: false },
);
const PlaylistDetailPage = dynamic(
	() =>
		import("@/components/pages/playlist-detail-page").then(
			(m) => m.PlaylistDetailPage,
		),
	{ ssr: false },
);
import { ErrorPanel } from "@/components/status/error-panel";
import { ChangeServerLink } from "@/components/desktop/change-server-link";
import { useProgress } from "@/components/status/progress-indicator";
import { I18nProvider, type Locale } from "@/lib/i18n";
import {
	getLocalePreference,
	getMetadataLanguagePreference,
	getMetadataLanguages,
	getPlaybackPreference,
	getWatchHistoryPreference,
	getStoredLocale,
	LOCALE_STORAGE_KEY,
	setLocalePreference,
	setMetadataLanguagePreference,
	setPlaybackPreference as savePlaybackPreference,
	setWatchHistoryPreference as saveWatchHistoryPreference,
	storeLocale,
	clearPreferenceCache,
	type MetadataLanguagePreference,
	type PlaybackPreference,
} from "@/lib/preferences";
import { SubtitlePreferencesProvider } from "@/components/subtitle-preferences-provider";
import { PlaybackBehaviorPreferencesProvider } from "@/components/playback-behavior-preferences-provider";
import { HomeLayoutPreferencesProvider } from "@/components/home-layout-preferences-provider";
import { SyncplayProvider } from "@/lib/syncplay";
import { ToastProvider } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { rememberLastNonPlayerPath } from "@/lib/player-navigation";
import { startCatalogEvents } from "@/lib/catalog-events";
import { AudioPlayerProvider } from "@/components/audio/audio-player-provider";
import { VideoPlaybackHost } from "@/components/player/video-playback-host";
import { VideoCardPlaybackProvider } from "@/components/player/video-card-playback";
import { AudioPlayerBar } from "@/components/audio/audio-player-bar";
import { NativeAppBanner } from "@/components/native-app-banner";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import { authenticatedFetch } from "@/lib/authenticated-request";
import {
	desktopLogoutBarrier,
	explicitDesktopLogout,
	explicitSignIn,
} from "@/lib/explicit-sign-in";

type AppStatus =
	"checking" | "login" | "loading" | "ready" | "error" | "bootstrap-error";

function isAbortError(value: unknown) {
	return (
		typeof value === "object" &&
		value !== null &&
		"name" in value &&
		(value as { name?: unknown }).name === "AbortError"
	);
}

type AudioRouteLoadOptions = {
	preserveCurrent?: boolean;
};

const EMPTY_PLAYBACK_PREFERENCE: PlaybackPreference = {
	audioLanguage: null,
	subtitleLanguage: null,
	audioLanguages: [],
	subtitleLanguages: [],
};

function subscribeToStoredLocale(listener: () => void) {
	const handleStorage = (event: StorageEvent) => {
		if (event.key === LOCALE_STORAGE_KEY) listener();
	};
	window.addEventListener("storage", handleStorage);
	return () => window.removeEventListener("storage", handleStorage);
}

function getClientStoredLocale(): Locale {
	return getStoredLocale() ?? "en";
}

function getServerStoredLocale(): Locale {
	return "en";
}

type BrowserAuthSnapshot = {
	hydrated: boolean;
	session: AuthSession | null;
};

const serverBrowserAuthSnapshot: BrowserAuthSnapshot = {
	hydrated: false,
	session: null,
};
let browserAuthSnapshot: BrowserAuthSnapshot | null = null;

function subscribeToBrowserAuth(listener: () => void) {
	const changed = () => {
		browserAuthSnapshot = null;
		listener();
	};
	const storage = (event: StorageEvent) => {
		if (isOwnAvatarInvalidation(event)) changed();
	};
	window.addEventListener(AUTH_IDENTITY_CHANGED, changed);
	window.addEventListener("storage", storage);
	return () => {
		window.removeEventListener(AUTH_IDENTITY_CHANGED, changed);
		window.removeEventListener("storage", storage);
	};
}

function getBrowserAuthSnapshot(): BrowserAuthSnapshot {
	return (browserAuthSnapshot ??= {
		hydrated: true,
		session: getAuthSession(),
	});
}

function getServerBrowserAuthSnapshot() {
	return serverBrowserAuthSnapshot;
}

export function AppShell() {
	const pathname = usePathname() ?? "/";
	const router = useRouter();
	const searchParams = useSearchParams();
	const desktop = useDesktopDownloads();
	const downloadsRoute = pathname === "/downloads";
	const downloadSettingsRoute = Boolean(
		desktop &&
		pathname === "/settings" &&
		searchParams.get("tab") === "downloads",
	);
	const desktopServerReady = Boolean(
		desktop?.snapshot &&
		!desktop.snapshot.handoverPending &&
		!desktop.snapshot.offline &&
		(desktop.snapshot.connected || !desktop.snapshot.profile),
	);
	const desktopReadyRef = useRef(desktopServerReady);
	useLayoutEffect(() => {
		desktopReadyRef.current = desktopServerReady;
	}, [desktopServerReady]);
	const canUseAuthenticatedServer = useCallback(
		() =>
			typeof window === "undefined" ||
			!window.zenstreamDesktop ||
			desktopReadyRef.current,
		[],
	);
	const { start } = useProgress();
	const [session, setSession] = useState<AuthSession | null>(null);
	const [downloadedMusic, setDownloadedMusic] = useState<{
		requestedId: string | null;
		activeId: string | null;
	}>({ requestedId: null, activeId: null });
	const playerFullscreenHostRef = useRef<HTMLDivElement>(null);

	const [avatarVersion, setAvatarVersion] = useState<string | null>(null);
	const [homeData, setHomeData] = useState<HomeData | null>(null);

	const [detailData, setDetailData] = useState<DetailData | null>(null);
	const [audioAlbumData, setAudioAlbumData] = useState<AudioAlbumData | null>(
		null,
	);
	const [artistRoute, setArtistRoute] = useState<{
		requestedId: string;
		data: ArtistData;
	} | null>(null);
	const [status, setStatus] = useState<AppStatus>("checking");
	const [error, setError] = useState<string | Error | null>(null);
	const errorMessage = error instanceof Error ? error.message : error;
	const missingMedia =
		error instanceof CatalogResponseError && error.status === 404;
	const [errorPathname, setErrorPathname] = useState<string | null>(null);
	const [locale, setLocale] = useState<Locale>("en");
	const [localePreferenceLoaded, setLocalePreferenceLoaded] = useState(false);
	const storedLocale = useSyncExternalStore(
		subscribeToStoredLocale,
		getClientStoredLocale,
		getServerStoredLocale,
	);
	const browserAuth = useSyncExternalStore(
		subscribeToBrowserAuth,
		getBrowserAuthSnapshot,
		getServerBrowserAuthSnapshot,
	);
	const renderStatus =
		status === "checking" &&
		browserAuth.hydrated &&
		!browserAuth.session &&
		!session
			? "login"
			: status;
	const effectiveLocale = localePreferenceLoaded ? locale : storedLocale;
	const [metadataLanguages, setMetadataLanguages] = useState<string[]>(["en"]);
	const [metadataLanguage, setMetadataLanguage] =
		useState<MetadataLanguagePreference>({ mode: "auto", language: "en" });
	const [playbackPreference, setPlaybackPreference] =
		useState<PlaybackPreference>(EMPTY_PLAYBACK_PREFERENCE);
	const [watchHistoryEnabled, setWatchHistoryEnabled] = useState(true);
	const [watchHistoryLoaded, setWatchHistoryLoaded] = useState(false);
	const [, setResourceTicketRevision] = useState(0);
	const loadedPreferencesSession = useRef<AuthSession | null>(null);
	const sessionRef = useRef<AuthSession | null>(null);
	const handleAvatarVersionChange = useCallback(
		(nextAvatarVersion: string | null) => {
			if (nextAvatarVersion === null) clearOwnAvatarCache();
			setAvatarVersion(nextAvatarVersion);
			setSession((current) => {
				if (!current) return current;
				const nextSession = { ...current, avatarVersion: nextAvatarVersion };
				sessionRef.current = nextSession;
				return nextSession;
			});
		},
		[],
	);
	const routeLoadGeneration = useRef(0);
	const preferencesGeneration = useRef(0);
	const playbackPreferenceRef = useRef(EMPTY_PLAYBACK_PREFERENCE);
	const confirmedPlaybackPreference = useRef(EMPTY_PLAYBACK_PREFERENCE);
	const playbackPreferenceMutationGeneration = useRef(0);
	const playbackPreferenceMutationQueue = useRef<Promise<void>>(
		Promise.resolve(),
	);
	const watchHistoryEnabledRef = useRef(true);
	const confirmedWatchHistoryEnabled = useRef(true);
	const watchHistoryMutationGeneration = useRef(0);
	const watchHistoryMutationQueue = useRef<Promise<void>>(Promise.resolve());
	const localeMutationGeneration = useRef(0);
	const localeMutationQueue = useRef<Promise<void>>(Promise.resolve());
	const confirmedLocale = useRef<Locale>(locale);
	const metadataLanguageMutationGeneration = useRef(0);
	const metadataLanguageMutationQueue = useRef<Promise<void>>(Promise.resolve());
	const confirmedMetadataLanguage = useRef<MetadataLanguagePreference>({
		mode: "auto",
		language: "en",
	});
	const metadataLanguageRef = useRef<MetadataLanguagePreference>({
		mode: "auto",
		language: "en",
	});
	const bootstrapInFlight = useRef<Promise<AuthSession | null> | null>(null);
	const authExpiryHandled = useRef<AuthSession | null>(null);
	const homeLoadInFlight = useRef<number | null>(null);
	const homeTrailingRefresh = useRef(false);
	const homeTrailingRequest = useRef<{
		session: AuthSession;
		generation: number;
	} | null>(null);
	const loadHomeRef = useRef<
		| ((nextSession: AuthSession, requestedGeneration?: number) => Promise<void>)
		| null
	>(null);
	const loadDetailRef = useRef<
		| ((
				nextSession: AuthSession,
				itemId: string,
				requestedGeneration?: number,
				retryCount?: number,
		  ) => Promise<void>)
		| null
	>(null);
	const homeDataRef = useRef<HomeData | null>(null);
	const detailRefreshGeneration = useRef(0);
	const detailRefreshInFlight = useRef(false);
	const detailTrailingRefresh = useRef(false);
	const detailRefreshController = useRef<AbortController | null>(null);
	const detailLoadController = useRef<AbortController | null>(null);
	const audioLoadController = useRef<AbortController | null>(null);
	const loadPreferences = useCallback(
		(nextSession: AuthSession) => {
			if (!canUseAuthenticatedServer()) return;
			const generation = ++preferencesGeneration.current;
			const localeGeneration = localeMutationGeneration.current;
			const metadataLanguageGeneration =
				metadataLanguageMutationGeneration.current;
			const playbackMutationGeneration =
				playbackPreferenceMutationGeneration.current;
			const watchHistoryMutationGenerationAtLoad =
				watchHistoryMutationGeneration.current;
			const commit = (callback: () => void) => {
				if (
					generation === preferencesGeneration.current &&
					canUseAuthenticatedServer() &&
					sessionRef.current === nextSession
				)
					callback();
			};
			void getLocalePreference(nextSession)
				.then((remoteLocale) => {
					if (localeGeneration !== localeMutationGeneration.current) return;
					commit(() => {
						confirmedLocale.current = remoteLocale;
						storeLocale(remoteLocale);
						setLocale(remoteLocale);
						setLocalePreferenceLoaded(true);
					});
				})
				.catch(() => undefined);
			void getMetadataLanguages(nextSession)
				.then((value) => commit(() => setMetadataLanguages(value)))
				.catch(() => undefined);
			void getPlaybackPreference(nextSession)
				.then((value) => {
					if (
						playbackMutationGeneration !==
						playbackPreferenceMutationGeneration.current
					)
						return;
					commit(() => {
						confirmedPlaybackPreference.current = value;
						playbackPreferenceRef.current = value;
						setPlaybackPreference(value);
					});
				})
				.catch(() => undefined);
			void getWatchHistoryPreference(nextSession)
				.then((value) => {
					if (
						watchHistoryMutationGenerationAtLoad !==
						watchHistoryMutationGeneration.current
					)
						return;
					commit(() => {
						confirmedWatchHistoryEnabled.current = value.enabled;
						watchHistoryEnabledRef.current = value.enabled;
						setWatchHistoryEnabled(value.enabled);
						setWatchHistoryLoaded(true);
					});
				})
				.catch(() => undefined);
			void getMetadataLanguagePreference(nextSession)
				.then((value) => {
					if (
						metadataLanguageGeneration !== metadataLanguageMutationGeneration.current
					)
						return;
					commit(() => {
						confirmedMetadataLanguage.current = value;
						metadataLanguageRef.current = value;
						setMetadataLanguage(value);
					});
				})
				.catch(() => undefined);
		},
		[canUseAuthenticatedServer],
	);

	const loadHome = useCallback(
		async (
			nextSession: AuthSession,
			requestedGeneration = routeLoadGeneration.current,
		) => {
			if (!canUseAuthenticatedServer()) return;
			const isCurrent = () =>
				canUseAuthenticatedServer() &&
				sessionRef.current === nextSession &&
				requestedGeneration === routeLoadGeneration.current;
			if (homeLoadInFlight.current !== null) {
				if (homeLoadInFlight.current === requestedGeneration)
					homeTrailingRefresh.current = true;
				else
					homeTrailingRequest.current = {
						session: nextSession,
						generation: requestedGeneration,
					};
				return;
			}
			homeLoadInFlight.current = requestedGeneration;
			const hasExistingHome = homeDataRef.current !== null;
			const finishProgress = start();
			if (!hasExistingHome) {
				if (isCurrent()) {
					setStatus("loading");
					setHomeData(null);
				}
			}
			if (isCurrent()) setError(null);
			try {
				do {
					if (!canUseAuthenticatedServer()) break;
					homeTrailingRefresh.current = false;
					try {
						void primeArtworkTicket(nextSession);
						void primeResourceTicket(nextSession);
						const data = await fetchHomeData(nextSession, (section) => {
							if (!isCurrent()) return;
							setHomeData((current) => {
								const next = mergeHomeSection(current, section);
								homeDataRef.current = next;
								return next;
							});
							if (sectionHasContent(section)) setStatus("ready");
						});
						if (isCurrent()) {
							homeDataRef.current = data;
							setHomeData(data);
							setStatus("ready");
						}
					} catch (err) {
						if (homeTrailingRefresh.current) continue;
						if (!hasExistingHome && isCurrent()) {
							setErrorPathname("/");
							setError(
								err instanceof Error ? err.message : "Could not load your library.",
							);
							setStatus("error");
						}
					}
				} while (homeTrailingRefresh.current);
			} finally {
				homeLoadInFlight.current = null;
				finishProgress();
				const trailing = homeTrailingRequest.current;
				homeTrailingRequest.current = null;
				if (trailing && sessionRef.current === trailing.session)
					queueMicrotask(() => {
						void loadHomeRef.current?.(trailing.session, trailing.generation);
					});
			}
		},
		[start, canUseAuthenticatedServer],
	);
	useEffect(() => {
		loadHomeRef.current = loadHome;
	}, [loadHome]);

	const detailId = detailIdFromPath(pathname);
	// Resolve the route module during session validation. Rendering a new lazy
	// boundary after the header arrives can postpone the first detail paint.
	const [DetailPage, setDetailPage] = useState(() => LazyDetailPage);
	useEffect(() => {
		if (!detailId || DetailPage !== LazyDetailPage) return;
		let active = true;
		void import("@/components/pages/detail-page").then(
			(module) => {
				if (active) setDetailPage(() => module.DetailPage);
			},
			() => undefined,
		);
		return () => {
			active = false;
		};
	}, [detailId, DetailPage]);
	const playId = playIdFromPath(pathname);
	const audioAlbumId = audioAlbumIdFromPath(pathname);
	const artistId = artistIdFromPath(pathname);
	const playlistId = playlistIdFromPath(pathname);
	const sharedPlaylistToken = sharedPlaylistTokenFromPath(pathname);
	const requestedListsTab = searchParams.get("tab");
	const listsTab: "watchlist" | "favorites" | "playlists" =
		pathname === "/favorites"
			? "favorites"
			: requestedListsTab === "favorites" || requestedListsTab === "playlists"
				? requestedListsTab
				: "watchlist";
	const searchQuery = searchParams.get("q") ?? "";
	const serializedSearch = searchParams.toString();
	const currentSearch = serializedSearch ? `?${serializedSearch}` : "";
	const routeError = renderStatus === "error" && errorPathname === pathname;
	useRouteScrollRestoration(`${pathname}${currentSearch}`, session?.userId);

	const prefetchRoute = useCallback(
		(url: URL) => {
			if (!session || !canUseAuthenticatedServer()) return;
			if (url.pathname === "/library") {
				return Promise.all([
					import("@/components/pages/library-page"),
					getLibraryViews(session),
				]);
			}
			const itemId = detailIdFromPath(url.pathname);
			if (itemId) {
				const page = url.pathname.startsWith("/collection/")
					? import("@/components/pages/collection-page")
					: import("@/components/pages/detail-page");
				return Promise.all([
					page,
					prefetchDetailHeader(
						session,
						itemId,
						url.searchParams.get("seasonId") ?? undefined,
					),
				]);
			}
			const albumId = audioAlbumIdFromPath(url.pathname);
			if (albumId)
				return Promise.all([
					import("@/components/pages/audio-album-page"),
					fetchAudioAlbumData(session, albumId),
				]);
			const targetArtistId = artistIdFromPath(url.pathname);
			if (targetArtistId)
				return Promise.all([
					import("@/components/pages/artist-page"),
					fetchArtistData(session, targetArtistId),
				]);
		},
		[session, canUseAuthenticatedServer],
	);
	useNavigationPrefetch(session ? prefetchRoute : null);

	const fetchDetailPayload = useCallback(
		async (
			nextSession: AuthSession,
			itemId: string,
			signal?: AbortSignal,
			onSection?: (section: Partial<DetailData>) => void,
		) => {
			void primeArtworkTicket(nextSession);
			void primeResourceTicket(nextSession);
			return playId
				? fetchPlayData(nextSession, itemId)
				: fetchDetailData(
						nextSession,
						itemId,
						new URLSearchParams(window.location.search).get("seasonId") ?? undefined,
						signal,
						onSection,
					);
		},
		[playId],
	);
	const loadDetail = useCallback(
		async (
			nextSession: AuthSession,
			itemId: string,
			requestedGeneration = routeLoadGeneration.current,
			retryCount = 0,
		) => {
			if (!canUseAuthenticatedServer()) return;
			const isCurrent = () =>
				canUseAuthenticatedServer() &&
				sessionRef.current === nextSession &&
				requestedGeneration === routeLoadGeneration.current;
			const finishProgress = start();
			detailLoadController.current?.abort();
			const loadController = new AbortController();
			detailLoadController.current = loadController;
			if (isCurrent()) {
				setStatus("loading");
				setError(null);
			}
			try {
				const nextData = await fetchDetailPayload(
					nextSession,
					itemId,
					loadController.signal,
					(section) => {
						if (!isCurrent()) return;
						setDetailData((current) =>
							section.item
								? (section as DetailData)
								: current?.item.Id === itemId
									? { ...current, ...section }
									: current,
						);
						if (section.item) setStatus("ready");
					},
				);
				if (isCurrent()) {
					setDetailData(nextData);
					setStatus("ready");
				}
			} catch (err) {
				if (loadController.signal.aborted) return;
				if (isAbortError(err) && retryCount === 0 && isCurrent()) {
					const retry = loadDetailRef.current;
					if (retry) {
						await retry(nextSession, itemId, requestedGeneration, retryCount + 1);
						return;
					}
				}
				if (isCurrent()) {
					setErrorPathname(pathname);
					setError(err instanceof Error ? err : "Could not load this title.");
					setStatus("error");
				}
			} finally {
				if (detailLoadController.current === loadController)
					detailLoadController.current = null;
				finishProgress();
			}
		},
		[fetchDetailPayload, pathname, start, canUseAuthenticatedServer],
	);
	useEffect(() => {
		loadDetailRef.current = loadDetail;
	}, [loadDetail]);

	const loadAudioAlbum = useCallback(
		async (
			nextSession: AuthSession,
			albumId: string,
			requestedGeneration = routeLoadGeneration.current,
			options: AudioRouteLoadOptions = {},
		) => {
			if (!canUseAuthenticatedServer()) return;
			const preserveCurrent = options.preserveCurrent === true;
			const isCurrent = () =>
				canUseAuthenticatedServer() &&
				sessionRef.current === nextSession &&
				requestedGeneration === routeLoadGeneration.current;
			const finishProgress = preserveCurrent ? () => undefined : start();
			// Catalog refresh events can arrive in bursts while a scan is publishing
			// metadata. Keep the first route load alive instead of aborting it for
			// every refresh; otherwise the page can remain in the loading state
			// without ever receiving data.
			if (preserveCurrent && audioLoadController.current) return;
			audioLoadController.current?.abort();
			const controller = new AbortController();
			audioLoadController.current = controller;
			if (isCurrent() && !preserveCurrent) {
				setStatus("loading");
				setError(null);
				setAudioAlbumData(null);
				setArtistRoute(null);
			}
			try {
				void primeArtworkTicket(nextSession);
				void primeResourceTicket(nextSession);
				const data = await fetchAudioAlbumData(
					nextSession,
					albumId,
					controller.signal,
				);
				if (isCurrent()) {
					setAudioAlbumData(data);
					if (!preserveCurrent) setStatus("ready");
				}
			} catch (loadError) {
				if (!preserveCurrent && !controller.signal.aborted && isCurrent()) {
					setErrorPathname(pathname);
					setError(
						loadError instanceof Error ? loadError : "Could not load this album.",
					);
					setStatus("error");
				}
			} finally {
				if (audioLoadController.current === controller)
					audioLoadController.current = null;
				finishProgress();
			}
		},
		[pathname, start, canUseAuthenticatedServer],
	);

	const loadArtist = useCallback(
		async (
			nextSession: AuthSession,
			requestedArtistId: string,
			requestedGeneration = routeLoadGeneration.current,
			options: AudioRouteLoadOptions = {},
		) => {
			if (!canUseAuthenticatedServer()) return;
			const preserveCurrent = options.preserveCurrent === true;
			const isCurrent = () =>
				canUseAuthenticatedServer() &&
				sessionRef.current === nextSession &&
				requestedGeneration === routeLoadGeneration.current;
			const finishProgress = preserveCurrent ? () => undefined : start();
			// Catalog refresh events can arrive in bursts while a scan is publishing
			// metadata. Keep the first route load alive instead of aborting it for
			// every refresh; otherwise the page can remain in the loading state
			// without ever receiving data.
			if (preserveCurrent && audioLoadController.current) return;
			audioLoadController.current?.abort();
			const controller = new AbortController();
			audioLoadController.current = controller;
			if (isCurrent() && !preserveCurrent) {
				setStatus("loading");
				setError(null);
				setAudioAlbumData(null);
				setArtistRoute(null);
			}
			try {
				void primeArtworkTicket(nextSession);
				void primeResourceTicket(nextSession);
				const data = await fetchArtistData(
					nextSession,
					requestedArtistId,
					controller.signal,
				);
				if (isCurrent()) {
					setArtistRoute({ requestedId: requestedArtistId, data });
					if (!preserveCurrent) setStatus("ready");
				}
			} catch (loadError) {
				if (!preserveCurrent && !controller.signal.aborted && isCurrent()) {
					setErrorPathname(pathname);
					setError(
						loadError instanceof Error ? loadError : "Could not load this artist.",
					);
					setStatus("error");
				}
			} finally {
				if (audioLoadController.current === controller)
					audioLoadController.current = null;
				finishProgress();
			}
		},
		[pathname, start, canUseAuthenticatedServer],
	);

	const refreshDetail = useCallback(
		async (nextSession: AuthSession, itemId: string) => {
			if (!canUseAuthenticatedServer()) return;
			if (detailRefreshInFlight.current) {
				detailTrailingRefresh.current = true;
				detailRefreshController.current?.abort();
				return;
			}
			detailRefreshInFlight.current = true;
			const finishProgress = start();
			try {
				do {
					if (!canUseAuthenticatedServer()) break;
					detailTrailingRefresh.current = false;
					const generation = ++detailRefreshGeneration.current;
					const controller = new AbortController();
					detailRefreshController.current = controller;
					try {
						const nextData = await fetchDetailPayload(
							nextSession,
							itemId,
							controller.signal,
						);
						if (generation === detailRefreshGeneration.current && nextData)
							setDetailData(nextData);
					} catch (error) {
						if (!controller.signal.aborted) throw error;
					}
				} while (detailTrailingRefresh.current);
			} catch {
				// Keep the already-rendered detail page available on refresh failure.
			} finally {
				detailRefreshController.current = null;
				detailRefreshInFlight.current = false;
				finishProgress();
			}
		},
		[fetchDetailPayload, start, canUseAuthenticatedServer],
	);

	useEffect(() => {
		if (status !== "login" || pathname !== "/" || !canUseAuthenticatedServer())
			return;
		const controller = new AbortController();
		void needsServerSetup(controller.signal).then((needed) => {
			if (needed && !controller.signal.aborted && window.location.pathname === "/")
				window.location.replace("/admin/setup/");
		});
		return () => controller.abort();
	}, [status, pathname, desktopServerReady, canUseAuthenticatedServer]);

	useEffect(() => {
		rememberLastNonPlayerPath(`${pathname}${currentSearch}`);
	}, [currentSearch, pathname]);

	useEffect(() => {
		const bridge = window.zenstreamDesktop;
		if (!bridge?.pendingSignIn || !bridge.acknowledgeSignIn) return;
		let disposed = false;
		void bridge
			.pendingSignIn()
			.then(async (pending) => {
				if (!pending || disposed) return;
				await bridge.acknowledgeSignIn!(pending.nonce);
			})
			.catch((handoverError) => {
				if (disposed) return;
				setError(
					handoverError instanceof Error
						? handoverError.message
						: "Could not finish sign-in. Restart ZenStream to retry.",
				);
				setStatus("bootstrap-error");
			});
		return () => {
			disposed = true;
		};
	}, []);

	useEffect(() => {
		if ((window.zenstreamDesktop && !desktopServerReady) || sessionRef.current)
			return;
		let disposed = false;
		const finishProgress = start();
		const stored = getAuthSession();
		const validation =
			bootstrapInFlight.current ??
			validateBrowserSession(stored).finally(() => {
				bootstrapInFlight.current = null;
			});
		bootstrapInFlight.current = validation;
		void validation
			.then((verified) => {
				if (disposed) return;
				if (!verified) {
					if (stored) {
						clearAuthCookies();
						clearMediaClientSession();
						clearPreferenceCache();
						setAvatarVersion(null);
					}
					setStatus("login");
					return;
				}
				setAuthCookies(verified);
				sessionRef.current = verified;
				setAvatarVersion(verified.avatarVersion ?? null);
				setSession(verified);
				setStatus("checking");
			})
			.catch((validationError) => {
				if (disposed) return;
				if (!stored) {
					setStatus("login");
					return;
				}
				setError(
					validationError instanceof Error
						? validationError.message
						: "Could not reach the Orchestrator.",
				);
				setStatus("bootstrap-error");
			})
			.finally(finishProgress);
		return () => {
			disposed = true;
		};
	}, [desktopServerReady, start]);

	useEffect(() => {
		if (!session) return;
		const generation = ++routeLoadGeneration.current;
		if (downloadsRoute || (window.zenstreamDesktop && !desktopServerReady))
			return;
		if (detailId) {
			// Start the language defaults alongside the header, before settings-only reads.
			void getPlaybackPreference(session).catch(() => undefined);
		}
		void (async () => {
			if (audioAlbumId) {
				await loadAudioAlbum(session, audioAlbumId, generation);
			} else if (artistId) {
				await loadArtist(session, artistId, generation);
			} else if (detailId || playId)
				await loadDetail(session, detailId ?? playId!, generation);
			else if (
				pathname === "/search" ||
				pathname === "/settings" ||
				pathname === "/notifications" ||
				pathname === "/lumi"
			) {
				if (generation === routeLoadGeneration.current) setStatus("ready");
			} else if (
				pathname === "/library" ||
				pathname === "/favorites" ||
				pathname === "/my-lists" ||
				pathname === "/calendar" ||
				playlistId ||
				sharedPlaylistToken
			) {
				void primeArtworkTicket(session);
				void primeResourceTicket(session);
				if (generation === routeLoadGeneration.current) setStatus("ready");
			} else await loadHome(session, generation);
		})();
		return () => {
			detailLoadController.current?.abort();
			audioLoadController.current?.abort();
		};
	}, [
		detailId,
		audioAlbumId,
		artistId,
		playId,
		loadDetail,
		loadAudioAlbum,
		loadArtist,
		loadHome,
		desktopServerReady,
		downloadsRoute,
		pathname,
		playlistId,
		sharedPlaylistToken,
		session,
	]);

	useEffect(() => {
		if (
			!session ||
			!canUseAuthenticatedServer() ||
			downloadsRoute ||
			loadedPreferencesSession.current === session
		)
			return;
		if (detailId && status !== "ready" && status !== "error") return;
		loadedPreferencesSession.current = session;
		loadPreferences(session);
	}, [
		session,
		downloadsRoute,
		detailId,
		status,
		loadPreferences,
		desktopServerReady,
		canUseAuthenticatedServer,
	]);

	useEffect(() => {
		if (
			!session ||
			!canUseAuthenticatedServer() ||
			!["/search", "/settings", "/notifications", "/lumi"].includes(pathname)
		)
			return;
		void primeArtworkTicket(session);
		void primeResourceTicket(session);
	}, [pathname, session, desktopServerReady, canUseAuthenticatedServer]);

	const handleLogin = async (username: string, password: string) => {
		const response = await explicitSignIn(
			username,
			password,
			window.zenstreamDesktop,
			desktopLogoutBarrier,
		);
		if (!response) return;
		const signedIn = sessionFromAuth(response);
		const verified = window.zenstreamDesktop
			? null
			: await validateBrowserSession(signedIn).catch(() => null);
		const nextSession =
			verified?.userId === signedIn.userId ? verified : signedIn;
		setAuthCookies(nextSession);
		sessionRef.current = nextSession;
		authExpiryHandled.current = null;
		setAvatarVersion(nextSession.avatarVersion ?? null);
		setStatus("checking");
		setSession(nextSession);
	};

	const clearLocalSession = useCallback(
		(expiredSession?: AuthSession) => {
			if (expiredSession && sessionRef.current !== expiredSession) return;
			const activeSession = sessionRef.current ?? session;
			clearAuthCookies();
			clearMediaClientSession();
			clearPreferenceCache();
			routeLoadGeneration.current += 1;
			preferencesGeneration.current += 1;
			localeMutationGeneration.current += 1;
			metadataLanguageMutationGeneration.current += 1;
			playbackPreferenceMutationGeneration.current += 1;
			watchHistoryMutationGeneration.current += 1;
			localeMutationQueue.current = Promise.resolve();
			metadataLanguageMutationQueue.current = Promise.resolve();
			playbackPreferenceMutationQueue.current = Promise.resolve();
			watchHistoryMutationQueue.current = Promise.resolve();
			detailRefreshGeneration.current += 1;
			detailRefreshController.current?.abort();
			detailLoadController.current?.abort();
			audioLoadController.current?.abort();
			sessionRef.current = null;
			setAvatarVersion(null);
			setSession(null);
			loadedPreferencesSession.current = null;
			playbackPreferenceRef.current = EMPTY_PLAYBACK_PREFERENCE;
			confirmedPlaybackPreference.current = EMPTY_PLAYBACK_PREFERENCE;
			setPlaybackPreference(EMPTY_PLAYBACK_PREFERENCE);
			watchHistoryEnabledRef.current = true;
			confirmedWatchHistoryEnabled.current = true;
			setWatchHistoryEnabled(true);
			setWatchHistoryLoaded(false);
			homeDataRef.current = null;
			homeTrailingRefresh.current = false;
			homeTrailingRequest.current = null;
			setHomeData(null);
			setDetailData(null);
			setError(null);
			setStatus("login");
			return activeSession;
		},
		[session],
	);

	const handleLogout = useCallback(() => {
		const currentSession = sessionRef.current;
		const bridge = window.zenstreamDesktop;
		if (bridge) {
			void explicitDesktopLogout(
				bridge,
				() => clearLocalSession(currentSession ?? undefined),
				() =>
					desktop?.snapshot?.offline === false && currentSession
						? revokeAuthSession(currentSession)
						: Promise.resolve(),
			).catch(() => desktop?.notify("downloadSignOutFailed", true));
		} else {
			if (!currentSession) return;
			const active = clearLocalSession(currentSession);
			if (active) void revokeAuthSession(active).catch(() => undefined);
		}
	}, [clearLocalSession, desktop]);

	const handlePasswordChanged = useCallback(() => {
		clearLocalSession();
	}, [clearLocalSession]);

	const downloadAuthPending = desktop?.snapshot?.authenticationPending;
	const downloadAccount = desktop?.snapshot?.accountId;
	useEffect(() => {
		const activeSession = sessionRef.current;
		if (
			!downloadAuthPending ||
			!activeSession ||
			activeSession.userId !== downloadAccount
		)
			return;
		const controller = new AbortController();
		void authenticatedFetch(activeSession, "/api/auth/me", {
			cache: "no-store",
			signal: controller.signal,
		}).catch(() => undefined);
		return () => controller.abort();
	}, [downloadAuthPending, downloadAccount]);

	useEffect(() => {
		const handleAuthExpired = (event: Event) => {
			const expiredSession = (event as CustomEvent<{ session?: AuthSession }>)
				.detail?.session;
			if (expiredSession && sessionRef.current !== expiredSession) return;
			if (authExpiryHandled.current === expiredSession) return;
			authExpiryHandled.current = expiredSession ?? sessionRef.current;
			const active = clearLocalSession(expiredSession);
			if (active)
				void window.zenstreamDesktop
					?.expireAuthentication?.(active.userId)
					.catch(() => undefined);
		};
		window.addEventListener("zenstream:auth-expired", handleAuthExpired);
		return () =>
			window.removeEventListener("zenstream:auth-expired", handleAuthExpired);
	}, [clearLocalSession]);

	useEffect(() => {
		if (
			!session ||
			(window.zenstreamDesktop && !desktopServerReady) ||
			process.env.NODE_ENV === "test"
		)
			return;
		return startCatalogEvents(session);
	}, [desktopServerReady, session]);

	useEffect(() => {
		const refreshImageUrls = () =>
			setResourceTicketRevision((value) => value + 1);
		window.addEventListener("zenstream:resource-ticket", refreshImageUrls);
		window.addEventListener("zenstream:artwork-ticket", refreshImageUrls);
		return () => {
			window.removeEventListener("zenstream:resource-ticket", refreshImageUrls);
			window.removeEventListener("zenstream:artwork-ticket", refreshImageUrls);
		};
	}, []);

	useEffect(() => {
		if (!session || pathname !== "/") return;
		const refresh = (rawEvent: Event) => {
			const event = rawEvent as CustomEvent<{ reason?: "scan" | "refresh" }>;
			if (event.detail?.reason === "scan") return;
			void loadHome(session);
		};
		window.addEventListener("zenstream:catalog-changed", refresh);
		return () => window.removeEventListener("zenstream:catalog-changed", refresh);
	}, [loadHome, pathname, session]);

	useEffect(() => {
		detailRefreshGeneration.current += 1;
		detailRefreshController.current?.abort();
	}, [detailId, playId]);

	useEffect(() => {
		if (!session || !detailId || playId) return;
		const refresh = (rawEvent: Event) => {
			const event = rawEvent as CustomEvent<{ libraryId?: string }>;
			if (
				event.detail?.libraryId &&
				detailData?.item.LibraryId !== event.detail.libraryId
			)
				return;
			void refreshDetail(session, detailId);
		};
		window.addEventListener("zenstream:catalog-changed", refresh);
		return () => window.removeEventListener("zenstream:catalog-changed", refresh);
	}, [
		detailData?.item.LibraryId,
		detailId,
		pathname,
		playId,
		refreshDetail,
		session,
	]);

	useEffect(() => {
		if (!session || (!audioAlbumId && !artistId)) return;
		const refresh = (rawEvent: Event) => {
			const event = rawEvent as CustomEvent<{
				reason?: "scan" | "refresh";
				libraryId?: string;
			}>;
			if (event.detail?.reason === "scan") return;
			if (audioAlbumId)
				void loadAudioAlbum(session, audioAlbumId, undefined, {
					preserveCurrent: true,
				});
			else if (artistId)
				void loadArtist(session, artistId, undefined, {
					preserveCurrent: true,
				});
		};
		window.addEventListener("zenstream:catalog-changed", refresh);
		return () => window.removeEventListener("zenstream:catalog-changed", refresh);
	}, [audioAlbumId, artistId, loadArtist, loadAudioAlbum, session]);

	const handleLocaleChange = async (nextLocale: Locale) => {
		const activeSession = canUseAuthenticatedServer() ? session : null;
		const generation = ++localeMutationGeneration.current;
		const finishProgress = start();
		setLocale(nextLocale);
		setLocalePreferenceLoaded(true);
		storeLocale(nextLocale);
		if (!activeSession) {
			finishProgress();
			return;
		}
		const mutation = localeMutationQueue.current.then(async () => {
			if (!canUseAuthenticatedServer() || sessionRef.current !== activeSession)
				return null;
			return setLocalePreference(activeSession, nextLocale);
		});
		localeMutationQueue.current = mutation.then(
			() => undefined,
			() => undefined,
		);
		try {
			const savedLocale = await mutation;
			if (savedLocale === null || sessionRef.current !== activeSession) return;
			confirmedLocale.current = savedLocale;
			if (generation !== localeMutationGeneration.current) return;
			setLocale(savedLocale);
			storeLocale(savedLocale);
			if (metadataLanguageRef.current.mode === "auto") {
				const metadataGeneration = metadataLanguageMutationGeneration.current;
				if (!canUseAuthenticatedServer()) return;
				const updated = await getMetadataLanguagePreference(activeSession);
				if (
					generation !== localeMutationGeneration.current ||
					metadataGeneration !== metadataLanguageMutationGeneration.current ||
					sessionRef.current !== activeSession
				)
					return;
				confirmedMetadataLanguage.current = updated;
				metadataLanguageRef.current = updated;
				setMetadataLanguage(updated);
				clearMediaClientCache();
				if (detailId) await loadDetail(activeSession, detailId);
				else await loadHome(activeSession);
			}
		} catch (saveError) {
			if (
				generation !== localeMutationGeneration.current ||
				sessionRef.current !== activeSession
			)
				return;
			setLocale(confirmedLocale.current);
			storeLocale(confirmedLocale.current);
			throw saveError;
		} finally {
			finishProgress();
		}
	};

	const handleMetadataLanguageChange = async (language: string | null) => {
		const activeSession = canUseAuthenticatedServer() ? session : null;
		const generation = ++metadataLanguageMutationGeneration.current;
		const optimistic = {
			mode: language ? "explicit" : "auto",
			language: language ?? effectiveLocale,
		} as MetadataLanguagePreference;
		metadataLanguageRef.current = optimistic;
		setMetadataLanguage(optimistic);
		if (!activeSession) return;
		const mutation = metadataLanguageMutationQueue.current.then(async () => {
			if (!canUseAuthenticatedServer() || sessionRef.current !== activeSession)
				return null;
			return setMetadataLanguagePreference(activeSession, language);
		});
		metadataLanguageMutationQueue.current = mutation.then(
			() => undefined,
			() => undefined,
		);
		try {
			const updated = await mutation;
			if (updated === null || sessionRef.current !== activeSession) return;
			confirmedMetadataLanguage.current = updated;
			if (generation !== metadataLanguageMutationGeneration.current) return;
			metadataLanguageRef.current = updated;
			setMetadataLanguage(updated);
			clearMediaClientCache();
			if (detailId) await loadDetail(activeSession, detailId);
			else await loadHome(activeSession);
		} catch (error) {
			if (
				generation !== metadataLanguageMutationGeneration.current ||
				sessionRef.current !== activeSession
			)
				return;
			metadataLanguageRef.current = confirmedMetadataLanguage.current;
			setMetadataLanguage(confirmedMetadataLanguage.current);
			throw error;
		}
	};

	const handlePlaybackPreferenceChange = async (
		field: "audioLanguage" | "subtitleLanguage",
		value: string | null,
	) => {
		const activeSession = canUseAuthenticatedServer() ? session : null;
		if (!activeSession) return;
		const generation = ++playbackPreferenceMutationGeneration.current;
		const optimistic = {
			...playbackPreferenceRef.current,
			[field]: value,
		};
		playbackPreferenceRef.current = optimistic;
		setPlaybackPreference(optimistic);
		const mutation = playbackPreferenceMutationQueue.current.then(async () => {
			if (!canUseAuthenticatedServer() || sessionRef.current !== activeSession)
				return null;
			return savePlaybackPreference(activeSession, {
				audioLanguage: optimistic.audioLanguage,
				subtitleLanguage: optimistic.subtitleLanguage,
			});
		});
		playbackPreferenceMutationQueue.current = mutation.then(
			() => undefined,
			() => undefined,
		);
		try {
			const saved = await mutation;
			if (saved === null || sessionRef.current !== activeSession) return;
			confirmedPlaybackPreference.current = saved;
			if (generation !== playbackPreferenceMutationGeneration.current) return;
			playbackPreferenceRef.current = saved;
			setPlaybackPreference(saved);
		} catch (error) {
			if (
				generation !== playbackPreferenceMutationGeneration.current ||
				sessionRef.current !== activeSession
			)
				return;
			playbackPreferenceRef.current = confirmedPlaybackPreference.current;
			setPlaybackPreference(confirmedPlaybackPreference.current);
			throw error;
		}
	};

	const handleWatchHistoryChange = async (enabled: boolean) => {
		const activeSession = canUseAuthenticatedServer() ? session : null;
		if (!activeSession) return;
		const generation = ++watchHistoryMutationGeneration.current;
		watchHistoryEnabledRef.current = enabled;
		setWatchHistoryEnabled(enabled);
		const mutation = watchHistoryMutationQueue.current.then(async () => {
			if (!canUseAuthenticatedServer() || sessionRef.current !== activeSession)
				return null;
			return saveWatchHistoryPreference(activeSession, enabled);
		});
		watchHistoryMutationQueue.current = mutation.then(
			() => undefined,
			() => undefined,
		);
		try {
			const saved = await mutation;
			if (saved === null || sessionRef.current !== activeSession) return;
			confirmedWatchHistoryEnabled.current = saved.enabled;
			setWatchHistoryLoaded(true);
			if (generation !== watchHistoryMutationGeneration.current) return;
			watchHistoryEnabledRef.current = saved.enabled;
			setWatchHistoryEnabled(saved.enabled);
		} catch (error) {
			if (
				generation !== watchHistoryMutationGeneration.current ||
				sessionRef.current !== activeSession
			)
				return;
			watchHistoryEnabledRef.current = confirmedWatchHistoryEnabled.current;
			setWatchHistoryEnabled(confirmedWatchHistoryEnabled.current);
			throw error;
		}
	};

	const handleClearWatchHistory = useCallback(async () => {
		if (!canUseAuthenticatedServer()) return;
		const activeSession = sessionRef.current ?? session;
		if (!activeSession) return;
		await clearWatchHistory(activeSession);
	}, [session, canUseAuthenticatedServer]);

	const local =
		desktop?.snapshot?.profile &&
		desktop.snapshot.offline &&
		pathname !== "/connect"
			? desktop.snapshot
			: null;
	const desktopApi = desktop?.api;
	const catalogue = useMemo(
		() =>
			local
				? downloadCatalogue(
						local,
						effectiveLocale,
						desktopApi?.setItemState
							? (id, state) => desktopApi.setItemState!(id, state)
							: undefined,
					)
				: null,
		[local, effectiveLocale, desktopApi],
	);
	const displaySession = useMemo(
		() =>
			catalogue && local
				? {
						username: local.profile!,
						token: "",
						userId: local.accountId ?? "local:" + local.profile,
						downloads: catalogue,
					}
				: session,
		[session, catalogue, local],
	);
	const displayStatus = local ? "ready" : renderStatus;
	const displayHome = catalogue ? catalogue.home : homeData;
	const displayDetail = catalogue
		? catalogue.detail(detailId ?? "", searchParams.get("seasonId"))
		: detailData;
	const displayAlbum = catalogue
		? catalogue.album(audioAlbumId ?? "")
		: audioAlbumData;
	const localArtist = catalogue?.artist(artistId ?? "");
	const displayArtist = catalogue
		? localArtist
			? { requestedId: artistId, data: localArtist }
			: null
		: artistRoute;
	const localApi = desktop?.api;
	const audioSource = useMemo(
		() =>
			catalogue && localApi
				? {
						source: (id: string) => {
							const e = catalogue.byId.get(id);
							return e?.url ? { url: e.url, artwork: e.artwork } : undefined;
						},
						checkpoint: (
							id: string,
							pos: number,
							duration: number,
							complete: boolean,
						) => {
							const e = catalogue.byId.get(id);
							if (e)
								void localApi
									.checkpoint(e.id, pos, duration, complete)
									.catch(() => undefined);
						},
					}
				: undefined,
		[catalogue, localApi],
	);
	const offlineVideo = playId ? catalogue?.byId.get(playId) : undefined;
	useEffect(() => {
		if (!playId || !catalogue || !offlineVideo) return;
		const params = new URLSearchParams(serializedSearch);
		params.set("saved", "1");
		params.set("localPlay", offlineVideo.id);
		router.replace("/show/" + encodeURIComponent(playId) + "?" + params, {
			scroll: false,
		});
	}, [catalogue, playId, offlineVideo, serializedSearch, router]);
	const savedPlayback = Boolean(
		searchParams.get("saved") && searchParams.get("localPlay"),
	);
	const selectedDownload =
		downloadsRoute || savedPlayback
			? desktop?.snapshot?.entries.find(
					(entry) =>
						entry.id === searchParams.get(savedPlayback ? "localPlay" : "play") &&
						entry.status === "saved" &&
						entry.url,
				)
			: undefined;
	const selectedDownloadedVideo =
		selectedDownload?.type !== "Audio" ? selectedDownload : undefined;
	const requestedMusicId =
		selectedDownload?.type === "Audio" ? selectedDownload.id : null;
	const activeMusicId =
		requestedMusicId && requestedMusicId !== downloadedMusic.requestedId
			? requestedMusicId
			: downloadedMusic.activeId;
	const downloadSnapshot = desktop?.snapshot;
	const downloadedTrack =
		downloadSnapshot?.profile &&
		!selectedDownloadedVideo &&
		!playId &&
		pathname !== "/connect"
			? downloadSnapshot.entries.find(
					(entry) =>
						entry.id === activeMusicId &&
						entry.type === "Audio" &&
						entry.status === "saved" &&
						entry.url,
				)
			: undefined;
	if (
		requestedMusicId !== downloadedMusic.requestedId ||
		(downloadedTrack?.id ?? null) !== downloadedMusic.activeId
	) {
		setDownloadedMusic({
			requestedId: requestedMusicId,
			activeId: downloadedTrack?.id ?? null,
		});
	}
	const stopDownloadedMusic = useCallback(() => {
		setDownloadedMusic((current) =>
			current.activeId ? { ...current, activeId: null } : current,
		);
	}, []);
	const closeDownloadedMusic = () => {
		stopDownloadedMusic();
		if (!requestedMusicId) return;
		const params = new URLSearchParams(serializedSearch);
		params.delete(savedPlayback ? "localPlay" : "play");
		const destination = savedPlayback ? pathname : "/downloads";
		router.replace(params.size ? destination + "?" + params : destination, {
			scroll: false,
		});
	};
	const downloadsPage = downloadSettingsRoute ? (
		<DownloadSettingsPage />
	) : downloadsRoute ? (
		<DownloadsPage
			session={displaySession ?? undefined}
			metadataLanguage={metadataLanguage.language}
			avatarVersion={avatarVersion}
			onLogout={clearLocalSession}
		/>
	) : null;
	const showStandaloneDownloads =
		!local &&
		(downloadsRoute || downloadSettingsRoute) &&
		(!session ||
			renderStatus === "checking" ||
			renderStatus === "bootstrap-error" ||
			Boolean(desktop && !desktopServerReady));

	const shell = (
		<I18nProvider locale={effectiveLocale}>
			<NativeAppBanner />
			<Tooltip />
			<ToastProvider>
				<SubtitlePreferencesProvider>
					{showStandaloneDownloads ? (
						downloadsPage
					) : displayStatus === "checking" ? (
						<div className="min-h-screen bg-background" />
					) : displayStatus === "bootstrap-error" ? (
						<ErrorPanel
							titleKey="connectionServerTitle"
							messageKey="connectionServerHint"
							action={
								<>
									{browserAuth.session && (
										<div className="flex w-full items-center justify-center gap-3">
											<UserAvatar
												displayName={browserAuth.session.username}
												userId={browserAuth.session.userId}
												avatarVersion={null}
											/>
											<span className="text-sm text-white/70">
												{browserAuth.session.username}
											</span>
										</div>
									)}
									<ChangeServerLink />
								</>
							}
							onRetry={() => {
								setStatus("checking");
								setError(null);
								window.location.reload();
							}}
						/>
					) : displayStatus === "login" || !displaySession ? (
						<LoginPage
							onLogin={handleLogin}
							showDownloads={Boolean(
								downloadSnapshot?.profile &&
								downloadSnapshot.entries.some((entry) => entry.status === "saved"),
							)}
						/>
					) : (
						<PlaybackBehaviorPreferencesProvider
							key={displaySession.userId}
							userId={displaySession.userId}
						>
							<AudioPlayerProvider
								localPlayback={audioSource}
								clearPlayback={Boolean(downloadedTrack)}
								onPlaybackStart={stopDownloadedMusic}
								key={displaySession.userId}
								session={displaySession}
								watchHistoryEnabled={watchHistoryLoaded ? watchHistoryEnabled : true}
							>
								<SyncplayProvider session={displaySession}>
									<VideoCardPlaybackProvider pathname={pathname}>
										{downloadsPage ??
											(pathname === "/settings" ? (
												<HomeLayoutPreferencesProvider
													key={`${orchestratorBaseUrl()}:${displaySession.userId}`}
													serverUrl={orchestratorBaseUrl()}
													userId={displaySession.userId}
												>
													<SettingsPage
														displayName={displaySession.username}
														userId={displaySession.userId}
														session={displaySession}
														avatarVersion={avatarVersion}
														onAvatarVersionChange={handleAvatarVersionChange}
														locale={effectiveLocale}
														onLocaleChange={handleLocaleChange}
														metadataLanguages={metadataLanguages}
														metadataLanguage={metadataLanguage}
														onMetadataLanguageChange={handleMetadataLanguageChange}
														playbackPreference={playbackPreference}
														onPlaybackPreferenceChange={handlePlaybackPreferenceChange}
														watchHistoryEnabled={watchHistoryEnabled}
														onWatchHistoryChange={handleWatchHistoryChange}
														onClearWatchHistory={handleClearWatchHistory}
														onPlaybackPreferenceLoad={() => loadPreferences(displaySession)}
														onPasswordChanged={handlePasswordChanged}
														onLogout={handleLogout}
													/>
												</HomeLayoutPreferencesProvider>
											) : (
												<div
													key={local ? "saved" : "connected"}
													className="relative min-h-screen bg-background text-foreground"
												>
													<Navbar
														localMode={Boolean(local)}
														displayName={displaySession.username}
														userId={displaySession.userId}
														avatarVersion={avatarVersion}
														onLogout={handleLogout}
														session={displaySession}
													/>
													<MobileNav />
													{!local && routeError && (
														<ErrorPanel
															titleKey={
																missingMedia
																	? audioAlbumId || artistId
																		? "audioNotFound"
																		: "mediaNotFound"
																	: detailId || playId || audioAlbumId || artistId
																		? "detailLoadFailed"
																		: "libraryLoadFailed"
															}
															message={missingMedia ? null : errorMessage}
															kind={missingMedia ? "not-found" : "server-unavailable"}
															onRetry={() => {
																if (audioAlbumId)
																	void loadAudioAlbum(displaySession, audioAlbumId);
																else if (artistId) void loadArtist(displaySession, artistId);
																else if (detailId || playId)
																	void loadDetail(displaySession, detailId ?? playId!);
																else void loadHome(displaySession);
															}}
														/>
													)}

													{displayStatus === "ready" &&
														displayDetail &&
														detailId === displayDetail.item.Id &&
														!playId &&
														(displayDetail.item.Type === "BoxSet" ? (
															<CollectionPage
																initialData={displayDetail}
																session={displaySession}
															/>
														) : (
															<DetailPage
																initialData={displayDetail}
																session={displaySession}
															/>
														))}
													{displayStatus === "ready" &&
														displayAlbum &&
														audioAlbumId === displayAlbum.album.Id && (
															<AudioAlbumPage data={displayAlbum} session={displaySession} />
														)}
													{displayStatus === "ready" &&
														displayArtist &&
														artistId === displayArtist.requestedId && (
															<ArtistPage data={displayArtist.data} session={displaySession} />
														)}
													{pathname === "/library" && (
														<LibraryPage session={displaySession} />
													)}
													{pathname === "/favorites" && (
														<FavoritesPage session={displaySession} initialTab={listsTab} />
													)}
													{pathname === "/my-lists" && (
														<FavoritesPage session={displaySession} initialTab={listsTab} />
													)}
													{playlistId && (
														<PlaylistDetailPage
															session={displaySession}
															playlistId={playlistId}
														/>
													)}
													{sharedPlaylistToken && (
														<PlaylistDetailPage
															session={displaySession}
															shareToken={sharedPlaylistToken}
														/>
													)}
													{pathname === "/calendar" && (
														<CalendarPage session={displaySession} />
													)}
													{pathname === "/notifications" && (
														<NotificationsPage session={displaySession} />
													)}
													{pathname === "/lumi" && <LumiPage session={displaySession} />}
													{pathname === "/search" && (
														<SearchPage
															key={searchQuery}
															session={displaySession}
															query={searchQuery}
															filter={searchParams.get("type")}
														/>
													)}
													{displayHome &&
														!detailId &&
														!audioAlbumId &&
														!artistId &&
														pathname !== "/library" &&
														pathname !== "/favorites" &&
														pathname !== "/my-lists" &&
														!playlistId &&
														!sharedPlaylistToken &&
														pathname !== "/calendar" &&
														pathname !== "/notifications" &&
														pathname !== "/lumi" &&
														pathname !== "/search" && (
															<HomeLayoutPreferencesProvider
																key={`${orchestratorBaseUrl()}:${displaySession.userId}`}
																serverUrl={orchestratorBaseUrl()}
																userId={displaySession.userId}
															>
																<HomePage data={displayHome} session={displaySession} />
															</HomeLayoutPreferencesProvider>
														)}
												</div>
											))}
										<VideoPlaybackHost
											playId={local || routeError ? null : playId}
											stop={Boolean(selectedDownload)}
											data={displayDetail}
											ready={displayStatus === "ready"}
											search={currentSearch}
											session={displaySession}
											fullscreenHostRef={playerFullscreenHostRef}
											watchHistoryEnabled={watchHistoryEnabled}
											watchHistoryLoaded={watchHistoryLoaded}
										/>
										{!downloadedTrack &&
											!(downloadsRoute && searchParams.get("play")) && (
												<AudioPlayerBar enablePagePlayPause={!playId} />
											)}
									</VideoCardPlaybackProvider>
								</SyncplayProvider>
							</AudioPlayerProvider>
						</PlaybackBehaviorPreferencesProvider>
					)}
					{downloadedTrack && downloadSnapshot && (
						<DownloadedAudio
							key={downloadedTrack.id}
							entry={downloadedTrack}
							entries={downloadSnapshot.entries}
							onStop={closeDownloadedMusic}
						/>
					)}
					{desktop && (
						<DownloadedVideoHost
							entry={selectedDownloadedVideo}
							groupId={downloadsRoute ? searchParams.get("group") : null}
							localPath={savedPlayback ? pathname + "?" + serializedSearch : undefined}
							stop={
								!desktop.snapshot?.profile ||
								Boolean(playId) ||
								selectedDownload?.type === "Audio"
							}
						/>
					)}
				</SubtitlePreferencesProvider>
			</ToastProvider>
		</I18nProvider>
	);
	return (
		<OwnAvatarProvider
			userId={
				displaySession?.userId ??
				(renderStatus === "bootstrap-error"
					? browserAuth.session?.userId
					: undefined)
			}
			session={session}
			serverAvailable={!desktop || desktopServerReady}
		>
			{shell}
		</OwnAvatarProvider>
	);
}

function mergeHomeSection(
	current: HomeData | null,
	section: Partial<HomeData>,
): HomeData {
	return { ...(current ?? {}), ...section } as HomeData;
}

function sectionHasContent(section: Partial<HomeData>) {
	return Object.values(section).some((value) =>
		Array.isArray(value)
			? value.some((item) =>
					Array.isArray(item)
						? item.length > 0
						: typeof item === "object" && item !== null && "items" in item
							? Array.isArray(item.items) && item.items.length > 0
							: Boolean(item),
				)
			: Boolean(value),
	);
}

function detailIdFromPath(pathname: string) {
	const collection = pathname.match(/^\/collection\/([^/]+)$/);
	if (collection) return decodeURIComponent(collection[1]);
	const episode = pathname.match(/^\/show\/[^/]+\/episode\/([^/]+)$/);
	if (episode) return decodeURIComponent(episode[1]);
	const show = pathname.match(/^\/show\/([^/]+)$/);
	return show ? decodeURIComponent(show[1]) : null;
}

function playIdFromPath(pathname: string) {
	const match = pathname.match(/^\/play\/([^/]+)$/);
	return match ? decodeURIComponent(match[1]) : null;
}

function audioAlbumIdFromPath(pathname: string) {
	const match = pathname.match(/^\/album\/([^/]+)\/?$/);
	return match ? decodeURIComponent(match[1]) : null;
}

function artistIdFromPath(pathname: string) {
	const match = pathname.match(/^\/artist\/([^/]+)\/?$/);
	return match ? decodeURIComponent(match[1]) : null;
}

function playlistIdFromPath(pathname: string) {
	const match = pathname.match(/^\/playlist\/([^/]+)\/?$/);
	return match ? decodeURIComponent(match[1]) : null;
}

function sharedPlaylistTokenFromPath(pathname: string) {
	const match = pathname.match(/^\/shared\/playlist\/([^/]+)\/?$/);
	return match ? decodeURIComponent(match[1]) : null;
}
