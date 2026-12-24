"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	Bookmark,
	Check,
	ChevronLeft,
	Heart,
	Play,
	Search,
	Share2,
	Star,
} from "lucide-react";
import {
	getPlaybackSource,
	waitForStoredDetailTracks,
	getEpisodes,
	getInitialSeason,
	heroImage,
	landscapeImage,
	personImage,
	posterImage,
	setFavorite,
	setFollowing,
	setPlayed,
	titleLogoImage,
	playbackStreams,
	type DetailData,
	type MediaItem,
} from "@/lib/media-api";
import type { AuthSession } from "@/lib/session";
import { releaseDateLabel, runtimeLabel, progressPercent } from "@/lib/media";
import { useI18n } from "@/lib/i18n";
import {
	cachedPlaybackPreference,
	getPlaybackPreference,
	type PlaybackPreference,
} from "@/lib/preferences";
import {
	preferredSubtitleIndex,
	preferredTrackIndex,
} from "@/lib/playback-preferences";
import { useProgress } from "@/components/status/progress-indicator";
import { PrimaryActionButton } from "@/components/ui/primary-action-button";
import {
	useDetailDownload,
	type DownloadSelection,
} from "@/components/desktop/detail-download";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import { DetailActionsMenu } from "@/components/ui/detail-actions-menu";
import { HorizontalScroller } from "@/components/ui/horizontal-scroller";
import {
	MEDIA_CARD_IMAGE_CLASS,
	MediaCardOverlay,
	PosterCard,
	WatchedIndicator,
	WatchProgress,
} from "@/components/home/media-card";
import { Dropdown, type DropdownOption } from "@/components/ui/dropdown";
import { BlurHashImage } from "@/components/ui/blurhash-image";
import { BazarrSubtitles } from "@/components/ui/bazarr-subtitles";
import { ExpandableDescription } from "@/components/ui/expandable-description";
import {
	CopyShareLinkButton,
	copyCurrentShareLink,
} from "@/components/ui/copy-share-link-button";
import {
	HoverPreviewVideo,
	useHoverPreview,
} from "@/components/ui/hover-preview";
import { useSyncplay, type SyncplayGroup } from "@/lib/syncplay";
import {
	resolvePlaybackTarget,
	syncplayMediaStartCommand as mediaStartCommand,
} from "@/lib/syncplay-playback";

type TrackChoice = { audio?: number | string; subtitle?: number | null };

function useLocalOverride<T>(initialValue: T) {
	const [override, setOverride] = useState<{
		source: T;
		value: T;
	} | null>(null);
	const value =
		override?.source === initialValue ? override.value : initialValue;
	const setValue = useCallback(
		(next: T | ((current: T) => T)) => {
			setOverride((currentOverride) => {
				const currentValue =
					currentOverride?.source === initialValue
						? currentOverride.value
						: initialValue;
				return {
					source: initialValue,
					value:
						typeof next === "function"
							? (next as (current: T) => T)(currentValue)
							: next,
				};
			});
		},
		[initialValue],
	);
	return [value, setValue] as const;
}

export function playbackPath(itemId: string, tracks: TrackChoice = {}) {
	const params = new URLSearchParams();
	if (tracks.audio != null) params.set("audio", String(tracks.audio));
	if (tracks.subtitle === null) params.set("subtitle", "off");
	else if (tracks.subtitle != null)
		params.set("subtitle", String(tracks.subtitle));
	const query = params.toString();
	return `/play/${encodeURIComponent(itemId)}${query ? `?${query}` : ""}`;
}

export function syncplayMediaStartCommand(
	active: SyncplayGroup | null,
	canControl: boolean,
	itemId: string,
) {
	if (!active || !canControl) return null;
	return mediaStartCommand(itemId);
}

export function DetailPage(props: {
	initialData: DetailData;
	session: AuthSession;
}) {
	return <ItemDetail key={props.initialData.item.Id} {...props} />;
}

