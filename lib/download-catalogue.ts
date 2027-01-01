import type {
	DownloadSnapshot,
	DownloadEntry,
	DesktopDownloads,
} from "./desktop-downloads";
import type {
	MediaItem,
	LibraryView,
	HomeData,
	DetailData,
	AudioAlbumData,
	ArtistData,
	SearchFilter,
	SearchPage,
} from "./media-api";
import type { Playlist } from "./playlists";
import { localRows, localLists, fold } from "./local-library";
import { translate, type Locale } from "./i18n";

function leaf(e: DownloadEntry): MediaItem {
	return {
		Id: e.itemId,
		Name: e.title,
		Type: e.type,
		LibraryId: e.libraryId,
		Overview: e.overview,
		ProductionYear: e.year ?? undefined,
		PremiereDate: e.releaseDate,
		ReleaseDate: e.releaseDate,
		Genres: e.genres,
		OfficialRating: e.officialRating,
		CommunityRating: e.communityRating,
		LocalArtwork: e.artwork,
		LocalBackdrop: e.backdrop,
		SeriesId: e.type === "Episode" ? e.parentId : undefined,
		SeriesName: e.type === "Episode" ? e.parentTitle : undefined,
		SeasonId:
			e.type === "Episode"
				? e.seasonId || JSON.stringify([e.parentId, e.season])
				: undefined,
		ParentIndexNumber: e.season ?? undefined,
		IndexNumber: e.index ?? undefined,
		TrackNumber: e.index ?? undefined,
		DiscNumber: e.disc,
		AlbumId: e.type === "Audio" ? e.parentId : undefined,
		Album: e.type === "Audio" ? e.parentTitle : undefined,
		ArtistId: e.artistId,
		AlbumArtist: e.artist,
		Artists: e.artist ? [e.artist] : [],
		DurationSeconds: e.duration,
		RunTimeTicks: (e.duration ?? 0) * 10000000,
		UserData: {
			Played: e.completed,
			IsFavorite: e.favorite,
			IsFollowing: e.following,
			PlaybackPositionTicks: e.resumeAt * 10000000,
			PlayedPercentage: e.duration ? (100 * e.resumeAt) / e.duration : undefined,
		},
	};
}

