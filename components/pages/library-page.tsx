"use client";

import { InlineRetry } from "@/components/status/inline-retry";
import { ErrorContent } from "@/components/status/error-content";
import Link from "next/link";
import { ArrowDown, ArrowUp, Star } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
	MediaCardOverlay,
	MEDIA_CARD_IMAGE_CLASS,
	SquareAudioCard,
	WatchedIndicator,
	WatchProgress,
} from "@/components/home/media-card";
import { ErrorPanel } from "@/components/status/error-panel";
import { useProgress } from "@/components/status/progress-indicator";
import {
	BlurHashImage,
	MediaPlaceholder,
} from "@/components/ui/blurhash-image";
import { Dropdown, type DropdownOption } from "@/components/ui/dropdown";
import { LibraryFilters } from "@/components/pages/library-filters";
import {
	getLibraryItems,
	getLibraryViews,
	landscapeImage,
	posterImage,
	type LibrarySortBy,
	type CatalogFilterOptions,
	type CatalogFilters,
	type LibraryView,
	type MediaItem,
} from "@/lib/media-api";
import { useI18n } from "@/lib/i18n";
import type { AuthSession } from "@/lib/session";
import { useSortPreference } from "@/lib/sort-preferences";
import { progressPercent } from "@/lib/media";

const PAGE_SIZE = 40;
const FILTER_QUERY_KEYS = [
	"genre",
	"officialRating",
	"yearFrom",
	"yearTo",
	"watchState",
	"favoritesOnly",
	"artist",
	"albumArtist",
	"albumType",
] as const;

function parseFilterYear(value: string | null) {
	if (!value?.trim()) return null;
	const parsed = Number(value);
	return Number.isSafeInteger(parsed) ? parsed : null;
}

function emptyCatalogFilters(): CatalogFilters {
	return {
		genres: [],
		officialRatings: [],
		yearFrom: null,
		yearTo: null,
		watchState: null,
		favoritesOnly: false,
		artists: [],
		albumArtists: [],
		albumTypes: [],
	};
}
const CARD_MIN_WIDTH = 200;
const MOBILE_CARD_MIN_WIDTH = 132;
const MUSIC_CARD_MIN_WIDTH = 184;
const MOBILE_MUSIC_CARD_MIN_WIDTH = 124;
const GRID_GAP = 12;
const CARD_TEXT_HEIGHT = 48;
const MUSIC_CARD_TEXT_HEIGHT = 64;
const MUSIC_ROW_GAP = 24;
const OVERSCAN_ROWS = 1;

type ArtworkLoadingPolicy = {
	loading: "eager" | "lazy";
	fetchPriority: "high" | "auto" | "low";
};

function artworkLoadingPolicy(
	row: number,
	visibleStartRow: number,
	visibleEndRow: number,
): ArtworkLoadingPolicy {
	if (row >= visibleStartRow && row < visibleEndRow) {
		return row === visibleStartRow
			? { loading: "eager", fetchPriority: "high" }
			: { loading: "eager", fetchPriority: "auto" };
	}
	return { loading: "lazy", fetchPriority: "low" };
}

const SORTS = [
	{ value: "rating", labelKey: "sortRating" },
	{ value: "title", labelKey: "sortTitle" },
	{ value: "added", labelKey: "sortDateAdded" },
	{ value: "year", labelKey: "sortYear" },
	{ value: "lastAdded", labelKey: "sortLastAdded" },
	{ value: "release", labelKey: "sortReleaseDate" },
	{ value: "runtime", labelKey: "sortRuntime" },
] as const;
const VALID_SORTS = SORTS.map((item) => item.value);