function ItemDetail({
	initialData,
	session,
}: {
	initialData: DetailData;
	session: AuthSession;
}) {
	const { t, locale } = useI18n();
	const router = useRouter();
	const { start } = useProgress();
	const [item, setItem] = useLocalOverride(initialData.item);
	const [episodes, setEpisodes] = useLocalOverride(initialData.episodes);
	const [seasonId, setSeasonId] = useLocalOverride(
		getInitialSeason(
			initialData.item,
			initialData.seasons,
			getRequestedSeasonId(),
		)?.Id ?? "",
	);
	const [mutationError, setMutationError] = useState("");
	const [seasonLoading, setSeasonLoading] = useState(false);
	const [fallback, setFallback] = useState<DetailData["playbackSource"]>();
	const [preference, setPreference] = useState<PlaybackPreference | undefined>(
		() => cachedPlaybackPreference(session),
	);
	const [trackError, setTrackError] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [selection, setSelection] = useState<{
		source: DetailData["playbackSource"];
		tracks: TrackChoice;
	}>();
	const [subtitleDownloaderAvailable, setSubtitleDownloaderAvailable] =
		useState(false);
	const [subtitleDownloaderOpen, setSubtitleDownloaderOpen] = useState(false);
	const { active, canControl, command } = useSyncplay();
	const isEpisode = item.Type === "Episode";
	const isSeries = item.Type === "Series";
	const desktop = useDesktopDownloads();
	const download = useDetailDownload(
		isSeries
			? {
					label: "downloadSeriesAction",
					seriesId: item.Id,
				}
			: item.Type === "Movie" || isEpisode
				? {
						label: isEpisode ? "downloadEpisodeAction" : "downloadMovieAction",
						item,
					}
				: undefined,
	);
	const isFollowable = item.Type === "Movie" || item.Type === "Series";
	const hasTrackSelection = item.Type === "Movie" || isEpisode;
	const canFetchTrackDetails = hasTrackSelection && !session.downloads;
	const seriesId = isEpisode ? item.SeriesId : item.Id;
	const background =
		heroImage(item) ??
		(isEpisode && initialData.backgroundItem
			? heroImage(initialData.backgroundItem)
			: null);
	const titleLogo = titleLogoImage(item);
	const returnTitle = isEpisode
		? (initialData.backgroundItem?.Name ?? item.SeriesName ?? t("back"))
		: t("back");
	const structuredCredits =
		item.People?.some((person) => person.CreditType) ?? false;
	const cast = structuredCredits
		? (item.People?.filter((person) => person.CreditType === "cast") ?? [])
		: (item.People ?? []);
	const crew = structuredCredits
		? (item.People?.filter((person) => person.CreditType === "crew") ?? [])
		: [];
	const source = initialData.playbackSource ?? fallback;
	const currentTrackChoices = useMemo(
		() => (source ? playbackStreams({ source }) : undefined),
		[source],
	);
	const selectedTracks = useMemo<TrackChoice>(() => {
		if (selection && selection.source === source) return selection.tracks;
		if (!currentTrackChoices || !preference) return {};
		return {
			audio: preferredTrackIndex(
				currentTrackChoices.audio,
				preference.audioLanguage,
			),
			subtitle: preferredSubtitleIndex(
				currentTrackChoices.subtitles,
				preference.subtitleLanguage,
			),
		};
	}, [selection, source, currentTrackChoices, preference]);

	useEffect(() => {
		if (!canFetchTrackDetails) return;
		const controller = new AbortController();
		const { signal } = controller;
		const failed = () => {
			if (!signal.aborted) setTrackError(true);
		};
		if (!initialData.playbackSource) {
			const tracks =
				initialData.playbackSourcePending && attempt === 0
					? waitForStoredDetailTracks(session, item.Id, signal)
					: getPlaybackSource(session, item.Id, signal);
			void tracks.then((value) => {
				if (!signal.aborted) setFallback(value);
			}, failed);
		}
		return () => controller.abort();
	}, [
		canFetchTrackDetails,
		initialData.playbackSource,
		initialData.playbackSourcePending,
		item.Id,
		session,
		attempt,
	]);

	useEffect(() => {
		if (!canFetchTrackDetails) return;
		const controller = new AbortController();
		const { signal } = controller;
		void getPlaybackPreference(session).then(
			(value) => {
				if (!signal.aborted) setPreference(value);
			},
			() => {
				if (!signal.aborted) setTrackError(true);
			},
		);
		return () => controller.abort();
	}, [canFetchTrackDetails, session, attempt]);
	function goBack() {
		if (isEpisode && seriesId) {
			const season = item.SeasonId ?? "";
			router.replace(
				`/show/${encodeURIComponent(seriesId)}${season ? `?seasonId=${encodeURIComponent(season)}` : ""}`,
			);
			return;
		}
		if (window.history.length > 1) {
			router.back();
			return;
		}
		router.push("/");
	}

	async function selectSeason(nextSeasonId: string) {
		if (!seriesId || nextSeasonId === seasonId) return;
		const previous = seasonId;
		setSeasonId(nextSeasonId);
		setRequestedSeasonId(nextSeasonId);
		setSeasonLoading(true);
		const finish = start();
		try {
			setEpisodes(await getEpisodes(session, seriesId, nextSeasonId));
		} catch {
			setSeasonId(previous);
			setRequestedSeasonId(previous);
			setMutationError(t("detailLoadFailed"));
		} finally {
			setSeasonLoading(false);
			finish();
		}
	}

	async function toggleFavorite() {
		const previous = Boolean(item.UserData?.IsFavorite);
		setItem(updateUserData(item, { IsFavorite: !previous }));
		setMutationError("");
		const finish = start();
		try {
			await setFavorite(session, item.Id, !previous);
		} catch {
			setItem(updateUserData(item, { IsFavorite: previous }));
			setMutationError(t("detailLoadFailed"));
		} finally {
			finish();
		}
	}

	async function togglePlayed() {
		const previous = Boolean(item.UserData?.Played);
		setItem(updateUserData(item, { Played: !previous }));
		setMutationError("");
		const finish = start();
		try {
			await setPlayed(session, item.Id, !previous);
		} catch {
			setItem(updateUserData(item, { Played: previous }));
			setMutationError(t("detailLoadFailed"));
		} finally {
			finish();
		}
	}

	async function toggleFollowing() {
		const previous = Boolean(item.UserData?.IsFollowing);
		setItem(updateUserData(item, { IsFollowing: !previous }));
		setMutationError("");
		const finish = start();
		try {
			await setFollowing(session, item.Id, !previous);
		} catch {
			setItem(updateUserData(item, { IsFollowing: previous }));
			setMutationError(t("detailLoadFailed"));
		} finally {
			finish();
		}
	}

	const startPlayback = useCallback(async () => {
		setMutationError("");
		let target = item;
		if (isSeries) {
			const finish = start();
			try {
				const resolved = await resolvePlaybackTarget(session, item);
				if (!resolved) return;
				target = resolved;
				setItem(target);
			} catch {
				setMutationError(t("detailLoadFailed"));
				return;
			} finally {
				finish();
			}
		}
		// Send the media transition before navigating away. The route transition can
		// briefly tear down the current page; if navigation happens first, the host
		// socket may be treated as disconnected before the room receives the media
		// command.
		const mediaCommand = syncplayMediaStartCommand(active, canControl, target.Id);
		if (mediaCommand) {
			try {
				// Complete the host's media transition before leaving this route. The
				// provider announces immediately, but awaiting the request prevents the
				// navigation from racing the command transport.
				await command(mediaCommand);
			} catch {
				setMutationError("Playback could not be loaded.");
				return;
			}
		}
		router.push(
			playbackPath(target.Id, target.Id === item.Id ? selectedTracks : undefined),
		);
	}, [
		active,
		canControl,
		command,
		isSeries,
		item,
		router,
		selectedTracks,
		session,
		setItem,
		start,
		t,
	]);

	return (
		<>
			<main className="min-h-screen pb-24">
				<section className="relative h-[clamp(24rem,62svh,35rem)] overflow-hidden md:h-[min(70vh,560px)]">
					{background && (
						<BlurHashImage
							image={background}
							alt=""
							sizes="100vw"
							className="absolute inset-0 h-full w-full object-cover brightness-[.42]"
						/>
					)}
					<div className="absolute inset-0 bg-gradient-to-t from-[var(--c-hero-bottom)] via-[var(--c-hero-btm-mid)] to-transparent" />
					<div className="absolute inset-0 bg-[linear-gradient(105deg,var(--c-hero-side)_0%,var(--c-hero-side-mid)_35%,transparent_68%)]" />
					<button
						type="button"
						onClick={goBack}
						aria-label={t("back")}
						className="absolute left-4 top-[calc(4rem+env(safe-area-inset-top))] flex items-center gap-1 rounded-md px-2 py-2 text-xs uppercase tracking-wider text-white/60 hover:text-white sm:left-5 md:left-8 md:top-20"
					>
						<ChevronLeft className="h-4 w-4 icon-muted" />
						{returnTitle}
					</button>
					<div className="absolute bottom-6 left-4 right-4 flex items-end gap-3 sm:left-6 sm:right-6 md:bottom-8 md:left-14 md:right-14 md:gap-6">
						<DetailArtwork item={item} episode={isEpisode} />
						<div className="min-w-0 flex-1">
							{isEpisode && (
								<p className="mb-2 text-xs uppercase tracking-[.18em] text-white/40">
									{t("season")} {item.ParentIndexNumber ?? 0} · {t("episodesLabel")}{" "}
									{item.IndexNumber ?? 0}
								</p>
							)}
							<h1 className="mb-3 text-[clamp(2rem,5vw,3.5rem)] font-black leading-none tracking-normal text-white">
								{titleLogo ? (
									<BlurHashImage
										image={titleLogo}
										alt={item.Name}
										fill={false}
										sizes="(max-width: 768px) 80vw, 32rem"
										className="max-h-24 max-w-full object-contain object-left md:max-h-32"
									/>
								) : (
									item.Name
								)}
							</h1>
							<Metadata item={item} locale={locale} />
							{isEpisode && item.Overview && (
								<ExpandableDescription
									description={item.Overview}
									className="mt-4 max-w-2xl text-sm leading-relaxed text-white/45"
								/>
							)}
						</div>
					</div>
				</section>

				<div className="space-y-8 px-4 pt-5 sm:px-6 sm:pt-6 md:space-y-9 md:px-14">
					<div className="space-y-3">
						<div className="mb-6 flex flex-wrap items-center gap-2 sm:gap-3 md:mb-8">
							<PrimaryActionButton onClick={startPlayback}>
								<Play className="h-4 w-4 fill-black text-black" />
								{t("play")}
							</PrimaryActionButton>
							{!desktop && (
								<ActionButton
									active={Boolean(item.UserData?.Played)}
									label={t(item.UserData?.Played ? "markUnwatched" : "markWatched")}
									onClick={togglePlayed}
									icon={<Check className="h-4 w-4" />}
								/>
							)}
							<ActionButton
								active={Boolean(item.UserData?.IsFavorite)}
								label={t(item.UserData?.IsFavorite ? "removeFavorite" : "addFavorite")}
								onClick={toggleFavorite}
								icon={
									<Heart
										className={`h-4 w-4 ${item.UserData?.IsFavorite ? "fill-violet-300" : ""}`}
									/>
								}
							/>
							{isFollowable && (
								<ActionButton
									active={Boolean(item.UserData?.IsFollowing)}
									label={t(item.UserData?.IsFollowing ? "unfollow" : "follow")}
									onClick={toggleFollowing}
									icon={
										<Bookmark
											className={`h-4 w-4 ${item.UserData?.IsFollowing ? "fill-violet-300" : ""}`}
										/>
									}
								/>
							)}
							{desktop ? (
								<DetailActionsMenu
									actions={[
										download.action,
										{
											id: "watched",
											label: t(item.UserData?.Played ? "markUnwatched" : "markWatched"),
											icon: <Check />,
											onSelect: () => void togglePlayed(),
										},
										{
											id: "share",
											label: t("copyShareLink"),
											icon: <Share2 />,
											onSelect: () =>
												void copyCurrentShareLink().then(
													() => desktop.notify("linkCopied"),
													() => desktop.notify("copyLinkFailed", true),
												),
										},
									]}
								/>
							) : (
								<CopyShareLinkButton />
							)}
						</div>
						{canFetchTrackDetails &&
						(trackError ||
							(!source && initialData.playbackSourcePending && !attempt)) ? (
							<p
								role="status"
								className={
									trackError ? "text-xs text-red-300" : "text-xs text-white/60"
								}
							>
								{t(trackError ? "detailTracksFailed" : "detailTracksPending")}{" "}
								<button
									type="button"
									className="underline"
									onClick={() => {
										setTrackError(false);
										setAttempt((value) => value + 1);
									}}
								>
									{t("retry")}
								</button>
							</p>
						) : canFetchTrackDetails && !source ? (
							<p role="status" className="text-xs text-white/60">
								{t("loading")}
							</p>
						) : null}
						{hasTrackSelection &&
							currentTrackChoices &&
							(currentTrackChoices.audio.length > 0 ||
								currentTrackChoices.subtitles.length > 0 ||
								subtitleDownloaderAvailable) && (
								<InlineTrackChoices
									tracks={currentTrackChoices}
									selected={selectedTracks}
									onChange={(tracks) => setSelection({ source, tracks })}
									subtitleDownloaderAvailable={subtitleDownloaderAvailable}
									onOpenSubtitleDownloader={() => setSubtitleDownloaderOpen(true)}
								/>
							)}
						{(item.Type === "Movie" || isEpisode) && (
							<BazarrSubtitles
								key={`${item.Id}:${source?.Id ?? "none"}`}
								session={session}
								itemId={item.Id}
								open={subtitleDownloaderOpen}
								onOpenChange={setSubtitleDownloaderOpen}
								onAvailabilityChange={setSubtitleDownloaderAvailable}
								sourceId={source?.Id}
							/>
						)}
					</div>
					{mutationError && (
						<p role="alert" className="text-xs text-red-300">
							{mutationError}
						</p>
					)}

					{item.Genres?.length ? (
						<div className="flex flex-wrap gap-2">
							{item.Genres.map((genre) => (
								<span
									key={genre}
									className="rounded-full border border-white/10 bg-white/[.03] px-3 py-1.5 text-xs uppercase tracking-wider text-white/45"
								>
									{genre}
								</span>
							))}
						</div>
					) : null}
					{!isEpisode && item.Overview && (
						<ExpandableDescription
							description={item.Overview}
							className="max-w-3xl text-sm leading-relaxed text-white/50"
						/>
					)}

					{(isSeries || isEpisode) && (
						<EpisodeSection
							item={item}
							session={session}
							seasons={initialData.seasons}
							seasonId={seasonId}
							episodes={episodes}
							loading={seasonLoading}
							onSeasonChange={selectSeason}
						/>
					)}
					{(cast.length > 0 || crew.length > 0) && (
						<PeopleSection cast={cast} crew={crew} />
					)}
					{!isEpisode && initialData.similar.length > 0 && (
						<SimilarSection items={initialData.similar} session={session} />
					)}
				</div>
			</main>
		</>
	);
}

