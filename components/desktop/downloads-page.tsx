"use client";

import { explicitDesktopLogout } from "@/lib/explicit-sign-in";
import { WatchedIndicator } from "@/components/home/media-card";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";
import {
	ArrowLeft,
	ChevronRight,
	Film,
	Music2,
	Pause,
	Play,
	RotateCw,
	Search,
	Trash2,
	WifiOff,
	X,
} from "lucide-react";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import { Navbar } from "@/components/layout/navbar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { ErrorContent } from "@/components/status/error-content";
import {
	downloadSize as size,
	downloadSettingsHref,
} from "@/lib/desktop-downloads";

import { PrimaryActionButton } from "@/components/ui/primary-action-button";
import type { DownloadEntry, DownloadSnapshot } from "@/lib/desktop-downloads";
import type { AuthSession } from "@/lib/session";
import { catalogImage, revokeAuthSession } from "@/lib/media-api";
import { useI18n } from "@/lib/i18n";

const action =
	"inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm font-medium text-white/75 transition hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-300/60";
const filters = ["all", "movies", "series", "downloadMusic"] as const;
const subscribeBridge = () => () => {};
const browserHasBridge = () => Boolean(window.zenstreamDesktop);
const serverHasBridge = () => true;
type Filter = (typeof filters)[number];

function category(entry: DownloadEntry): Exclude<Filter, "all"> {
	return entry.type === "Movie"
		? "movies"
		: entry.type === "Episode"
			? "series"
			: "downloadMusic";
}

function titleDetails(
	entry: DownloadEntry,
	t: ReturnType<typeof useI18n>["t"],
) {
	if (entry.type === "Episode" && entry.season != null && entry.index != null)
		return t("downloadEpisode", { season: entry.season, episode: entry.index });
	return entry.year
		? String(entry.year)
		: entry.type === "Audio"
			? t("track")
			: entry.type === "Movie"
				? t("movie")
				: "";
}

export function Thumb({
	large = false,
	entry,
	artworkLanguage,
	showWatched = false,
	unwatchedCount,
}: {
	entry: DownloadEntry;
	artworkLanguage?: string;
	large?: boolean;
	showWatched?: boolean;
	unwatchedCount?: number;
}) {
	const [failed, setFailed] = useState<string[]>([]);
	const Icon = entry.type === "Audio" ? Music2 : Film;
	const catalogThumb = (id: string, type: "Primary" | "Backdrop") => {
		if (!id || !artworkLanguage) return null;
		const params = new URLSearchParams({ language: artworkLanguage, w: "160" });
		return catalogImage(
			`/api/catalog/items/${encodeURIComponent(id)}/images/${type}?${params}`,
		)?.src;
	};
	const src = [
		entry.artwork,
		entry.type === "Movie" ? catalogThumb(entry.itemId, "Backdrop") : null,
		catalogThumb(entry.itemId, "Primary"),
		catalogThumb(entry.parentId, "Primary"),
	].find((source) => source && !failed.includes(source));

	return (
		<div
			className={
				"relative " +
				(large
					? "flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-white/5"
					: "flex h-16 w-18 shrink-0 items-center sm:h-18 sm:w-24")
			}
		>
			{src ? (
				<img
					key={src}
					src={src}
					alt=""
					loading="lazy"
					decoding="async"
					className="block h-auto w-auto max-h-full max-w-full rounded-md object-contain"
					onError={() => setFailed((previous) => [...previous, src])}
				/>
			) : (
				<span className="flex size-12 items-center justify-center rounded-md bg-white/[0.055]">
					<Icon aria-hidden="true" className="size-5 text-white/30" />
				</span>
			)}
			{showWatched && (entry.type === "Movie" || entry.type === "Episode") && (
				<WatchedIndicator
					item={{
						Type: unwatchedCount == null ? entry.type : "Series",
						UserData: { Played: entry.completed },
					}}
					unwatchedCount={unwatchedCount}
				/>
			)}
		</div>
	);
}

function Loading() {
	const { t } = useI18n();
	return (
		<p role="status" className="py-10 text-center text-sm text-white/55">
			{t("loading")}
		</p>
	);
}

