const OPT_IN_KEY = "zenstream:video-diagnostics:enabled";
const MAX_TIMING_MS = 120_000;
let optedInInMemory = false;
const optInListeners = new Set<() => void>();

export function readVideoDiagnosticsEnabled() {
	if (typeof window === "undefined") return false;
	try {
		return window.sessionStorage.getItem(OPT_IN_KEY) === "1";
	} catch {
		return optedInInMemory;
	}
}

export function writeVideoDiagnosticsEnabled(enabled: boolean) {
	optedInInMemory = enabled;
	try {
		if (enabled) window.sessionStorage.setItem(OPT_IN_KEY, "1");
		else window.sessionStorage.removeItem(OPT_IN_KEY);
	} catch {
		// Some private browsing contexts do not allow sessionStorage.
	}
	optInListeners.forEach((listener) => listener());
}

export function subscribeVideoDiagnosticsEnabled(listener: () => void) {
	optInListeners.add(listener);
	return () => {
		optInListeners.delete(listener);
	};
}

export type StartupTransport = "native media" | "native HLS" | "hls.js";
export type StartupOutcome =
	| "pending"
	| "started"
	| "source lookup failed"
	| "negotiation failed"
	| "source readiness failed"
	| "media failed"
	| "replaced";

type FrameSignal = "presented" | "loadeddata fallback";
type StartupSnapshot = {
	negotiationMs?: number;
	readinessMs?: number;
	firstFrameMs?: number;
	frameSignal?: FrameSignal;
	transport?: StartupTransport;
	outcome: StartupOutcome;
};

export type VideoStartupAttempt = {
	negotiating: () => void;
	negotiated: () => void;
	ready: () => void;
	finish: (outcome: Exclude<StartupOutcome, "pending" | "started">) => void;
	observe: (
		video: HTMLVideoElement,
		transport: StartupTransport,
		current: () => boolean,
	) => void;
};

const elapsed = (from: number, to: number) =>
	Math.max(0, Math.min(MAX_TIMING_MS, Math.round(to - from)));

export function createVideoStartupDiagnostics() {
	let snapshot: StartupSnapshot | null = null;
	let previous: VideoStartupAttempt | undefined;
	const listeners = new Set<() => void>();
	const set = (next: StartupSnapshot | null) => {
		snapshot = next;
		listeners.forEach((listener) => listener());
	};

	return {
		getSnapshot: () => snapshot,
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		clear() {
			previous?.finish("replaced");
			previous = undefined;
			if (snapshot) set(null);
		},
		begin(): VideoStartupAttempt | undefined {
			if (!readVideoDiagnosticsEnabled()) return;
			previous?.finish("replaced");
			let state: StartupSnapshot = { outcome: "pending" };
			const started = performance.now();
			let negotiatingAt: number | undefined;
			let negotiatedAt: number | undefined;
			let stopObserving: (() => void) | undefined;
			const update = (change: Partial<StartupSnapshot>) => {
				state = { ...state, ...change };
				set(state);
			};
			const active = (): boolean =>
				previous === attempt && state.outcome === "pending";
			const finish = (
				outcome: StartupOutcome,
				details?: Partial<StartupSnapshot>,
			) => {
				if (!active()) return;
				stopObserving?.();
				stopObserving = undefined;
				const failedStage =
					outcome === "negotiation failed" &&
					negotiatingAt !== undefined &&
					state.negotiationMs === undefined
						? { negotiationMs: elapsed(negotiatingAt, performance.now()) }
						: outcome === "source readiness failed" &&
							  negotiatedAt !== undefined &&
							  state.readinessMs === undefined
							? { readinessMs: elapsed(negotiatedAt, performance.now()) }
							: {};
				update({ ...failedStage, ...details, outcome });
			};
			const attempt: VideoStartupAttempt = {
				negotiating() {
					if (active() && negotiatingAt === undefined)
						negotiatingAt = performance.now();
				},
				negotiated() {
					if (!active() || negotiatingAt === undefined || negotiatedAt !== undefined)
						return;
					negotiatedAt = performance.now();
					update({ negotiationMs: elapsed(negotiatingAt, negotiatedAt) });
				},
				ready() {
					if (
						!active() ||
						negotiatedAt === undefined ||
						state.readinessMs !== undefined
					)
						return;
					update({ readinessMs: elapsed(negotiatedAt, performance.now()) });
				},
				finish,
				observe(video, transport, current) {
					if (!active() || stopObserving) return;
					update({ transport });
					const frame = (signal: FrameSignal, at = performance.now()) => {
						if (current())
							finish("started", {
								firstFrameMs: elapsed(started, at),
								frameSignal: signal,
							});
					};
					if (typeof video.requestVideoFrameCallback === "function") {
						const observingAt = performance.now();
						const requestFrame = () => {
							const handle = video.requestVideoFrameCallback((now, metadata) => {
								stopObserving = undefined;
								if (!active() || !current()) return;
								const presentedAt = Number.isFinite(metadata.presentationTime)
									? metadata.presentationTime
									: now;
								// ClearMediaSession removed the old source, but a compositor
								// callback may still have been queued for it.
								if (presentedAt < observingAt) requestFrame();
								else frame("presented", presentedAt);
							});
							stopObserving = () => video.cancelVideoFrameCallback?.(handle);
						};
						try {
							requestFrame();
							return;
						} catch {
							// The media implementation may expose the API without supporting it.
						}
					}
					const onLoadedData = () => {
						stopObserving = undefined;
						frame("loadeddata fallback");
					};
					video.addEventListener("loadeddata", onLoadedData, { once: true });
					stopObserving = () =>
						video.removeEventListener("loadeddata", onLoadedData);
				},
			};
			previous = attempt;
			set(state);
			return attempt;
		},
	};
}

export type VideoStartupDiagnostics = ReturnType<
	typeof createVideoStartupDiagnostics
>;
