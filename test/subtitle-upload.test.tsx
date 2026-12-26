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
	status: vi.fn(),
	upload: vi.fn(),
	bazarrStatus: vi.fn(),
}));
const translate = vi.hoisted(() => (key: string) => key);
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ t: translate }) }));
vi.mock("@/lib/media-api", () => ({
	getSubtitleUploadPermissions: calls.permissions,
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
function renderUpload() {
	return render(
		<SubtitleUpload session={session} itemId="item" sourceId="source" />,
	);
}

describe("subtitle upload", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		calls.permissions.mockResolvedValue({
			allowUpload: true,
			allowReplacement: true,
		});
		calls.status.mockResolvedValue({ state: "idle" });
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
		fireEvent.change(await screen.findByLabelText("subtitleUploadFile"), {
			target: { files: [new File(["subtitle"], "file.srt")] },
		});
		fireEvent.click(screen.getByRole("button", { name: "subtitleUploadAction" }));
		expect(await screen.findByText("subtitleUploadUncertain")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "subtitleUploadAction" }),
		).toHaveProperty("disabled", true);
	});

	it("does not label an unconfirmed worker result as success", async () => {
		calls.status.mockResolvedValue({ state: "unconfirmed" });
		renderUpload();
		expect(await screen.findByText("subtitleUploadUnconfirmed")).toBeTruthy();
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
