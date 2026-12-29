import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubtitleUpload } from "@/components/ui/subtitle-upload";
import { BazarrSubtitles } from "@/components/ui/bazarr-subtitles";
import { authenticatedFetch } from "@/lib/authenticated-request";

const calls = vi.hoisted(() => ({
	permissions: vi.fn(),
	options: vi.fn(),
	status: vi.fn(),
	upload: vi.fn(),
	bazarrStatus: vi.fn(),
	search: vi.fn(),
	download: vi.fn(),
}));
const translate = vi.hoisted(() => (key: string) => key);
vi.mock("@/lib/i18n", () => ({
	useI18n: () => ({ t: translate, locale: "en" }),
}));
vi.mock("@/lib/media-api", () => ({
	getSubtitleUploadPermissions: calls.permissions,
	getSubtitleUploadOptions: calls.options,
	getBazarrStatus: calls.bazarrStatus,
	searchBazarrSubtitles: calls.search,
	downloadBazarrSubtitle: calls.download,
	getSubtitleUploadStatus: calls.status,
	uploadBazarrSubtitle: calls.upload,
	SubtitleUploadError: class extends Error {
		constructor(
			readonly status: number,
			readonly code?: string,
		) {
			super("upload failed");
		}
	},
}));
import { SubtitleUploadError } from "@/lib/media-api";

const session = { token: "", userId: "viewer", username: "Viewer" };
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
function renderUpload() {
	return render(
		<SubtitleUpload session={session} itemId="item" sourceId="source" />,
	);
}

