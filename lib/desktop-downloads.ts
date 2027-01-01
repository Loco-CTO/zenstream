export type DownloadState =
	"queued" | "preparing" | "downloading" | "paused" | "failed" | "saved";
export type DownloadQuality = "original" | "video-720p" | "video-1080p";

type DownloadDisplayDetails = {
	year?: number | null;
	duration?: number;
	releaseDate?: string;
	genres?: string[];
	communityRating?: number;
	officialRating?: string;
};

export interface DownloadEntry extends DownloadDisplayDetails {
	id: string;
	itemId: string;
	title: string;
	type: "Movie" | "Episode" | "Audio" | "MusicAlbum";
	parentId: string;
	libraryId?: string;
	libraryName?: string;
	originalTitle?: string;
	artist?: string;
	artistId?: string;
	lastPlayedAt?: string;
	favorite?: boolean;
	following?: boolean;
	parentTitle: string;
	parentOverview?: string;
	parentYear?: number;
	parentDetails?: DownloadDisplayDetails;
	overview: string;
	year: number | null;
	seasonId?: string;
	seasonName?: string;
	disc?: number;
	season: number | null;
	index: number | null;
	status: DownloadState;
	preparationStage?: "request" | "server-queue" | "server" | "ready" | null;
	quality: string;
	total: number;
	received: number;
	bytesPerSecond?: number;
	resumeAt: number;
	completed?: boolean;
	duration?: number;
	error?: string | null;
	errorCode?: "integrity" | null;
	url: string | null;
	artwork: string | null;
	backdrop?: string | null;
	parentArtwork?: string | null;
	parentBackdrop?: string | null;
	seasonArtwork?: string | null;
	subtitles: Array<{ url: string; label: string; language: string }>;
}

export type DesktopPreferences = {
	background: boolean;
	discord: boolean;
	discordId: string;
};
export type StoragePreferences = {
	limitBytes: number;
	autoDownload: boolean;
	ahead: number;
};
export type DesktopItemState = {
	played?: boolean;
	favorite?: boolean;
	following?: boolean;
};
export interface DownloadSnapshot {
	handoverPending?: boolean;
	storage?: StoragePreferences & {
		folder: string;
		usedBytes: number;
		moving?: boolean;
		freeBytes: number | null;
	};
	profile: string | null;
	accountId?: string;
	pendingSync?: number;
	itemStates?: Record<string, DesktopItemState>;
	lists?: {
		libraries?: { id: string; name: string; type: string }[];
		nextUp?: string[];
		watchlist?: string[];
		playlists?: Array<{ id: string; name: string; ids: string[] }>;
	} | null;
	offline: boolean;
	unavailable?: boolean;
	serverAvailable?: boolean;
	reconnectIssue?: "unavailable" | "authentication" | "identity" | null;
	connected: boolean;
	authenticated: boolean;
	authenticationPending?: number;
	quality: DownloadQuality;
	entries: DownloadEntry[];
	followedSeries: Array<{ id: string; title: string }>;
}

export interface DesktopAppScaleSnapshot {
	percentage: number;
	options: number[];
}

export interface DesktopAppScaling {
	get(): Promise<DesktopAppScaleSnapshot>;
	set(percentage: number): Promise<void>;
	onChange(listener: (state: DesktopAppScaleSnapshot) => void): () => void;
}

export interface DesktopUpdatePreferences {
	channel: "stable" | "preview";
	startup: boolean;
	canInstall: boolean;
	error?: "space";
	status?:
		| "idle"
		| "checking"
		| "current"
		| "available"
		| "downloading"
		| "ready"
		| "installing"
		| "check-failed"
		| "download-failed"
		| "install-failed";
	available?: string | null;
	received?: number;
	total?: number | null;
}