export function LibraryPage({ session }: { session: AuthSession }) {
	const { t } = useI18n();
	const searchParams = useSearchParams();
	const router = useRouter();
	const { start } = useProgress();
	const [libraries, setLibraries] = useState<LibraryView[]>([]);
	const [libraryId, setLibraryId] = useState("");
	const [items, setItems] = useState<MediaItem[]>([]);
	const [loadedCount, setLoadedCount] = useState(0);
	const [total, setTotal] = useState(0);
	const [sort, setSort, sortReady] = useSortPreference(
		`zenstream:${session.userId}:sort:library:${libraryId}`,
		{ sortBy: "lastAdded" as LibrarySortBy, sortOrder: "Descending" },
		VALID_SORTS,
	);
	const { sortBy, sortOrder } = sort;
	const [loading, setLoading] = useState(true);
	const [loadingMore, setLoadingMore] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
	const libraryRequestRef = useRef<AbortController | null>(null);
	const loadedLibraryUserIdRef = useRef<string | null>(null);
	const itemRequestRef = useRef<AbortController | null>(null);
	const itemRequestGenerationRef = useRef(0);
	const firstPageLoadingRef = useRef(false);
	const loadingMoreRef = useRef(false);
	const loadMoreBlockedRef = useRef(false);
	const loadedQueryRef = useRef("");
	const applyingQueryPreferenceRef = useRef<string | null>(null);
	const requestedOffsetsRef = useRef(new Map<number, AbortController>());
	const queryLibraryId = searchParams.get("libraryId") ?? "";
	const querySortBy = searchParams.get("sortBy") as LibrarySortBy | null;
	const querySortOrder = searchParams.get("sortOrder");
	const queryGenresKey = JSON.stringify(
		searchParams
			.getAll("genre")
			.filter(Boolean)
			.sort((left, right) => left.localeCompare(right)),
	);
	const queryRatingsKey = JSON.stringify(
		searchParams
			.getAll("officialRating")
			.filter(Boolean)
			.sort((left, right) => left.localeCompare(right)),
	);
	const queryArtistsKey = JSON.stringify(
		searchParams
			.getAll("artist")
			.filter(Boolean)
			.sort((left, right) => left.localeCompare(right)),
	);
	const queryAlbumArtistsKey = JSON.stringify(
		searchParams
			.getAll("albumArtist")
			.filter(Boolean)
			.sort((left, right) => left.localeCompare(right)),
	);
	const queryAlbumTypesKey = JSON.stringify(
		searchParams
			.getAll("albumType")
			.filter(Boolean)
			.sort((left, right) => left.localeCompare(right)),
	);
	const activeLibrary = libraries.find((library) => library.Id === libraryId);
	const isMusicLibrary = activeLibrary?.CollectionType === "music";
	const selectedGenres = useMemo(
		() => JSON.parse(queryGenresKey) as string[],
		[queryGenresKey],
	);
	const selectedOfficialRatings = useMemo(
		() => JSON.parse(queryRatingsKey) as string[],
		[queryRatingsKey],
	);
	const selectedArtists = useMemo(
		() => JSON.parse(queryArtistsKey) as string[],
		[queryArtistsKey],
	);
	const selectedAlbumArtists = useMemo(
		() => JSON.parse(queryAlbumArtistsKey) as string[],
		[queryAlbumArtistsKey],
	);
	const selectedAlbumTypes = useMemo(
		() => JSON.parse(queryAlbumTypesKey) as string[],
		[queryAlbumTypesKey],
	);
	const selectedYearFrom = parseFilterYear(searchParams.get("yearFrom"));
	const selectedYearTo = parseFilterYear(searchParams.get("yearTo"));
	const watchStateParam = searchParams.get("watchState");
	const selectedWatchState =
		watchStateParam === "watched" || watchStateParam === "unwatched"
			? watchStateParam
			: null;
	const selectedFavoritesOnly = searchParams.get("favoritesOnly") === "true";
	const selectedFilters = useMemo<CatalogFilters>(
		() => ({
			genres: selectedGenres,
			officialRatings: isMusicLibrary ? [] : selectedOfficialRatings,
			yearFrom: selectedYearFrom,
			yearTo: selectedYearTo,
			watchState: isMusicLibrary ? null : selectedWatchState,
			favoritesOnly: selectedFavoritesOnly,
			artists: isMusicLibrary ? selectedArtists : [],
			albumArtists: isMusicLibrary ? selectedAlbumArtists : [],
			albumTypes: isMusicLibrary ? selectedAlbumTypes : [],
		}),
		[
			isMusicLibrary,
			selectedGenres,
			selectedOfficialRatings,
			selectedYearFrom,
			selectedYearTo,
			selectedWatchState,
			selectedFavoritesOnly,
			selectedArtists,
			selectedAlbumArtists,
			selectedAlbumTypes,
		],
	);
	const queryFilterKey = JSON.stringify(selectedFilters);
	const hasActiveFilters =
		selectedFilters.genres.length > 0 ||
		selectedFilters.officialRatings.length > 0 ||
		selectedFilters.yearFrom !== null ||
		selectedFilters.yearTo !== null ||
		selectedFilters.watchState !== null ||
		selectedFilters.favoritesOnly ||
		selectedFilters.artists.length > 0 ||
		selectedFilters.albumArtists.length > 0 ||
		selectedFilters.albumTypes.length > 0;
	const validQuerySort = SORTS.some((item) => item.value === querySortBy);
	const [filterOptionsState, setFilterOptions] = useState<{
		libraryId: string;
		options: CatalogFilterOptions | null;
	} | null>(null);
	const filterOptions =
		filterOptionsState && filterOptionsState.libraryId === activeLibrary?.Id
			? filterOptionsState.options
			: null;

	const supportsLastAdded =
		activeLibrary?.SupportsLastAdded ??
		activeLibrary?.CollectionType !== "movies";
	const availableSorts = useMemo(
		() =>
			isMusicLibrary
				? SORTS.filter(
						(item) =>
							item.value === "title" ||
							item.value === "year" ||
							item.value === "added",
					)
				: SORTS.filter((item) => item.value !== "lastAdded" || supportsLastAdded),
		[isMusicLibrary, supportsLastAdded],
	);
	const isSortAvailable = availableSorts.some((item) => item.value === sortBy);
	const replaceQuery = useCallback(
		(params: URLSearchParams, options?: { scroll?: boolean }) => {
			const nextUrl = `/library?${params.toString()}`;
			if (window.location.pathname + window.location.search === nextUrl) return;
			if (typeof router.replace === "function") router.replace(nextUrl, options);
			else window.history.replaceState(null, "", nextUrl);
		},
		[router],
	);
	const applyFilters = useCallback(
		(filters: CatalogFilters) => {
			const applicableFilters = isMusicLibrary
				? { ...filters, officialRatings: [], watchState: null }
				: { ...filters, artists: [], albumArtists: [], albumTypes: [] };
			const params = new URLSearchParams(window.location.search);
			for (const key of FILTER_QUERY_KEYS) params.delete(key);
			for (const genre of applicableFilters.genres) params.append("genre", genre);
			for (const rating of applicableFilters.officialRatings)
				params.append("officialRating", rating);
			if (applicableFilters.yearFrom !== null)
				params.set("yearFrom", String(applicableFilters.yearFrom));
			if (applicableFilters.yearTo !== null)
				params.set("yearTo", String(applicableFilters.yearTo));
			if (applicableFilters.watchState)
				params.set("watchState", applicableFilters.watchState);
			if (applicableFilters.favoritesOnly) params.set("favoritesOnly", "true");
			for (const artist of applicableFilters.artists)
				params.append("artist", artist);
			for (const artist of applicableFilters.albumArtists)
				params.append("albumArtist", artist);
			for (const albumType of applicableFilters.albumTypes)
				params.append("albumType", albumType);
			replaceQuery(params);
		},
		[isMusicLibrary, replaceQuery],
	);
	const selectLibrary = useCallback(
		(nextLibraryId: string) => {
			setLibraryId(nextLibraryId);
			const params = new URLSearchParams(window.location.search);
			params.set("libraryId", nextLibraryId);
			for (const key of FILTER_QUERY_KEYS) params.delete(key);
			replaceQuery(params);
		},
		[replaceQuery],
	);

	const loadLibraries = useCallback(async () => {
		const isInitialLoad = loadedLibraryUserIdRef.current !== session.userId;
		libraryRequestRef.current?.abort();
		const controller = new AbortController();
		libraryRequestRef.current = controller;
		const finish = start();
		await Promise.resolve();
		if (controller.signal.aborted) {
			finish();
			return;
		}
		if (isInitialLoad) {
			setLoading(true);
			setError(null);
		}
		try {
			const nextLibraries = await getLibraryViews(session);
			if (controller.signal.aborted) return;
			loadedLibraryUserIdRef.current = session.userId;
			setLibraries(nextLibraries);
			setLibraryId((current) =>
				nextLibraries.some((library) => library.Id === queryLibraryId)
					? queryLibraryId
					: nextLibraries.some((library) => library.Id === current)
						? current
						: (nextLibraries[0]?.Id ?? ""),
			);
			if (nextLibraries.length === 0) setLoading(false);
		} catch (nextError) {
			if (!controller.signal.aborted && isInitialLoad) {
				setError(
					nextError instanceof Error ? nextError.message : "Library request failed.",
				);
				setLoading(false);
			}
		} finally {
			finish();
		}
	}, [queryLibraryId, session, start]);

	useEffect(() => {
		const normalizedQueryOrder = querySortOrder?.toLowerCase();
		if (
			sortReady &&
			queryLibraryId === libraryId &&
			validQuerySort &&
			(normalizedQueryOrder === "ascending" ||
				normalizedQueryOrder === "descending")
		) {
			applyingQueryPreferenceRef.current = `${libraryId}:${querySortBy}:${normalizedQueryOrder}`;
			setSort({
				sortBy: querySortBy!,
				sortOrder:
					normalizedQueryOrder === "ascending" ? "Ascending" : "Descending",
			});
		}
	}, [
		libraryId,
		queryLibraryId,
		querySortBy,
		querySortOrder,
		setSort,
		sortReady,
		validQuerySort,
	]);

	useEffect(() => {
		if (!activeLibrary || !sortReady) return;
		const selectedSort = availableSorts.some((item) => item.value === sortBy)
			? sortBy
			: isMusicLibrary
				? "title"
				: supportsLastAdded
					? "lastAdded"
					: "added";
		if (selectedSort !== sortBy) {
			setSort({ sortBy: selectedSort, sortOrder });
			return;
		}
		const normalizedQueryOrder = querySortOrder?.toLowerCase();
		const queryPreference = `${libraryId}:${querySortBy}:${normalizedQueryOrder}`;
		// Let an explicit URL navigation hydrate the tab preference before
		// reflecting local changes back into the address bar. Once hydration
		// settles, subsequent sort changes own the URL.
		if (applyingQueryPreferenceRef.current === queryPreference) {
			if (
				querySortBy === selectedSort &&
				normalizedQueryOrder === sortOrder.toLowerCase()
			) {
				applyingQueryPreferenceRef.current = null;
			}
			return;
		}
		const params = new URLSearchParams(searchParams.toString());
		params.set("libraryId", activeLibrary.Id);
		params.set("sortBy", selectedSort);
		params.set("sortOrder", sortOrder.toLowerCase());
		replaceQuery(params, { scroll: false });
	}, [
		activeLibrary,
		availableSorts,
		isMusicLibrary,
		libraryId,
		queryLibraryId,
		querySortBy,
		querySortOrder,
		validQuerySort,
		replaceQuery,
		searchParams,
		setSort,
		sortBy,
		sortOrder,
		sortReady,
		supportsLastAdded,
	]);

	useEffect(() => {
		// Async hydration is intentionally owned by this route component.
		let disposed = false;
		queueMicrotask(() => {
			if (!disposed) void loadLibraries();
		});
		return () => {
			disposed = true;
			libraryRequestRef.current?.abort();
		};
	}, [loadLibraries]);

	const loadFirstPage = useCallback(
		async (force = false) => {
			if (!activeLibrary) return;
			const queryKey = `${activeLibrary.Id}:${sortBy}:${sortOrder}:${queryFilterKey}`;
			const preserveCurrentItems = force && loadedQueryRef.current === queryKey;
			if (!force && loadedQueryRef.current === queryKey) return;
			const requestGeneration = ++itemRequestGenerationRef.current;
			itemRequestRef.current?.abort();
			const controller = new AbortController();
			itemRequestRef.current = controller;
			firstPageLoadingRef.current = true;
			loadingMoreRef.current = false;
			loadMoreBlockedRef.current = false;
			setLoadMoreError(null);
			requestedOffsetsRef.current.clear();
			requestedOffsetsRef.current.set(0, controller);
			const finish = start();
			await Promise.resolve();
			if (
				controller.signal.aborted ||
				itemRequestGenerationRef.current !== requestGeneration
			) {
				if (itemRequestRef.current === controller) {
					firstPageLoadingRef.current = false;
					itemRequestRef.current = null;
					setLoadingMore(false);
				}
				if (requestedOffsetsRef.current.get(0) === controller)
					requestedOffsetsRef.current.delete(0);
				finish();
				return;
			}
			setLoadingMore(false);
			setLoading(true);
			if (!preserveCurrentItems) {
				setItems([]);
				setLoadedCount(0);
				setTotal(0);
			}
			setError(null);
			try {
				const page = await getLibraryItems(session, {
					parentId: activeLibrary.Id,
					collectionType: activeLibrary.CollectionType,
					startIndex: 0,
					limit: PAGE_SIZE,
					sortBy,
					sortOrder,
					...selectedFilters,
					includeFilterOptions: true,
					signal: controller.signal,
					reuseLoadedPages: !force,
				});
				if (
					controller.signal.aborted ||
					itemRequestGenerationRef.current !== requestGeneration
				)
					return;
				if (page.items.length === 0 && page.totalRecordCount > 0) {
					setTotal(page.totalRecordCount);
					setError(t("libraryLoadPageFailed"));
					return;
				}
				if (preserveCurrentItems) {
					setItems((current) => uniqueItems([...page.items, ...current]));
					setLoadedCount((current) => Math.max(current, page.items.length));
				} else {
					setItems(uniqueItems(page.items));
					setLoadedCount(page.items.length);
				}
				setTotal(page.totalRecordCount);
				setFilterOptions({
					libraryId: activeLibrary.Id,
					options: page.filterOptions ?? null,
				});
				loadMoreBlockedRef.current = false;
				setLoadMoreError(null);
				loadedQueryRef.current = queryKey;
			} catch (nextError) {
				if (
					!controller.signal.aborted &&
					itemRequestGenerationRef.current === requestGeneration
				) {
					setError(
						nextError instanceof Error
							? nextError.message
							: "Library request failed.",
					);
				}
			} finally {
				if (requestedOffsetsRef.current.get(0) === controller)
					requestedOffsetsRef.current.delete(0);
				if (
					itemRequestRef.current === controller &&
					itemRequestGenerationRef.current === requestGeneration
				) {
					firstPageLoadingRef.current = false;
					itemRequestRef.current = null;
					setLoading(false);
				}
				finish();
			}
		},
		[
			activeLibrary,
			queryFilterKey,
			selectedFilters,
			session,
			sortBy,
			sortOrder,
			start,
			t,
		],
	);

	useEffect(() => {
		// Invalidate the previous request immediately. Sort preferences are
		// hydrated asynchronously when a library changes, so the next request
		// may not start until the following render.
		// Returning to the old query must reload it if the new query already
		// discarded its rows, or was canceled before it could finish.
		loadedQueryRef.current = "";
		itemRequestGenerationRef.current += 1;
		itemRequestRef.current?.abort();
		itemRequestRef.current = null;
		firstPageLoadingRef.current = true;
		loadingMoreRef.current = false;
		loadMoreBlockedRef.current = true;
		requestedOffsetsRef.current.clear();
	}, [activeLibrary?.Id, queryFilterKey, sortBy, sortOrder]);

	useEffect(() => {
		// A library or sort change replaces the current result set.
		if (!activeLibrary || !sortReady || !isSortAvailable) return;
		let disposed = false;
		queueMicrotask(() => {
			if (!disposed) void loadFirstPage();
		});
		return () => {
			disposed = true;
		};
	}, [activeLibrary, isSortAvailable, loadFirstPage, sortReady]);

	useEffect(() => {
		const refresh = (rawEvent: Event) => {
			const event = rawEvent as CustomEvent<{
				libraryId?: string;
				reason?: "scan" | "refresh";
			}>;
			const libraryId = event.detail?.libraryId;
			if (libraryId && libraryId !== activeLibrary?.Id) return;
			if (isMusicLibrary && event.detail?.reason === "scan") return;
			void loadFirstPage(true);
		};
		window.addEventListener("zenstream:catalog-changed", refresh);
		return () => window.removeEventListener("zenstream:catalog-changed", refresh);
	}, [activeLibrary?.Id, isMusicLibrary, loadFirstPage]);

	const loadMore = useCallback(async () => {
		if (
			!activeLibrary ||
			loading ||
			firstPageLoadingRef.current ||
			loadingMoreRef.current ||
			loadMoreBlockedRef.current ||
			loadedCount >= total
		)
			return;
		const startIndex = loadedCount;
		if (requestedOffsetsRef.current.has(startIndex)) return;
		const controller = new AbortController();
		const requestGeneration = ++itemRequestGenerationRef.current;
		itemRequestRef.current?.abort();
		itemRequestRef.current = controller;
		requestedOffsetsRef.current.set(startIndex, controller);
		loadingMoreRef.current = true;
		setLoadingMore(true);
		const finish = start();
		try {
			const page = await getLibraryItems(session, {
				parentId: activeLibrary.Id,
				collectionType: activeLibrary.CollectionType,
				startIndex,
				limit: PAGE_SIZE,
				sortBy,
				sortOrder,
				...selectedFilters,
				signal: controller.signal,
			});
			if (
				controller.signal.aborted ||
				itemRequestGenerationRef.current !== requestGeneration
			)
				return;
			const nextLoadedCount = startIndex + page.items.length;
			const hasMoreAfterPage = nextLoadedCount < page.totalRecordCount;
			if (page.items.length === 0) {
				setTotal(page.totalRecordCount);
				if (hasMoreAfterPage) {
					loadMoreBlockedRef.current = true;
					setLoadMoreError(t("libraryLoadMoreFailed"));
				} else {
					loadMoreBlockedRef.current = false;
					setLoadMoreError(null);
				}
				return;
			}
			if (page.items.length < PAGE_SIZE && hasMoreAfterPage) {
				loadMoreBlockedRef.current = true;
				setLoadMoreError(t("libraryLoadMoreFailed"));
				return;
			}
			setItems((current) => uniqueItems([...current, ...page.items]));
			setLoadedCount((current) => Math.max(current, nextLoadedCount));
			setTotal(page.totalRecordCount);
			loadMoreBlockedRef.current = false;
			setLoadMoreError(null);
		} catch {
			if (
				!controller.signal.aborted &&
				itemRequestGenerationRef.current === requestGeneration
			) {
				loadMoreBlockedRef.current = true;
				setLoadMoreError(t("libraryLoadMoreFailed"));
			}
		} finally {
			if (requestedOffsetsRef.current.get(startIndex) === controller)
				requestedOffsetsRef.current.delete(startIndex);
			if (
				itemRequestRef.current === controller &&
				itemRequestGenerationRef.current === requestGeneration
			) {
				loadingMoreRef.current = false;
				itemRequestRef.current = null;
				setLoadingMore(false);
			}
			finish();
		}
	}, [
		activeLibrary,
		selectedFilters,
		loadedCount,
		loading,
		session,
		sortBy,
		sortOrder,
		start,
		t,
		total,
	]);

	const retryLoadMore = useCallback(() => {
		loadMoreBlockedRef.current = false;
		setLoadMoreError(null);
		void loadMore();
	}, [loadMore]);

	const sortOptions = useMemo<DropdownOption[]>(
		() =>
			availableSorts.map((sort) => ({
				value: sort.value,
				label: t(sort.labelKey),
			})),
		[availableSorts, t],
	);

	return (
		<main className="min-h-screen px-4 pb-24 pt-24 sm:px-6 md:px-10 md:pb-8">
			<div className="mb-8 flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-white/10 bg-white/[0.035] p-1 sm:mb-10 sm:w-fit">
				{libraries.map((library) => (
					<button
						key={library.Id}
						type="button"
						onClick={() => selectLibrary(library.Id)}
						className={`shrink-0 rounded-lg px-5 py-2 text-sm font-semibold transition ${
							library.Id === libraryId
								? "bg-white/10 text-white shadow-lg shadow-black/30"
								: "text-white/30 hover:text-white/60"
						}`}
					>
						{library.Name}
					</button>
				))}
			</div>

			<div className="mb-5 flex flex-col items-start gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="text-3xl font-black leading-none tracking-tight text-white">
						{activeLibrary?.Name ?? t("library")}
					</h1>
					<p className="mt-1 text-xs uppercase tracking-widest text-white/25">
						{t("libraryItems", { count: total })}
					</p>
				</div>
				<div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
					<LibraryFilters
						options={
							filterOptions ?? {
								genres: [],
								officialRatings: [],
								artists: [],
								albumArtists: [],
								albumTypes: [],
							}
						}
						value={selectedFilters}
						isMusicLibrary={isMusicLibrary}
						onApply={applyFilters}
						disabled={!activeLibrary || filterOptions === null}
					/>
					<button
						type="button"
						aria-label={
							sortOrder === "Ascending" ? t("sortAscending") : t("sortDescending")
						}
						onClick={() =>
							setSort((value) => ({
								...value,
								sortOrder: value.sortOrder === "Ascending" ? "Descending" : "Ascending",
							}))
						}
						className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.035] text-white/45 transition hover:border-white/20 hover:text-white"
					>
						{sortOrder === "Ascending" ? (
							<ArrowUp className="h-3.5 w-3.5 text-neutral-500" />
						) : (
							<ArrowDown className="h-3.5 w-3.5 text-neutral-500" />
						)}
					</button>
					<Dropdown
						aria-label={t("sortBy")}
						value={sortBy}
						options={sortOptions}
						onChange={(value) =>
							setSort((current) => ({
								...current,
								sortBy: value as LibrarySortBy,
							}))
						}
						className="w-full min-w-0 rounded-full py-1.5 uppercase tracking-wider sm:w-auto sm:min-w-36"
					/>
				</div>
			</div>

			{error && items.length === 0 ? (
				<ErrorPanel
					titleKey="libraryLoadPageFailed"
					variant="section"
					onRetry={libraries.length ? () => loadFirstPage(true) : loadLibraries}
				/>
			) : !loading && libraries.length === 0 ? (
				<EmptyState title={t("noLibraries")} detail={t("noLibrariesHint")} />
			) : !loading && items.length === 0 && hasActiveFilters ? (
				<ErrorContent
					kind="no-results"
					variant="section"
					title={t("filterNoResults")}
					message={t("filterNoResultsHint")}
					action={
						<button
							type="button"
							onClick={() => applyFilters(emptyCatalogFilters())}
							className="min-h-11 rounded-md border border-white/20 px-4 text-sm font-medium text-white/80 transition hover:border-white/40 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2"
						>
							{t("clearFilters")}
						</button>
					}
				/>
			) : !loading && items.length === 0 ? (
				<EmptyState
					title={isMusicLibrary ? t("audioEmpty") : t("emptyLibrary")}
					detail={isMusicLibrary ? t("audioEmpty") : t("emptyLibraryHint")}
				/>
			) : (
				<>
					<VirtualMediaGrid items={items} session={session} music={isMusicLibrary} />
					<LibraryLoadMoreSentinel
						hasMore={loadedCount < total}
						blocked={loadMoreError !== null || error !== null}
						loading={loading}
						loadingMore={loadingMore}
						loadedCount={loadedCount}
						onLoadMore={loadMore}
					/>
				</>
			)}

			{(loadMoreError || error) && items.length > 0 && (
				<div className="mt-5">
					<InlineRetry
						message={loadMoreError ?? t("libraryLoadPageFailed")}
						onRetry={loadMoreError ? retryLoadMore : () => loadFirstPage(true)}
					/>
				</div>
			)}
			{loadingMore && (
				<div aria-live="polite">
					<span className="sr-only">{t("loadingMore")}</span>
				</div>
			)}
		</main>
	);
}

