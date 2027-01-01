import { getAuthSession, type AuthSession } from "@/lib/session";
import {
	browserDeviceProfile,
	clientDeviceMetadata,
	desktopDeviceMetadata,
} from "@/lib/browser-device-profile";
import {
	AUTH_FLOW_HEADER,
	AUTH_REFRESH_RESULT_HEADER,
	AUTH_FLOW_VERSION,
	authenticatedFetch,
	orchestratorBaseUrl as sharedOrchestratorBaseUrl,
} from "@/lib/authenticated-request";
import {
	catalogRequest,
	toMediaItem,
	toMediaStreams,
	type CatalogItem,
} from "@/lib/catalog";
import { selectRandomHeroItems } from "@/lib/media";
import { MUSIC_DATA_SAVER_PROFILE } from "@/lib/music-data-saver";
import type { InitialVideoProfile } from "@/lib/initial-video-quality";

export interface AuthResponse {
	token?: string;
	expiresAt?: string;
	expiresIn?: number;
	sessionId?: string;
	refreshToken?: string;
	refreshExpiresAt?: string;
	refreshExpiresIn?: number;
	sessionExpiresAt?: string;
	user?: {
		id?: string;
		username?: string;
		avatarVersion?: string | null;
	};
}

export interface ArtistCredit {
	Id?: string;
	Name: string;
	JoinPhrase?: string;
}

export interface MediaItem {
	LocalArtwork?: string | null;
	LocalBackdrop?: string | null;
	Id: string;
	Name: string;
	Type?: string;
	SeriesName?: string;
	SeriesProductionYear?: number;
	CollectionYearRange?: string;
	AlbumId?: string;
	ArtistId?: string;
	Album?: string;
	AlbumArtist?: string;
	AlbumType?: string;
	AlbumSecondaryTypes?: string[];
	Artists?: string[];
	ContributingArtists?: string[];
	ArtistCredits?: ArtistCredit[];
	Label?: string;
	Tags?: string[];
	ReleaseDate?: string;
	Show?: string;
	ParentIndexNumber?: number;
	IndexNumber?: number;
	DiscNumber?: number;
	TrackNumber?: number;
	Overview?: string;
	ProductionYear?: number;
	PremiereDate?: string;
	OfficialRating?: string;
	RunTimeTicks?: number;
	DurationSeconds?: number;
	ChildCount?: number;
	RecursiveItemCount?: number;
	CommunityRating?: number;
	Genres?: string[];
	Studios?: Array<{ Name: string }>;
	People?: MediaPerson[];
	SeriesId?: string;
	SeasonId?: string;
	ImageTags?: Record<string, string | undefined>;
	BackdropImageTags?: string[];
	ImageBlurHashes?: ImageBlurHashes;
	/** Client-only release art used when a track has no primary image of its own. */
	PrimaryArtworkFallback?: MediaItem;
	RemoteTrailers?: Array<{ Url?: string }>;
	LocalTrailerCount?: number;
	UserData?: {
		IsFavorite?: boolean;
		IsFollowing?: boolean;
		UnplayedItemCount?: number;
		PlayedPercentage?: number;
		PlaybackPositionTicks?: number;
		Played?: boolean;
		PlayCount?: number;
		DurationSeconds?: number;
		LastPlayedAt?: string;
	};
	DateCreated?: string;
	LastAddedAt?: string;
	CollectionType?: string;
	SeriesPrimaryImageTag?: string;
	SeriesPrimaryImageBlurHash?: string;
	Trickplay?: Record<string, Record<string, TrickplayInfo>>;
	LibraryId?: string;
	CatalogParentId?: string;
	ChildIds?: string[];
	WatchlistStatus?: {
		kind?: "continue" | "upNext";
		seasonNumber?: number | null;
		episodeNumber?: number | null;
		nextEpisode?: MediaItem;
	};
}

export function savedPlaybackPositionSeconds(
	item: Pick<MediaItem, "UserData">,
) {
	const ticks = item.UserData?.PlaybackPositionTicks;
	return typeof ticks === "number" && Number.isFinite(ticks) && ticks > 0
		? ticks / 10_000_000
		: 0;
}

export interface MediaStream {
	Index?: number;
	Type?: "Video" | "Audio" | "Subtitle" | string;
	Kind?: "lyrics" | "subtitle" | string;
	Language?: string;
	DisplayTitle?: string;
	Title?: string;
	Codec?: string;
	Profile?: string;
	Level?: number;
	BitDepth?: number;
	VideoRangeType?: string;
	ColorPrimaries?: string;
	ColorTransfer?: string;
	ColorSpace?: string;
	IsInterlaced?: boolean;
	Width?: number;
	Height?: number;
	BitRate?: number;
	AverageFrameRate?: number;
	RealFrameRate?: number;
	Channels?: number;
	SampleRate?: number;
	IsDefault?: boolean;
	IsForced?: boolean;
	IsExternal?: boolean;
	DeliveryMethod?: string;
	FileId?: string;
}

export interface MediaSource {
	Id?: string;
	Container?: string;
	Name?: string;
	Bitrate?: number;
	Size?: number;
	SupportsDirectPlay?: boolean;
	SupportsDirectStream?: boolean;
	SupportsTranscoding?: boolean;
	url?: string;
	mode?: "direct" | "remux" | "audio-transcode" | "video-transcode";
	sessionState?: string;
	sessionId?: string;
	viewerSessionId?: string;
	viewerTracking?: "hls-v1";
	viewerControl?: "socket-v1";
	startPositionSeconds?: number;
	actualStartPositionSeconds?: number;
	durationSeconds?: number;
	accessExpiresIn?: number;
	playbackAccessMode?: "lease-v1";
	playbackLeaseToken?: string;
	MediaStreams?: MediaStream[];
	Trickplay?: Record<string, TrickplayInfo>;
}

export type LyricLine = {
	text: string;
	startSeconds?: number;
	endSeconds?: number;
};

export type AudioLyrics = {
	source: "embedded" | "sidecar" | "netease";
	timed: boolean;
	language: string | null;
	lines: LyricLine[];
};

export interface BazarrSubtitleSummary {
	language?: string | null;
	name?: string | null;
	provider?: string | null;
	hearingImpaired?: boolean;
	forced?: boolean;
	format?: string | null;
}

export interface BazarrStatus {
	state: string;
	sourceId?: string;
	relativePath?: string;
	hasLocalSubtitle?: boolean;
	localSubtitles?: Array<{
		id: string;
		relativePath: string;
		role: string;
		language?: string | null;
	}>;
	message?: string;
	episode?: {
		title?: string | null;
		season?: number | null;
		episode?: number | null;
		subtitles?: BazarrSubtitleSummary[];
	};
	movie?: {
		movieId?: number | null;
		title?: string | null;
		subtitles?: BazarrSubtitleSummary[];
	};
}

export interface BazarrSubtitleMatch {
	matchId: string;
	candidateId?: string;
	provider?: string;
	language?: string | null;
	name: string;
	releaseName?: string | null;
	uploader?: string | null;
	hearingImpaired?: boolean;
	forced?: boolean;
	originalFormat?: boolean;
	format?: string | null;
	score?: number | null;
}

export interface BazarrSearchResult {
	state: string;
	sourceId: string;
	relativePath?: string;
	matches: BazarrSubtitleMatch[];
}

export interface TrickplayInfo {
	state?: string;
	sourceId?: string;
	frameWidth?: number;
	frameHeight?: number;
	intervalSeconds?: number;
	columns?: number;
	rows?: number;
	frameCount?: number;
	sheets?: TrickplaySheet[];
	Width?: number;
	Height?: number;
	TileWidth?: number;
	TileHeight?: number;
	ThumbnailCount?: number;
	Interval?: number;
	TileCount?: number;
}

export interface TrickplaySheet {
	index: number;
	frameCount?: number;
	url: string;
}

export interface PlaybackInfo {
	audioStreamingProfile?: string;
	transport?: string;
	audioTargetBitrate?: number;
	source?: MediaSource;
	videoStreamingProfile?: unknown;
	audioStreamId?: unknown;
	sessionId?: string;
	viewerSessionId?: string;
	startPositionSeconds?: number;
	accessExpiresIn?: number;
	playbackAccessMode?: "lease-v1";
	playbackLeaseToken?: string;
}

export type ViewerCommand = {
	id: string;
	action: "pause" | "resume" | "stop";
	issuedAt?: string;
};

export type ViewerCommandAck = {
	id: string;
	success: boolean;
	error?: string;
};

export type ViewerHeartbeatResponse = {
	viewerSessionId: string;
	serverTime?: string;
	commands?: ViewerCommand[];
};

export type ViewerEndResponse = {
	viewerSessionId: string;
	workerSessionId?: string;
	stopWorker?: boolean;
};

export interface PlaybackSessionStatus {
	sessionId: string;
	sessionState: string;
	sourceId?: string;
	playlistReady?: boolean;
	segmentCount?: number;
	firstSegmentDurationSeconds?: number;
	processAlive?: boolean;
	requestedStartPositionSeconds?: number;
	actualStartPositionSeconds?: number;
	seekGeneration?: number;
	errorCode?: string;
	errorDetail?: string;
	lastAccessedAt?: string;
}

export interface PlaybackMarker {
	start: number;
	end: number;
}

export type ArtworkType = "Primary" | "Backdrop" | "Logo" | "Banner";

const LIST_CACHE_TTL_MS = 30_000;
const DETAIL_CACHE_TTL_MS = 120_000;
const MAX_CLIENT_CACHE_ENTRIES = 64;
const clientCache = new Map<string, { expiresAt: number; value: unknown }>();
let clientCacheExpiryTimer: number | undefined;
const clientInFlight = new Map<
	string,
	{
		promise: Promise<unknown>;
		controller: AbortController;
		reusable: boolean;
	}
>();
const heroTrailerCache = new Map<string, Promise<HeroTrailer | null>>();

function pruneExpiredClientCache(now: number) {
	for (const [key, cached] of clientCache) {
		if (cached.expiresAt <= now) clientCache.delete(key);
	}
}

function scheduleClientCacheExpiry() {
	if (typeof window === "undefined") return;
	if (clientCacheExpiryTimer !== undefined)
		window.clearTimeout(clientCacheExpiryTimer);
	clientCacheExpiryTimer = undefined;

	let nextExpiry = Number.POSITIVE_INFINITY;
	for (const cached of clientCache.values()) {
		nextExpiry = Math.min(nextExpiry, cached.expiresAt);
	}
	if (!Number.isFinite(nextExpiry)) return;

	clientCacheExpiryTimer = window.setTimeout(
		() => {
			clientCacheExpiryTimer = undefined;
			pruneExpiredClientCache(Date.now());
			scheduleClientCacheExpiry();
		},
		Math.max(0, nextExpiry - Date.now()),
	);
}

function cacheClientResponse(key: string, value: unknown, ttl: number) {
	const now = Date.now();
	pruneExpiredClientCache(now);
	clientCache.delete(key);
	clientCache.set(key, { expiresAt: now + ttl, value });
	while (clientCache.size > MAX_CLIENT_CACHE_ENTRIES) {
		const oldestKey = clientCache.keys().next().value;
		if (oldestKey === undefined) break;
		clientCache.delete(oldestKey);
	}
	scheduleClientCacheExpiry();
}

function combinedSignal(
	external: AbortSignal | undefined,
	internal: AbortSignal,
) {
	if (!external) return internal;
	return AbortSignal.any([external, internal]);
}

function readClientCache<T>(key: string): T | undefined {
	const cached = clientCache.get(key);
	if (!cached) return;
	clientCache.delete(key);
	if (cached.expiresAt <= Date.now()) {
		scheduleClientCacheExpiry();
		return;
	}
	clientCache.set(key, cached);
	return cached.value as T;
}