function getRequestedSeasonId() {
	if (typeof window === "undefined") return undefined;
	return (
		new URLSearchParams(window.location.search).get("seasonId") ?? undefined
	);
}

function setRequestedSeasonId(seasonId: string) {
	if (typeof window === "undefined") return;
	const url = new URL(window.location.href);
	if (seasonId) url.searchParams.set("seasonId", seasonId);
	else url.searchParams.delete("seasonId");
	window.history.replaceState(
		window.history.state,
		"",
		`${url.pathname}${url.search}${url.hash}`,
	);
}

function InlineTrackChoices({
	tracks,
	selected,
	onChange,
	subtitleDownloaderAvailable,
	onOpenSubtitleDownloader,
}: {
	tracks: ReturnType<typeof playbackStreams>;
	selected: TrackChoice;
	onChange: (value: TrackChoice) => void;
	subtitleDownloaderAvailable: boolean;
	onOpenSubtitleDownloader: () => void;
}) {
	const { t } = useI18n();
	const options = (kind: "audio" | "subtitle") =>
		(kind === "audio" ? tracks.audio : tracks.subtitles).map((track) => ({
			value: String(track.Index),
			label:
				track.DisplayTitle ??
				track.Language ??
				t(kind === "audio" ? "audioTrack" : "subtitleTrack"),
		}));
	const subtitleOptions: DropdownOption[] = [
		{ value: "", label: t("subtitlesOff") },
		...(subtitleDownloaderAvailable
			? [
					{
						value: "__subtitle_downloader__",
						label: t("bazarrFindSubtitles"),
						leadingIcon: (
							<Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
						),
					},
				]
			: []),
		...options("subtitle"),
	];
	return (
		<div className="w-full min-w-0 max-w-md space-y-2 md:w-fit">
			{tracks.audio.length > 1 && (
				<TrackSelect
					label={t("audioTrack")}
					options={options("audio")}
					value={selected.audio ?? preferredTrackIndex(tracks.audio, null)}
					onChange={(audio) => onChange({ ...selected, audio: Number(audio) })}
				/>
			)}
			{(tracks.subtitles.length > 0 || subtitleDownloaderAvailable) && (
				<TrackSelect
					label={t("subtitleTrack")}
					options={subtitleOptions}
					value={
						selected.subtitle === undefined
							? preferredTrackIndex(tracks.subtitles, null)
							: (selected.subtitle ?? undefined)
					}
					onChange={(subtitle) => {
						if (subtitle === "__subtitle_downloader__") {
							onOpenSubtitleDownloader();
							return;
						}
						onChange({
							...selected,
							subtitle: subtitle ? Number(subtitle) : null,
						});
					}}
				/>
			)}
		</div>
	);
}

