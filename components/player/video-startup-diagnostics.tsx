import { useSyncExternalStore } from "react";
import type { VideoStartupDiagnostics } from "@/lib/initial-video-diagnostics";

const serverSnapshot = () => null;
const duration = (value: number | undefined) =>
	value === undefined
		? "Unavailable"
		: value >= 120_000
			? "≥120,000 ms"
			: `${value} ms`;

export function VideoStartupDiagnosticsPanel({
	diagnostics,
}: {
	diagnostics: VideoStartupDiagnostics;
}) {
	const attempt = useSyncExternalStore(
		diagnostics.subscribe,
		diagnostics.getSnapshot,
		serverSnapshot,
	);
	if (!attempt)
		return (
			<p className="mb-3 text-white/75">
				Startup timings will be available on the next start or retry in this tab.
			</p>
		);
	return (
		<dl
			data-testid="player-startup-diagnostics"
			className="mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1"
		>
			<dt className="text-white/50">Startup outcome</dt>
			<dd>{attempt.outcome}</dd>
			<dt className="text-white/50">Startup transport</dt>
			<dd>{attempt.transport ?? "Unavailable"}</dd>
			<dt className="text-white/50">Negotiation</dt>
			<dd>{duration(attempt.negotiationMs)}</dd>
			<dt className="text-white/50">Source readiness</dt>
			<dd>{duration(attempt.readinessMs)}</dd>
			<dt className="text-white/50">
				{attempt.frameSignal === "loadeddata fallback"
					? "First loaded frame (fallback; not presentation)"
					: "First presented frame (browser callback)"}
			</dt>
			<dd>{duration(attempt.firstFrameMs)}</dd>
		</dl>
	);
}