async function cachedClientRequest<T>(
	key: string,
	loader: (signal: AbortSignal) => Promise<T>,
	ttl = LIST_CACHE_TTL_MS,
	reuseInFlight = true,
	joinPrefetch = false,
): Promise<T> {
	const cached = readClientCache<T>(key);
	if (cached !== undefined) return cached;
	const pending = clientInFlight.get(key);
	if (pending && (reuseInFlight || (joinPrefetch && pending.reusable)))
		return pending.promise as Promise<T>;
	if (pending) pending.controller.abort();
	const controller = new AbortController();
	const request = Promise.resolve()
		.then(() => loader(controller.signal))
		.then((value) => {
			if (clientInFlight.get(key)?.controller === controller) {
				cacheClientResponse(key, value, ttl);
			}
			return value;
		});
	const trackedRequest = request.finally(() => {
		if (clientInFlight.get(key)?.promise === trackedRequest) {
			clientInFlight.delete(key);
		}
	});
	clientInFlight.set(key, {
		promise: trackedRequest,
		controller,
		reusable: reuseInFlight,
	});
	return trackedRequest;
}

export function clearMediaClientCache(
	scope?: {
		libraryId?: string;
		rootEntityId?: string;
	},
	options?: { preserveHome?: boolean; abortInFlight?: boolean },
) {
	const affected = (key: string, value?: unknown) => {
		if (options?.preserveHome && key.startsWith("home:")) return false;
		if (!scope?.libraryId && !scope?.rootEntityId) return true;
		if (/^(home|search|libraries|favorites):/.test(key)) return true;
		if (key.startsWith("detail-header:")) {
			const header = value as { rootEntityId?: string } | undefined;
			if (!header || scope.libraryId || header.rootEntityId === scope.rootEntityId)
				return true;
		}
		if (!value && key.startsWith("detail:")) return true;
		if (scope.libraryId && key.includes(`:${scope.libraryId}:`)) return true;
		if (
			scope.rootEntityId &&
			(key.includes(`:${scope.rootEntityId}:`) ||
				key.endsWith(`:${scope.rootEntityId}`))
		)
			return true;
		const item =
			value && typeof value === "object" && "item" in value
				? (value as DetailData).item
				: (value as MediaItem | undefined);
		if (scope.rootEntityId && item?.SeriesId === scope.rootEntityId) return true;
		if (scope.rootEntityId && value && typeof value === "object") {
			const audioDetail = value as { album?: MediaItem; tracks?: MediaItem[] };
			if (
				audioDetail.album?.Id === scope.rootEntityId ||
				audioDetail.tracks?.some((track) => track.Id === scope.rootEntityId)
			)
				return true;
		}
		return Boolean(scope.libraryId && item?.LibraryId === scope.libraryId);
	};
	for (const [key, cached] of clientCache) {
		if (affected(key, cached.value)) clientCache.delete(key);
	}
	for (const [key, pending] of clientInFlight) {
		if (!affected(key)) continue;
		// Catalog invalidation must not cancel a request that still belongs to an
		// active route. Evicting the entry prevents reuse, while the identity check
		// in the completion handler prevents the stale result from being cached.
		if (options?.abortInFlight) pending.controller.abort();
		clientInFlight.delete(key);
	}
	heroTrailerCache.clear();
	scheduleClientCacheExpiry();
}

export type ImageBlurHashes = Partial<
	Record<ArtworkType, Record<string, string | undefined>>
>;

export interface MediaImage {
	src: string;
	blurHash?: string;
	width?: number;
	height?: number;
}

export function artworkVariantUrl(src: string, width: 160 | 320) {
	const url = new URL(src, orchestratorBaseUrl());
	if (!isCatalogArtworkPath(url.pathname)) return src;
	url.searchParams.set("w", String(width));
	return url.toString();
}

export type HeroTrailer =
	| { kind: "youtube"; url: string; videoId: string }
	| { kind: "local"; url: string };

export interface MediaPerson {
	Id?: string;
	Name: string;
	Role?: string;
	Type?: string;
	CreditType?: "cast" | "crew";
	PrimaryImageTag?: string;
	ImageBlurHashes?: Pick<ImageBlurHashes, "Primary">;
}

export interface DetailData {
	playbackSourcePending?: boolean;
	playbackSource?: MediaSource;
	item: MediaItem;
	backgroundItem?: MediaItem;
	seasons: MediaItem[];
	episodes: MediaItem[];
	similar: MediaItem[];
	collectionItems?: MediaItem[];
}

export interface AudioAlbumData {
	album: MediaItem;
	artist?: MediaItem | null;
	tracks: MediaItem[];
	relatedAlbums: MediaItem[];
	catalogGeneration?: number;
}

export interface ArtistData {
	artist: MediaItem;
	albums: MediaItem[];
	tracks: MediaItem[];
	trackCount?: number;
	appearsIn: MediaItem[];
	relatedArtists: MediaItem[];
	catalogGeneration?: number;
}

export interface HomeData {
	latestItems: MediaItem[];
	newlyAdded?: NewlyAddedSection[];
	continueWatching: MediaItem[];
	nextUp: MediaItem[];
	recommendations?: MediaItem[];
	libraryRows: HomeLibrarySection[];
	topRated?: MediaItem[];
	newReleases?: MediaItem[];
	movies?: MediaItem[];
	myList?: MediaItem[];
	favoriteMusic?: MediaItem[];
	recentlyPlayed?: MediaItem[];
	genreRows?: HomeGenreSection[];
	audioRows?: HomeAudioSection[];
}

export interface HomeLibrarySection extends NewlyAddedSection {
	titleKey: "newlyAddedOn" | "topRated";
	stackEpisodes?: boolean;
	variant?: "poster" | "square";
}

export interface HomeGenreSection {
	genre: string;
	items: MediaItem[];
}

export interface HomeAudioSection {
	key: "newAlbums" | "recentlyPlayedAudio" | string;
	titleKey: "newAlbums" | "recentlyPlayedAudio" | string;
	variant: "square";
	items: MediaItem[];
}

export type LibrarySortBy =
	"title" | "added" | "lastAdded" | "release" | "rating" | "runtime" | "year";

export interface LibraryView extends MediaItem {
	CollectionType?: string;
	SupportsLastAdded?: boolean;
	CatalogGeneration?: number;
}

export interface LibraryPage {
	items: MediaItem[];
	totalRecordCount: number;
	filterOptions?: CatalogFilterOptions;
}

export interface CatalogFilterOptions {
	genres: string[];
	officialRatings: string[];
	artists: string[];
	albumArtists: string[];
	albumTypes: string[];
}

export interface CatalogFilters {
	genres: string[];
	officialRatings: string[];
	yearFrom: number | null;
	yearTo: number | null;
	watchState: "watched" | "unwatched" | null;
	favoritesOnly: boolean;
	artists: string[];
	albumArtists: string[];
	albumTypes: string[];
}

export type SearchResultType =
	"movie" | "series" | "collection" | "release" | "artist" | "track";

export type SearchFilter = "all" | SearchResultType;

export type SearchFacets = { all: number } & Record<SearchResultType, number>;

export function emptySearchFacets(): SearchFacets {
	return {
		all: 0,
		movie: 0,
		series: 0,
		collection: 0,
		release: 0,
		artist: 0,
		track: 0,
	};
}

export interface SearchPage {
	items: MediaItem[];
	total: number;
	page: number;
	pageSize: number;
	facets: SearchFacets;
}

export async function getSearchPage(
	session: AuthSession,
	query: string,
	options: {
		page?: number;
		pageSize?: number;
		type?: SearchFilter;
		signal?: AbortSignal;
	} = {},
): Promise<SearchPage> {
	if (session.downloads) return session.downloads.search(query, options);
	const term = query.trim();
	if (!term) {
		return {
			items: [],
			total: 0,
			page: options.page ?? 1,
			pageSize: options.pageSize ?? 20,
			facets: emptySearchFacets(),
		};
	}
	const page = options.page ?? 1;
	const pageSize = options.pageSize ?? 20;
	const type = options.type && options.type !== "all" ? options.type : undefined;
	const params = new URLSearchParams({
		query: term,
		page: String(page),
		pageSize: String(pageSize),
		view: "card",
	});
	if (type) params.set("type", type);
	return cachedClientRequest(
		`search:${session.userId}:${term.toLocaleLowerCase()}:${type ?? "all"}:${page}:${pageSize}:card`,
		async (signal) => {
			const result = await catalogRequest<{
				items?: CatalogItem[];
				total?: number;
				page?: number;
				pageSize?: number;
				facets?: Partial<SearchFacets>;
			}>(session, `/api/catalog/search?${params}`, {
				signal: combinedSignal(options.signal, signal),
			});
			const items = (result.items ?? []).map(toMediaItem);
			const facets = emptySearchFacets();
			for (const key of Object.keys(facets) as Array<keyof SearchFacets>) {
				const value = result.facets?.[key];
				if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
					facets[key] = Math.floor(value);
				}
			}
			return {
				items,
				total: Number.isFinite(result.total) ? Number(result.total) : items.length,
				page: result.page ?? page,
				pageSize: result.pageSize ?? pageSize,
				facets,
			};
		},
		LIST_CACHE_TTL_MS,
		!options.signal,
	);
}

export async function getSearchItems(
	session: AuthSession,
	query: string,
	options: { limit?: number; signal?: AbortSignal } = {},
): Promise<MediaItem[]> {
	const term = query.trim();
	if (!term) return [];
	const pageSize = options.limit ?? 8;
	return getSearchPage(session, term, {
		page: 1,
		pageSize,
		signal: options.signal,
	}).then((page) => page.items);
}

export interface NewlyAddedSection {
	libraryId: string;
	libraryName: string;
	items: MediaItem[];
}

export function orchestratorBaseUrl() {
	return sharedOrchestratorBaseUrl();
}

let resourceTicket: {
	value: string;
	expiresAt: number;
	sessionKey: string;
} | null = null;

let artworkTicket: {
	value: string;
	expiresAt: number;
	sessionKey: string;
} | null = null;

let artworkTicketInFlight: {
	sessionKey: string;
	request: Promise<string | null>;
} | null = null;

function resourceSessionKey(session: AuthSession | null | undefined) {
	return session ? `${session.userId}:${session.token || "browser-cookie"}` : "";
}

export function clearMediaClientSession() {
	clearMediaClientCache(undefined, { abortInFlight: true });
	resourceTicket = null;
	artworkTicket = null;
	artworkTicketInFlight = null;
}

export async function revokeAuthSession(session: AuthSession): Promise<void> {
	const response = await authenticatedFetch(
		session,
		"/api/auth/logout",
		{
			method: "POST",
			cache: "no-store",
			keepalive: true,
		},
		{ notifyOnUnauthorized: false },
	);
	// An expired token is already effectively revoked.
	if (!response.ok && response.status !== 401) {
		throw new Error(`Logout failed with ${response.status}.`);
	}
}

export async function changeAccountPassword(
	session: AuthSession,
	currentPassword: string,
	newPassword: string,
	confirmNewPassword: string,
): Promise<void> {
	const response = await authenticatedFetch(session, "/api/account/password", {
		method: "POST",
		cache: "no-store",
		body: JSON.stringify({
			currentPassword,
			newPassword,
			confirmNewPassword,
		}),
	});
	if (!response.ok) {
		throw new Error(`Password change failed with ${response.status}.`);
	}
}