export function DownloadsPage({
	session,
	metadataLanguage,
	avatarVersion,
	onLogout,
}: {
	session?: AuthSession;
	metadataLanguage: string;
	avatarVersion: string | null;
	onLogout: () => void;
}) {
	const { t, locale } = useI18n();
	const desktop = useDesktopDownloads();
	const params = useSearchParams();
	const router = useRouter();
	const hasBridge = useSyncExternalStore(
		subscribeBridge,
		browserHasBridge,
		serverHasBridge,
	);
	const [filter, setFilter] = useState<Filter>("all");
	const [sort, setSort] = useState("downloadDefaultOrder");
	const [progressOnly, setProgressOnly] = useState(false);
	const [transferFilter, setTransferFilter] = useState("all");
	const [batch, setBatch] = useState(false);
	const [query, setQuery] = useState("");
	const [confirm, setConfirm] = useState<DownloadEntry | null>(null);
	const [working, setWorking] = useState<string | null>(null);
	const modal = useRef<HTMLDialogElement>(null);
	const deleteAllModal = useRef<HTMLDialogElement>(null);
	const deleteAllAccount = useRef<string | null>(null);
	const snapshot = desktop?.snapshot;
	const tab = params.get("tab");
	const groupId = params.get("group");

	if (!hasBridge) {
		return (
			<main className="p-8 text-center">
				<p>{t("desktopOnlyDownloads")}</p>
				<Link className="mt-3 inline-block underline" href="/">
					{t("home")}
				</Link>
			</main>
		);
	}
	if (!desktop) return <Loading />;
	if (!snapshot)
		return desktop.snapshotFailed ? (
			<ErrorContent
				title={t("downloadInventoryFailed")}
				onRetry={desktop.retrySnapshot}
			/>
		) : (
			<Loading />
		);
	if (snapshot.profile === null)
		return (
			<ErrorContent
				title={t("downloadInventoryUnavailable")}
				message={t("downloadInventorySignIn")}
				action={
					<Link className={action} href="/">
						{t("home")}
					</Link>
				}
			/>
		);

	const saved = snapshot.entries.filter((entry) => entry.status === "saved");
	const transfers = snapshot.entries
		.filter((entry) => entry.status !== "saved")
		.reverse()
		.sort(
			(left, right) =>
				transferPriority[left.status] - transferPriority[right.status],
		);
	const active = transfers.filter((entry) =>
		["downloading", "preparing", "queued"].includes(entry.status),
	).length;
	const back = groupId
		? "/downloads?group=" + encodeURIComponent(groupId)
		: "/downloads";
	const localMode =
		snapshot.offline ||
		!snapshot.connected ||
		(!snapshot.authenticated && !session);
	const onlineSession = localMode ? undefined : session;
	const removingLastFollowedEpisode =
		confirm?.type === "Episode" &&
		snapshot.followedSeries?.some(({ id }) => id === confirm.parentId) &&
		!snapshot.entries.some(
			(entry) =>
				entry.id !== confirm.id &&
				entry.type === "Episode" &&
				entry.parentId === confirm.parentId,
		);

	async function job(
		entry: DownloadEntry,
		operation: "pause" | "retry" | "remove",
	) {
		if (!desktop) return;
		setWorking(entry.id);
		try {
			await desktop.api.action(entry.id, operation);
		} catch {
			desktop.notify("downloadUpdateFailed", true);
		} finally {
			setWorking(null);
		}
	}

	const groups = new Map<string, DownloadEntry[]>();
	for (const entry of saved) {
		const key = entry.parentId || entry.itemId;
		const list = groups.get(key);
		if (list) list.push(entry);
		else groups.set(key, [entry]);
	}
	const group = groupId ? groups.get(groupId) : undefined;
	const normalize = (value: string) => value.normalize("NFKC").toLowerCase();
	const term = normalize(query.trim());
	const matches = (entry: DownloadEntry) =>
		normalize(entry.title + " " + entry.parentTitle).includes(term);
	const rows = Array.from(groups).filter(
		([, entries]) =>
			(filter === "all" || category(entries[0]) === filter) &&
			entries.some(matches),
	);
	const label = (entry: DownloadEntry) => entry.parentTitle || entry.title;
	if (sort === "downloadByTitle")
		rows.sort(([, a], [, b]) =>
			label(a[0]).localeCompare(label(b[0]), locale, { numeric: true }),
		);
	if (sort === "downloadLargest") {
		const sizes = new Map(
			rows.map(([id, items]) => [id, items.reduce((sum, e) => sum + e.total, 0)]),
		);
		rows.sort(([a], [b]) => sizes.get(b)! - sizes.get(a)!);
	}
	const continuing = rows.flatMap(([, entries]) =>
		entries.filter((e) => matches(e) && e.resumeAt > 0 && !e.completed),
	);
	const isActive = (e: DownloadEntry) =>
		["downloading", "preparing", "queued"].includes(e.status);
	const visibleTransfers = transfers.filter(
		(e) =>
			transferFilter === "all" ||
			(transferFilter === "downloadActive"
				? isActive(e)
				: e.status === (transferFilter === "downloadPaused" ? "paused" : "failed")),
	);
	const batches = [
		["downloadPauseAll", "pause", visibleTransfers.filter(isActive)],
		[
			"downloadResumeAll",
			"retry",
			visibleTransfers.filter((e) => e.status === "paused"),
		],
		[
			"downloadRetryFailed",
			"retry",
			visibleTransfers.filter((e) => e.status === "failed"),
		],
	] as const;
	async function applyBatch(
		entries: DownloadEntry[],
		operation: "pause" | "retry",
	) {
		if (!desktop || batch) return;
		setBatch(true);
		try {
			for (const entry of entries) await desktop.api.action(entry.id, operation);
		} catch {
			desktop.notify("downloadUpdateFailed", true);
		} finally {
			setBatch(false);
		}
	}
	async function deleteAll() {
		if (
			!desktop?.api.removeAll ||
			!snapshot?.accountId ||
			snapshot.accountId !== deleteAllAccount.current ||
			batch
		)
			return;
		setBatch(true);
		try {
			await desktop.api.removeAll(snapshot.accountId);
		} catch {
			desktop.notify("downloadUpdateFailed", true);
		} finally {
			setBatch(false);
		}
	}
	const total = snapshot.entries.reduce(
		(sum, entry) =>
			sum + (entry.status === "saved" ? entry.total : entry.received),
		0,
	);

	return (
		<>
			<Navbar
				displayName={session?.username ?? snapshot.profile ?? "ZenStream"}
				userId={onlineSession?.userId ?? ""}
				avatarVersion={avatarVersion}
				session={
					localMode ? (session?.downloads ? session : undefined) : onlineSession
				}
				localMode={localMode}
				onLogout={async () => {
					try {
						await explicitDesktopLogout(
							desktop.api,
							() => {},
							async () => {
								if (onlineSession) await revokeAuthSession(onlineSession);
							},
						);
						onLogout();
						router.replace("/");
					} catch {
						desktop.notify("downloadSignOutFailed", true);
					}
				}}
			/>
			{!localMode && <MobileNav />}
			<main className="min-h-screen bg-background px-4 pt-24 pb-24 text-foreground sm:px-6 md:px-10">
				{desktop.snapshotFailed && (
					<div role="alert" className="mb-4 flex items-center gap-3 text-sm">
						<span>{t("downloadInventoryFailed")}</span>
						<button type="button" className={action} onClick={desktop.retrySnapshot}>
							{t("retry")}
						</button>
					</div>
				)}
				{(snapshot.offline || !snapshot.connected) && (
					<div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3">
						<div className="flex items-center gap-3 text-sm">
							<WifiOff className="size-4 text-violet-200" />
							<span>
								{snapshot.offline
									? t("downloadOffline")
									: t("downloadServerUnavailable")}
							</span>
						</div>
						<PrimaryActionButton
							type="button"
							onClick={() =>
								void desktop.api
									.offline(false)
									.catch(() => desktop.notify("downloadReconnectFailed", true))
							}
						>
							{snapshot.offline ? t("downloadGoOnline") : t("retry")}
						</PrimaryActionButton>
					</div>
				)}
				{group ? (
					<>
						<Link
							href="/downloads"
							className="inline-flex items-center gap-2 text-sm text-white/55 hover:text-white"
						>
							<ArrowLeft aria-hidden="true" className="size-4" /> {t("downloads")}
						</Link>
						<div className="mt-5 flex items-center gap-5">
							<Thumb
								entry={group[0]}
								showWatched
								unwatchedCount={group.filter((entry) => !entry.completed).length}
							/>
							<div>
								<h1 className="text-3xl font-semibold tracking-tight">
									{group[0].parentTitle || group[0].title}
								</h1>
								<p className="mt-1 text-sm text-white/55">
									{t("downloadAvailableLocal")}
								</p>
							</div>
						</div>
						<div className="mt-8 divide-y divide-white/[0.07]">
							{[...group]
								.sort(
									(left, right) =>
										(left.season ?? 0) - (right.season ?? 0) ||
										(left.index ?? 0) - (right.index ?? 0),
								)
								.map((entry) => (
									<SavedRow
										key={entry.id}
										entry={entry}
										href={back + "&play=" + entry.id}
										remove={() => {
											setConfirm(entry);
											modal.current?.showModal();
										}}
									/>
								))}
						</div>
					</>
				) : (
					<>
						<div className="mb-7 flex flex-wrap items-end justify-between gap-4">
							<div className="space-y-2">
								<h1 className="text-3xl font-bold tracking-tight">{t("downloads")}</h1>
								{(snapshot.pendingSync ?? 0) > 0 && (
									<p className="text-sm text-violet-200">
										{t("downloadPendingSync", { count: snapshot.pendingSync! })}
									</p>
								)}
								{total > 0 && (
									<p className="flex items-center gap-2 text-sm text-white/50">
										{t("downloadLocalSize", { size: size(total, locale) })}
									</p>
								)}
							</div>
							{snapshot.entries.length > 0 &&
								snapshot.accountId &&
								desktop.api.removeAll && (
									<button
										type="button"
										className={action}
										disabled={batch || snapshot.storage?.moving}
										onClick={() => {
											deleteAllAccount.current = snapshot.accountId ?? null;
											deleteAllModal.current?.showModal();
										}}
									>
										<Trash2 aria-hidden="true" className="size-4" />
										{t("downloadRemoveAll")}
									</button>
								)}
							<Link href={downloadSettingsHref} className={action}>
								{t("downloadSettings")}
							</Link>
						</div>
						<nav
							aria-label={t("downloads")}
							className="mb-7 flex items-center border-b border-white/10"
						>
							<Link
								href="/downloads"
								aria-current={tab !== "transfers" ? "page" : undefined}
								className={
									"-mb-px border-b-2 px-4 py-3 text-sm font-semibold transition-colors " +
									(tab !== "transfers"
										? "border-white text-white"
										: "border-transparent text-white/50 hover:text-white")
								}
							>
								{t("downloadSaved")}
							</Link>
							<Link
								href="/downloads?tab=transfers"
								aria-current={tab === "transfers" ? "page" : undefined}
								className={
									"-mb-px flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-colors " +
									(tab === "transfers"
										? "border-white text-white"
										: "border-transparent text-white/50 hover:text-white")
								}
							>
								{t("downloadTransfers")}
								{active > 0 && (
									<span className="rounded-full bg-violet-400/15 px-2 py-0.5 text-xs text-violet-200">
										{active}
									</span>
								)}
							</Link>
						</nav>
						{tab === "transfers" ? (
							transfers.length ? (
								<div className="divide-y divide-white/[0.07]">
									<div className="flex flex-wrap gap-2 pb-4">
										{(
											[
												"all",
												"downloadActive",
												"downloadPaused",
												"downloadFailed",
											] as const
										).map((key) => (
											<button
												key={key}
												className={action + " aria-pressed:bg-white/15"}
												aria-pressed={transferFilter === key}
												onClick={() => setTransferFilter(key)}
											>
												{t(key)}
											</button>
										))}
										{batches.map(
											([key, operation, items]) =>
												items.length > 0 && (
													<button
														key={key}
														className={action}
														disabled={
															batch ||
															!!working ||
															!!snapshot.storage?.moving ||
															(operation === "retry" && localMode)
														}
														onClick={() => void applyBatch(items, operation)}
													>
														{t(key)} ({items.length})
													</button>
												),
										)}
									</div>
									{!visibleTransfers.length && (
										<p className="py-4">{t("downloadNoResults")}</p>
									)}
									{visibleTransfers.map((entry) => (
										<TransferRow
											key={entry.id}
											entry={entry}
											snapshot={snapshot}
											artworkLanguage={onlineSession ? metadataLanguage : undefined}
											busy={batch || working === entry.id}
											onAction={(operation) => void job(entry, operation)}
											onCancel={() => {
												setConfirm(entry);
												modal.current?.showModal();
											}}
										/>
									))}
								</div>
							) : (
								<ErrorContent
									kind="empty-library"
									variant="section"
									title={t("downloadNoTransfers")}
									message={t("downloadNoTransfersHint")}
								/>
							)
						) : saved.length ? (
							<>
								<div className="mb-3 flex flex-wrap items-center justify-between gap-4">
									<div className="flex flex-wrap gap-2" aria-label={t("downloadFilter")}>
										{filters.map((value) => (
											<button
												key={value}
												type="button"
												aria-pressed={filter === value}
												onClick={() => setFilter(value)}
												className={
													"rounded-full border px-3.5 py-1.5 text-sm transition " +
													(filter === value
														? "border-white/18 bg-white/12 text-white"
														: "border-white/10 bg-white/[0.035] text-white/55 hover:text-white")
												}
											>
												{t(value)}
											</button>
										))}
									</div>
									<label className="flex h-10 w-full items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 focus-within:border-violet-300/60 sm:w-64">
										<Search className="size-4 text-white/50" />
										<input
											type="search"
											aria-label={t("downloadSearch")}
											placeholder={t("downloadSearch")}
											value={query}
											onChange={(event) => setQuery(event.target.value)}
											className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/40"
										/>
									</label>
								</div>
								<div className="flex flex-wrap gap-3 py-3">
									<button
										className={action + " aria-pressed:bg-white/15"}
										aria-pressed={progressOnly}
										onClick={() => setProgressOnly(!progressOnly)}
									>
										{t("downloadInProgress")} ({continuing.length})
									</button>
									<select
										aria-label={t("downloadSort")}
										className={action + " bg-zinc-900"}
										value={sort}
										onChange={(event) => setSort(event.target.value)}
									>
										{(
											[
												"downloadDefaultOrder",
												"downloadByTitle",
												"downloadLargest",
											] as const
										).map((key) => (
											<option className="bg-zinc-900" key={key} value={key}>
												{t(key)}
											</option>
										))}
									</select>
								</div>
								{(progressOnly ? continuing.length : rows.length) ? (
									<div className="divide-y divide-white/[0.07]">
										{progressOnly
											? continuing.map((entry) => (
													<SavedRow
														key={entry.id}
														entry={entry}
														href={"/downloads?play=" + entry.id}
														remove={() => {
															setConfirm(entry);
															modal.current?.showModal();
														}}
													/>
												))
											: rows.map(([id, items]) => {
													const entry = items[0];
													return entry.parentId ? (
														<Link
															key={id}
															href={"/downloads?group=" + encodeURIComponent(id)}
															className="flex min-h-20 items-center gap-4 rounded-lg py-3 pr-3 transition hover:bg-white/[0.04]"
														>
															<Thumb
																entry={entry}
																showWatched
																unwatchedCount={
																	entry.type === "Episode"
																		? items.filter((item) => !item.completed).length
																		: undefined
																}
															/>
															<span className="min-w-0 flex-1">
																<span className="block truncate font-medium text-white">
																	{entry.parentTitle || entry.title}
																</span>
																<span className="mt-1 block text-sm text-white/55">
																	{t(
																		entry.type === "Episode"
																			? items.length === 1
																				? "downloadSavedEpisodesOne"
																				: "downloadSavedEpisodes"
																			: items.length === 1
																				? "downloadSavedTracksOne"
																				: "downloadSavedTracks",
																		{ count: items.length },
																	)}
																</span>
															</span>
															<ChevronRight className="size-5 text-white/40" />
														</Link>
													) : (
														<SavedRow
															key={id}
															entry={entry}
															href={"/downloads?play=" + entry.id}
															remove={() => {
																setConfirm(entry);
																modal.current?.showModal();
															}}
														/>
													);
												})}
									</div>
								) : (
									<ErrorContent
										kind="no-results"
										variant="section"
										title={t("downloadNoResults")}
										message={t("downloadNoResultsHint")}
									/>
								)}
							</>
						) : (
							<ErrorContent
								kind="empty-library"
								variant="section"
								title={t("downloadEmpty")}
								message={t(
									localMode ? "downloadEmptyOfflineHint" : "downloadEmptyHint",
								)}
								action={
									!localMode && (
										<Link className={action} href="/library">
											{t("downloadBrowseLibrary")}
										</Link>
									)
								}
							/>
						)}
					</>
				)}
				<dialog
					ref={deleteAllModal}
					aria-labelledby="delete-all-downloads-title"
					aria-describedby="delete-all-downloads-hint"
					onClose={() => {
						if (deleteAllModal.current?.returnValue === "delete") void deleteAll();
						if (deleteAllModal.current) deleteAllModal.current.returnValue = "";
					}}
					className="m-auto w-full max-w-sm rounded-2xl border border-white/10 bg-neutral-900 p-6 text-white shadow-2xl backdrop:bg-black/70"
				>
					<form method="dialog">
						<h2 id="delete-all-downloads-title" className="text-lg font-semibold">
							{t("downloadRemoveAll")}
						</h2>
						<p id="delete-all-downloads-hint" className="mt-2 text-sm text-white/65">
							{t("downloadRemoveAllHint")}
						</p>
						<div className="mt-5 flex justify-end gap-2">
							<button value="keep" className={action}>
								{t("cancel")}
							</button>
							<button
								value="delete"
								className="rounded-lg bg-red-300/12 px-3 text-sm font-semibold text-red-200 hover:bg-red-300/20"
							>
								{t("downloadRemoveAll")}
							</button>
						</div>
					</form>
				</dialog>
				<dialog
					ref={modal}
					aria-labelledby="download-confirm-title"
					aria-describedby="download-confirm-details"
					onClose={() => {
						const entry = confirm;
						setConfirm(null);
						if (entry && modal.current?.returnValue === "remove")
							void job(entry, "remove");
						if (modal.current) modal.current.returnValue = "";
					}}
					className="m-auto w-full max-w-sm rounded-2xl border border-white/10 bg-neutral-900 p-6 text-white shadow-2xl backdrop:bg-black/70"
				>
					<form method="dialog">
						<h2 id="download-confirm-title" className="text-lg font-semibold">
							{t(
								confirm?.status === "saved"
									? "downloadRemoveTitle"
									: "downloadCancelTitle",
							)}
						</h2>
						<p id="download-confirm-details" className="mt-2 text-sm text-white/65">
							{t(
								removingLastFollowedEpisode
									? "downloadRemoveLastEpisodeHint"
									: "downloadRemoveHint",
								{ title: confirm?.title ?? "" },
							)}
						</p>
						<div className="mt-5 flex justify-end gap-2">
							<button value="keep" className={action}>
								{t("downloadKeep")}
							</button>
							<button
								value="remove"
								className="rounded-lg bg-red-300/12 px-3 text-sm font-semibold text-red-200 hover:bg-red-300/20"
							>
								{t(confirm?.status === "saved" ? "downloadRemove" : "downloadCancel")}
							</button>
						</div>
					</form>
				</dialog>
			</main>
		</>
	);
}

