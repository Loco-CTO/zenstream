"use client";

import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
	ArrowUpRight,
	Captions,
	Ellipsis,
	Maximize,
	Pause,
	Play,
	Volume2,
	VolumeX,
	X,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Dropdown } from "@/components/ui/dropdown";

export type CapturableVideo = HTMLVideoElement & {
	captureStream?: () => MediaStream;
};

type FloatingVideo = {
	window: Window;
	body: HTMLElement;
	stage: HTMLDivElement;
};

export function useDesktopPictureInPicture(
	itemId: string,
	onChange?: (itemId: string, active: boolean) => void,
	onDismiss?: () => void,
) {
	const [floating, setFloating] = useState<FloatingVideo | null>(null);
	const activeRef = useRef<{
		itemId: string;
		dispose: (dismissed?: boolean) => void;
	} | null>(null);
	const close = useCallback(() => activeRef.current?.dispose(), []);
	const dismiss = useCallback(() => activeRef.current?.dispose(true), []);

	useEffect(() => {
		const active = activeRef.current;
		if (active && active.itemId !== itemId) active.dispose();
	}, [itemId]);

	function open(video: CapturableVideo, title: string): boolean {
		if (activeRef.current || !video.captureStream || document.fullscreenElement)
			return false;
		const popup = window.open(
			"about:blank",
			"zenstream-picture-in-picture",
			"popup,width=420,height=236",
		);
		if (!popup) return false;

		const { body } = popup.document;
		const stage = popup.document.createElement("div");
		const mirror = popup.document.createElement("video");
		const stream = new MediaStream();
		let capture: MediaStream;
		try {
			capture = video.captureStream();
		} catch {
			popup.close();
			return false;
		}
		const syncTrack = () => {
			// The regular player keeps the audible track and owns playback.
			for (const track of capture.getAudioTracks()) track.stop();
			const videoTrack = capture.getVideoTracks()[0];
			for (const track of stream.getTracks()) {
				if (track !== videoTrack) stream.removeTrack(track);
			}
			if (videoTrack && !stream.getTracks().includes(videoTrack)) {
				stream.addTrack(videoTrack);
				void mirror.play().catch(() => undefined);
			}
		};
		const onFullscreen = () => {
			if (document.fullscreenElement) close();
		};
		// React can temporarily hide a mounted player. End PiP when its video leaves the DOM.
		const videoRemoval = new MutationObserver(() => {
			if (!video.isConnected) dispose();
		});
		const dispose = (dismissed = false) => {
			if (activeRef.current?.dispose !== dispose) return;
			activeRef.current = null;
			videoRemoval.disconnect();
			document.removeEventListener("fullscreenchange", onFullscreen);
			window.removeEventListener("pagehide", close);
			popup.removeEventListener("pagehide", dismiss);
			capture.removeEventListener("addtrack", syncTrack);
			capture.removeEventListener("removetrack", syncTrack);
			mirror.srcObject = null;
			for (const track of capture.getTracks()) track.stop();
			mirror.remove();
			if (!popup.closed) popup.close();
			setFloating(null);
			if (dismissed && video.isConnected) onDismiss?.();
			onChange?.(itemId, false);
		};

		activeRef.current = { itemId, dispose };
		for (
			let ancestor = video.parentNode;
			ancestor;
			ancestor = ancestor.parentNode
		)
			videoRemoval.observe(ancestor, { childList: true });
		document.addEventListener("fullscreenchange", onFullscreen);
		window.addEventListener("pagehide", close, { once: true });
		popup.addEventListener("pagehide", dismiss, { once: true });
		popup.document.title = title;
		popup.document.documentElement.lang = document.documentElement.lang;
		stage.className = "stage";
		mirror.muted = true;
		mirror.playsInline = true;
		mirror.srcObject = stream;
		stage.append(mirror);
		body.append(stage);
		capture.addEventListener("addtrack", syncTrack);
		capture.addEventListener("removetrack", syncTrack);
		syncTrack();
		setFloating({ window: popup, body, stage });
		onChange?.(itemId, true);
		return true;
	}

	return { floating, open, close, dismiss };
}

type ControlsProps = {
	floating: FloatingVideo;
	playing: boolean;
	canControl: boolean;
	status?: string;
	muted: boolean;
	volume: number;
	position: number;
	duration: number;
	time: string;
	subtitle: string;
	subtitles: { value: string; label: string }[];
	onPlayPause: () => void;
	onJump: (seconds: number) => void;
	onSeek: (seconds: number) => void;
	onSeekCommit: () => void;
	onMute: () => void;
	onVolume: (volume: number) => void;
	onSubtitle: (value: string) => void;
	onClose: () => void;
	onReturn: () => void;
	onFullscreen: () => void;
	children?: ReactNode;
};

