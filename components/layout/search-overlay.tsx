"use client";
import {
	type FormEvent,
	type KeyboardEvent,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { getSearchItems, posterImage, type MediaItem } from "@/lib/media-api";
import type { AuthSession } from "@/lib/session";
import { BlurHashImage } from "@/components/ui/blurhash-image";

type PendingSearch = {
	query: string;
	version: number;
	session: AuthSession;
};

type ActiveSearch = PendingSearch & {
	controller: AbortController;
};

export function SearchOverlay({
	session,
	currentQuery,
	onClose,
	returnFocusRef,
}: {
	session: AuthSession;
	currentQuery?: string;
	onClose: () => void;
	returnFocusRef?: RefObject<HTMLButtonElement | null>;
}) {
	const { t } = useI18n();
	const router = useRouter();
	const [query, setQuery] = useState("");
	const [suggestions, setSuggestions] = useState<MediaItem[]>([]);
	const [resultQuery, setResultQuery] = useState("");
	const [error, setError] = useState(false);
	const dialogRef = useRef<HTMLDialogElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const requestVersionRef = useRef(0);
	const activeSearchRef = useRef<ActiveSearch | null>(null);
	const queuedSearchRef = useRef<PendingSearch | null>(null);
	const mountedRef = useRef(true);

	const handleQueryChange = (value: string) => {
		setQuery(value);
		setError(false);
		if (!value.trim()) {
			setSuggestions([]);
			setResultQuery("");
		}
	};

	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		const returnFocus = returnFocusRef?.current;
		dialog.showModal();
		inputRef.current?.focus();
		return () => {
			dialog.close();
			returnFocus?.focus();
		};
	}, [returnFocusRef]);
	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			queuedSearchRef.current = null;
			activeSearchRef.current?.controller.abort();
		};
	}, []);
	useEffect(() => {
		const value = query.trim();
		const requestVersion = ++requestVersionRef.current;
		queuedSearchRef.current = value
			? { query: value, version: requestVersion, session }
			: null;
		activeSearchRef.current?.controller.abort();

		const drainSearchQueue = () => {
			if (
				!mountedRef.current ||
				activeSearchRef.current ||
				!queuedSearchRef.current
			)
				return;
			const next = queuedSearchRef.current;
			queuedSearchRef.current = null;
			const active: ActiveSearch = {
				...next,
				controller: new AbortController(),
			};
			activeSearchRef.current = active;
			const isCurrent = () =>
				mountedRef.current &&
				!active.controller.signal.aborted &&
				requestVersionRef.current === active.version;
			getSearchItems(active.session, active.query, {
				limit: 8,
				signal: active.controller.signal,
			})
				.then((results) => {
					if (!isCurrent()) return;
					setSuggestions(results);
					setResultQuery(active.query);
					setError(false);
				})
				.catch(() => {
					if (isCurrent()) setError(true);
				})
				.finally(() => {
					if (activeSearchRef.current !== active) return;
					activeSearchRef.current = null;
					drainSearchQueue();
				});
		};
		drainSearchQueue();
		return () => {
			if (activeSearchRef.current?.version === requestVersion)
				activeSearchRef.current.controller.abort();
		};
	}, [query, session]);

	const wrapTab = (event: KeyboardEvent<HTMLDialogElement>) => {
		if (event.key !== "Tab") return;
		const controls = event.currentTarget.querySelectorAll<HTMLElement>(
			"input:not([disabled]), button:not([disabled])",
		);
		const first = controls[0];
		const last = controls[controls.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last?.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first?.focus();
		}
	};

	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (!query.trim()) return;
		onClose();
		if (query.trim() === currentQuery?.trim()) return;
		router.push(`/search?q=${encodeURIComponent(query.trim())}`);
	};
	const select = (item: MediaItem) => {
		onClose();
		if (item.Type === "MusicArtist") {
			router.push(`/artist/${encodeURIComponent(item.Id)}`);
			return;
		}
		if (item.Type === "MusicAlbum") {
			router.push(`/album/${encodeURIComponent(item.Id)}`);
			return;
		}
		if (item.Type === "Audio") {
			const albumId = item.AlbumId ?? item.Id;
			const track = item.AlbumId ? `?trackId=${encodeURIComponent(item.Id)}` : "";
			router.push(`/album/${encodeURIComponent(albumId)}${track}`);
			return;
		}
		router.push(`/show/${encodeURIComponent(item.Id)}`);
	};
	return (
		<dialog
			ref={dialogRef}
			aria-label={t("search")}
			className="zenstream-window-viewport fixed inset-0 m-0 h-full max-h-none w-full max-w-none flex-col items-center overflow-y-auto overscroll-contain bg-black/80 px-4 pb-4 pt-24 text-inherit backdrop-blur-xl open:flex backdrop:bg-transparent"
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
			onKeyDown={wrapTab}
			onClick={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className="w-full max-w-xl">
				<form onSubmit={submit} className="relative">
					<div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-5 py-3.5 backdrop-blur-xl focus-within:border-violet-400/40">
						<Search className="h-[18px] w-[18px] shrink-0 icon-muted" />
						<input
							ref={inputRef}
							value={query}
							onChange={(event) => handleQueryChange(event.target.value)}
							placeholder={t("searchPlaceholder")}
							className="flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/25"
							aria-label={t("search")}
						/>
						<button
							type="button"
							aria-label={t("close")}
							onClick={onClose}
							className="text-xs uppercase tracking-wider text-white/35 transition hover:text-white/70"
						>
							<X className="h-4 w-4 icon-muted" />
						</button>
					</div>
					{(error || resultQuery) && (
						<div className="mt-2 max-h-[min(60dvh,24rem)] overflow-y-auto overscroll-contain rounded-xl border border-white/10 bg-black/25 p-1 shadow-2xl backdrop-blur-xl">
							{error && (
								<p className="px-4 py-3 text-xs text-red-200/70">
									{t("searchLoadFailed")}
								</p>
							)}
							{!error && suggestions.length === 0 && resultQuery && (
								<p className="px-4 py-3 text-xs text-white/45">
									{t("noSearchResults")}
								</p>
							)}
							{suggestions.map((item) => {
								const music = isMusicItem(item);
								const image = posterImage(item);
								return (
									<button
										type="button"
										key={item.Id}
										onClick={() => select(item)}
										className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-white/[0.06]"
									>
										<div
											className={`relative h-12 shrink-0 overflow-hidden rounded bg-white/5 ${music ? "w-12" : "w-9"}`}
										>
											{image && (
												<BlurHashImage
													image={image}
													alt=""
													sizes={music ? "48px" : "36px"}
													className="h-full w-full object-cover"
												/>
											)}
										</div>
										<span className="min-w-0">
											<span className="block truncate text-sm text-white/80">
												{item.Name}
											</span>
											<span className="block text-xs text-white/35">
												{searchTypeLabel(item, t)}
												{item.ProductionYear ? ` · ${item.ProductionYear}` : ""}
											</span>
										</span>
									</button>
								);
							})}
						</div>
					)}
				</form>
			</div>
		</dialog>
	);
}

function isMusicItem(item: MediaItem) {
	return (
		item.Type === "MusicArtist" ||
		item.Type === "MusicAlbum" ||
		item.Type === "Audio"
	);
}

function searchTypeLabel(item: MediaItem, t: ReturnType<typeof useI18n>["t"]) {
	if (item.Type === "MusicArtist") return t("artist");
	if (item.Type === "MusicAlbum") return t("album");
	if (item.Type === "Audio") return t("track");
	if (item.Type === "Episode") return t("episodeLabel");
	return item.Type === "Series" ? t("series") : t("movie");
}
