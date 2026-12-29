"use client";

import {
	Captions,
	Download,
	LoaderCircle,
	Search,
	Upload,
	X,
} from "lucide-react";
import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { useFullscreenPortalTarget } from "@/components/ui/fullscreen-portal";
import { SubtitleUpload } from "@/components/ui/subtitle-upload";
import { PrimaryActionButton } from "@/components/ui/primary-action-button";
import {
	downloadBazarrSubtitle,
	getBazarrStatus,
	searchBazarrSubtitles,
	type BazarrSearchResult,
	type BazarrStatus,
	type BazarrSubtitleMatch,
} from "@/lib/media-api";
import { useI18n } from "@/lib/i18n";
import type { AuthSession } from "@/lib/session";

const focusStyle =
	"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";
const tabStyle =
	"flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1 py-2 text-xs font-medium transition motion-reduce:transition-none sm:gap-2 sm:px-2 sm:text-sm " +
	focusStyle;

export function isSubtitleDownloaderAvailable(status: BazarrStatus | null) {
	return status?.state === "matched" || status?.state === "download_started";
}

function resultLanguage(value: string | null | undefined, locale: string) {
	if (!value?.trim()) return null;
	try {
		return (
			new Intl.DisplayNames(locale, { type: "language", fallback: "none" }).of(
				value,
			) || value
		);
	} catch {
		return value;
	}
}

