import { afterEach, expect, it, vi } from "vitest";
import { needsServerSetup } from "@/lib/server-setup";
afterEach(() => {
	vi.unstubAllGlobals();
	delete window.__ZENSTREAM_RUNTIME_CONFIG__;
});
it("only offers local setup on a unified server with unfinished setup", async () => {
	const request = vi
		.fn()
		.mockResolvedValueOnce(Response.json({ setupRequired: true }))
		.mockResolvedValueOnce(Response.json({ setupRequired: false }))
		.mockResolvedValueOnce(new Response(null, { status: 404 }));
	vi.stubGlobal("fetch", request);
	const signal = new AbortController().signal;
	window.__ZENSTREAM_RUNTIME_CONFIG__ = {
		orchestratorUrl: "https://other.invalid",
	};
	expect(await needsServerSetup(signal)).toBe(false);
	expect(request).not.toHaveBeenCalled();
	window.__ZENSTREAM_RUNTIME_CONFIG__ = { orchestratorUrl: location.origin };
	expect(await needsServerSetup(signal)).toBe(true);
	expect(await needsServerSetup(signal)).toBe(false);
	expect(await needsServerSetup(signal)).toBe(false);
});