export async function primeResourceTicket(
	session: AuthSession,
): Promise<string | null> {
	if (
		resourceTicket &&
		resourceTicket.sessionKey === resourceSessionKey(session) &&
		resourceTicket.expiresAt > Date.now() + 30_000
	)
		return resourceTicket.value;
	try {
		const response = await authenticatedFetch(
			session,
			"/api/auth/resource-ticket",
			{ cache: "no-store" },
		);
		if (!response.ok) return null;
		const payload = (await response.json()) as {
			ticket?: unknown;
			expiresAt?: unknown;
		};
		if (typeof payload.ticket !== "string") return null;
		const responseValue = payload as { expiresIn?: unknown };
		const expiresAt =
			typeof payload.expiresAt === "number"
				? payload.expiresAt * 1000
				: typeof responseValue.expiresIn === "number"
					? Date.now() + responseValue.expiresIn * 1000
					: Date.now() + 10 * 60_000;
		resourceTicket = {
			value: payload.ticket,
			expiresAt,
			sessionKey: resourceSessionKey(session),
		};
		if (typeof window !== "undefined")
			window.dispatchEvent(new Event("zenstream:resource-ticket"));
		return payload.ticket;
	} catch {
		return null;
	}
}

export async function primeArtworkTicket(
	session: AuthSession,
): Promise<string | null> {
	const sessionKey = resourceSessionKey(session);
	if (
		artworkTicket?.sessionKey === sessionKey &&
		artworkTicket.expiresAt > Date.now() + 30_000
	)
		return artworkTicket.value;
	if (artworkTicketInFlight?.sessionKey === sessionKey)
		return artworkTicketInFlight.request;

	const request = fetchArtworkTicket(session)
		.then((ticket) => {
			// Ignore results from before logout or after a different session
			// started priming. An obsolete result must not repaint the artwork.
			if (!ticket || artworkTicketInFlight?.request !== request) return null;
			artworkTicket = { ...ticket, sessionKey };
			if (typeof window !== "undefined")
				window.dispatchEvent(new Event("zenstream:artwork-ticket"));
			return ticket.value;
		})
		.finally(() => {
			if (artworkTicketInFlight?.request === request) artworkTicketInFlight = null;
		});
	artworkTicketInFlight = { sessionKey, request };
	return request;
}

async function fetchArtworkTicket(session: AuthSession) {
	try {
		const response = await authenticatedFetch(
			session,
			"/api/auth/artwork-ticket",
			{ cache: "no-store" },
		);
		if (!response.ok) return null;
		const payload = (await response.json()) as {
			ticket?: unknown;
			expiresAt?: unknown;
			expiresIn?: unknown;
		};
		if (typeof payload.ticket !== "string") return null;
		const expiresAt =
			typeof payload.expiresAt === "number"
				? payload.expiresAt * 1000
				: typeof payload.expiresIn === "number"
					? Date.now() + payload.expiresIn * 1000
					: Date.now() + 7 * 24 * 60 * 60_000;
		return { value: payload.ticket, expiresAt };
	} catch {
		return null;
	}
}

function addResourceTicket(params: URLSearchParams, sessionToken?: string) {
	const activeSession = getAuthSession();
	const activeKey = sessionToken
		? resourceSessionKey({
				...(activeSession ?? { userId: "", username: "" }),
				token: sessionToken,
			})
		: resourceSessionKey(activeSession);
	if (
		resourceTicket &&
		resourceTicket.sessionKey === activeKey &&
		resourceTicket.expiresAt > Date.now()
	)
		params.set("access", resourceTicket.value);
}

export async function authenticateByName(
	username: string,
	password: string,
): Promise<AuthResponse> {
	const response = await fetch(
		`${orchestratorBaseUrl()}/api/auth/browser-login`,
		{
			method: "POST",
			headers: {
				Accept: "application/json",
				"Content-Type": "application/json",
				[AUTH_FLOW_HEADER]: AUTH_FLOW_VERSION,
			},
			body: JSON.stringify({
				username: username.trim(),
				password,
				device: (await clientDeviceMetadata()) ?? undefined,
				authFlow: AUTH_FLOW_VERSION,
			}),
			credentials: "include",
		},
	);

	if (!response.ok) {
		throw new Error(`Login failed with ${response.status}.`);
	}

	return (await response.json()) as AuthResponse;
}

export async function validateInvite(token: string): Promise<void> {
	const response = await fetch(
		`${orchestratorBaseUrl()}/api/user/check_invite?invite=${encodeURIComponent(token)}`,
		{ headers: { Accept: "application/json" }, credentials: "include" },
	);
	if (!response.ok) throw new Error("Invalid invite.");
}

export async function registerWithInvite(
	token: string,
	username: string,
	password: string,
): Promise<AuthResponse> {
	const response = await fetch(`${orchestratorBaseUrl()}/api/user/register`, {
		method: "POST",
		headers: { Accept: "application/json", "Content-Type": "application/json" },
		body: JSON.stringify({
			invite: token,
			username: username.trim(),
			password,
		}),
		credentials: "include",
	});
	if (!response.ok) {
		const detail = (await response.json().catch(() => null)) as {
			detail?: string;
		} | null;
		throw new Error(detail?.detail || "Registration failed.");
	}
	return (await response.json()) as AuthResponse;
}

export async function validateBrowserSession(
	session: AuthSession | null,
): Promise<AuthSession | null> {
	const requestSession = session ?? { token: "", userId: "", username: "" };
	let response = await authenticatedFetch(
		requestSession,
		"/api/auth/bootstrap",
		{ cache: "no-store" },
		{ notifyOnUnauthorized: false },
	);
	if (response.status === 404) {
		response = await authenticatedFetch(
			requestSession,
			"/api/auth/me",
			{ cache: "no-store" },
			{ notifyOnUnauthorized: false },
		);
	}
	if (response.headers.get(AUTH_REFRESH_RESULT_HEADER) === "unavailable")
		throw new Error("Could not refresh the browser session.");
	if (response.status === 401) return null;
	if (!response.ok)
		throw new Error(`Session validation failed with ${response.status}.`);
	const payload = (await response.json()) as {
		user?: { id?: unknown; username?: unknown; avatarVersion?: unknown };
		resourceTicket?: unknown;
		resourceTicketExpiresIn?: unknown;
		artworkTicket?: unknown;
		artworkTicketExpiresIn?: unknown;
		canAdminister?: unknown;
	};
	if (typeof payload.user?.id !== "string")
		throw new Error("Server did not return a complete session response.");
	if (typeof payload.resourceTicket === "string") {
		resourceTicket = {
			value: payload.resourceTicket,
			expiresAt:
				Date.now() +
				(typeof payload.resourceTicketExpiresIn === "number"
					? payload.resourceTicketExpiresIn * 1000
					: 10 * 60_000),
			sessionKey: resourceSessionKey({
				token: "",
				userId: payload.user.id,
				username:
					typeof payload.user.username === "string"
						? payload.user.username
						: "ZenStream",
			}),
		};
		if (typeof window !== "undefined")
			window.dispatchEvent(new Event("zenstream:resource-ticket"));
	}
	const validated: AuthSession = {
		token: "",
		userId: payload.user.id,
		username:
			typeof payload.user.username === "string"
				? payload.user.username
				: "ZenStream",
	};
	if (typeof payload.canAdminister === "boolean")
		validated.canAdminister = payload.canAdminister;
	if ("avatarVersion" in payload.user) {
		validated.avatarVersion =
			typeof payload.user.avatarVersion === "string"
				? payload.user.avatarVersion
				: null;
	}
	if (typeof payload.artworkTicket === "string") {
		artworkTicket = {
			value: payload.artworkTicket,
			expiresAt:
				Date.now() +
				(typeof payload.artworkTicketExpiresIn === "number"
					? payload.artworkTicketExpiresIn * 1000
					: 7 * 24 * 60 * 60_000),
			sessionKey: resourceSessionKey(validated),
		};
		if (typeof window !== "undefined")
			window.dispatchEvent(new Event("zenstream:artwork-ticket"));
	} else {
		await primeArtworkTicket(validated);
	}
	// Older servers lack the endpoint. Session restoration succeeds independently.
	void desktopDeviceMetadata()
		?.then((device) => {
			if (!device) return;
			return authenticatedFetch(
				validated,
				"/api/auth/device",
				{
					method: "PUT",
					body: JSON.stringify(device),
					signal: AbortSignal.timeout(5000),
				},
				{ notifyOnUnauthorized: false },
			);
		})
		.catch(() => undefined);
	return validated;
}

export async function fetchHomeData(
	session: AuthSession,
	onSection?: (section: Partial<HomeData>) => void,
): Promise<HomeData> {
	const data = await cachedClientRequest(
		`home:${session.userId}`,
		async (signal) => {
			const section = async <T>(
				name: string,
				limit?: number,
				extra?: Record<string, string>,
			) => {
				const params = new URLSearchParams({
					section: name,
					view: name === "featured" ? "full" : "card",
				});
				if (limit !== undefined) params.set("limit", String(limit));
				for (const [key, value] of Object.entries(extra ?? {}))
					params.set(key, value);
				return catalogRequest<T>(session, `/api/catalog/home?${params}`, {
					signal,
				});
			};

			const featured = section<{ latestItems?: CatalogItem[] }>(
				"featured",
				25,
			).then((featured) => {
				const latestItems = selectRandomHeroItems(
					(featured.latestItems ?? []).map(toMediaItem),
				);
				onSection?.({ latestItems });
				return latestItems;
			});

			const rest = await Promise.all([
				section<{ continueWatching?: CatalogItem[] }>("continueWatching", 18),
				section<{ nextUp?: CatalogItem[] }>("nextUp", 18),
				section<{ recommendations?: CatalogItem[] }>("recommendations", 18).catch(
					(): { recommendations?: CatalogItem[] } => ({}),
				),
				section<{
					myList?: CatalogItem[];
					favoriteMusic?: CatalogItem[];
					recentlyPlayed?: CatalogItem[];
					genreRows?: Array<{ genre: string; items: CatalogItem[] }>;
					audioRows?: Array<{
						key: string;
						titleKey: string;
						variant: "square";
						items: CatalogItem[];
					}>;
				}>("derived", 18),
				getLibraryViews(session),
				featured,
			]);
			const latestItems = rest[5];
			const continueWatching = (rest[0].continueWatching ?? []).map(toMediaItem);
			const nextUp = (rest[1].nextUp ?? []).map(toMediaItem);
			const recommendations = (rest[2].recommendations ?? []).map(toMediaItem);
			const derived = rest[3];
			const libraries = rest[4] as LibraryView[];
			onSection?.({
				continueWatching,
				nextUp,
				recommendations,
				myList: (derived.myList ?? []).map(toMediaItem),
				favoriteMusic: (derived.favoriteMusic ?? []).map(toMediaItem),
				recentlyPlayed: (derived.recentlyPlayed ?? []).map(toMediaItem),
				audioRows: (derived.audioRows ?? []).map((row) => ({
					...row,
					items: row.items.map(toMediaItem),
				})),
				genreRows: (derived.genreRows ?? []).map((row) => ({
					...row,
					items: row.items.map(toMediaItem),
				})),
			});

			const libraryRows: HomeLibrarySection[] = [];
			for (let offset = 0; offset < libraries.length; offset += 3) {
				const batch = await Promise.all(
					libraries.slice(offset, offset + 3).map(async (library) => {
						const result = await section<{
							libraryRows?: Array<
								Omit<HomeLibrarySection, "items"> & { items: CatalogItem[] }
							>;
						}>("library", 18, { libraryId: library.Id });
						return (result.libraryRows ?? []).map((row) => ({
							...row,
							items: row.items.map(toMediaItem),
						}));
					}),
				);
				libraryRows.push(...batch.flat());
				onSection?.({ libraryRows: [...libraryRows] });
			}

			const result: HomeData = {
				latestItems,
				continueWatching,
				nextUp,
				recommendations,
				myList: (derived.myList ?? []).map(toMediaItem),
				favoriteMusic: (derived.favoriteMusic ?? []).map(toMediaItem),
				recentlyPlayed: (derived.recentlyPlayed ?? []).map(toMediaItem),
				audioRows: (derived.audioRows ?? []).map((row) => ({
					...row,
					items: row.items.map(toMediaItem),
				})),
				genreRows: (derived.genreRows ?? []).map((row) => ({
					...row,
					items: row.items.map(toMediaItem),
				})),
				libraryRows,
			};
			onSection?.(result);
			return result;
		},
	);
	onSection?.(data);
	return data;
}