function SubtitleModal({
	session,
	itemId,
	sourceId,
	onClose,
	onDownloaded,
	downloadStarted,
}: {
	session: AuthSession;
	itemId: string;
	sourceId: string;
	onClose: () => void;
	onDownloaded: () => void;
	downloadStarted: boolean;
}) {
	const { t, locale } = useI18n();
	const portalTarget = useFullscreenPortalTarget();
	const [tab, setTab] = useState<"search" | "upload">("search");
	const [uploadAvailable, setUploadAvailable] = useState(false);
	const [uploadBusy, setUploadBusy] = useState(false);
	const [uploadDirty, setUploadDirty] = useState(false);
	const [busy, setBusy] = useState<string | null>(null);
	const [search, setSearch] = useState<BazarrSearchResult | null>(null);
	const [error, setError] = useState<"search" | "download" | null>(null);
	const [downloaded, setDownloaded] = useState<Set<string>>(() => new Set());
	const dialogRef = useRef<HTMLDivElement>(null);
	const closeRef = useRef<HTMLButtonElement>(null);
	const tabsRef = useRef<HTMLDivElement>(null);
	const live = useRef(true);
	const pending = useRef(false);

	useEffect(() => {
		if (!portalTarget) return;
		live.current = true;
		const previous =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		closeRef.current?.focus();
		return () => {
			live.current = false;
			if (previous?.isConnected) previous.focus();
		};
	}, [portalTarget]);

	const close = useCallback(() => {
		if (!pending.current && !uploadBusy) onClose();
	}, [onClose, uploadBusy]);
	const changeAvailability = useCallback((available: boolean) => {
		setUploadAvailable(available);
		if (!available) setTab("search");
	}, []);

	function handleDialogKey(event: KeyboardEvent<HTMLDivElement>) {
		if (event.defaultPrevented) return;
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}
		if (event.key !== "Tab" || !dialogRef.current) return;
		const focusable = Array.from(
			dialogRef.current.querySelectorAll<HTMLElement>(
				"button:not([disabled]):not([tabindex='-1']), input:not([disabled]):not([hidden]):not([tabindex='-1']), select:not([disabled]), a[href], [tabindex='0']",
			),
		).filter((element) => !element.closest("[hidden], .hidden"));
		if (!focusable.length) {
			event.preventDefault();
			dialogRef.current.focus();
			return;
		}
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (
			event.shiftKey &&
			(document.activeElement === first ||
				!dialogRef.current.contains(document.activeElement))
		) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}
	function handleTabsKey(event: KeyboardEvent<HTMLDivElement>) {
		if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
		event.preventDefault();
		const next = !uploadAvailable
			? "search"
			: event.key === "Home"
				? "search"
				: event.key === "End"
					? "upload"
					: tab === "search"
						? "upload"
						: "search";
		setTab(next);
		tabsRef.current
			?.querySelector<HTMLButtonElement>("[data-tab='" + next + "']")
			?.focus();
	}
	async function findSubtitles() {
		if (pending.current) return;
		pending.current = true;
		setBusy("search");
		setError(null);
		setSearch(null);
		try {
			const result = await searchBazarrSubtitles(session, itemId, sourceId);
			if (live.current) setSearch(result);
		} catch {
			if (live.current) setError("search");
		} finally {
			pending.current = false;
			if (live.current) setBusy(null);
		}
	}
	async function download(matchId: string) {
		if (pending.current) return;
		pending.current = true;
		setBusy(matchId);
		setError(null);
		try {
			await downloadBazarrSubtitle(session, itemId, sourceId, matchId);
			if (live.current) {
				setDownloaded((previous) => new Set(previous).add(matchId));
				onDownloaded();
			}
		} catch {
			if (live.current) setError("download");
		} finally {
			pending.current = false;
			if (live.current) setBusy(null);
		}
	}
	if (!portalTarget) return null;
	return createPortal(
		<div
			className="zenstream-window-sticky fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-6"
			onPointerDown={(event) => {
				if (event.target === event.currentTarget && !uploadDirty) close();
			}}
		>
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 bg-black/65 backdrop-blur-sm"
			/>
			<div
				ref={dialogRef}
				role="dialog"
				aria-modal="true"
				aria-labelledby="subtitle-manage-title"
				aria-describedby="subtitle-manage-description"
				tabIndex={-1}
				onKeyDown={handleDialogKey}
				className="relative flex max-h-[calc(100dvh-1rem)] w-full max-w-[640px] flex-col overflow-hidden rounded-2xl border border-[var(--c-glass-border)] bg-black/35 shadow-2xl shadow-black/50 backdrop-blur-2xl sm:max-h-[calc(100dvh-3rem)]"
			>
				<header className="shrink-0 px-5 pt-5 sm:px-6 sm:pt-6">
					<div className="flex items-start justify-between gap-3">
						<div className="flex min-w-0 items-center gap-2.5">
							<Captions aria-hidden="true" className="size-5 shrink-0 text-white/75" />
							<h2
								id="subtitle-manage-title"
								className="text-lg font-semibold tracking-tight text-white"
							>
								{t("bazarrSubtitles")}
							</h2>
						</div>
						<button
							ref={closeRef}
							type="button"
							aria-label={t("close")}
							disabled={uploadBusy || busy !== null}
							onClick={close}
							className={
								"flex size-10 shrink-0 items-center justify-center rounded-lg text-white/60 transition hover:bg-white/10 hover:text-white disabled:opacity-40 " +
								focusStyle
							}
						>
							<X aria-hidden="true" className="size-4" />
						</button>
					</div>
					<p
						id="subtitle-manage-description"
						className="mt-1 text-sm leading-6 text-white/60"
					>
						{t("subtitleManageDescription")}
					</p>
					<div
						ref={tabsRef}
						role="tablist"
						aria-label={t("bazarrSubtitles")}
						onKeyDown={handleTabsKey}
						className="my-5 flex gap-1 rounded-xl border border-[var(--c-glass-border)] bg-[var(--c-glass)] p-1"
					>
						{(
							["search", ...(uploadAvailable ? ["upload" as const] : [])] as const
						).map((value) => {
							const selected = tab === value;
							const Icon = value === "search" ? Search : Upload;
							return (
								<button
									key={value}
									type="button"
									role="tab"
									data-tab={value}
									id={"subtitle-tab-" + value}
									aria-controls={"subtitle-panel-" + value}
									aria-selected={selected}
									tabIndex={selected ? 0 : -1}
									onClick={() => setTab(value)}
									className={
										tabStyle +
										(selected
											? " bg-white/[.12] text-white"
											: " text-white/60 hover:bg-white/[.06] hover:text-white")
									}
								>
									<Icon aria-hidden="true" className="size-3.5 shrink-0 sm:size-4" />
									<span className="min-w-0 break-words">
										{t(value === "search" ? "subtitleSearchTab" : "subtitleUploadTitle")}
									</span>
								</button>
							);
						})}
					</div>
				</header>
				<section
					role="tabpanel"
					id="subtitle-panel-search"
					aria-labelledby="subtitle-tab-search"
					hidden={tab !== "search"}
					className={
						tab === "search"
							? "min-h-0 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-6 sm:pb-6"
							: "hidden"
					}
				>
					{error && (
						<p role="alert" className="mb-3 text-sm text-red-300">
							{t(error === "search" ? "bazarrSearchFailed" : "bazarrDownloadFailed")}
						</p>
					)}
					{(downloadStarted || downloaded.size > 0) && (
						<p
							role="status"
							className="mb-3 rounded-lg border border-[var(--c-glass-border)] bg-[var(--c-glass)] p-3 text-sm text-white/70"
						>
							{t("bazarrDownloadQueued")}
						</p>
					)}
					{search && search.matches.length > 0 ? (
						<div className="divide-y divide-[var(--c-glass-border)] rounded-xl border border-[var(--c-glass-border)]">
							{search.matches.map((match: BazarrSubtitleMatch) => (
								<div
									key={match.matchId}
									className="flex flex-wrap items-center gap-3 px-3 py-3 sm:px-4"
								>
									<div className="min-w-0 flex-1 basis-40">
										<p className="break-words text-sm font-semibold text-white/90">
											{resultLanguage(match.language, locale) || match.name}
										</p>
										{match.releaseName && (
											<p className="break-words text-xs text-white/65">
												{match.releaseName}
											</p>
										)}
										<div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-white/55">
											{match.provider && <span>{match.provider}</span>}
											{typeof match.score === "number" && Number.isFinite(match.score) && (
												<span>{match.score}</span>
											)}
											{match.forced && <span>{t("subtitleUploadForced")}</span>}
											{match.hearingImpaired && <span>{t("subtitleUploadHi")}</span>}
										</div>
									</div>
									<button
										type="button"
										disabled={busy !== null || downloaded.has(match.matchId)}
										onClick={() => void download(match.matchId)}
										className={
											"inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--c-glass-border)] px-3 text-sm font-medium text-white/80 hover:bg-[var(--c-glass)] disabled:opacity-50 " +
											focusStyle
										}
									>
										{busy === match.matchId ? (
											<LoaderCircle
												aria-hidden="true"
												className="size-4 animate-spin motion-reduce:animate-none"
											/>
										) : (
											<Download aria-hidden="true" className="size-4" />
										)}
										{t(
											downloaded.has(match.matchId)
												? "bazarrDownloadQueued"
												: "bazarrDownload",
										)}
									</button>
								</div>
							))}
						</div>
					) : (
						<div className="flex min-h-56 flex-col items-center justify-center gap-2 px-2 py-5 text-center">
							<Search aria-hidden="true" className="mb-1 size-7 text-white/50" />
							<h3 className="text-base font-semibold text-white/90">
								{t("bazarrFindSubtitles")}
							</h3>
							<p
								role={search ? "status" : undefined}
								className="text-sm text-white/60"
							>
								{t(search ? "bazarrNoMatches" : "subtitleSearchDescription")}
							</p>
							<PrimaryActionButton
								type="button"
								disabled={busy !== null}
								onClick={() => void findSubtitles()}
								className="mt-3 h-10 rounded-lg shadow-none"
							>
								{busy === "search" && (
									<LoaderCircle
										aria-hidden="true"
										className="size-4 animate-spin motion-reduce:animate-none"
									/>
								)}
								{t(busy === "search" ? "bazarrSearching" : "bazarrFindSubtitles")}
							</PrimaryActionButton>
						</div>
					)}
				</section>
				<div
					role="tabpanel"
					id="subtitle-panel-upload"
					aria-labelledby="subtitle-tab-upload"
					hidden={tab !== "upload"}
					className={tab === "upload" ? "flex min-h-0 flex-1 flex-col" : "hidden"}
				>
					<SubtitleUpload
						session={session}
						itemId={itemId}
						sourceId={sourceId}
						active={tab === "upload"}
						onClose={close}
						onAvailabilityChange={changeAvailability}
						onBusyChange={setUploadBusy}
						onDirtyChange={setUploadDirty}
					/>
				</div>
			</div>
		</div>,
		portalTarget,
	);
}