function SavedRow({
	entry,
	href,
	remove,
}: {
	entry: DownloadEntry;
	href: string;
	remove: () => void;
}) {
	const { t, locale } = useI18n();
	return (
		<article className="flex min-h-20 flex-wrap items-center gap-3 py-3 sm:gap-4">
			<Link
				href={href}
				replace={entry.type === "Audio"}
				data-play-download={entry.type === "Audio" ? entry.itemId : undefined}
				className="flex min-w-40 flex-1 items-center gap-4 hover:text-white/80"
			>
				<Thumb entry={entry} showWatched />
				<span className="min-w-0">
					<span className="block truncate font-medium">{entry.title}</span>
					<span className="mt-1 block text-sm text-white/50">
						{[titleDetails(entry, t), size(entry.total, locale)]
							.filter(Boolean)
							.join(" · ")}
					</span>
				</span>
			</Link>
			<Link
				href={href}
				replace={entry.type === "Audio"}
				data-play-download={entry.type === "Audio" ? entry.itemId : undefined}
				className={action}
			>
				<Play className="size-4" /> {t(entry.resumeAt > 0 ? "resume" : "play")}
			</Link>
			<button
				type="button"
				className="flex size-9 items-center justify-center rounded-lg text-white/45 hover:bg-white/8 hover:text-white"
				aria-label={t("downloadRemoveItem", { title: entry.title })}
				onClick={remove}
			>
				<Trash2 className="size-4" />
			</button>
		</article>
	);
}