export interface DesktopDownloads {
	signIn?(username: string, password: string): Promise<boolean>;
	pendingSignIn?(): Promise<{
		accountId: string;
		username: string;
		nonce: string;
	} | null>;
	acknowledgeSignIn?(nonce: string): Promise<void>;
	diagnostics?: {
		state(verbose?: boolean): Promise<DesktopDiagnosticsState>;
		open(): Promise<void>;
		export(): Promise<boolean>;
		report(
			event: DesktopPlaybackDiagnostic,
			reason?: "media-ended" | "player-closed" | "media-error",
		): void;
	};
	updatePreferences?: {
		check?(): Promise<DesktopUpdatePreferences>;
		download?(): Promise<DesktopUpdatePreferences>;
		cancel?(): Promise<DesktopUpdatePreferences>;
		apply?(): Promise<DesktopUpdatePreferences>;
		snapshot(): Promise<DesktopUpdatePreferences>;
		configure(
			value: Pick<DesktopUpdatePreferences, "channel" | "startup">,
		): Promise<DesktopUpdatePreferences>;
	};
	build?: {
		desktopVersion: string;
		platform?: string;
		desktopSha?: string;
		webVersion?: string;
		webSha?: string;
		channel?: "stable" | "preview";
	};
	resolveDeviceId?(rendererId: string): Promise<string>;
	appScaling?: DesktopAppScaling;
	preferences?(patch?: Partial<DesktopPreferences>): Promise<DesktopPreferences>;
	storage?(patch: Partial<StoragePreferences>): Promise<void>;
	folder?(locale: string): Promise<void>;
	serverAddress(): Promise<string | null>;
	serverProfiles?(): Promise<{ address: string; name: string }[]>;
	forgetServer?(address: string): Promise<void>;
	connectServer(address: string, name?: string): Promise<{ error?: string }>;
	snapshot(): Promise<DownloadSnapshot>;
	enqueue(
		items:
			import("@/lib/media-api").MediaItem | import("@/lib/media-api").MediaItem[],
	): Promise<void>;
	followSeries(id: string, enabled: boolean): Promise<void>;
	setItemState?(id: string, state: DesktopItemState): Promise<void>;
	action(id: string, action: "pause" | "retry" | "remove"): Promise<void>;
	removeAll?(accountId: string): Promise<void>;
	checkpoint(
		id: string,
		position: number,
		duration: number,
		complete: boolean,
	): Promise<void>;
	settings(quality: DownloadQuality): Promise<void>;
	offline(enabled: boolean): Promise<void>;
	expireAuthentication?(accountId: string): Promise<void>;
	onInventoryError?(
		callback: (detail?: { preserve: boolean }) => void,
	): () => void;
	prepareLogout?(): Promise<void>;
	lock(): Promise<void>;
	onChange(callback: (snapshot: DownloadSnapshot) => void): () => void;
}

export type DesktopDiagnosticsState = {
	desktopVersion: string | null;
	webVersion: string | null;
	verbose: boolean;
};

export type DesktopPlaybackDiagnostic =
	| "local.video-started"
	| "local.video-stopped"
	| "local.video-interrupted"
	| "local.music-started"
	| "local.music-stopped"
	| "local.music-interrupted";

declare global {
	interface Window {
		zenstreamDesktop?: DesktopDownloads & {
			movePictureInPicture?: (
				start: boolean,
				offsetX: number,
				offsetY: number,
			) => void;
			playback?: import("@/lib/desktop-playback").DesktopPlayback;
		};
	}
}

export const downloadSettingsHref = "/settings?tab=downloads";
export function downloadSize(bytes: number, locale: string) {
	const [unit, divisor] =
		bytes >= 1_000_000_000
			? ["gigabyte", 1_000_000_000]
			: bytes >= 1_000_000
				? ["megabyte", 1_000_000]
				: ["kilobyte", 1_000];
	return new Intl.NumberFormat(locale, {
		style: "unit",
		unit,
		maximumFractionDigits: divisor === 1_000 ? 0 : 1,
	}).format(
		bytes > 0 ? Math.max(divisor === 1_000 ? 1 : 0, bytes / divisor) : 0,
	);
}