describe("subtitle upload", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		calls.permissions.mockReset();
		calls.status.mockReset();
		calls.options.mockReset();
		calls.upload.mockReset();
		calls.permissions.mockResolvedValue({
			allowUpload: true,
			allowReplacement: true,
		});
		calls.status.mockResolvedValue({ state: "idle" });
		calls.options.mockResolvedValue({
			options: [{ language: "en", forced: false, hi: false }],
		});
	});
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it("hides the upload form without permission", async () => {
		calls.permissions.mockResolvedValue({
			allowUpload: false,
			allowReplacement: false,
		});
		renderUpload();
		await waitFor(() => expect(calls.permissions).toHaveBeenCalled());
		expect(screen.queryByText("subtitleUploadTitle")).toBeNull();
		expect(calls.options).not.toHaveBeenCalled();
	});

	it("lists profile languages and only the variants offered for the chosen language", async () => {
		calls.options.mockResolvedValue({
			options: [
				{ language: "en", forced: false, hi: false },
				{ language: "ja", forced: true, hi: false },
				{ language: "ja", forced: false, hi: true },
			],
		});
		renderUpload();
		fireEvent.click(
			await screen.findByRole("combobox", { name: "subtitleUploadLanguage" }),
		);
		fireEvent.click(await screen.findByRole("option", { name: /Japanese/ }));
		const forced = screen.getByRole("radio", { name: /subtitleUploadForced/ });
		const hi = screen.getByRole("radio", { name: /subtitleUploadHi/ });
		expect(forced).toBeChecked();
		expect(hi).not.toBeChecked();
		fireEvent.click(hi);
		expect(forced).not.toBeChecked();
		expect(hi).toBeChecked();
		const file = new File(["subtitle"], "fixture.srt");
		fireEvent.drop(screen.getByRole("button", { name: /subtitleUploadDrop/ }), {
			dataTransfer: { files: [file] },
		});
		expect(screen.getByText(file.name)).toBeTruthy();
		calls.upload.mockResolvedValue({ state: "processing" });
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		expect(calls.upload).toHaveBeenCalledWith(
			session,
			"item",
			"source",
			file,
			"ja",
			false,
			true,
			false,
		);
	});

	it("displays Bazarr regional language names while submitting its original code", async () => {
		calls.options.mockResolvedValue({
			options: [
				{
					language: "zt",
					languageTag: "zh-TW",
					languageName: "Chinese Traditional",
					forced: false,
					hi: false,
				},
				{
					language: "fr",
					languageTag: "fr",
					languageName: "French",
					forced: false,
					hi: false,
				},
			],
		});
		renderUpload();
		fireEvent.click(
			await screen.findByRole("combobox", { name: "subtitleUploadLanguage" }),
		);
		const regional = await screen.findByRole("option", {
			name: /Chinese.*\(.*\)/,
		});
		expect(regional).toHaveAttribute("aria-selected", "true");
		expect(screen.getByRole("option", { name: /French/ })).toBeTruthy();
		fireEvent.click(regional);
		fireEvent.change(await screen.findByLabelText("subtitleUploadFile"), {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		calls.upload.mockResolvedValue({ state: "processing" });
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		expect(calls.upload.mock.calls[0][4]).toBe("zt");
	});

	it("blocks upload when the source profile cannot be loaded and offers Retry", async () => {
		calls.options.mockRejectedValueOnce(new Error("unavailable"));
		renderUpload();
		expect(await screen.findByText("subtitleUploadOptionsFailed")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toBeDisabled();
		fireEvent.click(screen.getByRole("button", { name: "retry" }));
		expect(
			await screen.findByRole("combobox", { name: "subtitleUploadLanguage" }),
		).toHaveTextContent("English");
	});

	it("infers a supported language and type from the filename and allows an override", async () => {
		calls.options.mockResolvedValue({
			options: [
				{ language: "en", forced: false, hi: false },
				{ language: "ja", forced: false, hi: false },
				{ language: "ja", forced: true, hi: true },
			],
		});
		renderUpload();
		const language = await screen.findByRole("combobox", {
			name: "subtitleUploadLanguage",
		});
		fireEvent.change(screen.getByLabelText("subtitleUploadFile"), {
			target: { files: [new File(["subtitle"], "Episode.ja.forced.sdh.ass")] },
		});
		expect(language).toHaveTextContent("Japanese");
		expect(
			screen.getByRole("radio", { name: /subtitleForcedSdh/ }),
		).toBeChecked();
		fireEvent.click(language);
		fireEvent.click(await screen.findByRole("option", { name: /English/ }));
		expect(language).toHaveTextContent("English");
		fireEvent.change(screen.getByLabelText("subtitleUploadFile"), {
			target: { files: [new File(["subtitle"], "Episode.ja.srt")] },
		});
		expect(language).toHaveTextContent("English");
	});

	it("rejects invalid files and prevents uploading a previously selected file", async () => {
		renderUpload();
		const input = await screen.findByLabelText("subtitleUploadFile");
		await screen.findByRole("combobox", { name: "subtitleUploadLanguage" });
		fireEvent.change(input, {
			target: { files: [new File(["subtitle"], "valid.srt")] },
		});
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toBeEnabled();
		fireEvent.change(input, {
			target: { files: [new File(["bad"], "invalid.txt")] },
		});
		expect(screen.getByText("subtitleUploadFileType")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toBeDisabled();
		fireEvent.change(input, { target: { files: [new File([], "empty.srt")] } });
		expect(screen.getByText("subtitleUploadEmptyFile")).toBeTruthy();
		fireEvent.change(input, {
			target: {
				files: [new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.srt")],
			},
		});
		expect(screen.getByText("subtitleUploadSizeError")).toBeTruthy();
		expect(calls.upload).not.toHaveBeenCalled();
	});

	it("shows language loading and recovers when options arrive", async () => {
		const options = deferred<{
			options: Array<{ language: string; forced: boolean; hi: boolean }>;
		}>();
		calls.options.mockReturnValueOnce(options.promise);
		renderUpload();
		expect(
			await screen.findByText("subtitleUploadLoadingLanguages"),
		).toBeTruthy();
		await act(async () =>
			options.resolve({ options: [{ language: "fr", forced: false, hi: false }] }),
		);
		expect(
			await screen.findByRole("combobox", { name: "subtitleUploadLanguage" }),
		).toHaveTextContent("French");
	});

	it("continues checking a long-running sync with a slower interval", async () => {
		vi.useFakeTimers();
		try {
			calls.status
				.mockResolvedValueOnce({ state: "idle" })
				.mockResolvedValue({ state: "processing" });
			calls.upload.mockResolvedValue({ state: "processing" });
			const view = renderUpload();
			await act(async () => {});
			fireEvent.change(screen.getByLabelText("subtitleUploadFile"), {
				target: { files: [new File(["subtitle"], "file.srt")] },
			});
			fireEvent.click(
				screen.getByRole("button", { name: "subtitleUploadAction" }),
			);
			await act(async () => {});
			for (let i = 0; i < 5; i++) {
				await act(async () => {
					await vi.advanceTimersByTimeAsync(3000);
				});
			}
			expect(calls.status).toHaveBeenCalledTimes(6);
			await act(async () => {
				await vi.advanceTimersByTimeAsync(15000);
			});
			expect(calls.status).toHaveBeenCalledTimes(7);
			view.unmount();
			await act(async () => {
				await vi.advanceTimersByTimeAsync(60000);
			});
			expect(calls.status).toHaveBeenCalledTimes(7);
		} finally {
			vi.useRealTimers();
		}
	});

	it("removes a selected file and restores the drop zone", async () => {
		renderUpload();
		const input = await screen.findByLabelText("subtitleUploadFile");
		await screen.findByRole("combobox", { name: "subtitleUploadLanguage" });
		fireEvent.change(input, {
			target: { files: [new File(["subtitle"], "first.srt")] },
		});
		expect(screen.getByText("first.srt")).toBeTruthy();
		fireEvent.click(
			screen.getByRole("button", { name: "subtitleUploadRemoveFile" }),
		);
		expect(screen.queryByText("first.srt")).toBeNull();
		expect(
			screen.getByRole("button", { name: /subtitleUploadDrop/ }),
		).toBeTruthy();
	});

	it("requires explicit confirmation after a collision", async () => {
		calls.upload
			.mockRejectedValueOnce(new SubtitleUploadError(409, "SUBTITLE_EXISTS"))
			.mockResolvedValueOnce({ state: "processing" });
		renderUpload();
		const input = await screen.findByLabelText("subtitleUploadFile");
		fireEvent.change(input, {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		expect(await screen.findByText("subtitleUploadConfirm")).toBeTruthy();
		expect(calls.upload).toHaveBeenCalledTimes(1);
		fireEvent.click(
			screen.getByRole("button", { name: "subtitleUploadReplace" }),
		);
		await waitFor(() => expect(calls.upload).toHaveBeenCalledTimes(2));
		expect(calls.upload.mock.calls[1].at(-1)).toBe(true);
		expect(await screen.findByText("subtitleUploadProcessing")).toBeTruthy();
	});

	it("shows an uncertain state after a network failure", async () => {
		calls.upload.mockRejectedValueOnce(new TypeError("connection lost"));
		renderUpload();
		const input = await screen.findByLabelText("subtitleUploadFile");
		await waitFor(() => expect(input).not.toBeDisabled());
		fireEvent.change(input, {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		const submit = screen.getByRole("button", { name: "subtitleUploadAction" });
		await waitFor(() => expect(submit).not.toBeDisabled());
		fireEvent.click(submit);
		expect(await screen.findByText("subtitleUploadUncertain")).toBeTruthy();
		expect(calls.upload).toHaveBeenCalledTimes(1);
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toHaveProperty("disabled", true);
	});

	it("explains a blocked synchronization destination and preserves the selected file", async () => {
		calls.upload.mockRejectedValueOnce(
			new SubtitleUploadError(409, "SUBTITLE_SYNC_DESTINATION_EXISTS"),
		);
		renderUpload();
		fireEvent.change(await screen.findByLabelText("subtitleUploadFile"), {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		expect(
			await screen.findByText("subtitleUploadSyncDestinationExists"),
		).toBeTruthy();
		expect(screen.getByText("file.srt")).toBeTruthy();
	});

	it("does not label an unconfirmed worker result as success", async () => {
		calls.status.mockResolvedValue({ state: "unconfirmed" });
		renderUpload();
		expect(await screen.findByText("subtitleUploadUnconfirmed")).toBeTruthy();
	});

	it("blocks submission until the initial status has resolved", async () => {
		const initial = deferred<{ state: string }>();
		calls.status.mockReturnValueOnce(initial.promise);
		calls.upload.mockResolvedValueOnce({ state: "processing" });
		renderUpload();
		const input = await screen.findByLabelText("subtitleUploadFile");
		expect(input).toHaveProperty("disabled", true);
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toHaveProperty("disabled", true);
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		expect(calls.upload).not.toHaveBeenCalled();
		await act(async () => initial.resolve({ state: "idle" }));
		fireEvent.change(input, {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		expect(await screen.findByText("subtitleUploadProcessing")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toHaveProperty("disabled", true);
	});

	it("lets a user retry a stalled status and ignores the late original response", async () => {
		const initial = deferred<{ state: string }>();
		calls.status
			.mockReturnValueOnce(initial.promise)
			.mockResolvedValueOnce({ state: "idle" });
		calls.upload.mockResolvedValueOnce({ state: "processing" });
		renderUpload();
		const input = await screen.findByLabelText("subtitleUploadFile");
		expect(input).toHaveProperty("disabled", true);
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadCheck" }));
		await waitFor(() => expect(input).toHaveProperty("disabled", false));
		fireEvent.change(input, {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		expect(await screen.findByText("subtitleUploadProcessing")).toBeTruthy();
		await act(async () => initial.resolve({ state: "idle" }));
		expect(screen.getByText("subtitleUploadProcessing")).toBeTruthy();
	});

	it("does not apply a late upload response to a different source", async () => {
		const result = deferred<{ state: string }>();
		calls.upload.mockReturnValueOnce(result.promise);
		const view = renderUpload();
		fireEvent.change(await screen.findByLabelText("subtitleUploadFile"), {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		view.rerender(
			<SubtitleUpload session={session} itemId="other" sourceId="other-source" />,
		);
		await waitFor(() =>
			expect(calls.status).toHaveBeenLastCalledWith(
				session,
				"other",
				"other-source",
			),
		);
		await act(async () => result.resolve({ state: "processing" }));
		expect(screen.queryByText("subtitleUploadProcessing")).toBeNull();
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toHaveProperty("disabled", true);
	});

	it("does not expose a previous account's permissions or late upload result after switching accounts", async () => {
		const result = deferred<{ state: string }>();
		const nextPermissions = deferred<{
			allowUpload: boolean;
			allowReplacement: boolean;
		}>();
		calls.permissions
			.mockResolvedValueOnce({ allowUpload: true, allowReplacement: true })
			.mockReturnValueOnce(nextPermissions.promise);
		calls.upload.mockReturnValueOnce(result.promise);
		const view = renderUpload();
		fireEvent.change(await screen.findByLabelText("subtitleUploadFile"), {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		const other = { token: "", userId: "other", username: "Other" };
		view.rerender(
			<SubtitleUpload session={other} itemId="item" sourceId="source" />,
		);
		expect(screen.queryByText("subtitleUploadTitle")).toBeNull();
		await act(async () => result.resolve({ state: "processing" }));
		await act(async () =>
			nextPermissions.resolve({ allowUpload: false, allowReplacement: false }),
		);
		expect(screen.queryByText("subtitleUploadTitle")).toBeNull();
		expect(screen.queryByText("subtitleUploadProcessing")).toBeNull();
	});

	it("keeps a failed initial status visible and blocks a potentially conflicting upload", async () => {
		calls.status.mockRejectedValueOnce(new Error("offline"));
		renderUpload();
		expect(await screen.findByText("subtitleUploadStatusFailed")).toBeTruthy();
		expect(screen.getByText("subtitleUploadUncertain")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toHaveProperty("disabled", true);
	});

	it("ignores a late manual status result after a source change", async () => {
		const result = deferred<{ state: string }>();
		calls.status
			.mockResolvedValueOnce({ state: "uncertain" })
			.mockReturnValueOnce(result.promise)
			.mockResolvedValue({ state: "idle" });
		const view = renderUpload();
		fireEvent.click(
			await screen.findByRole("button", { name: "subtitleUploadCheck" }),
		);
		view.rerender(
			<SubtitleUpload session={session} itemId="other" sourceId="other-source" />,
		);
		await waitFor(() =>
			expect(calls.status).toHaveBeenLastCalledWith(
				session,
				"other",
				"other-source",
			),
		);
		await act(async () => result.resolve({ state: "processing" }));
		expect(screen.queryByText("subtitleUploadProcessing")).toBeNull();
		expect(screen.queryByText("subtitleUploadUncertain")).toBeNull();
	});
});

describe("subtitle management modal", () => {
	const onOpenChange = vi.fn();
	function renderModal() {
		return render(
			<BazarrSubtitles
				session={session}
				itemId="item"
				sourceId="source"
				open
				onOpenChange={onOpenChange}
				onAvailabilityChange={vi.fn()}
			/>,
		);
	}
	beforeEach(() => {
		vi.clearAllMocks();
		calls.bazarrStatus.mockReset().mockResolvedValue({ state: "matched" });
		calls.permissions
			.mockReset()
			.mockResolvedValue({ allowUpload: true, allowReplacement: false });
		calls.options.mockReset().mockResolvedValue({
			options: [{ language: "en", forced: false, hi: false }],
		});
		calls.status.mockReset().mockResolvedValue({ state: "idle" });
		calls.search.mockReset();
		calls.download.mockReset();
	});
	afterEach(cleanup);

	it("defaults to search, supports keyboard tabs and preserves the upload selection", async () => {
		renderModal();
		const searchTab = await screen.findByRole("tab", {
			name: "subtitleSearchTab",
		});
		const uploadTab = await screen.findByRole("tab", {
			name: "subtitleUploadTitle",
		});
		expect(searchTab).toHaveAttribute("aria-selected", "true");
		fireEvent.keyDown(searchTab, { key: "ArrowRight" });
		expect(uploadTab).toHaveAttribute("aria-selected", "true");
		const input = await screen.findByLabelText("subtitleUploadFile");
		await screen.findByRole("combobox", { name: "subtitleUploadLanguage" });
		fireEvent.change(input, {
			target: { files: [new File(["subtitle"], "episode.en.srt")] },
		});
		fireEvent.keyDown(uploadTab, { key: "Home" });
		expect(searchTab).toHaveAttribute("aria-selected", "true");
		fireEvent.click(uploadTab);
		expect(screen.getByText("episode.en.srt")).toBeTruthy();
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("does not offer the upload tab without permission", async () => {
		calls.permissions.mockResolvedValue({
			allowUpload: false,
			allowReplacement: false,
		});
		renderModal();
		await screen.findByRole("tab", { name: "subtitleSearchTab" });
		await waitFor(() => expect(calls.permissions).toHaveBeenCalled());
		expect(screen.queryByRole("tab", { name: "subtitleUploadTitle" })).toBeNull();
	});

	it("closes on the backdrop while keeping clicks inside the dialog", async () => {
		renderModal();
		const dialog = await screen.findByRole("dialog");
		fireEvent.pointerDown(dialog);
		expect(onOpenChange).not.toHaveBeenCalled();
		fireEvent.pointerDown(dialog.parentElement!);
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("keeps a selected file when the backdrop is clicked", async () => {
		renderModal();
		fireEvent.click(
			await screen.findByRole("tab", { name: "subtitleUploadTitle" }),
		);
		fireEvent.change(await screen.findByLabelText("subtitleUploadFile"), {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		fireEvent.pointerDown(screen.getByRole("dialog").parentElement!);
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(screen.getByText("file.srt")).toBeTruthy();
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("shows returned results, handles download and recovers from search errors", async () => {
		calls.search
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValueOnce({
				state: "matched",
				sourceId: "source",
				matches: [
					{
						matchId: "match",
						name: "Subtitle",
						language: "fr",
						releaseName: "Release",
						provider: "Provider",
						score: 95,
						forced: true,
					},
				],
			});
		calls.download.mockResolvedValue({});
		renderModal();
		const search = await screen.findByRole("button", {
			name: "bazarrFindSubtitles",
		});
		fireEvent.click(search);
		expect(await screen.findByText("bazarrSearchFailed")).toBeTruthy();
		fireEvent.click(search);
		expect(await screen.findByText("French")).toBeTruthy();
		expect(screen.getByText("Release")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "bazarrDownload" }));
		expect(
			(await screen.findAllByText("bazarrDownloadQueued")).length,
		).toBeGreaterThan(0);
		expect(calls.download).toHaveBeenCalledWith(
			session,
			"item",
			"source",
			"match",
		);
	});
});

describe("multipart authentication", () => {
	it("lets the browser supply the multipart boundary", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(new Response(null, { status: 204 }));
		vi.stubGlobal("fetch", fetchMock);
		const form = new FormData();
		form.set("file", new File(["data"], "subtitle.srt"));
		await authenticatedFetch(session, "/api/catalog/items/item/bazarr/upload", {
			method: "POST",
			body: form,
		});
		const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
		expect(headers["Content-Type"]).toBeUndefined();
		vi.unstubAllGlobals();
	});
});

describe("subtitle availability", () => {
	afterEach(() => {
		cleanup();
		vi.useRealTimers();
	});
	it("retries checking and stops on a definitive result", async () => {
		vi.useFakeTimers();
		calls.bazarrStatus
			.mockReset()
			.mockResolvedValueOnce({ state: "checking" })
			.mockResolvedValueOnce({ state: "matched" });
		const availability = vi.fn();
		render(
			<BazarrSubtitles
				session={session}
				itemId="item"
				sourceId="source"
				open={false}
				onOpenChange={vi.fn()}
				onAvailabilityChange={availability}
			/>,
		);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(20);
		});
		expect(calls.bazarrStatus).toHaveBeenCalledTimes(1);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3000);
		});
		expect(calls.bazarrStatus).toHaveBeenCalledTimes(2);
		expect(availability).toHaveBeenLastCalledWith(true);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(10000);
		});
		expect(calls.bazarrStatus).toHaveBeenCalledTimes(2);
	});
	it("does not retry a definitive unavailable result", async () => {
		vi.useFakeTimers();
		calls.bazarrStatus.mockReset().mockResolvedValue({ state: "unavailable" });
		render(
			<BazarrSubtitles
				session={session}
				itemId="item"
				sourceId="source"
				open={false}
				onOpenChange={vi.fn()}
				onAvailabilityChange={vi.fn()}
			/>,
		);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(10000);
		});
		expect(calls.bazarrStatus).toHaveBeenCalledTimes(1);
	});
});