const transferPriority = {
	downloading: 0,
	preparing: 1,
	queued: 2,
	paused: 3,
	failed: 3,
	saved: 4,
} as const satisfies Record<DownloadEntry["status"], number>;

const preparationLabels = {
	request: "downloadPreparing",
	"server-queue": "downloadWaitingForServer",
	server: "downloadPreparingOnServer",
	ready: "downloadReadyToTransfer",
} as const satisfies Record<
	NonNullable<DownloadEntry["preparationStage"]>,
	string
>;

function TransferRow({
	entry,
	snapshot,
	artworkLanguage,
	busy,
	onAction,
	onCancel,
}: {
	entry: DownloadEntry;
	snapshot: DownloadSnapshot;
	artworkLanguage?: string;
	busy: boolean;
	onAction: (action: "pause" | "retry") => void;
	onCancel: () => void;
}) {
	const { t, locale } = useI18n();
	const percent =
		entry.total > 0
			? Math.min(100, Math.floor((entry.received / entry.total) * 100))
			: 0;
	const waiting = !snapshot.connected || snapshot.offline;
	const rate =
		entry.status === "downloading" && !waiting ? entry.bytesPerSecond : undefined;
	const speed = rate
		? new Intl.NumberFormat(locale, {
				style: "unit",
				unit: rate >= 1_000_000 ? "megabyte-per-second" : "kilobyte-per-second",
				maximumFractionDigits: 1,
			}).format(rate / (rate >= 1_000_000 ? 1_000_000 : 1000))
		: null;
	const label =
		entry.status === "failed"
			? t("downloadFailed")
			: entry.status === "paused"
				? t("downloadPaused")
				: waiting
					? t("downloadWaiting")
					: entry.status === "preparing"
						? t(preparationLabels[entry.preparationStage ?? "request"])
						: entry.status === "queued"
							? t("downloadQueued")
							: t("downloadDownloading", {
									percent: new Intl.NumberFormat(locale, { style: "percent" }).format(
										percent / 100,
									),
								});
	const canPause = ["preparing", "queued", "downloading"].includes(entry.status);
	return (
		<article className="flex min-h-20 flex-wrap items-center gap-3 py-4 sm:gap-4">
			<Thumb entry={entry} artworkLanguage={artworkLanguage} />
			<div className="min-w-36 flex-1 space-y-1.5">
				<h2 className="truncate font-medium">{entry.title}</h2>
				<p className="text-sm text-white/55">
					{label}
					{entry.total > 0
						? " · " +
							t("downloadProgressAmount", {
								received: size(entry.received, locale),
								total: size(entry.total, locale),
							})
						: ""}
					{speed && " · " + speed}
				</p>
				{entry.error && (
					<p className="text-sm text-red-200">
						{entry.errorCode === "integrity"
							? t("downloadIntegrityFailed")
							: entry.error}
					</p>
				)}
				{entry.total > 0 && (
					<progress
						aria-label={t("downloadProgressTitle", { title: entry.title })}
						max={100}
						value={percent}
						className="block h-1 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-violet-300"
					/>
				)}
			</div>
			<div className="flex shrink-0 gap-2">
				{canPause ? (
					<button
						type="button"
						disabled={busy}
						className={action}
						onClick={() => onAction("pause")}
					>
						<Pause className="size-4" /> {t("pause")}
					</button>
				) : (
					<button
						type="button"
						disabled={busy || waiting}
						className={action + " disabled:opacity-45"}
						onClick={() => onAction("retry")}
					>
						<RotateCw className="size-4" />{" "}
						{t(entry.status === "failed" ? "retry" : "resume")}
					</button>
				)}
				<button
					type="button"
					disabled={busy}
					aria-label={t("downloadCancelItem", { title: entry.title })}
					className="flex size-9 items-center justify-center rounded-lg text-white/45 hover:bg-white/10 hover:text-white"
					onClick={onCancel}
				>
					<X className="size-4" />
				</button>
			</div>
		</article>
	);
}