function LibraryLoadMoreSentinel({
	hasMore,
	blocked,
	loading,
	loadingMore,
	loadedCount,
	onLoadMore,
}: {
	hasMore: boolean;
	blocked: boolean;
	loading: boolean;
	loadingMore: boolean;
	loadedCount: number;
	onLoadMore: () => void;
}) {
	const sentinelRef = useRef<HTMLDivElement>(null);
	const onLoadMoreRef = useRef(onLoadMore);
	useEffect(() => {
		onLoadMoreRef.current = onLoadMore;
	}, [onLoadMore]);

	useEffect(() => {
		const sentinel = sentinelRef.current;
		if (!sentinel || !hasMore || blocked || typeof window === "undefined") return;

		const maybeLoadMore = () => onLoadMoreRef.current();
		if (typeof IntersectionObserver === "function") {
			const observer = new IntersectionObserver(
				([entry]) => {
					if (entry?.isIntersecting) maybeLoadMore();
				},
				{ rootMargin: "0px 0px 640px" },
			);
			observer.observe(sentinel);
			return () => observer.disconnect();
		}

		let frame = 0;
		const checkDocumentEnd = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const distanceToEnd =
					document.documentElement.scrollHeight -
					(window.scrollY + window.innerHeight);
				if (distanceToEnd <= 640) maybeLoadMore();
			});
		};
		checkDocumentEnd();
		window.addEventListener("scroll", checkDocumentEnd, { passive: true });
		window.addEventListener("resize", checkDocumentEnd);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", checkDocumentEnd);
			window.removeEventListener("resize", checkDocumentEnd);
		};
	}, [blocked, hasMore, loadedCount, loading, loadingMore]);

	return (
		<div
			ref={sentinelRef}
			data-testid="library-load-more-sentinel"
			aria-hidden="true"
			className="h-px w-full"
		/>
	);
}

