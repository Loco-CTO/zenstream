import { it, expect } from "vitest";
import { localRows, groupRows } from "../lib/local-library";
import type { DownloadEntry } from "../lib/desktop-downloads";
const item = {
	id: "file",
	itemId: "1",
	title: "Song",
	artist: "初音ミク",
	status: "saved",
	url: "local",
	libraryId: "1",
	type: "Audio",
	parentId: "album",
	index: 2,
} as DownloadEntry;
it("keeps playable rows, matches multilingual metadata and respects favorites", () => {
	expect(
		localRows(
			[item, { ...item, status: "paused" }, { ...item, url: null }],
			"初音 ＳＯＮＧ",
		),
	).toEqual([item]);
	expect(localRows([item], "", "2")).toEqual([]);
	expect(localRows([item], "", "", true)).toEqual([]);
	expect(localRows([{ ...item, favorite: true }], "", "", true)).toHaveLength(1);
});
it("orders partial albums and isolates libraries and legacy singles", () => {
	const first = { ...item, id: "first", index: 1 };
	const groups = groupRows([
		item,
		first,
		{ ...item, libraryId: "other" },
		{ ...item, parentId: "" },
	]);
	expect(groups).toHaveLength(3);
	expect(groups[0]).toEqual([first, item]);
	expect(groupRows([])).toEqual([]);
});