export function downloadCatalogue(
	snapshot: DownloadSnapshot,
	locale: Locale = "en",
	setItemState?: DesktopDownloads["setItemState"],
) {
	const bridge =
		typeof window === "undefined" ? undefined : window.zenstreamDesktop;
	const writeItemState = setItemState ?? bridge?.setItemState?.bind(bridge);
	const saved = localRows(snapshot.entries).map((entry) => {
		const state = snapshot.itemStates?.[entry.itemId];
		return state
			? {
					...entry,
					completed: state.played ?? entry.completed,
					favorite: state.favorite ?? entry.favorite,
					following: state.following ?? entry.following,
				}
			: entry;
	});
	const byId = new Map(saved.map((e) => [e.itemId, e]));
	const nodes = new Map<string, MediaItem>();
	const libraries = new Map<string, LibraryView>();
	const roots = new Map<string, Map<string, MediaItem>>();
	const children = new Map<string, Map<string, MediaItem>>();
	function insert(parent: string, item: MediaItem, table = children) {
		let list = table.get(parent);
		if (!list) table.set(parent, (list = new Map()));
		list.set(item.Id, item);
		nodes.set(item.Id, item);
	}
	for (const row of saved) {
		const item = leaf(row);
		const lib = row.libraryId;
		let root = item;
		if (
			row.parentId &&
			row.parentTitle &&
			(row.type === "Episode" || row.type === "Audio")
		) {
			const series = row.type === "Episode";
			const previous = nodes.get(row.parentId);
			root = {
				Id: row.parentId,
				Type: series ? "Series" : "MusicAlbum",
				Name: row.parentTitle,
				LibraryId: lib,
				Overview: row.parentOverview || previous?.Overview,
				ProductionYear:
					row.parentDetails?.year ?? row.parentYear ?? previous?.ProductionYear,
				PremiereDate: row.parentDetails?.releaseDate ?? previous?.PremiereDate,
				ReleaseDate: row.parentDetails?.releaseDate ?? previous?.ReleaseDate,
				Genres: row.parentDetails?.genres ?? previous?.Genres,
				OfficialRating:
					row.parentDetails?.officialRating ?? previous?.OfficialRating,
				CommunityRating:
					row.parentDetails?.communityRating ?? previous?.CommunityRating,
				DurationSeconds: row.parentDetails?.duration ?? previous?.DurationSeconds,
				RunTimeTicks: row.parentDetails?.duration
					? row.parentDetails.duration * 10000000
					: previous?.RunTimeTicks,
				LocalArtwork:
					row.parentArtwork ||
					previous?.LocalArtwork ||
					(!series ? row.artwork : undefined),
				// A saved episode backdrop can still feature its series when the
				// series has no saved backdrop. Never use a portrait as a backdrop.
				LocalBackdrop:
					row.parentBackdrop ||
					previous?.LocalBackdrop ||
					(series ? row.backdrop : undefined),
				ArtistId: row.artistId,
				AlbumArtist: row.artist,
				UserData: {
					IsFollowing: snapshot.lists?.watchlist?.includes(row.parentId),
					UnplayedItemCount: series
						? (previous?.UserData?.UnplayedItemCount ?? 0) + (row.completed ? 0 : 1)
						: undefined,
				},
			};
			if (series && item.SeasonId) {
				const season: MediaItem = nodes.get(item.SeasonId) ?? {
					Id: item.SeasonId,
					Type: "Season",
					Name: row.seasonName || String(row.season ?? ""),
					SeriesId: root.Id,
					IndexNumber: row.season ?? undefined,
					LibraryId: lib,
					LocalArtwork: row.seasonArtwork,
				};
				season.UserData = {
					...season.UserData,
					UnplayedItemCount:
						(season.UserData?.UnplayedItemCount ?? 0) + (row.completed ? 0 : 1),
				};
				insert(root.Id, season);
				insert(season.Id, item);
			} else {
				insert(root.Id, item);
				if (row.artistId && row.artist) {
					nodes.set(row.artistId, {
						Id: row.artistId,
						Name: row.artist,
						Type: "MusicArtist",
						LibraryId: lib,
						LocalArtwork: row.artwork,
					});
					insert(row.artistId, root);
				}
			}
		}
		nodes.set(root.Id, root);
		if (!lib) continue;
		const original = snapshot.lists?.libraries?.find((l) => l.id === lib);
		libraries.set(lib, {
			Id: lib,
			Name:
				original?.name ||
				row.libraryName ||
				libraries.get(lib)?.Name ||
				translate(
					locale,
					row.type === "Episode"
						? "series"
						: row.type === "Audio"
							? "downloadMusic"
							: "movies",
				),
			Type: "CollectionFolder",
			CollectionType:
				original?.type === "tv_series"
					? "tvshows"
					: original?.type ||
						(row.type === "Audio"
							? "music"
							: row.type === "Episode"
								? "tvshows"
								: "movies"),
		});
		insert(lib, root, roots);
	}
	// Parent nodes are derived from saved children, so apply their state after
	// constructing the hierarchy. The snapshot remains the source of truth.
	for (const [id, state] of Object.entries(snapshot.itemStates ?? {})) {
		const item = nodes.get(id);
		if (!item) continue;
		item.UserData = {
			...item.UserData,
			...(state.played !== undefined && { Played: state.played }),
			...(state.favorite !== undefined && { IsFavorite: state.favorite }),
			...(state.following !== undefined && { IsFollowing: state.following }),
		};
	}
	const views = [...libraries.values()].sort(
		(a, b) =>
			(snapshot.lists?.libraries?.findIndex((l) => l.id === a.Id) ?? 0) -
			(snapshot.lists?.libraries?.findIndex((l) => l.id === b.Id) ?? 0),
	);
	const all = [...nodes.values()];
	const child = (id: string) =>
		[...(children.get(id)?.values() ?? [])].sort(
			(a, b) =>
				(a.DiscNumber ?? 0) - (b.DiscNumber ?? 0) ||
				(a.IndexNumber ?? 0) - (b.IndexNumber ?? 0),
		);
	const library = (id: string) => [...(roots.get(id)?.values() ?? [])];
	const watchlistIds = new Set(
		snapshot.lists?.watchlist ??
			saved.filter((e) => e.following).map((e) => e.itemId),
	);
	for (const [id, state] of Object.entries(snapshot.itemStates ?? {})) {
		if (state.following === true) watchlistIds.add(id);
		if (state.following === false) watchlistIds.delete(id);
	}
	const watchlist = [...watchlistIds].flatMap((id) => nodes.get(id) ?? []);
	const favorites = all.filter((item) => item.UserData?.IsFavorite);
	const playlists: Playlist[] = localLists(saved, snapshot.lists).playlists.map(
		(p) => ({
			id: p.id,
			name: p.name,
			description: null,
			isPrivate: true,
			itemCount: p.tracks.length,
			createdAt: "",
			updatedAt: "",
			isOwner: false,
			artworkItems: p.tracks.slice(0, 4).map(leaf),
			items: p.tracks.map((t, i) => ({
				entryId: p.id + "-" + i,
				position: i,
				addedAt: "",
				item: leaf(t),
			})),
		}),
	);
	const home: HomeData = {
		latestItems: views.flatMap((v) => library(v.Id)).slice(0, 12),
		continueWatching: saved
			.filter((e) => e.type !== "Audio" && e.resumeAt > 0 && !e.completed)
			.sort((a, b) => (b.lastPlayedAt ?? "").localeCompare(a.lastPlayedAt ?? ""))
			.map(leaf),
		nextUp: (snapshot.lists?.nextUp ?? []).flatMap((id) => {
			const row = byId.get(id);
			return row?.type === "Episode" && !row.completed ? [leaf(row)] : [];
		}),
		myList: watchlist,
		favoriteMusic: favorites.filter(
			(i) => i.Type === "Audio" || i.Type === "MusicAlbum",
		),
		libraryRows: views.map((v) => ({
			libraryId: v.Id,
			libraryName: v.Name,
			titleKey: "newlyAddedOn",
			items: library(v.Id),
			variant: v.CollectionType === "music" ? "square" : "poster",
		})),
	};
	function detail(id: string, seasonId?: string | null): DetailData | null {
		const item = nodes.get(id);
		if (!item) return null;
		const seasons = child(item.SeriesId ?? id).filter((s) => s.Type === "Season");
		const season =
			seasons.find((s) => s.Id === (seasonId || item.SeasonId)) ??
			seasons.find((s) => s.IndexNumber === 1) ??
			seasons[0];
		return {
			item,
			seasons,
			episodes: season ? child(season.Id) : [],
			similar: [],
		};
	}
	function album(id: string): AudioAlbumData | null {
		const album = nodes.get(id);
		if (!album) return null;
		return {
			album,
			tracks: child(id),
			artist: album.ArtistId ? nodes.get(album.ArtistId) : null,
			relatedAlbums: [],
		};
	}
	function artist(id: string): ArtistData | null {
		const artist = nodes.get(id);
		if (!artist) return null;
		const albums = child(id);
		return {
			artist,
			albums,
			tracks: albums.flatMap((a) => child(a.Id)),
			appearsIn: [],
			relatedArtists: [],
		};
	}
	function search(
		query: string,
		options: { type?: SearchFilter; page?: number; pageSize?: number },
	): SearchPage {
		const terms = fold(query).split(/\s+/).filter(Boolean);
		const page = options.page ?? 1,
			pageSize = options.pageSize ?? 20;
		const facets = {
			all: 0,
			series: 0,
			movie: 0,
			collection: 0,
			release: 0,
			artist: 0,
			track: 0,
		};
		const results = all.filter((item) => {
			if (!terms.length || item.Type === "Season") return false;
			const row = byId.get(item.Id);
			const text = fold(
				[
					item.Name,
					row?.originalTitle,
					item.Album,
					item.AlbumArtist,
					item.SeriesName,
				].join(" "),
			);
			if (!terms.every((t) => text.includes(t))) return false;
			const type =
				item.Type === "Movie"
					? "movie"
					: item.Type === "MusicAlbum"
						? "release"
						: item.Type === "Audio"
							? "track"
							: item.Type === "MusicArtist"
								? "artist"
								: "series";
			facets.all++;
			facets[type]++;
			return !options.type || options.type === "all" || options.type === type;
		});
		return {
			items: results.slice((page - 1) * pageSize, page * pageSize),
			total: results.length,
			page,
			pageSize,
			facets,
		};
	}
	return {
		setItemState: writeItemState,
		views,
		library,
		child,
		nodes,
		home,
		detail,
		album,
		artist,
		search,
		watchlist,
		favorites,
		playlists,
		byId,
	};
}