function VirtualMediaGrid({
	items,
	session,
	music,
}: {
	items: MediaItem[];
	session: AuthSession;
	music: boolean;
}) {
	const containerRef = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(0);
	const [containerTop, setContainerTop] = useState(0);
	const [viewport, setViewport] = useState({ scrollY: 0, height: 900 });

	useEffect(() => {
		const element = containerRef.current;
		if (!element) return;
		const measure = () => {
			setWidth(element.clientWidth);
			setContainerTop(element.getBoundingClientRect().top + window.scrollY);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		let frame = 0;
		const measureViewport = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() =>
				setViewport({ scrollY: window.scrollY, height: window.innerHeight }),
			);
		};
		measureViewport();
		window.addEventListener("scroll", measureViewport, { passive: true });
		window.addEventListener("resize", measureViewport);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", measureViewport);
			window.removeEventListener("resize", measureViewport);
		};
	}, []);

	const minCardWidth = music
		? width > 0 && width < 640
			? MOBILE_MUSIC_CARD_MIN_WIDTH
			: MUSIC_CARD_MIN_WIDTH
		: width > 0 && width < 640
			? MOBILE_CARD_MIN_WIDTH
			: CARD_MIN_WIDTH;
	const columns = Math.max(
		1,
		Math.floor((width + GRID_GAP) / (minCardWidth + GRID_GAP)),
	);
	const cardWidth =
		width > 0 ? (width - GRID_GAP * (columns - 1)) / columns : minCardWidth;
	const cardTextHeight = music ? MUSIC_CARD_TEXT_HEIGHT : CARD_TEXT_HEIGHT;
	const rowGap = music ? MUSIC_ROW_GAP : GRID_GAP;
	const episodeOnly =
		!music && items.length > 0 && items.every((item) => item.Type === "Episode");
	const rowHeight =
		cardWidth * (music ? 1 : episodeOnly ? 9 / 16 : 1.5) +
		cardTextHeight +
		rowGap;
	const rowCount = Math.ceil(items.length / columns);
	const relativeTop = Math.max(0, viewport.scrollY - containerTop);
	const measuredVisibleStartRow = Math.max(
		0,
		Math.floor(relativeTop / rowHeight),
	);
	const visibleStartRow =
		rowCount > 0 ? Math.min(rowCount - 1, measuredVisibleStartRow) : 0;
	const visibleEndRow =
		rowCount > 0
			? Math.min(
					rowCount,
					Math.max(
						visibleStartRow + 1,
						Math.ceil((relativeTop + viewport.height) / rowHeight),
					),
				)
			: 0;
	const startRow = Math.max(0, visibleStartRow - OVERSCAN_ROWS);
	const endRow = Math.min(rowCount, visibleEndRow + OVERSCAN_ROWS);

	const rows = [];
	for (let row = startRow; row < endRow; row += 1) {
		const rowItems = items.slice(row * columns, row * columns + columns);
		const loadingPolicy = artworkLoadingPolicy(
			row,
			visibleStartRow,
			visibleEndRow,
		);
		rows.push(
			<div
				key={row}
				data-testid="virtual-grid-row"
				className="absolute left-0 right-0 grid gap-3"
				style={{
					top: row * rowHeight,
					gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
				}}
			>
				{rowItems.map((item, column) => (
					<LibraryCard
						key={item.Id}
						item={item}
						session={session}
						music={music}
						loadingPolicy={
							column === 0 || loadingPolicy.fetchPriority !== "high"
								? loadingPolicy
								: { ...loadingPolicy, fetchPriority: "auto" }
						}
					/>
				))}
			</div>,
		);
	}

	return (
		<div
			ref={containerRef}
			data-testid="virtual-media-grid"
			className="relative"
			style={{ height: rowCount * rowHeight }}
		>
			{rows}
		</div>
	);
}