function TrackSelect({
	label,
	options,
	value,
	onChange,
}: {
	label: string;
	options: DropdownOption[];
	value?: number | string;
	onChange: (value: string) => void;
}) {
	return (
		<div className="flex min-h-10 items-center justify-between gap-4 px-3 py-1 text-sm text-white/70 backdrop-blur-xl">
			<span className="shrink-0 text-xs font-medium uppercase tracking-wider text-white/45">
				{label}
			</span>
			<Dropdown
				aria-label={label}
				value={value == null ? "" : String(value)}
				options={options}
				onChange={onChange}
			/>
		</div>
	);
}

function DetailArtwork({
	item,
	episode,
}: {
	item: MediaItem;
	episode: boolean;
}) {
	const image = episode ? landscapeImage(item) : posterImage(item);
	if (!image) return null;
	return (
		<div
			className={`relative hidden shrink-0 overflow-hidden rounded-md ring-1 ring-white/10 shadow-2xl md:block ${episode ? "h-[180px] w-[320px]" : "h-[240px] w-[160px]"}`}
		>
			<BlurHashImage
				image={image}
				alt={item.Name}
				useArtworkVariants
				sizes={episode ? "320px" : "160px"}
				className="h-full w-full object-cover"
			/>
		</div>
	);
}

function Metadata({ item, locale }: { item: MediaItem; locale: "en" | "ja" }) {
	return (
		<div className="flex flex-wrap items-center gap-3 text-xs text-white/40">
			{item.CommunityRating != null && (
				<span className="flex items-center gap-1 font-semibold text-white/80">
					<Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />
					{item.CommunityRating.toFixed(1)}
				</span>
			)}
			{releaseDateLabel(item, locale) && (
				<span>{releaseDateLabel(item, locale)}</span>
			)}
			{item.OfficialRating && (
				<span className="rounded border border-white/15 px-2 py-0.5 text-xs">
					{item.OfficialRating}
				</span>
			)}
			{runtimeLabel(item, locale) && <span>{runtimeLabel(item, locale)}</span>}
			{item.Studios?.[0]?.Name && (
				<span className="text-white/30">{item.Studios[0].Name}</span>
			)}
		</div>
	);
}

