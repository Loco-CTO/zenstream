import type { DownloadEntry } from "./desktop-downloads";
export const fold = (s: string) => s.normalize("NFKC").toLowerCase();
export function localRows(
	entries: DownloadEntry[],
	query = "",
	library = "",
	favorites = false,
) {
	const terms = fold(query).split(/\s+/).filter(Boolean);
	return entries.filter(
		(e) =>
			e.status === "saved" &&
			e.url &&
			(!library || e.libraryId === library) &&
			(!favorites || e.favorite || e.following) &&
			terms.every((term) =>
				fold(
					[e.title, e.originalTitle, e.parentTitle, e.artist, e.libraryName].join(
						" ",
					),
				).includes(term),
			),
	);
}
export function groupKey(e: DownloadEntry) {
	return JSON.stringify([e.type, e.libraryId, e.parentId || e.id]);
}
export function groupRows(rows: DownloadEntry[]) {
	const groups = new Map<string, DownloadEntry[]>();
	for (const row of rows) {
		const key = groupKey(row);
		const group = groups.get(key) ?? [];
		group.push(row);
		groups.set(key, group);
	}
	return Array.from(groups.values(), (g) =>
		g.sort(
			(a, b) =>
				(a.season ?? 0) - (b.season ?? 0) ||
				(a.index ?? 0) - (b.index ?? 0) ||
				a.title.localeCompare(b.title),
		),
	);
}