function LibraryCard({
	item,
	session,
	music,
	loadingPolicy,
}: {
	item: MediaItem;
	session: AuthSession;
	music: boolean;
	loadingPolicy: ArtworkLoadingPolicy;
}) {
	if (music)
		return (
			<SquareAudioCard
				item={item}
				session={session}
				className="w-full"
				artworkLoading={loadingPolicy}
			/>
		);
	const isEpisode = item.Type === "Episode";
	const image = isEpisode ? landscapeImage(item) : posterImage(item);
	const artworkAspectClassName = isEpisode ? "aspect-video" : "aspect-[2/3]";
	const secondary =
		item.Type === "BoxSet"
			? item.CollectionYearRange
			: (item.ProductionYear ?? item.Type);
	const href =
		item.Type === "BoxSet"
			? `/collection/${item.Id}`
			: item.Type === "Episode" && item.SeriesId
				? `/show/${item.SeriesId}/episode/${item.Id}`
				: `/show/${item.Id}`;
	return (
		<article className="group/card min-w-0 cursor-pointer select-none">
			<div className="relative">
				<Link href={href} prefetch={false} data-prefetch-media className="block">
					<div
						className={`relative ${artworkAspectClassName} overflow-hidden rounded-sm bg-[var(--c-card-thumb)]`}
					>
						{image && (
							<BlurHashImage
								image={image}
								alt={item.Name}
								useArtworkVariants
								sizes="(max-width: 639px) 148px, (max-width: 767px) 180px, 200px"
								loading={loadingPolicy.loading}
								decoding="async"
								fetchPriority={loadingPolicy.fetchPriority}
								className={`${MEDIA_CARD_IMAGE_CLASS}`}
							/>
						)}
						{!image && <MediaPlaceholder />}
						{item.CommunityRating != null && (
							<div className="absolute bottom-2 left-2 flex items-center gap-1">
								<Star className="h-2.5 w-2.5 fill-yellow-400 text-yellow-400" />
								<span className="text-xs font-semibold text-white/80">
									{item.CommunityRating.toFixed(1)}
								</span>
							</div>
						)}
						<WatchProgress progress={progressPercent(item)} />
						<WatchedIndicator item={item} />
					</div>
					<p className="mt-2 truncate text-xs font-medium text-white/80">
						{item.Name}
					</p>
					{secondary && (
						<p className="mt-0.5 truncate text-xs text-white/30">{secondary}</p>
					)}
				</Link>
				<MediaCardOverlay
					href={href}
					title={item.Name}
					item={item}
					session={session}
					className={`inset-x-0 top-0 ${artworkAspectClassName}`}
				/>
			</div>
		</article>
	);
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
	return (
		<div className="rounded-xl border border-white/10 bg-white/[0.025] px-6 py-16 text-center">
			<h2 className="text-lg font-semibold text-white/80">{title}</h2>
			<p className="mt-2 text-sm text-white/35">{detail}</p>
		</div>
	);
}

function uniqueItems(items: MediaItem[]) {
	const seen = new Set<string>();
	return items.filter((item) => {
		if (seen.has(item.Id)) return false;
		seen.add(item.Id);
		return true;
	});
}