export function getFavoriteItems(
	session: AuthSession,
	options: {
		sortBy?: string;
		sortOrder?: "Ascending" | "Descending";
		signal?: AbortSignal;
	} = {},
) {
	if (session.downloads) return Promise.resolve(session.downloads.favorites);
	const params = new URLSearchParams({ pageSize: "100", view: "card" });
	if (options.sortBy) params.set("sortBy", options.sortBy);
	if (options.sortOrder) params.set("sortOrder", options.sortOrder);
	return cachedClientRequest(
		`favorites:${session.userId}:${params}`,
		async (signal) => {
			const result = await catalogRequest<{ items: CatalogItem[] }>(
				session,
				`/api/catalog/favorites?${params}`,
				{ signal: combinedSignal(options.signal, signal) },
			);
			return result.items.map(toMediaItem);
		},
		LIST_CACHE_TTL_MS,
		!options.signal,
	);
}

export async function getLibraryViews(session: AuthSession) {
	if (session.downloads) return session.downloads.views;
	return cachedClientRequest(
		`libraries:${resourceSessionKey(session)}`,
		async (signal) => {
			const result = await catalogRequest<{
				libraries: Array<{
					id: string;
					name: string;
					type: string;
					supportsLastAdded?: boolean;
					catalogGeneration?: number;
				}>;
			}>(session, "/api/catalog/libraries", { signal });
			return result.libraries.map((library) => ({
				Id: library.id,
				Name: library.name,
				Type: "CollectionFolder",
				CollectionType:
					library.type === "tv_series"
						? "tvshows"
						: library.type === "movies"
							? "movies"
							: library.type === "music"
								? "music"
								: "boxsets",
				SupportsLastAdded: library.supportsLastAdded ?? library.type !== "movies",
				CatalogGeneration: library.catalogGeneration ?? 0,
			})) as LibraryView[];
		},
	);
}

export async function getLibraryItems(
	session: AuthSession,
	options: {
		parentId: string;
		collectionType?: string;
		startIndex: number;
		limit?: number;
		sortBy: LibrarySortBy;
		sortOrder: "Ascending" | "Descending";
		genres?: string[];
		officialRatings?: string[];
		yearFrom?: number | null;
		yearTo?: number | null;
		watchState?: "watched" | "unwatched" | null;
		favoritesOnly?: boolean;
		artists?: string[];
		albumArtists?: string[];
		albumTypes?: string[];
		includeFilterOptions?: boolean;
		signal?: AbortSignal;
		reuseLoadedPages?: boolean;
	},
): Promise<LibraryPage> {
	if (session.downloads) {
		const rows = session.downloads.library(options.parentId);
		const filtered = rows.filter(
			(i) =>
				(!options.favoritesOnly || i.UserData?.IsFavorite) &&
				(!options.watchState ||
					Boolean(i.UserData?.Played) === (options.watchState === "watched")) &&
				(!options.yearFrom || (i.ProductionYear ?? 0) >= options.yearFrom) &&
				(!options.yearTo || (i.ProductionYear ?? Infinity) <= options.yearTo) &&
				(!options.artists?.length ||
					i.Artists?.some((a) => options.artists?.includes(a))) &&
				(!options.albumArtists?.length ||
					options.albumArtists.includes(i.AlbumArtist ?? "")) &&
				(!options.genres?.length ||
					i.Genres?.some((g) => options.genres?.includes(g))) &&
				(!options.albumTypes?.length ||
					options.albumTypes.includes(i.AlbumType ?? "")) &&
				(!options.officialRatings?.length ||
					options.officialRatings.includes(i.OfficialRating ?? "")),
		);
		const rank = (i: MediaItem) =>
			options.sortBy === "rating"
				? (i.CommunityRating ?? 0)
				: options.sortBy === "runtime"
					? (i.RunTimeTicks ?? 0)
					: (i.ProductionYear ?? 0);
		if (options.sortBy === "title")
			filtered.sort((a, b) => a.Name.localeCompare(b.Name));
		else if (!["added", "lastAdded"].includes(options.sortBy))
			filtered.sort((a, b) => rank(a) - rank(b));
		if (options.sortOrder === "Descending") filtered.reverse();
		return {
			items: filtered.slice(
				options.startIndex,
				options.startIndex + (options.limit ?? 40),
			),
			totalRecordCount: filtered.length,
			filterOptions: {
				genres: [],
				officialRatings: [],
				artists: [...new Set(rows.flatMap((i) => i.Artists ?? []))],
				albumArtists: [...new Set(rows.flatMap((i) => i.AlbumArtist ?? []))],
				albumTypes: [],
			},
		};
	}
	const limit = options.limit ?? 40;
	const params = new URLSearchParams({
		page: String(Math.floor(options.startIndex / limit) + 1),
		pageSize: String(limit),
		view: "card",
		sortBy: catalogSort(options.sortBy),
		sortOrder: options.sortOrder.toLowerCase(),
	});
	params.set("libraryId", options.parentId);
	for (const genre of options.genres ?? []) params.append("genre", genre);
	for (const rating of options.officialRatings ?? [])
		params.append("officialRating", rating);
	if (options.yearFrom != null) params.set("yearFrom", String(options.yearFrom));
	if (options.yearTo != null) params.set("yearTo", String(options.yearTo));
	if (options.watchState) params.set("watchState", options.watchState);
	if (options.favoritesOnly) params.set("favoritesOnly", "true");
	for (const artist of options.artists ?? []) params.append("artist", artist);
	for (const artist of options.albumArtists ?? [])
		params.append("albumArtist", artist);
	for (const albumType of options.albumTypes ?? [])
		params.append("albumType", albumType);
	if (options.includeFilterOptions) params.set("includeFilterOptions", "true");
	const endpoint = options.collectionType === "music" ? "music/albums" : "items";
	const filterKey = JSON.stringify([
		[...(options.genres ?? [])].sort((left, right) => left.localeCompare(right)),
		[...(options.officialRatings ?? [])].sort((left, right) =>
			left.localeCompare(right),
		),
		options.yearFrom ?? null,
		options.yearTo ?? null,
		options.watchState ?? null,
		Boolean(options.favoritesOnly),
		[...(options.artists ?? [])].sort((left, right) => left.localeCompare(right)),
		[...(options.albumArtists ?? [])].sort((left, right) =>
			left.localeCompare(right),
		),
		[...(options.albumTypes ?? [])].sort((left, right) =>
			left.localeCompare(right),
		),
	]);
	const keyForOffset = (offset: number) =>
		`library:${resourceSessionKey(session)}:${options.parentId}:${options.collectionType ?? ""}:${offset}:${limit}:${options.sortBy}:${options.sortOrder}:${filterKey}:options=${Boolean(options.includeFilterOptions)}`;
	const key = keyForOffset(options.startIndex);
	const first =
		options.reuseLoadedPages && options.startIndex === 0
			? readClientCache<LibraryPage>(key)
			: undefined;
	if (first && first.items.length === limit) {
		const items = [...first.items];
		// Rebuild the already-loaded part of this exact query in one render.
		for (let offset = limit; offset < first.totalRecordCount; offset += limit) {
			const following = readClientCache<LibraryPage>(keyForOffset(offset));
			if (
				!following ||
				following.totalRecordCount !== first.totalRecordCount ||
				following.items.length !== Math.min(limit, first.totalRecordCount - offset)
			)
				break;
			items.push(...following.items);
		}
		return { ...first, items };
	}
	return cachedClientRequest(
		key,
		async (signal) => {
			const result = await catalogRequest<{
				items: CatalogItem[];
				total: number;
				filterOptions?: CatalogFilterOptions;
			}>(session, `/api/catalog/${endpoint}?${params}`, {
				signal: combinedSignal(options.signal, signal),
			});
			return {
				items: result.items.map(toMediaItem),
				totalRecordCount: result.total,
				filterOptions: result.filterOptions,
			};
		},
		LIST_CACHE_TTL_MS,
		false,
	);
}

function catalogSort(value: LibrarySortBy) {
	return value;
}

export async function fetchAudioAlbumData(
	session: AuthSession,
	albumId: string,
	requestSignal?: AbortSignal,
): Promise<AudioAlbumData> {
	if (session.downloads) {
		const data = session.downloads.album(albumId);
		if (data) return data;
		throw new Error("Unavailable offline");
	}
	return cachedClientRequest(
		`audio-album:${resourceSessionKey(session)}:${albumId}`,
		async (signal) => {
			const result = await catalogRequest<{
				album: CatalogItem;
				artist?: CatalogItem | null;
				tracks?: CatalogItem[];
				relatedAlbums?: CatalogItem[];
				catalogGeneration?: number;
			}>(session, `/api/catalog/music/albums/${encodeURIComponent(albumId)}`, {
				signal: combinedSignal(requestSignal, signal),
			});
			return {
				album: toMediaItem(result.album),
				artist: result.artist ? toMediaItem(result.artist) : null,
				tracks: (result.tracks ?? []).map(toMediaItem),
				relatedAlbums: (result.relatedAlbums ?? []).map(toMediaItem),
				catalogGeneration: result.catalogGeneration,
			};
		},
		DETAIL_CACHE_TTL_MS,
		!requestSignal,
		true,
	);
}

export async function fetchArtistData(
	session: AuthSession,
	artistId: string,
	requestSignal?: AbortSignal,
): Promise<ArtistData> {
	if (session.downloads) {
		const data = session.downloads.artist(artistId);
		if (data) return data;
		throw new Error("Unavailable offline");
	}
	return cachedClientRequest(
		`audio-artist:${resourceSessionKey(session)}:${artistId}`,
		async (signal) => {
			const result = await catalogRequest<{
				artist: CatalogItem;
				albums?: CatalogItem[];
				tracks?: CatalogItem[];
				trackCount?: number;
				appearsIn?: CatalogItem[];
				relatedArtists?: CatalogItem[];
				catalogGeneration?: number;
			}>(
				session,
				`/api/catalog/music/artists/${encodeURIComponent(artistId)}?includeTracks=false`,
				{ signal: combinedSignal(requestSignal, signal) },
			);
			return {
				artist: toMediaItem(result.artist),
				albums: (result.albums ?? []).map(toMediaItem),
				tracks: (result.tracks ?? []).map(toMediaItem),
				trackCount: result.trackCount ?? result.tracks?.length ?? 0,
				appearsIn: (result.appearsIn ?? []).map(toMediaItem),
				relatedArtists: (result.relatedArtists ?? []).map(toMediaItem),
				catalogGeneration: result.catalogGeneration,
			};
		},
		DETAIL_CACHE_TTL_MS,
		!requestSignal,
		true,
	);
}

export async function fetchArtistTracks(
	session: AuthSession,
	artistId: string,
	requestSignal?: AbortSignal,
): Promise<MediaItem[]> {
	if (session.downloads) return session.downloads.artist(artistId)?.tracks ?? [];
	return cachedClientRequest(
		`audio-artist-tracks:${session.userId}:${artistId}`,
		async (signal) => {
			const result = await catalogRequest<{ tracks?: CatalogItem[] }>(
				session,
				`/api/catalog/music/artists/${encodeURIComponent(artistId)}/tracks`,
				{ signal: combinedSignal(requestSignal, signal) },
			);
			return (result.tracks ?? []).map(toMediaItem);
		},
		DETAIL_CACHE_TTL_MS,
		!requestSignal,
	);
}