export function BazarrSubtitles({
	session,
	itemId,
	sourceId,
	open,
	onOpenChange,
	onAvailabilityChange,
}: {
	session: AuthSession;
	itemId: string;
	sourceId?: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onAvailabilityChange: (available: boolean) => void;
}) {
	const [status, setStatus] = useState<BazarrStatus | null>(null);
	useEffect(() => {
		if (!sourceId) {
			onAvailabilityChange(false);
			return;
		}
		let active = true;
		let timer: number | undefined;
		let attempts = 0;
		onAvailabilityChange(false);
		const checkStatus = () => {
			attempts++;
			void getBazarrStatus(session, itemId, sourceId).then(
				(value) => {
					if (!active) return;
					setStatus(value);
					onAvailabilityChange(isSubtitleDownloaderAvailable(value));
					if (value?.state === "checking" && attempts < 8)
						timer = window.setTimeout(checkStatus, 3000);
				},
				() => {
					if (active) {
						setStatus(null);
						onAvailabilityChange(false);
					}
				},
			);
		};
		const frame = requestAnimationFrame(checkStatus);
		return () => {
			cancelAnimationFrame(frame);
			if (timer !== undefined) window.clearTimeout(timer);
			active = false;
		};
	}, [session, itemId, sourceId, onAvailabilityChange]);
	if (!open || !sourceId || !isSubtitleDownloaderAvailable(status)) return null;
	return (
		<SubtitleModal
			key={JSON.stringify([session.userId, itemId, sourceId])}
			session={session}
			itemId={itemId}
			sourceId={sourceId}
			onClose={() => onOpenChange(false)}
			downloadStarted={status?.state === "download_started"}
			onDownloaded={() => {
				setStatus((current) =>
					current ? { ...current, state: "download_started" } : current,
				);
				onAvailabilityChange(true);
			}}
		/>
	);
}
