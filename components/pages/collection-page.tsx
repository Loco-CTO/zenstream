"use client";
import { useRouter } from "next/navigation";
import { ChevronLeft, Share2 } from "lucide-react";
import { PosterCard } from "@/components/home/media-card";
import {
	fetchAudioAlbumData,
	fetchArtistTracks,
	fetchDetailData,
	getEpisodes,
	type DetailData,
	type MediaItem,
} from "@/lib/media-api";
import {
	useDetailDownload,
	canDownloadItem,
} from "@/components/desktop/detail-download";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import { DetailActionsMenu } from "@/components/ui/detail-actions-menu";
import type { AuthSession } from "@/lib/session";
import { ExpandableDescription } from "@/components/ui/expandable-description";
import {
	CopyShareLinkButton,
	copyCurrentShareLink,
} from "@/components/ui/copy-share-link-button";
import { useI18n } from "@/lib/i18n";

export function CollectionPage({
	initialData,
	session,
}: {
	initialData: DetailData;
	session: AuthSession;
}) {
	const { t } = useI18n();
	const router = useRouter();
	const items = initialData.collectionItems ?? [];
	const desktop = useDesktopDownloads();
	const download = useDetailDownload({
		label: "downloadCollectionAction",
		load: async () => {
			const seen = new Set([initialData.item.Id]);
			const playable: MediaItem[] = [];
			async function add(entries: MediaItem[]) {
				for (const entry of entries) {
					if (seen.has(entry.Id)) continue;
					seen.add(entry.Id);
					if (canDownloadItem(entry)) {
						playable.push(entry);
					} else if (entry.Type === "MusicAlbum") {
						await add((await fetchAudioAlbumData(session, entry.Id)).tracks);
					} else if (entry.Type === "MusicArtist") {
						await add(await fetchArtistTracks(session, entry.Id));
					} else if (entry.Type === "BoxSet" || entry.Type === "Series") {
						const detail = await fetchDetailData(session, entry.Id);
						if (entry.Type === "BoxSet") await add(detail.collectionItems ?? []);
						else {
							for (const season of detail.seasons) {
								await add(await getEpisodes(session, entry.Id, season.Id));
							}
						}
					} else if (entry.Type === "Season") {
						await add(await getEpisodes(session, entry.SeriesId ?? "", entry.Id));
					}
				}
			}
			await add(items);
			return playable;
		},
	});

	function goBack() {
		if (window.history.length > 1) {
			router.back();
			return;
		}
		router.push("/");
	}

	return (
		<main className="min-h-screen px-4 pb-24 pt-24 sm:px-6 md:px-10 md:pb-8">
			<header className="mb-8">
				<button
					type="button"
					onClick={goBack}
					aria-label={t("back")}
					className="flex items-center gap-1 rounded-md px-2 py-2 text-xs uppercase tracking-wider text-white/60 hover:text-white"
				>
					<ChevronLeft className="h-4 w-4 icon-muted" />
					{t("back")}
				</button>
				<div className="mt-3 flex items-start justify-between gap-3">
					<div className="min-w-0">
						<h1 className="max-w-full break-words text-3xl font-black leading-none tracking-tight text-white md:text-4xl">
							{initialData.item.Name}
						</h1>
						<p className="mt-1 text-xs uppercase tracking-widest text-white/25">
							{t("collectionItems", { count: items.length })}
						</p>
						{initialData.item.Overview && (
							<ExpandableDescription
								description={initialData.item.Overview}
								className="mt-4 max-w-2xl text-sm leading-6 text-white/55"
							/>
						)}
					</div>
					{!desktop && <CopyShareLinkButton />}
				</div>
				{desktop && (
					<div className="mt-3 flex items-center gap-2">
						<DetailActionsMenu
							actions={[
								download.action,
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
					</div>
				)}
			</header>
			{items.length === 0 ? (
				<div className="mt-8 rounded-xl border border-white/10 bg-white/[0.025] px-6 py-16 text-center text-white/40">
					{t("collectionEmpty")}
				</div>
			) : (
				<div className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-x-3 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] sm:gap-x-5 [&>article]:w-full">
					{items.map((item) => (
						<PosterCard key={item.Id} item={item} session={session} />
					))}
				</div>
			)}
		</main>
	);
}