type DetailHeader = {
	item: CatalogItem;
	playbackSourcePending?: boolean;
	playbackSource?: Parameters<typeof mediaSourceFromPayload>[0];
	backgroundItem?: CatalogItem | null;
	seasons: CatalogItem[];
};

function requestDetailHeader(
	session: AuthSession,
	itemId: string,
	signal: AbortSignal,
	seasonId?: string,
) {
	const params = new URLSearchParams({ section: "header" });
	if (seasonId) params.set("seasonId", seasonId);
	return catalogRequest<DetailHeader>(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/detail?${params}`,
		{ signal },
	);
}

export async function waitForStoredDetailTracks(
	session: AuthSession,
	itemId: string,
	signal: AbortSignal,
) {
	// Give a scan or playback job time to store its result. Supervising a
	// detail page never starts a probe of its own.
	for (const delay of [1500, 3500, 8000]) {
		await new Promise<void>((resolve, reject) => {
			signal.throwIfAborted();
			const timer = setTimeout(() => {
				signal.removeEventListener("abort", abort);
				resolve();
			}, delay);
			function abort() {
				clearTimeout(timer);
				reject(signal.reason);
			}
			signal.addEventListener("abort", abort, { once: true });
		});
		const header = await requestDetailHeader(session, itemId, signal);
		if (header.playbackSource?.id && Array.isArray(header.playbackSource.streams))
			return mediaSourceFromPayload(header.playbackSource, itemId);
		if (header.playbackSourcePending !== true) break;
	}
	return undefined;
}

function getDetailHeader(
	session: AuthSession,
	itemId: string,
	seasonId?: string,
	requestSignal?: AbortSignal,
) {
	return cachedClientRequest(
		`detail-header:${resourceSessionKey(session)}:${itemId}:${seasonId ?? ""}`,
		(signal) =>
			requestDetailHeader(
				session,
				itemId,
				combinedSignal(requestSignal, signal),
				seasonId,
			),
		DETAIL_CACHE_TTL_MS,
		!requestSignal,
		true,
	);
}

export async function prefetchDetailHeader(
	session: AuthSession,
	itemId: string,
	seasonId?: string,
) {
	await getDetailHeader(session, itemId, seasonId);
}

export async function fetchDetailData(
	session: AuthSession,
	itemId: string,
	requestedSeasonId?: string,
	requestSignal?: AbortSignal,
	onSection?: (section: Partial<DetailData>) => void,
): Promise<DetailData> {
	if (session.downloads) {
		const data = session.downloads.detail(itemId, requestedSeasonId);
		if (data) return data;
		throw new Error("Unavailable offline");
	}
	const data = await cachedClientRequest(
		`detail:${resourceSessionKey(session)}:${itemId}:${requestedSeasonId ?? ""}`,
		async (signal) => {
			const routeSignal = combinedSignal(requestSignal, signal);
			try {
				const header = await getDetailHeader(
					session,
					itemId,
					requestedSeasonId,
					routeSignal,
				);
				routeSignal.throwIfAborted();
				const initial: DetailData = {
					playbackSourcePending: header.playbackSourcePending,
					item: toMediaItem(header.item),
					playbackSource:
						header.playbackSource?.id && Array.isArray(header.playbackSource.streams)
							? mediaSourceFromPayload(header.playbackSource, itemId)
							: undefined,
					backgroundItem: header.backgroundItem
						? toMediaItem(header.backgroundItem)
						: undefined,
					seasons: (header.seasons ?? []).map(toMediaItem),
					episodes: [],
					similar: [],
				};
				onSection?.(initial);
				const item = initial.item;
				const season = getInitialSeason(item, initial.seasons, requestedSeasonId);
				const episodeParams = new URLSearchParams({
					section: "episodes",
					page: "1",
					pageSize: "40",
					view: "full",
				});
				if (season) episodeParams.set("seasonId", season.Id);
				const episodesPromise =
					season && (item.Type === "Series" || item.Type === "Episode")
						? catalogRequest<{
								episodes?: CatalogItem[];
								total?: number;
							}>(
								session,
								`/api/catalog/items/${encodeURIComponent(itemId)}/detail?${episodeParams}`,
								{
									signal: combinedSignal(requestSignal, signal),
								},
							)
						: Promise.resolve({ episodes: [], total: 0 });
				const similarPromise =
					item.Type === "Episode"
						? Promise.resolve({ similar: [] as CatalogItem[] })
						: catalogRequest<{ similar?: CatalogItem[] }>(
								session,
								`/api/catalog/items/${encodeURIComponent(itemId)}/detail?section=similar&view=card`,
								{ signal: combinedSignal(requestSignal, signal) },
							);
				const creditsPromise = catalogRequest<{
					credits?: { cast?: unknown[]; crew?: unknown[] };
				}>(
					session,
					`/api/catalog/items/${encodeURIComponent(itemId)}/detail?section=credits`,
					{
						signal: combinedSignal(requestSignal, signal),
					},
				);
				const collectionPromise =
					item.Type === "BoxSet"
						? getChildren(session, item)
						: Promise.resolve(undefined);
				const [episodes, similar, credits, collectionItems] = await Promise.all([
					episodesPromise,
					similarPromise,
					creditsPromise,
					collectionPromise,
				]);
				let episodeItems = (episodes.episodes ?? []).map(toMediaItem);
				const episodeTotal = Number(episodes.total ?? episodeItems.length);
				for (
					let episodePage = 2;
					episodePage <= Math.ceil(episodeTotal / 40);
					episodePage += 1
				) {
					if (requestSignal?.aborted || signal.aborted) break;
					const pageParams = new URLSearchParams({
						section: "episodes",
						page: String(episodePage),
						pageSize: "40",
						view: "full",
					});
					if (season) pageParams.set("seasonId", season.Id);
					const page = await catalogRequest<{ episodes?: CatalogItem[] }>(
						session,
						`/api/catalog/items/${encodeURIComponent(itemId)}/detail?${pageParams}`,
						{ signal: combinedSignal(requestSignal, signal) },
					);
					episodeItems = episodeItems.concat((page.episodes ?? []).map(toMediaItem));
					onSection?.({ episodes: episodeItems });
				}
				const similarItems = (similar.similar ?? []).map(toMediaItem);
				const completed: DetailData = {
					...initial,
					episodes: episodeItems,
					similar: similarItems,
					collectionItems,
				};
				if (credits.credits) {
					completed.item = toMediaItem({
						...header.item,
						metadata: { ...header.item.metadata, credits: credits.credits },
					} as CatalogItem);
				}
				onSection?.({ episodes: episodeItems, similar: similarItems });
				return completed;
			} catch (error) {
				const status =
					error instanceof Error
						? error.message.match(/Request failed with (\d+)/)?.[1]
						: undefined;
				if (status !== "404" && status !== "405") throw error;
			}
			const item = await getItem(session, itemId);
			const seriesId = item.Type === "Episode" ? item.SeriesId : item.Id;
			const backgroundItem =
				item.Type === "Episode" && !item.BackdropImageTags?.length && seriesId
					? await getItem(session, seriesId)
					: undefined;
			const seasons =
				(item.Type === "Series" || item.Type === "Episode") && seriesId
					? await getSeasons(session, seriesId)
					: [];
			const selectedSeason = getInitialSeason(item, seasons, requestedSeasonId);
			const episodes =
				seriesId && selectedSeason
					? await getEpisodes(session, seriesId, selectedSeason.Id)
					: [];
			const similar =
				item.Type === "Episode" ? [] : await getSimilarItems(session, item.Id);
			const collectionItems =
				item.Type === "BoxSet" ? await getChildren(session, item) : undefined;
			return { item, backgroundItem, seasons, episodes, similar, collectionItems };
		},
		DETAIL_CACHE_TTL_MS,
		!requestSignal,
	);
	onSection?.(data);
	return data;
}

export async function fetchPlayData(
	session: AuthSession,
	itemId: string,
): Promise<DetailData> {
	const item = await getItem(session, itemId);
	const seriesId = item.Type === "Episode" ? item.SeriesId : undefined;
	const backgroundItem = seriesId ? await getItem(session, seriesId) : undefined;
	return { item, backgroundItem, seasons: [], episodes: [], similar: [] };
}

export function getInitialSeason(
	item: MediaItem,
	seasons: MediaItem[],
	requestedSeasonId?: string,
) {
	if (requestedSeasonId) {
		const requested = seasons.find((season) => season.Id === requestedSeasonId);
		if (requested) return requested;
	}
	if (item.SeasonId) {
		return seasons.find((season) => season.Id === item.SeasonId);
	}

	return seasons.find((season) => season.IndexNumber === 1) ?? seasons[0];
}

export async function getItem(session: AuthSession, itemId: string) {
	if (session.downloads) {
		const item = session.downloads.nodes.get(itemId);
		if (item) return item;
		throw new Error("Unavailable offline");
	}
	return cachedClientRequest(
		`item:${session.userId}:${itemId}`,
		async () =>
			toMediaItem(
				await catalogRequest<CatalogItem>(
					session,
					`/api/catalog/items/${encodeURIComponent(itemId)}`,
				),
			),
		DETAIL_CACHE_TTL_MS,
	);
}

const musicDataSaverCapabilities = new WeakMap<
	AuthSession,
	{ origin: string; expiresAt: number }
>();

export async function supportsMusicDataSaver(
	session: AuthSession,
	signal: AbortSignal,
): Promise<boolean> {
	const origin = orchestratorBaseUrl();
	const cached = musicDataSaverCapabilities.get(session);
	if (cached?.origin === origin && cached.expiresAt > Date.now()) return true;
	const config = await catalogRequest<{
		audioStreamingProfiles?: unknown;
	} | null>(session, "/api/config", { cache: "no-store", signal });
	const profiles = config?.audioStreamingProfiles;
	const advertised =
		Array.isArray(profiles) && profiles.includes(MUSIC_DATA_SAVER_PROFILE);
	// A later negotiation must still acknowledge the profile, even if a recent
	// successful discovery is cached to avoid a round trip on every track.
	if (advertised && !signal.aborted)
		musicDataSaverCapabilities.set(session, {
			origin,
			expiresAt: Date.now() + 60_000,
		});
	return advertised;
}

export async function getPlaybackInfo(
	session: AuthSession,
	itemId: string,
	options: {
		maxStreamingBitrate?: number;
		startPositionSeconds?: number;
		sourceId?: string;
		audioStreamId?: number;
		forceTranscoding?: boolean;
		directPlayOnly?: boolean;
		signal?: AbortSignal;
		requestedMode?: "video-transcode";
		audioStreamingProfile?: typeof MUSIC_DATA_SAVER_PROFILE;
		videoStreamingProfile?: InitialVideoProfile;
		viewerControl?: "socket-v1";
	} = {},
): Promise<PlaybackInfo> {
	const profile = browserDeviceProfile();
	const response = await catalogRequest<{
		mode: "direct" | "remux" | "audio-transcode" | "video-transcode";
		videoStreamingProfile?: unknown;
		audioStreamId?: unknown;
		sessionState?: string;
		audioStreamingProfile?: string;
		transport?: string;
		audioTargetBitrate?: number;
		source: Record<string, unknown> & {
			streams?: Array<Record<string, unknown>>;
		};
		sessionId?: string;
		viewerSessionId?: string;
		viewerTracking?: "hls-v1";
		viewerControl?: "socket-v1";
		startPositionSeconds?: number;
		actualStartPositionSeconds?: number;
		durationSeconds?: number;
		accessExpiresIn?: number;
		playbackAccessMode?: "lease-v1";
		playbackLeaseToken?: string;
		url: string;
	}>(session, `/api/playback/items/${encodeURIComponent(itemId)}/negotiate`, {
		method: "POST",
		signal: options.signal,
		body: JSON.stringify({
			playbackAccessMode: "lease-v1",
			viewerTracking: options.audioStreamingProfile ? undefined : "hls-v1",
			viewerControl: options.viewerControl,
			engine: "web",
			device: (await clientDeviceMetadata()) ?? undefined,
			sourceId: options.sourceId,
			forceTranscoding: options.forceTranscoding === true,
			requestedMode: options.requestedMode,
			audioStreamingProfile: options.audioStreamingProfile,
			videoStreamingProfile: options.videoStreamingProfile,
			directPlayOnly: options.directPlayOnly === true,
			containers: profile.directPlayProfiles.flatMap((entry) =>
				String(entry.Container ?? "").split(","),
			),
			videoCodecs: profile.directPlayProfiles.flatMap((entry) =>
				String(entry.VideoCodec ?? "").split(","),
			),
			audioCodecs: profile.directPlayProfiles.flatMap((entry) =>
				String(entry.AudioCodec ?? "").split(","),
			),
			maxAudioChannels: profile.maxAudioChannels,
			maxStreamingBitrate: options.maxStreamingBitrate,
			startPositionSeconds: options.startPositionSeconds,
			audioStreamId: options.audioStreamId,
		}),
	});
	const source = mediaSourceFromPayload(response.source, itemId, {
		url: response.url,
		mode: response.mode,
		sessionState: response.sessionState,
		sessionId: response.sessionId,
		viewerSessionId: response.viewerSessionId,
		viewerTracking: response.viewerTracking,
		viewerControl: response.viewerControl,
		startPositionSeconds: response.startPositionSeconds ?? 0,
		actualStartPositionSeconds: response.actualStartPositionSeconds,
		durationSeconds: response.durationSeconds,
		accessExpiresIn: response.accessExpiresIn,
		playbackAccessMode: response.playbackAccessMode,
		playbackLeaseToken: response.playbackLeaseToken,
	});
	return {
		source,
		...(response.audioStreamingProfile !== undefined && {
			audioStreamingProfile: response.audioStreamingProfile,
		}),
		...(response.transport !== undefined && { transport: response.transport }),
		...(response.audioTargetBitrate !== undefined && {
			audioTargetBitrate: response.audioTargetBitrate,
		}),
		...(options.videoStreamingProfile
			? {
					videoStreamingProfile: response.videoStreamingProfile,
					audioStreamId: response.audioStreamId,
				}
			: {}),
		sessionId: response.sessionId,
		startPositionSeconds: response.startPositionSeconds ?? 0,
		viewerSessionId: response.viewerSessionId,
		accessExpiresIn: response.accessExpiresIn,
		playbackAccessMode: response.playbackAccessMode,
		playbackLeaseToken: response.playbackLeaseToken,
	};
}

export async function refreshPlaybackAccess(
	session: AuthSession,
	itemId: string,
	sourceId: string,
	playbackSessionId?: string,
	playbackAccessMode?: "lease-v1",
	playbackLeaseToken?: string,
): Promise<{
	ticket?: string;
	expiresIn: number;
	expiresAt?: string;
	playbackAccessMode?: "lease-v1";
}> {
	const response = await authenticatedFetch(
		session,
		`/api/playback/items/${encodeURIComponent(itemId)}/access`,
		{
			method: "POST",
			cache: "no-store",
			body: JSON.stringify({
				sourceId,
				...(playbackSessionId ? { sessionId: playbackSessionId } : {}),
				...(playbackAccessMode === "lease-v1" && playbackLeaseToken
					? { playbackAccessMode, playbackLeaseToken }
					: {}),
			}),
		},
	);
	if (!response.ok)
		throw new Error(`Playback access refresh failed with ${response.status}.`);
	const payload = (await response.json()) as {
		ticket?: unknown;
		access?: unknown;
		expiresIn?: unknown;
		expiresAt?: unknown;
		playbackAccessMode?: unknown;
	};
	const responseAccessMode =
		payload.playbackAccessMode === "lease-v1" ? "lease-v1" : undefined;
	const ticket =
		typeof payload.ticket === "string"
			? payload.ticket
			: typeof payload.access === "string"
				? payload.access
				: null;
	if (!ticket && responseAccessMode !== "lease-v1")
		throw new Error("The server did not return a playback ticket.");
	const expiresIn =
		typeof payload.expiresIn === "number" && payload.expiresIn > 0
			? payload.expiresIn
			: 15 * 60;
	return {
		ticket: ticket ?? undefined,
		expiresIn,
		expiresAt:
			typeof payload.expiresAt === "string" ? payload.expiresAt : undefined,
		playbackAccessMode: responseAccessMode,
	};
}

export async function getPlaybackSource(
	session: AuthSession,
	itemId: string,
	signal?: AbortSignal,
): Promise<MediaSource> {
	const response = await catalogRequest<
		Record<string, unknown> & { streams?: Array<Record<string, unknown>> }
	>(session, `/api/playback/items/${encodeURIComponent(itemId)}/source`, {
		signal,
	});
	return mediaSourceFromPayload(response, itemId);
}

export async function getAudioLyrics(
	session: AuthSession,
	itemId: string,
	signal?: AbortSignal,
): Promise<AudioLyrics | null> {
	const response = await catalogRequest<{
		lyrics?: unknown;
	}>(
		session,
		`/api/playback/items/${encodeURIComponent(itemId)}/lyrics?fallback=netease`,
		{ signal },
	);
	return normalizeAudioLyrics(response.lyrics);
}

function normalizeAudioLyrics(value: unknown): AudioLyrics | null {
	if (!isRecord(value) || !Array.isArray(value.lines)) return null;
	const source =
		value.source === "embedded" || value.source === "netease"
			? value.source
			: "sidecar";
	const lines = value.lines.flatMap((line): LyricLine[] => {
		if (!isRecord(line) || typeof line.text !== "string") return [];
		const result: LyricLine = { text: line.text };
		if (
			typeof line.startSeconds === "number" &&
			Number.isFinite(line.startSeconds)
		)
			result.startSeconds = Math.max(0, line.startSeconds);
		if (typeof line.endSeconds === "number" && Number.isFinite(line.endSeconds))
			result.endSeconds = Math.max(result.startSeconds ?? 0, line.endSeconds);
		return result.text.trim() ? [result] : [];
	});
	if (!lines.length) return null;
	return {
		source,
		timed: Boolean(value.timed),
		language:
			typeof value.language === "string" && value.language.trim()
				? value.language
				: null,
		lines,
	};
}

export async function getBazarrStatus(
	session: AuthSession,
	itemId: string,
	sourceId: string,
): Promise<BazarrStatus> {
	const params = new URLSearchParams({ sourceId });
	return catalogRequest<BazarrStatus>(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/bazarr/status?${params}`,
	);
}