export function DesktopPictureInPicture({
	floating,
	playing,
	canControl,
	status,
	muted,
	volume,
	position,
	duration,
	time,
	subtitle,
	subtitles,
	onPlayPause,
	onJump,
	onSeek,
	onSeekCommit,
	onMute,
	onVolume,
	onSubtitle,
	onClose,
	onReturn,
	onFullscreen,
	children,
}: ControlsProps) {
	const { t } = useI18n();
	const overlayRef = useRef<HTMLDivElement>(null);
	const settingsRef = useRef<HTMLDetailsElement>(null);
	const moveWindow = window.zenstreamDesktop?.movePictureInPicture;
	const dragRef = useRef<{
		pointerId: number;
		x: number;
		y: number;
		started: boolean;
	} | null>(null);
	const lastDragTime = useRef(-Infinity);
	const seekable = canControl && duration > 0;
	const playbackLabel = t(playing ? "pause" : "play");
	const muteLabel = t(muted ? "unmute" : "mute");

	useEffect(() => {
		const popup = floating.window;
		overlayRef.current?.focus({ preventScroll: true });
		const dismissSettings = (event: KeyboardEvent) => {
			const settings = settingsRef.current;
			if (event.key !== "Escape" || event.defaultPrevented || !settings?.open)
				return;
			event.preventDefault();
			settings.open = false;
			settings.querySelector("summary")?.focus();
		};
		popup.addEventListener("keydown", dismissSettings);
		return () => popup.removeEventListener("keydown", dismissSettings);
	}, [floating.window]);

	function startDrag(event: React.PointerEvent<HTMLDivElement>) {
		if (
			!moveWindow ||
			!event.isPrimary ||
			event.button !== 0 ||
			event.target !== event.currentTarget
		)
			return;
		event.currentTarget.setPointerCapture(event.pointerId);
		dragRef.current = {
			pointerId: event.pointerId,
			x: event.screenX,
			y: event.screenY,
			started: false,
		};
	}

	function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
		const drag = dragRef.current;
		if (!moveWindow || drag?.pointerId !== event.pointerId) return;
		if (!(event.buttons & 1)) {
			dragRef.current = null;
			return;
		}
		const x = Math.round(event.screenX - drag.x);
		const y = Math.round(event.screenY - drag.y);
		if (!drag.started && Math.hypot(x, y) < 4) return;

		moveWindow(!drag.started, x, y);
		drag.started = true;
		lastDragTime.current = event.timeStamp;
	}

	function handleKey(event: React.KeyboardEvent<HTMLDivElement>) {
		if (event.defaultPrevented) return;
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const target = event.target as Element;
		if (
			event.shiftKey ||
			event.nativeEvent.isComposing ||
			target.closest("select, [role=listbox]") ||
			(event.key === " " && target.closest("button, summary")) ||
			(target.closest("input") && event.key.startsWith("Arrow")) ||
			(event.repeat && !event.key.startsWith("Arrow"))
		)
			return;

		switch (event.key.toLowerCase()) {
			case " ":
			case "k":
				if (!canControl) return;
				onPlayPause();
				break;
			case "arrowleft":
			case "arrowright":
				if (!seekable) return;
				onJump(event.key === "ArrowLeft" ? -10 : 10);
				break;
			case "escape":
				if (settingsRef.current?.open) return;
				onReturn();
				break;
			case "p":
				onReturn();
				break;
			case "m":
				onMute();
				break;
			case "f":
				onFullscreen();
				break;
			default:
				return;
		}
		event.preventDefault();
	}

	return (
		<>
			{createPortal(
				<>
					<style>{floatingPlayerCss}</style>
					{!moveWindow && <div className="drag" aria-hidden="true" />}
					<div
						className={moveWindow ? "overlay draggable" : "overlay"}
						aria-label={t("playback")}
						role="group"
						ref={overlayRef}
						tabIndex={0}
						onKeyDown={handleKey}
						onPointerDown={startDrag}
						onPointerMove={moveDrag}
						onLostPointerCapture={(event) => {
							if (dragRef.current?.pointerId === event.pointerId)
								dragRef.current = null;
						}}
						onDoubleClick={(event) => {
							if (
								event.target === event.currentTarget &&
								event.timeStamp - lastDragTime.current > 500
							)
								onFullscreen();
						}}
					>
						<button
							className="corner return"
							type="button"
							aria-label={t("pictureInPictureReturn")}
							title={t("pictureInPictureReturn")}
							onClick={onReturn}
						>
							<ArrowUpRight aria-hidden="true" />
						</button>
						<button
							className="corner close"
							type="button"
							aria-label={t("close")}
							title={t("close")}
							onClick={onClose}
						>
							<X aria-hidden="true" />
						</button>
						<button
							className="primary"
							type="button"
							aria-label={playbackLabel}
							title={playbackLabel}
							aria-keyshortcuts="Space K"
							onClick={onPlayPause}
							disabled={!canControl}
						>
							{playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
						</button>
						<div className="bottom">
							<input
								className="seek"
								type="range"
								aria-label={t("pictureInPictureSeek")}
								aria-valuetext={time}
								title={time}
								min={0}
								max={duration || 1}
								step={0.1}
								value={position}
								style={
									{
										"--progress": `${duration > 0 ? (position / duration) * 100 : 0}%`,
									} as React.CSSProperties
								}
								disabled={!seekable}
								onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
								onPointerUp={onSeekCommit}
								onPointerCancel={onSeekCommit}
								onKeyUp={onSeekCommit}
								onBlur={onSeekCommit}
							/>
							<div className="bottom-row">
								<span className="time">{time}</span>
								<div className="bottom-tools">
									{subtitles.length > 0 && (
										<div title={t("subtitles")}>
											<Dropdown
												aria-label={t("subtitles")}
												className={
													subtitle
														? "captions-trigger captions-selected"
														: "captions-trigger"
												}
												triggerContent={<Captions aria-hidden="true" />}
												value={subtitle}
												onChange={onSubtitle}
												options={[{ value: "", label: t("subtitlesOff") }, ...subtitles]}
												portalTarget={floating.body}
											/>
										</div>
									)}
									<details
										ref={settingsRef}
										onBlur={(event) => {
											if (
												event.relatedTarget &&
												!event.currentTarget.contains(event.relatedTarget)
											)
												event.currentTarget.open = false;
										}}
									>
										<summary aria-label={t("settings")} title={t("settings")}>
											<Ellipsis aria-hidden="true" />
										</summary>
										<div className="settings-panel">
											<div className="sound">
												<button
													type="button"
													aria-label={muteLabel}
													title={muteLabel}
													onClick={onMute}
												>
													{muted ? (
														<VolumeX aria-hidden="true" />
													) : (
														<Volume2 aria-hidden="true" />
													)}
												</button>
												<input
													type="range"
													min={0}
													max={1}
													step={0.01}
													value={muted ? 0 : volume}
													aria-label={t("volume")}
													onChange={(event) => onVolume(event.currentTarget.valueAsNumber)}
												/>
											</div>
											<button className="fullscreen" type="button" onClick={onFullscreen}>
												<Maximize aria-hidden="true" />
												{t("fullscreen")}
											</button>
										</div>
									</details>
								</div>
							</div>
						</div>
					</div>
				</>,
				floating.body,
			)}
			{createPortal(
				<>
					<div className="caption-area">{children}</div>
					{status && (
						<span className="status" role="status">
							{status}
						</span>
					)}
				</>,
				floating.stage,
			)}
		</>
	);
}