function ActionButton({
	active,
	label,
	onClick,
	icon,
}: {
	active: boolean;
	label: string;
	onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
	icon: React.ReactNode;
}) {
	return (
		<button
			aria-label={label}
			title={label}
			onClick={onClick}
			className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${active ? "border-violet-400/40 bg-violet-500/15 text-violet-300" : "border-white/15 bg-white/5 text-white [&>svg]:icon-muted hover:[&>svg]:opacity-100 focus-visible:[&>svg]:opacity-100 hover:bg-white/10"}`}
		>
			{icon}
		</button>
	);
}

function EpisodeSection({
	item,
	session,
	seasons,
	seasonId,
	episodes,
	loading,
	onSeasonChange,
}: {
	item: MediaItem;
	session: AuthSession;
	seasons: MediaItem[];
	seasonId: string;
	episodes: MediaItem[];
	loading: boolean;
	onSeasonChange: (id: string) => void;
}) {
	const { t } = useI18n();
	const [seasonItems, setSeasonItems] = useState(seasons);
	const selectedSeason =
		seasonItems.find((season) => season.Id === seasonId) ?? seasonItems[0];
	async function toggleSeason(
		season: MediaItem,
		field: "Played" | "IsFavorite",
	) {
		const previous = Boolean(season.UserData?.[field]);
		setSeasonItems((items) =>
			items.map((item) =>
				item.Id === season.Id ? updateUserData(item, { [field]: !previous }) : item,
			),
		);
		try {
			if (field === "Played") await setPlayed(session, season.Id, !previous);
			else await setFavorite(session, season.Id, !previous);
		} catch {
			setSeasonItems((items) =>
				items.map((item) =>
					item.Id === season.Id ? updateUserData(item, { [field]: previous }) : item,
				),
			);
		}
	}
	return (
		<section aria-labelledby="episodes-heading">
			<div className="mb-5 flex items-center justify-between">
				<h2
					id="episodes-heading"
					className="text-xs font-semibold uppercase tracking-[.13em] text-white/50"
				>
					{t("episodesLabel")}
				</h2>
				<div className="flex items-center gap-2">
					{seasonItems.length > 1 && (
						<Dropdown
							aria-label={t("season")}
							value={seasonId}
							onChange={onSeasonChange}
							options={seasonItems.map((season) => ({
								value: season.Id,
								label: seasonLabel(season),
							}))}
						/>
					)}
					{selectedSeason && (
						<ItemActionButtons
							item={selectedSeason}
							downloadSelection={{
								label: "downloadSeasonAction",
								load: () =>
									getEpisodes(session, item.SeriesId ?? item.Id, selectedSeason.Id),
							}}
							onToggle={(field) => void toggleSeason(selectedSeason, field)}
						/>
					)}
				</div>
			</div>
			{loading ? null : item.Type === "Episode" ? (
				<HorizontalScroller
					title={t("episodesLabel")}
					className="pb-2"
					initialScrollIndex={Math.max(
						0,
						episodes.findIndex((episode) => episode.Id === item.Id),
					)}
				>
					{episodes.map((episode) => (
						<EpisodeCard
							key={episode.Id}
							seriesId={item.SeriesId!}
							episode={episode}
							horizontal
							active={episode.Id === item.Id}
							session={session}
						/>
					))}
				</HorizontalScroller>
			) : (
				<div className="space-y-2">
					{episodes.map((episode) => (
						<EpisodeCard
							key={episode.Id}
							seriesId={item.Id}
							episode={episode}
							horizontal={false}
							active={false}
							session={session}
						/>
					))}
				</div>
			)}
		</section>
	);
}

function seasonLabel(season: MediaItem) {
	const number = season.IndexNumber;
	const name = season.Name.trim();
	if (number === undefined) return name;
	return name ? `S${number}: ${name}` : `S${number}`;
}

export function EpisodeCard({
	seriesId,
	episode,
	horizontal,
	active,
	session,
}: {
	seriesId: string;
	episode: MediaItem;
	horizontal: boolean;
	active: boolean;
	session?: AuthSession;
}) {
	const [currentEpisode, setCurrentEpisode] = useState(episode);
	const desktop = useDesktopDownloads();
	const image = landscapeImage(episode);
	const progress = progressPercent(episode);
	const preview = useHoverPreview(episode.Id, episode.RunTimeTicks, session);
	return (
		<div
			onPointerEnter={horizontal ? preview.start : undefined}
			onPointerLeave={horizontal ? preview.stop : undefined}
			className={
				horizontal
					? "group/card w-[240px] shrink-0 sm:w-[280px] md:w-[320px]"
					: "group/card flex items-start gap-4 rounded-lg p-2 hover:bg-white/[.04]"
			}
		>
			<div
				className={`relative shrink-0 ${horizontal ? "aspect-video w-full" : "h-[120px] w-[213px]"}`}
			>
				<Link
					href={`/show/${seriesId}/episode/${episode.Id}`}
					className="relative block h-full w-full overflow-hidden rounded bg-white/5"
				>
					{horizontal && <HoverPreviewVideo preview={preview} />}
					{image && (
						<BlurHashImage
							image={image}
							alt={episode.Name}
							sizes={horizontal ? "320px" : "213px"}
							className={
								horizontal ? `${MEDIA_CARD_IMAGE_CLASS}` : "h-full w-full object-cover"
							}
						/>
					)}
					<WatchProgress progress={progress} />
					<WatchedIndicator item={currentEpisode} />
				</Link>
				{!active && (
					<MediaCardOverlay
						href={`/play/${episode.Id}`}
						title={episode.Name}
						item={episode}
						session={session}
					/>
				)}
			</div>
			<Link
				href={`/show/${seriesId}/episode/${episode.Id}`}
				className={horizontal ? "mt-2 block" : "min-w-0 flex-1 pt-0.5"}
			>
				<p className="truncate text-sm font-medium text-white/80">
					{episode.IndexNumber}. {episode.Name}
				</p>
				<p
					className={`mt-1 text-xs leading-relaxed text-white/30 ${horizontal ? "truncate" : "line-clamp-3"}`}
				>
					{episode.Overview}
				</p>
			</Link>
			{session && (!horizontal || desktop) && (
				<ItemActionButtons
					item={currentEpisode}
					downloadSelection={{
						label: "downloadEpisodeAction",
						item: currentEpisode,
					}}
					onToggle={async (field) => {
						const previous = Boolean(currentEpisode.UserData?.[field]);
						setCurrentEpisode(updateUserData(currentEpisode, { [field]: !previous }));
						try {
							if (field === "Played") await setPlayed(session, episode.Id, !previous);
							else await setFavorite(session, episode.Id, !previous);
						} catch {
							setCurrentEpisode(updateUserData(currentEpisode, { [field]: previous }));
						}
					}}
				/>
			)}
		</div>
	);
}

function ItemActionButtons({
	item,
	onToggle,
	downloadSelection,
}: {
	item: MediaItem;
	onToggle: (field: "Played" | "IsFavorite") => void;
	downloadSelection?: DownloadSelection;
}) {
	const { t } = useI18n();
	const desktop = useDesktopDownloads();
	const download = useDetailDownload(downloadSelection);
	const buttonClass =
		"flex h-8 w-8 items-center justify-center rounded-md transition hover:bg-white/[.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300/50";
	const activeButtonClass = "text-violet-300 hover:text-white";
	const inactiveButtonClass =
		"text-white [&>svg]:icon-muted hover:[&>svg]:opacity-100 focus-visible:[&>svg]:opacity-100";
	return (
		<div className="flex shrink-0 items-center gap-0.5">
			{!desktop && (
				<button
					type="button"
					aria-label={t(item.UserData?.Played ? "markUnwatched" : "markWatched")}
					title={t(item.UserData?.Played ? "markUnwatched" : "markWatched")}
					className={`${buttonClass} ${item.UserData?.Played ? activeButtonClass : inactiveButtonClass}`}
					onClick={(event) => {
						event.preventDefault();
						event.stopPropagation();
						onToggle("Played");
					}}
				>
					<Check className="h-4 w-4" />
				</button>
			)}
			<button
				type="button"
				aria-label={t(item.UserData?.IsFavorite ? "removeFavorite" : "addFavorite")}
				title={t(item.UserData?.IsFavorite ? "removeFavorite" : "addFavorite")}
				aria-pressed={Boolean(item.UserData?.IsFavorite)}
				className={`${buttonClass} ${item.UserData?.IsFavorite ? activeButtonClass : inactiveButtonClass}`}
				onClick={(event) => {
					event.preventDefault();
					event.stopPropagation();
					onToggle("IsFavorite");
				}}
			>
				<Heart
					className={`h-4 w-4 ${item.UserData?.IsFavorite ? "fill-violet-300" : ""}`}
				/>
			</button>
			{desktop && (
				<DetailActionsMenu
					compact
					label={t("detailItemMoreActions", { title: item.Name })}
					actions={[
						download.action,
						{
							id: "watched",
							label: t(item.UserData?.Played ? "markUnwatched" : "markWatched"),
							icon: <Check />,
							onSelect: () => onToggle("Played"),
						},
					]}
				/>
			)}
		</div>
	);
}

function PeopleSection({
	cast,
	crew,
}: {
	cast: NonNullable<MediaItem["People"]>;
	crew: NonNullable<MediaItem["People"]>;
}) {
	const { t } = useI18n();
	const title = t("castCrew");
	return (
		<section>
			<h2 className="mb-4 text-xs font-semibold uppercase tracking-[.13em] text-white/50">
				{title}
			</h2>
			{(["cast", "crew"] as const).map((kind) => {
				const people = kind === "cast" ? cast : crew;
				if (!people.length) return null;
				const sectionTitle = t(kind);
				const personKeyCounts = new Map<string, number>();
				return (
					<div key={kind} className="mb-6 last:mb-0">
						<h3 className="mb-3 text-sm font-medium text-white/70">{sectionTitle}</h3>
						<HorizontalScroller title={sectionTitle} className="gap-4">
							{people.map((person) => {
								const image = personImage(person);
								const baseKey = person.Id
									? `id:${person.Id}`
									: `name:${person.Name}|role:${person.Role ?? ""}|type:${person.Type ?? ""}`;
								const occurrence = personKeyCounts.get(baseKey) ?? 0;
								personKeyCounts.set(baseKey, occurrence + 1);
								return (
									<div
										key={`${baseKey}:${occurrence}`}
										className="w-[120px] shrink-0 text-center"
									>
										<div className="relative mx-auto h-24 w-24 overflow-hidden rounded-full bg-white/5 ring-1 ring-white/10">
											{image && (
												<BlurHashImage
													image={image}
													alt={person.Name}
													sizes="96px"
													className="h-full w-full object-cover"
												/>
											)}
										</div>
										<p className="mt-2 truncate text-xs font-medium text-white/70">
											{person.Name}
										</p>
										<p className="truncate text-xs text-white/30">
											{person.Role ?? person.Type}
										</p>
									</div>
								);
							})}
						</HorizontalScroller>
					</div>
				);
			})}
		</section>
	);
}

function SimilarSection({
	items,
	session,
}: {
	items: MediaItem[];
	session: AuthSession;
}) {
	const { t } = useI18n();
	const title = t("moreLikeThis");
	return (
		<section>
			<h2 className="mb-4 text-xs font-semibold uppercase tracking-[.13em] text-white/50">
				{title}
			</h2>
			<HorizontalScroller title={title} className="pb-2">
				{items.map((similar) => (
					<PosterCard key={similar.Id} item={similar} session={session} />
				))}
			</HorizontalScroller>
		</section>
	);
}

function updateUserData(
	item: MediaItem,
	patch: NonNullable<MediaItem["UserData"]>,
) {
	return { ...item, UserData: { ...item.UserData, ...patch } };
}