export async function searchBazarrSubtitles(
	session: AuthSession,
	itemId: string,
	sourceId: string,
): Promise<BazarrSearchResult> {
	return catalogRequest<BazarrSearchResult>(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/bazarr/search`,
		{
			method: "POST",
			body: JSON.stringify({ sourceId }),
		},
	);
}

export async function downloadBazarrSubtitle(
	session: AuthSession,
	itemId: string,
	sourceId: string,
	matchId: string,
): Promise<{ state: string; reconcileQueued?: boolean }> {
	return catalogRequest<{ state: string; reconcileQueued?: boolean }>(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/bazarr/download`,
		{
			method: "POST",
			body: JSON.stringify({ sourceId, matchId }),
		},
	);
}

export type SubtitleWriteState =
	"idle" | "processing" | "uncertain" | "unconfirmed" | "failed" | "busy";

export class SubtitleUploadError extends Error {
	constructor(
		readonly status: number,
		readonly code?: string,
	) {
		super(`Subtitle upload failed with ${status}.`);
	}
}

export async function getSubtitleUploadPermissions(session: AuthSession) {
	const result = await catalogRequest<{
		user?: {
			subtitlePermissions?: {
				allowSubtitleUploads?: boolean;
				allowSubtitleReplacement?: boolean;
			};
		};
	}>(session, "/api/auth/me");
	return {
		allowUpload: result.user?.subtitlePermissions?.allowSubtitleUploads === true,
		allowReplacement:
			result.user?.subtitlePermissions?.allowSubtitleReplacement === true,
	};
}

export async function getSubtitleUploadStatus(
	session: AuthSession,
	itemId: string,
	sourceId: string,
) {
	const query = new URLSearchParams({ sourceId });
	const result = await catalogRequest<{
		state: SubtitleWriteState;
		sourceId: string;
	}>(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/bazarr/upload/status?${query}`,
	);
	if (
		!result ||
		![
			"idle",
			"processing",
			"uncertain",
			"unconfirmed",
			"failed",
			"busy",
		].includes(result.state)
	) {
		throw new Error("Invalid subtitle upload status.");
	}
	return result;
}

export type SubtitleUploadOption = {
	language: string;
	languageTag?: string | null;
	languageName?: string | null;
	forced: boolean;
	hi: boolean;
};

export async function getSubtitleUploadOptions(
	session: AuthSession,
	itemId: string,
	sourceId: string,
	signal?: AbortSignal,
) {
	const query = new URLSearchParams({ sourceId });
	const result = await catalogRequest<{ options: SubtitleUploadOption[] }>(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/bazarr/upload/options?${query}`,
		{ signal, cache: "no-store" },
	);
	if (!result || !Array.isArray(result.options)) {
		throw new Error("Invalid subtitle upload options.");
	}
	return result;
}

