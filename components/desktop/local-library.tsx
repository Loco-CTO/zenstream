"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Navbar } from "@/components/layout/navbar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { useI18n } from "@/lib/i18n";
import type { DownloadSnapshot, DownloadEntry } from "@/lib/desktop-downloads";
import {
	artistKey,
	localLists,
	groupRows,
	localRows,
	groupKey,
} from "@/lib/local-library";
import { useDesktopDownloads } from "./downloads-provider";
import { Thumb } from "./downloads-page";
function Match({ title, query }: { title: string; query: string }) {
	const term = query.trim().split(/\s+/)[0];
	if (!term) return title;
	const start = title.toLowerCase().indexOf(term.toLowerCase());
	if (start < 0) return title;
	return (
		<>
			{title.slice(0, start)}
			<mark className="rounded bg-violet-500/40 text-white">
				{title.slice(start, start + term.length)}
			</mark>
			{title.slice(start + term.length)}
		</>
	);
}
export default function LocalLibrary({
	snapshot,
	onLogout,
}: {
	snapshot: DownloadSnapshot;
	onLogout: () => void;
}) {
	const desktop = useDesktopDownloads()!;
	const path = usePathname(),
		router = useRouter(),
		params = useSearchParams();
	const { t } = useI18n();
	const search = path === "/search",
		library = path === "/library",
		home = path === "/",
		lists = path === "/my-lists" || path === "/favorites";
	const q = search ? (params.get("q") ?? "") : "";
	const [order, setOrder] = useState("default");
	const artist = library ? params.get("artist") : null;
	const rows = localRows(
		snapshot.entries,
		q,
		library ? (params.get("library") ?? "") : "",
		lists,
	);
	const personal = localLists(snapshot.entries, snapshot.lists);
	const visible = rows.filter(
		(e) => !artist || artistKey(e) === artist || e.artist === artist,
	);
	if (order === "name")
		visible.sort((a, b) =>
			(a.parentTitle || a.title).localeCompare(b.parentTitle || b.title),
		);
	if (order === "year") visible.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
	const artists = Array.from(
		new Map(
			rows.flatMap((e) => (e.artist ? [[artistKey(e), e.artist] as const] : [])),
		),
	).sort((a, b) => a[1].localeCompare(b[1]));
	const libraries = new Map(
		localRows(snapshot.entries)
			.filter((e) => e.libraryId)
			.map((e) => [e.libraryId!, e.libraryName || e.libraryId!]),
	);
	const selected = params.get("saved");
	const item = localRows(snapshot.entries).find((e) => e.id === selected);
	const detail = item
		? localRows(snapshot.entries).filter((e) => groupKey(e) === groupKey(item))
		: [];
	useEffect(() => {
		if (selected)
			document
				.querySelector('[aria-current="true"][data-saved-track]')
				?.scrollIntoView({ block: "nearest" });
	}, [selected]);
	const href = (entry: DownloadEntry) => {
		const p = new URLSearchParams(params);
		p.set("saved", entry.id);
		return path + "?" + p;
	};
	function section(title: string, items: DownloadEntry[], individual = false) {
		if (!items.length) return null;
		return (
			<section className="my-8">
				<h2 className="mb-4 text-xl font-semibold">{title}</h2>
				<div className="grid grid-cols-2 gap-5 md:grid-cols-4 xl:grid-cols-6">
					{(individual ? items.map((e) => [e]) : groupRows(items)).map((group) => {
						const e = group[0];
						return (
							<Link
								className="space-y-2 rounded-lg hover:text-violet-300"
								key={e.id}
								href={href(e)}
							>
								<Thumb entry={e} large />
								<strong className="block">
									{individual ? (
										<Match title={e.title} query={q} />
									) : (
										e.parentTitle || e.title
									)}
								</strong>
								<span className="text-sm text-white/60">
									{individual ? (
										<Match
											title={[e.parentTitle, e.originalTitle, e.artist]
												.filter(Boolean)
												.join(" · ")}
											query={q}
										/>
									) : (
										e.artist || e.year
									)}
								</span>
							</Link>
						);
					})}
				</div>
			</section>
		);
	}
	return (
		<>
			<Navbar
				displayName={snapshot.profile!}
				userId=""
				localMode
				onLogout={async () => {
					await desktop.api.lock();
					onLogout();
					router.replace("/");
				}}
			/>
			<MobileNav />
			<main className="min-h-screen bg-background px-6 pt-24 pb-32 text-foreground md:px-12">
				<div
					role="status"
					className="mb-5 flex flex-wrap gap-5 text-sm text-white/70"
				>
					{snapshot.offline ? t("downloadOffline") : t("downloadServerUnavailable")}
					<button
						onClick={() =>
							desktop.api
								.offline(false)
								.catch(() => desktop.notify("downloadOfflineFailed", true))
						}
					>
						{snapshot.offline ? t("downloadGoOnline") : t("retry")}
					</button>
					<Link href="/settings?tab=downloads">{t("settings")}</Link>
					<Link href="/search">{t("search")}</Link>
				</div>
				{selected ? (
					<>
						<button onClick={() => router.back()}>{t("back")}</button>
						{item ? (
							<article className="mt-6 max-w-3xl">
								<div className="max-w-60">
									<Thumb entry={item} large />
								</div>
								<h1 className="my-4 text-3xl font-bold">
									{item.parentTitle || item.title}
								</h1>
								{item.artist && (
									<Link
										className="underline"
										href={"/library?artist=" + encodeURIComponent(artistKey(item))}
									>
										{item.artist}
									</Link>
								)}
								<p className="my-4 text-white/70">{item.overview}</p>
								{groupRows(detail)[0].map((e) => (
									<Link
										data-saved-track
										aria-current={selected === e.id ? "true" : undefined}
										className="flex justify-between border-b border-white/10 py-4 aria-current:bg-violet-500/20"
										key={e.id}
										href={
											path +
											"?" +
											params.toString() +
											"&localPlay=" +
											encodeURIComponent(e.id)
										}
									>
										<span>
											{e.season != null && e.index != null
												? t("downloadEpisode", { season: e.season, episode: e.index }) + " "
												: ""}
											{e.title}
										</span>
										<span>{t("play")}</span>
									</Link>
								))}
							</article>
						) : (
							<p>{t("downloadNoResults")}</p>
						)}
					</>
				) : (
					<>
						{search && (
							<input
								className="w-full rounded-lg bg-white/10 p-3"
								aria-label={t("search")}
								placeholder={t("search")}
								defaultValue={q}
								onChange={(event) =>
									window.history.replaceState(
										null,
										"",
										"/search?q=" + encodeURIComponent(event.target.value),
									)
								}
							/>
						)}
						{(library || search) && (
							<select
								className="my-4 rounded bg-background p-2"
								aria-label={t("sortBy")}
								value={order}
								onChange={(e) => setOrder(e.target.value)}
							>
								<option value="default">{t("downloadSaved")}</option>
								<option value="name">{t("sortTitle")}</option>
								<option value="year">{t("sortYear")}</option>
							</select>
						)}
						{library && (
							<div className="flex flex-wrap gap-4">
								<Link href="/library">{t("library")}</Link>
								{Array.from(libraries, ([id, name]) => (
									<Link key={id} href={"/library?library=" + encodeURIComponent(id)}>
										{name}
									</Link>
								))}
							</div>
						)}
						{(library || search) && artists.length > 0 && (
							<details open={!!artist}>
								<summary>{t("artists")}</summary>
								<div className="flex flex-wrap gap-3">
									{artists.map(([key, name]) => (
										<Link key={key} href={"/library?artist=" + encodeURIComponent(key)}>
											{name}
										</Link>
									))}
								</div>
							</details>
						)}
						{artist && <h1 className="mt-4 text-2xl">{visible[0]?.artist}</h1>}
						{lists && personal.playlists.length > 0 && (
							<section>
								<h2 className="mt-8 text-xl font-semibold">{t("playlists")}</h2>
								{personal.playlists.map((p) => (
									<details key={p.id}>
										<summary className="cursor-pointer py-3">{p.name}</summary>
										{section(p.name, p.tracks, true)}
									</details>
								))}
							</section>
						)}
						{lists && section(t("watchlist"), personal.watchlist)}
						{lists && section(t("watchHistory"), personal.history, true)}
						{home ? (
							<>
								{section(
									t("continueWatching"),
									rows.filter((e) => e.resumeAt > 0 && !e.completed),
									true,
								)}
								{section(
									t("movies"),
									rows.filter((e) => e.type === "Movie"),
								)}
								{section(
									t("series"),
									rows.filter((e) => e.type === "Episode"),
								)}
								{section(
									t("downloadMusic"),
									rows.filter((e) => e.type === "Audio" || e.type === "MusicAlbum"),
								)}
							</>
						) : search || library || lists ? (
							section(
								t(search ? "search" : lists ? "favorites" : "library"),
								visible,
								search,
							)
						) : (
							<>
								<p>{t("downloadServerUnavailable")}</p>
								<Link href="/">{t("home")}</Link>
							</>
						)}
						{!visible.length &&
							(!lists ||
								!(
									personal.history.length ||
									personal.watchlist.length ||
									personal.playlists.length
								)) && <p className="my-6">{t("downloadNoResults")}</p>}
					</>
				)}
			</main>
		</>
	);
}
