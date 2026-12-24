// Only the local server can direct its own root to setup. Standalone clients
// and old deployments keep their existing login flow.
export async function needsServerSetup(signal: AbortSignal) {
	if (
		window.zenstreamDesktop ||
		window.location.pathname !== "/" ||
		window.__ZENSTREAM_RUNTIME_CONFIG__?.orchestratorUrl !==
			window.location.origin
	)
		return false;
	try {
		const result = await fetch("/api/setup/status", {
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
		});
		return result.ok && (await result.json()).setupRequired === true;
	} catch {
		return false;
	}
}