export async function uploadBazarrSubtitle(
	session: AuthSession,
	itemId: string,
	sourceId: string,
	file: File,
	language: string,
	forced: boolean,
	hi: boolean,
	replace: boolean,
) {
	const form = new FormData();
	form.set("sourceId", sourceId);
	form.set("language", language);
	form.set("forced", String(forced));
	form.set("hi", String(hi));
	form.set("replace", String(replace));
	form.set("file", file);
	const response = await authenticatedFetch(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/bazarr/upload`,
		{ method: "POST", body: form },
	);
	if (!response.ok) {
		const body = (await response.json().catch(() => null)) as {
			detail?: { code?: string };
		} | null;
		throw new SubtitleUploadError(response.status, body?.detail?.code);
	}
	return response.json() as Promise<{
		state: SubtitleWriteState;
		sourceId: string;
	}>;
}

function mediaSourceFromPayload(
	source: Record<string, unknown> & { streams?: Array<Record<string, unknown>> },
	itemId: string,
	playback: Pick<
		MediaSource,
		| "url"
		| "mode"
		| "sessionState"
		| "sessionId"
		| "startPositionSeconds"
		| "actualStartPositionSeconds"
		| "durationSeconds"
		| "viewerSessionId"
		| "viewerTracking"
		| "viewerControl"
		| "accessExpiresIn"
		| "playbackAccessMode"
		| "playbackLeaseToken"
	> = {},
): MediaSource {
	return {
		Id: String(source.id ?? itemId),
		Container:
			typeof source.container === "string" ? source.container : undefined,
		Bitrate: typeof source.bitrate === "number" ? source.bitrate : undefined,
		SupportsDirectPlay: playback.mode === "direct",
		SupportsDirectStream:
			playback.mode === "remux" || playback.mode === "audio-transcode",
		SupportsTranscoding: playback.mode != null,
		...playback,
		MediaStreams: toMediaStreams(source.streams ?? []),
	};
}

export async function getPlaybackSessionStatus(
	session: AuthSession,
	sessionId: string,
	signal?: AbortSignal,
): Promise<PlaybackSessionStatus> {
	return catalogRequest<PlaybackSessionStatus>(
		session,
		`/api/playback/sessions/${encodeURIComponent(sessionId)}`,
		{ signal },
	);
}

export async function cancelPlaybackSession(
	session: AuthSession,
	sessionId: string,
): Promise<void> {
	await catalogRequest(
		session,
		`/api/playback/sessions/${encodeURIComponent(sessionId)}`,
		{ method: "DELETE", keepalive: true },
	);
}

export async function heartbeatPlaybackViewer(
	session: AuthSession,
	viewerSessionId: string,
	payload: {
		positionSeconds: number;
		durationSeconds?: number;
		paused: boolean;
		workerSessionId?: string;
		commandAcks?: ViewerCommandAck[];
	},
): Promise<ViewerHeartbeatResponse> {
	return catalogRequest<ViewerHeartbeatResponse>(
		session,
		`/api/playback/viewers/${encodeURIComponent(viewerSessionId)}/heartbeat`,
		{
			method: "POST",
			body: JSON.stringify(payload),
		},
	);
}

export function isPlaybackViewerTerminalError(error: unknown) {
	if (!(error instanceof Error)) return false;
	const status = error.message.match(/Request failed with (401|404|410)\./)?.[1];
	return status != null;
}

export async function endPlaybackViewer(
	session: AuthSession,
	viewerSessionId: string,
): Promise<ViewerEndResponse> {
	return catalogRequest<ViewerEndResponse>(
		session,
		`/api/playback/viewers/${encodeURIComponent(viewerSessionId)}`,
		{ method: "DELETE", keepalive: true },
	);
}

export async function waitForPlaybackReady(
	session: AuthSession,
	sessionId: string,
	options: {
		timeoutMs?: number;
		intervalMs?: number;
		signal?: AbortSignal;
	} = {},
): Promise<PlaybackSessionStatus> {
	const deadline = Date.now() + (options.timeoutMs ?? 30_000);
	const intervalMs = options.intervalMs ?? 350;
	let latest: PlaybackSessionStatus | undefined;
	while (Date.now() <= deadline) {
		options.signal?.throwIfAborted();
		latest = await getPlaybackSessionStatus(session, sessionId, options.signal);
		// Short transcodes can finish between polls while their playlist remains
		// playable. Unlike "ready", "completed" alone is not proof of a playlist.
		if (
			(latest.sessionState === "ready" && latest.playlistReady !== false) ||
			(latest.sessionState === "completed" && latest.playlistReady === true)
		)
			return latest;
		if (
			["failed", "stopping", "expired", "completed"].includes(latest.sessionState)
		) {
			throw new Error(
				latest.errorCode
					? `${latest.errorCode}: ${latest.errorDetail ?? "Playback session failed."}`
					: "Playback session failed before becoming ready.",
			);
		}
		await new Promise((resolve) => setTimeout(resolve, intervalMs));
	}
	throw new Error(
		latest?.errorCode ??
			"Playback session did not become ready before the deadline.",
	);
}

export async function getTrickplayInfo(
	session: AuthSession,
	itemId: string,
	sourceId?: string,
	signal?: AbortSignal,
): Promise<TrickplayInfo | undefined> {
	const params = new URLSearchParams();
	if (sourceId) params.set("sourceId", sourceId);
	const response = await catalogRequest<unknown>(
		session,
		`/api/playback/items/${encodeURIComponent(itemId)}/trickplay${params.size ? `?${params}` : ""}`,
		{ signal },
	);
	if (!isRecord(response)) return undefined;
	const nested = isRecord(response.trickplay)
		? response.trickplay
		: isRecord(response.sources) &&
			  sourceId &&
			  isRecord(response.sources[sourceId])
			? response.sources[sourceId]
			: response;
	if (nested.state !== "ready" || !Array.isArray(nested.sheets))
		return undefined;
	const sheets = nested.sheets.flatMap((sheet): TrickplaySheet[] => {
		if (!isRecord(sheet)) return [];
		const index = Number(sheet.index);
		const rawUrl = typeof sheet.url === "string" ? sheet.url : "";
		let url = "";
		try {
			url = rawUrl ? new URL(rawUrl, orchestratorBaseUrl()).toString() : "";
		} catch {
			return [];
		}
		if (!Number.isInteger(index) || index < 0 || !url) return [];
		const frameCount = Number(sheet.frameCount);
		return [
			{
				index,
				url,
				...(Number.isFinite(frameCount) && frameCount > 0 ? { frameCount } : {}),
			},
		];
	});
	if (!sheets.length) return undefined;
	return {
		state: "ready",
		sourceId: typeof nested.sourceId === "string" ? nested.sourceId : sourceId,
		frameWidth: numberValue(nested.frameWidth ?? nested.width),
		frameHeight: numberValue(nested.frameHeight ?? nested.height),
		intervalSeconds: numberValue(nested.intervalSeconds),
		columns: numberValue(nested.columns),
		rows: numberValue(nested.rows),
		frameCount: numberValue(nested.frameCount),
		sheets,
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function numberValue(value: unknown) {
	const number = Number(value);
	return Number.isFinite(number) ? number : undefined;
}

const playbackQualities = [0, 1, 2, 4, 8, 16, 32, 64].map(
	(mbps) => mbps * 1_000_000,
);

export function playbackStreams(
	info: PlaybackInfo,
	trickplay?: Record<string, Record<string, TrickplayInfo>>,
): {
	source: MediaSource | undefined;
	audio: MediaStream[];
	subtitles: MediaStream[];
	lyrics?: MediaStream[];
	qualities: number[];
} {
	const source = info.source;
	const sourceWithTrickplay: MediaSource | undefined = source
		? {
				...source,
				Trickplay: source.Trickplay ?? trickplay?.[source.Id ?? ""],
			}
		: undefined;
	return {
		source: sourceWithTrickplay,
		audio: (source?.MediaStreams ?? []).filter(
			(stream) => stream.Type === "Audio",
		),
		subtitles: (source?.MediaStreams ?? []).filter(
			(stream) => stream.Type === "Subtitle" && stream.Kind !== "lyrics",
		),
		lyrics: (source?.MediaStreams ?? []).filter(
			(stream) => stream.Type === "Subtitle" && stream.Kind === "lyrics",
		),
		qualities: playbackQualities,
	};
}

export function preserveTrickplay(
	source: MediaSource | undefined,
	previousSource: MediaSource | undefined,
) {
	if (
		!source ||
		source.Trickplay ||
		!previousSource?.Trickplay ||
		source.Id !== previousSource.Id
	)
		return source;
	return { ...source, Trickplay: previousSource.Trickplay };
}

export function playbackUrl(source?: MediaSource) {
	const negotiatedUrl = source?.url;
	if (negotiatedUrl) {
		const gatewayUrl = new URL(orchestratorBaseUrl());
		const resolved = new URL(negotiatedUrl, gatewayUrl);
		if (resolved.origin === gatewayUrl.origin) return resolved.toString();
	}
	throw new Error("Canonical playback response did not include a usable URL.");
}

export function playbackUrlWithAccess(source: MediaSource, ticket: string) {
	const negotiatedUrl = source.url;
	if (!negotiatedUrl || !ticket)
		throw new Error("Canonical playback response did not include a usable URL.");
	const gatewayUrl = new URL(orchestratorBaseUrl());
	const resolved = new URL(negotiatedUrl, gatewayUrl);
	if (resolved.origin !== gatewayUrl.origin)
		throw new Error("Canonical playback response did not include a usable URL.");
	resolved.searchParams.set("access", ticket);
	return resolved.toString();
}

export function subtitleUrl(
	session: AuthSession,
	itemId: string,
	source: MediaSource | undefined,
	streamIndex: number,
) {
	const mediaFileId = source?.MediaStreams?.find(
		(entry) => entry.Index === streamIndex && entry.Type === "Subtitle",
	)?.FileId;
	if (!mediaFileId) return "";
	const params = new URLSearchParams();
	addResourceTicket(params, session.token);
	return `${orchestratorBaseUrl()}/api/playback/items/${encodeURIComponent(itemId)}/subtitles/${encodeURIComponent(mediaFileId)}.vtt?${params}`;
}

export interface TrickplayPreview {
	url: string;
	width: number;
	height: number;
	tileIndex: number;
	cellX: number;
	cellY: number;
	columns: number;
	rows: number;
}

export function trickplayPreview(
	session: AuthSession,
	itemId: string,
	source: MediaSource | undefined,
	timeSeconds: number,
): TrickplayPreview | null {
	void session;
	void itemId;
	const entries = Object.entries(source?.Trickplay ?? {}).sort(
		([a], [b]) => Number(b) - Number(a),
	);
	const [width, info] = entries[0] ?? [];
	if (!width || !info) return null;
	const details = info as TrickplayInfo & {
		width?: number;
		height?: number;
		tileWidth?: number;
		tileHeight?: number;
		interval?: number;
	};
	const thumbnailWidth =
		details.frameWidth ?? details.Width ?? details.width ?? Number(width);
	const thumbnailHeight =
		details.frameHeight ??
		details.Height ??
		details.height ??
		Math.round((thumbnailWidth * 9) / 16);
	const columns =
		details.columns ?? details.TileWidth ?? details.tileWidth ?? 10;
	const rows = details.rows ?? details.TileHeight ?? details.tileHeight ?? 10;
	const intervalSeconds =
		details.intervalSeconds ??
		(details.Interval ?? details.interval ?? 0) / 1_000;
	const frameCount = details.frameCount ?? details.ThumbnailCount ?? 0;
	if (
		![
			thumbnailWidth,
			thumbnailHeight,
			columns,
			rows,
			intervalSeconds,
			frameCount,
		].every(Number.isFinite)
	)
		return null;
	if (
		thumbnailWidth <= 0 ||
		thumbnailHeight <= 0 ||
		columns <= 0 ||
		rows <= 0 ||
		intervalSeconds <= 0 ||
		frameCount <= 0
	)
		return null;
	const thumbnail = Math.max(0, Math.floor(timeSeconds / intervalSeconds));
	if (thumbnail >= frameCount) return null;
	const tileSize = columns * rows;
	const tileIndex = Math.floor(thumbnail / tileSize);
	const tileOffset = thumbnail % tileSize;
	const sheet = details.sheets?.find((entry) => entry.index === tileIndex);
	if (!sheet?.url) return null;
	return {
		url: sheet.url,
		width: thumbnailWidth,
		height: thumbnailHeight,
		tileIndex,
		cellX: tileOffset % columns,
		cellY: Math.floor(tileOffset / columns),
		columns,
		rows,
	};
}

export async function reportPlayback(
	session: AuthSession,
	itemId: string,
	positionSeconds: number,
	isPaused: boolean,
	durationSeconds?: number,
) {
	void isPaused;
	await catalogRequest(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/progress`,
		{
			method: "PATCH",
			keepalive: true,
			body: JSON.stringify({
				positionSeconds: Math.max(0, positionSeconds),
				...(durationSeconds != null &&
				Number.isFinite(durationSeconds) &&
				durationSeconds > 0
					? { durationSeconds }
					: {}),
			}),
		},
	);
	clearMediaClientCache({ rootEntityId: itemId });
}

