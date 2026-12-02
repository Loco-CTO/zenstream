import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	artworkVariantUrl,
	catalogImage,
	clearMediaClientSession,
	primeArtworkTicket,
} from "@/lib/media-api";

const session = { token: "", userId: "user-1", username: "Alex" };
const ticketEvent = "zenstream:artwork-ticket";
const imageTag = "/api/catalog/items/movie-1/images/Primary?language=en&v=1";
const artworkTicket = (ticket: string, expiresIn = 90) =>
	Response.json({ ticket, expiresIn });

function deferredResponse() {
	let resolve!: (response: Response) => void;
	const promise = new Promise<Response>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

function imageUrl(width: 160 | 320) {
	const src = catalogImage(imageTag)?.src;
	if (!src) throw new Error("Missing catalog image");
	return new URL(artworkVariantUrl(src, width));
}

describe("artwork ticket renewal", () => {
	const repaint = vi.fn();

	beforeEach(() => {
		document.cookie = "userId=user-1";
		repaint.mockClear();
		window.addEventListener(ticketEvent, repaint);
	});

	afterEach(() => {
		window.removeEventListener(ticketEvent, repaint);
		clearMediaClientSession();
		document.cookie = "userId=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
		vi.restoreAllMocks();
	});

	it("keeps the usable ticket and shares one request across overlapping route loads", async () => {
		const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
		const renewal = deferredResponse();
		const extra = deferredResponse();
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(artworkTicket("current"))
			.mockReturnValueOnce(renewal.promise)
			.mockReturnValueOnce(extra.promise);

		await primeArtworkTicket(session);
		clock.mockReturnValue(1_065_000);
		const firstRoute = primeArtworkTicket(session);
		const secondRoute = primeArtworkTicket(session);
		expect(imageUrl(160).searchParams.get("access")).toBe("current");
		expect(imageUrl(320).searchParams.get("access")).toBe("current");

		renewal.resolve(artworkTicket("renewed"));
		extra.resolve(artworkTicket("duplicated"));
		expect(await Promise.all([firstRoute, secondRoute])).toEqual([
			"renewed",
			"renewed",
		]);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(repaint).toHaveBeenCalledTimes(2);
		const params = imageUrl(320).searchParams;
		expect(params.get("access")).toBe("renewed");
		expect(params.get("v")).toBe("1");
		expect(params.get("w")).toBe("320");
	});

	it("discards a pre-logout result even after the same account signs back in", async () => {
		const beforeLogout = deferredResponse();
		vi
			.spyOn(globalThis, "fetch")
			.mockReturnValueOnce(beforeLogout.promise)
			.mockResolvedValueOnce(artworkTicket("new-session"));

		const old = primeArtworkTicket(session);
		clearMediaClientSession();
		expect(imageUrl(160).searchParams.has("access")).toBe(false);
		await primeArtworkTicket(session);
		beforeLogout.resolve(artworkTicket("old-session"));
		expect(await old).toBeNull();
		expect(imageUrl(160).searchParams.get("access")).toBe("new-session");
		expect(repaint).toHaveBeenCalledTimes(1);
	});

	it("retries after a failed shared request", async () => {
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(new Response(null, { status: 503 }))
			.mockResolvedValueOnce(artworkTicket("recovered"))
			.mockResolvedValueOnce(artworkTicket("duplicate"));

		const firstRoute = primeArtworkTicket(session);
		const secondRoute = primeArtworkTicket(session);
		expect(await Promise.all([firstRoute, secondRoute])).toEqual([null, null]);
		expect(repaint).not.toHaveBeenCalled();
		expect(await primeArtworkTicket(session)).toBe("recovered");
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(repaint).toHaveBeenCalledTimes(1);
	});
});