const floatingPlayerCss = `
	:root { color-scheme: dark; font: 12px "Segoe UI", system-ui, sans-serif; background: #080808; color: #fff; }
	*, *::before, *::after { box-sizing: border-box; }
	body {
		--controls-bottom: 7px;
		--seek-height: 24px;
		--controls-row-height: 26px;
		--caption-clearance: calc(var(--controls-bottom) + var(--seek-height) + var(--controls-row-height) + 6px);
		--control-duration: 160ms;
		--control-delay: 0ms;
		--control-ease: cubic-bezier(.2, .75, .3, 1);
		position: relative; height: 100vh; margin: 0; overflow: hidden;
	}
	@media (hover: hover) {
		body:not(:hover, :has(.overlay:focus-visible, .overlay :focus-visible, .overlay details[open], .overlay [aria-expanded="true"], .overlay .seek:active)) {
			--control-opacity: 0;
			--corner-offset: -4px;
			--center-scale: .94;
			--timeline-offset: -6px;
			--caption-clearance: 0px;
			--caption-delay: 100ms;
			--control-duration: 200ms;
			--control-delay: 60ms;
		}
	}
	.stage, .overlay { position: absolute; inset: 0; }
	.stage { z-index: 0; container-type: size; }
	.stage video { display: block; width: 100%; height: 100%; object-fit: contain; }
	.caption-area { position: absolute; inset: 0 0 var(--caption-clearance); pointer-events: none; transition: bottom 160ms var(--control-ease) var(--caption-delay, 0ms); }
	.caption-area [data-testid="subtitle-overlay"] { position: absolute; inset-inline: 8px; display: flex; flex-direction: column; align-items: center; gap: 2px; text-align: center; pointer-events: none; }
	.stage .status { position: absolute; inset: 0; display: grid; place-content: center; padding: 12px; text-align: center; text-shadow: 0 1px 4px #000; pointer-events: none; }
	.drag { position: absolute; z-index: 3; inset: 0 83px auto 0; height: 26px; app-region: drag; }
	.overlay { z-index: 1; opacity: var(--control-opacity, 1); outline: none; transition: opacity var(--control-duration) var(--control-ease) var(--control-delay); }
	.draggable { cursor: grab; user-select: none; touch-action: none; }
	.draggable:active { cursor: grabbing; }
	.overlay::before { content: ""; position: absolute; inset: 0; background: linear-gradient(#0007, transparent 26%, transparent 63%, #000a); pointer-events: none; }
	button, summary { display: grid; place-items: center; width: 30px; height: 30px; border: 0; border-radius: 50%; padding: 0; color: #fff; background: #111c; cursor: pointer; transition: background-color 120ms ease; }
	button:hover, summary:hover { background: #333e; }
	button:disabled { opacity: .45; cursor: default; }
	button:focus-visible, summary:focus-visible, input:focus-visible { outline: 2px solid #c7b4ff; outline-offset: 2px; }
	svg { width: 16px; height: 16px; flex: none; }
	.corner { position: absolute; top: 9px; translate: 0 var(--corner-offset, 0px); transition: translate var(--control-duration) var(--control-ease) var(--control-delay), background-color 120ms ease; }
	.return { right: 43px; }
	.close { right: 9px; }
	.primary { position: absolute; inset: 50% auto auto 50%; transform: translate(-50%, -50%) scale(var(--center-scale, 1)); width: 40px; height: 40px; background: transparent; transition: transform var(--control-duration) var(--control-ease) var(--control-delay), background-color 120ms ease; }
	.primary:hover, .primary:focus-visible { background: #ffffff1a; }
	.primary svg { width: 24px; height: 24px; }
	.bottom { position: absolute; inset: auto 12px calc(var(--controls-bottom) + var(--timeline-offset, 0px)); display: grid; pointer-events: none; transition: bottom var(--control-duration) var(--control-ease) var(--control-delay); }
	.bottom-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: var(--controls-row-height); }
	.bottom-tools { display: flex; align-items: center; gap: 4px; }
	.bottom .seek, .bottom-tools > * { pointer-events: auto; }
	.time { color: #e5e1e9; font-size: 11px; font-variant-numeric: tabular-nums; }
	.bottom-tools .captions-trigger, .bottom-tools summary { width: 26px; height: 26px; background: transparent; }
	.bottom-tools .captions-trigger:hover, .bottom-tools summary:hover { background: #ffffff1a; }
	.bottom-tools .captions-selected { color: #c7b4ff; }
	input[type="range"] { margin: 0; cursor: pointer; min-width: 0; accent-color: #c7b4ff; }
	input[type="range"]:disabled { opacity: .45; cursor: default; }
	.seek { appearance: none; width: 100%; height: var(--seek-height); background: transparent; }
	.seek::-webkit-slider-runnable-track { height: var(--seek-height); background: linear-gradient(to right, #c7b4ff var(--progress), #fff6 var(--progress)) center / 100% 2px no-repeat; }
	.seek::-webkit-slider-thumb { appearance: none; width: 4px; height: 14px; margin-top: 5px; border-radius: 2px; background: #e1d6ff; }
	summary { list-style: none; }
	.settings-panel { position: fixed; top: 43px; right: 12px; min-width: 156px; max-width: calc(100vw - 18px); display: grid; gap: 3px; padding: 5px; border: 1px solid #ffffff24; border-radius: 10px; background: #161616f5; }
	.settings-panel .sound, .fullscreen { display: flex; align-items: center; gap: 7px; }
	.fullscreen { padding: 0 7px; }
	.settings-panel input { flex: 1; min-width: 0; }
	.settings-panel button { background: transparent; }
	.settings-panel button:hover { background: #fff2; }
	[role="option"] span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	[role="listbox"] { position: fixed; z-index: 4; overflow-y: auto; padding: 4px; border: 1px solid #ffffff24; border-radius: 8px; background: #161616; box-shadow: 0 5px 16px #0006; }
	[role="option"] { display: flex; justify-content: space-between; gap: 8px; width: 100%; height: auto; min-height: 28px; padding: 4px 7px; border-radius: 4px; background: transparent; color: #fffc; font: inherit; text-align: start; }
	[role="option"][data-active], [role="option"]:hover { background: #fff2; color: #fff; }
	.fullscreen { justify-content: flex-start; border-radius: 5px; width: 100%; font: inherit; text-align: start; }
	details[open] .settings-panel, [role="listbox"] { animation: menu-enter 140ms var(--control-ease); }
	@keyframes menu-enter {
		from { opacity: 0; translate: 0 3px; }
	}
`;