export async function recordAudioPlayStart(
	session: AuthSession,
	itemId: string,
	playbackInstanceId: string,
) {
	const result = await catalogRequest(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/play-start`,
		{
			method: "POST",
			body: JSON.stringify({ playbackInstanceId }),
		},
	);
	clearMediaClientCache({ rootEntityId: itemId });
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent("zenstream:catalog-changed", {
				detail: {
					type: "catalog.changed",
					reason: "refresh",
					rootEntityId: itemId,
				},
			}),
		);
	}
	return result;
}

export async function clearWatchHistory(session: AuthSession): Promise<void> {
	await catalogRequest<null>(session, "/api/account/watch-history", {
		method: "DELETE",
	});
	clearMediaClientCache();
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent("zenstream:catalog-changed", {
				detail: { type: "catalog.changed", reason: "refresh", rootEntityId: null },
			}),
		);
	}
}

export async function getPlaybackMarkers(
	session: AuthSession,
	itemId: string,
	sourceId?: string,
	signal?: AbortSignal,
): Promise<{ intro?: PlaybackMarker; outro?: PlaybackMarker } | null> {
	const query = sourceId ? `?sourceId=${encodeURIComponent(sourceId)}` : "";
	const value = await catalogRequest(
		session,
		`/api/playback/items/${encodeURIComponent(itemId)}/segments${query}`,
		{ signal },
	);
	const segments = Array.isArray((value as { segments?: unknown }).segments)
		? (value as { segments: Array<Record<string, unknown>> }).segments
		: [];
	const marker = (type: "intro" | "outro") => {
		const match = segments.find(
			(segment) => String(segment.type).toLowerCase() === type,
		);
		return match ? toMarker(match.startSeconds, match.endSeconds) : undefined;
	};
	const intro = marker("intro");
	const outro = marker("outro");
	return intro || outro ? { intro, outro } : null;
}

function toMarker(start: unknown, end: unknown): PlaybackMarker | undefined {
	if (typeof start !== "number" || typeof end !== "number" || end <= start)
		return undefined;
	return {
		start: start > 1_000_000 ? start / 10_000_000 : start,
		end: end > 1_000_000 ? end / 10_000_000 : end,
	};
}

export function getHeroTrailer(
	session: AuthSession,
	item: MediaItem,
): Promise<HeroTrailer | null> {
	const cacheKey = `${orchestratorBaseUrl()}:${session.userId}:${item.Id}`;
	const cached = heroTrailerCache.get(cacheKey);
	if (cached) return cached;

	const pending = resolveHeroTrailer(session, item).catch((error) => {
		heroTrailerCache.delete(cacheKey);
		throw error;
	});
	heroTrailerCache.set(cacheKey, pending);
	return pending;
}

async function resolveHeroTrailer(
	session: AuthSession,
	item: MediaItem,
): Promise<HeroTrailer | null> {
	const listedRemoteTrailer = item.RemoteTrailers?.map((trailer) =>
		youtubeVideoId(trailer.Url),
	).find(Boolean);

	if (listedRemoteTrailer) {
		return {
			kind: "youtube",
			url: `https://www.youtube.com/embed/${listedRemoteTrailer}`,
			videoId: listedRemoteTrailer,
		};
	}

	const detailedItem = await getItem(session, item.Id);
	const detailedRemoteTrailer = detailedItem.RemoteTrailers?.map((trailer) =>
		youtubeVideoId(trailer.Url),
	).find(Boolean);
	if (detailedRemoteTrailer) {
		return {
			kind: "youtube",
			url: `https://www.youtube.com/embed/${detailedRemoteTrailer}`,
			videoId: detailedRemoteTrailer,
		};
	}

	return null;
}

export function youtubeVideoId(url?: string) {
	if (!url) return null;

	try {
		const parsed = new URL(url);
		const hostname = parsed.hostname.replace(/^www\./, "");
		if (hostname === "youtu.be") return parsed.pathname.split("/")[1] || null;
		if (hostname !== "youtube.com" && hostname !== "m.youtube.com") return null;
		if (parsed.pathname === "/watch") return parsed.searchParams.get("v");
		if (
			parsed.pathname.startsWith("/embed/") ||
			parsed.pathname.startsWith("/shorts/")
		) {
			return parsed.pathname.split("/")[2] || null;
		}
	} catch {
		return null;
	}

	return null;
}

export function getSeasons(session: AuthSession, seriesId: string) {
	return getItem(session, seriesId).then((item) => getChildren(session, item));
}

export function getEpisodes(
	session: AuthSession,
	seriesId: string,
	seasonId: string,
) {
	void seriesId;
	return getItem(session, seasonId).then((item) =>
		getChildren(session, item, "full"),
	);
}

/** Loads every episode in display order so series playback can resume at the first unwatched item. */
export function getSeriesEpisodes(session: AuthSession, seriesId: string) {
	return getSeasons(session, seriesId).then(async (seasons) =>
		(
			await Promise.all(seasons.map((season) => getChildren(session, season)))
		).flat(),
	);
}

export function getSimilarItems(session: AuthSession, itemId: string) {
	return catalogRequest<{ items: CatalogItem[] }>(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/similar?view=card`,
	).then((result) => result.items.map(toMediaItem));
}

async function getChildren(
	session: AuthSession,
	parent: MediaItem,
	view: "card" | "full" = "card",
) {
	if (session.downloads) return session.downloads.child(parent.Id);
	if (!parent.LibraryId) return [];
	const pageSize = 100;
	const items: CatalogItem[] = [];
	for (let page = 1; ; page += 1) {
		const params = new URLSearchParams({
			libraryId: parent.LibraryId,
			parentId: parent.Id,
			page: String(page),
			pageSize: String(pageSize),
			view,
		});
		const result = await catalogRequest<{
			items: CatalogItem[];
			total?: number;
		}>(session, `/api/catalog/items?${params}`);
		items.push(...result.items);

		if (result.total !== undefined) {
			if (items.length >= result.total) break;
		} else if (result.items.length < pageSize) {
			break;
		}
		if (result.items.length === 0) break;
	}
	return items.map(toMediaItem);
}

/** Save a title change through the active catalogue's storage. */
async function setCatalogItemState(
	session: AuthSession,
	itemId: string,
	state: import("@/lib/desktop-downloads").DesktopItemState,
) {
	if (session.downloads) {
		if (!session.downloads.setItemState)
			throw new Error("Offline item changes require an updated Desktop app.");
		await session.downloads.setItemState(itemId, state);
		return;
	}
	await catalogRequest(
		session,
		`/api/catalog/items/${encodeURIComponent(itemId)}/state`,
		{
			method: "PATCH",
			body: JSON.stringify(state),
		},
	);
	clearMediaClientCache();
}

export async function setFavorite(
	session: AuthSession,
	itemId: string,
	favorite: boolean,
) {
	await setCatalogItemState(session, itemId, { favorite });
}

export async function setPlayed(
	session: AuthSession,
	itemId: string,
	played: boolean,
) {
	await setCatalogItemState(session, itemId, { played });
}

export async function setFollowing(
	session: AuthSession,
	itemId: string,
	following: boolean,
) {
	await setCatalogItemState(session, itemId, { following });
}

export function landscapeImageUrl(item: MediaItem) {
	return landscapeImage(item)?.src ?? null;
}

export function landscapeImage(item: MediaItem) {
	return imageData(
		item,
		item.Type === "Episode" ? "Primary" : "Backdrop",
		400,
		225,
	);
}

export function heroImageUrl(item: MediaItem) {
	return heroImage(item)?.src ?? null;
}

export function heroImage(item: MediaItem) {
	return imageData(item, "Backdrop", 1600, 900);
}

export function posterImageUrl(item: MediaItem) {
	return posterImage(item)?.src ?? null;
}

export function posterImage(item: MediaItem) {
	return imageData(item, "Primary", 280, 420);
}

export function seriesPosterImageUrl(item: MediaItem) {
	return seriesPosterImage(item)?.src ?? null;
}

export function seriesPosterImage(item: MediaItem) {
	if (item.Type !== "Episode") {
		if (!item.ImageTags?.Primary && item.PrimaryArtworkFallback) {
			return seriesPosterImage(item.PrimaryArtworkFallback);
		}
		return posterImage(item);
	}
	if (!item.SeriesId || !item.SeriesPrimaryImageTag) return null;
	return imageData(
		{
			...item,
			Id: item.SeriesId,
			ImageTags: { Primary: item.SeriesPrimaryImageTag },
			ImageBlurHashes: {
				...item.ImageBlurHashes,
				Primary: item.SeriesPrimaryImageBlurHash
					? { [item.SeriesPrimaryImageTag]: item.SeriesPrimaryImageBlurHash }
					: undefined,
			},
		},
		"Primary",
		280,
		420,
	);
}

/** Uses release artwork for tracks that do not have their own primary image. */
export function withPrimaryArtworkFallback(
	item: MediaItem,
	fallback: MediaItem,
): MediaItem {
	if (
		item.ImageTags?.Primary ||
		item.PrimaryArtworkFallback ||
		!fallback.ImageTags?.Primary
	) {
		return item;
	}
	return {
		...item,
		PrimaryArtworkFallback: fallback,
	};
}

export function titleLogoImageUrl(item: MediaItem) {
	return titleLogoImage(item)?.src ?? null;
}

export function titleLogoImage(item: MediaItem) {
	return imageData(item, "Logo", 680, 300);
}

export function userImageUrl(
	userId: string,
	avatarVersion?: string | null,
): string | null {
	if (!userId || avatarVersion === null) return null;
	const url = new URL(
		`/api/users/${encodeURIComponent(userId)}/avatar`,
		orchestratorBaseUrl(),
	);
	if (avatarVersion) url.searchParams.set("v", avatarVersion);
	addResourceTicket(url.searchParams);
	return url.toString();
}

export function userInitial(username?: string | null) {
	return Array.from(username?.trim() ?? "")[0]?.toLocaleUpperCase() ?? "?";
}

export function personImageUrl(person: MediaPerson) {
	return personImage(person);
}

/** Resolves an authenticated catalog artwork URL returned by the Orchestrator. */
export function catalogImage(
	tag: string | null | undefined,
	blurHash?: string | null,
): MediaImage | null {
	if (!tag) return null;
	const src = artworkImageUrl(tag);
	return src ? { src, blurHash: blurHash ?? undefined } : null;
}

export function personImage(person: MediaPerson) {
	const tag = person.PrimaryImageTag;
	if (!tag) return null;
	const src = artworkImageUrl(tag);
	return src
		? {
				src,
				blurHash: person.ImageBlurHashes?.Primary?.[tag],
			}
		: null;
}

function imageData(
	item: MediaItem,
	imageType: ArtworkType,
	width: number,
	height: number,
) {
	const local =
		imageType === "Backdrop" ? item.LocalBackdrop : item.LocalArtwork;
	if (imageType !== "Logo" && local?.startsWith("zenstream-local://downloads/"))
		return { src: local, width, height, blurHash: undefined };
	const tag =
		imageType === "Backdrop"
			? item.BackdropImageTags?.[0]
			: item.ImageTags?.[imageType];
	if (!tag) return null;
	if (tag.startsWith("/api/")) {
		const src = artworkImageUrl(tag);
		if (!src) return null;
		return {
			src,
			blurHash:
				imageType === "Logo" ? undefined : item.ImageBlurHashes?.[imageType]?.[tag],
			width,
			height,
		};
	}
	return null;
}

function artworkImageUrl(tag: string) {
	if (!tag.startsWith("/api/catalog/items/")) return null;
	const url = new URL(tag, orchestratorBaseUrl());
	if (!isCatalogArtworkPath(url.pathname)) return null;
	if (
		artworkTicket &&
		artworkTicket.sessionKey === resourceSessionKey(getAuthSession()) &&
		artworkTicket.expiresAt > Date.now()
	) {
		url.searchParams.delete("access");
		url.searchParams.set("access", artworkTicket.value);
	}
	return url.toString();
}

function isCatalogArtworkPath(pathname: string) {
	return /^\/api\/catalog\/items\/[^/]+\/(?:images\/(?:Primary|Backdrop|Logo|Banner)|people\/[^/]+\/image)$/.test(
		pathname,
	);
}
