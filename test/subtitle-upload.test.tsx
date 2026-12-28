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
}));
const translate = vi.hoisted(() => (key: string) => key);
vi.mock("@/lib/i18n", () => ({
	useI18n: () => ({ t: translate, locale: "en" }),
}));
vi.mock("@/lib/media-api", () => ({
	getSubtitleUploadPermissions: calls.permissions,
	getSubtitleUploadOptions: calls.options,
	getBazarrStatus: calls.bazarrStatus,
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
		expect(await screen.findByRole("option", { name: "Japanese" })).toBeTruthy();
		fireEvent.change(screen.getByLabelText("subtitleUploadLanguage"), {
			target: { value: "ja" },
		});
		const forced = screen.getByLabelText("subtitleUploadForced");
		const hi = screen.getByLabelText("subtitleUploadHi");
		expect(forced).toBeChecked();
		expect(hi).not.toBeChecked();
		fireEvent.click(hi);
		expect(forced).not.toBeChecked();
		expect(hi).toBeChecked();
		const file = new File(["subtitle"], "fixture.srt");
		fireEvent.drop(
			screen.getByLabelText("subtitleUploadFile").closest("label")!,
			{
				dataTransfer: { files: [file] },
			},
		);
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

	it("blocks upload when the source profile cannot be loaded and offers Retry", async () => {
		calls.options.mockRejectedValueOnce(new Error("unavailable"));
		renderUpload();
		expect(await screen.findByText("subtitleUploadOptionsFailed")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toBeDisabled();
		fireEvent.click(screen.getByRole("button", { name: "retry" }));
		expect(await screen.findByRole("option", { name: "English" })).toBeTruthy();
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
