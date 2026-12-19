"use client";

import { useEffect, useEffectEvent, useId } from "react";
import { useI18n } from "@/lib/i18n";

type PlaybackAction = "previous" | "toggle" | "next";

type PlaybackState = {
	kind: "audio" | "video";
	title?: string;
	playing: boolean;
	previous: { enabled: boolean; label: string };
	toggle: { enabled: boolean; label: string };
	next: { enabled: boolean; label: string };
};

export interface DesktopPlayback {
	update(state: PlaybackState | null): Promise<void>;
	onAction(listener: (action: PlaybackAction) => void): () => void;
}

const players = new Map<string, { priority: number; state: PlaybackState }>();
let activePlayer: string | undefined;

function publishPlayback(playback: DesktopPlayback) {
	let priority = -1;
	let state: PlaybackState | null = null;
	activePlayer = undefined;
	// Prefer playing media. Video takes precedence when both are in the same state.
	for (const [id, player] of players) {
		if (player.priority < priority) continue;
		priority = player.priority;
		activePlayer = id;
		state = player.state;
	}
	void playback.update(state).catch(() => undefined);
}

export function useDesktopPlayback(
	kind: "audio" | "video",
	active: boolean,
	playing: boolean,
	actions: Partial<Record<PlaybackAction, () => void>>,
	title?: string,
) {
	const id = useId();
	const { t } = useI18n();
	const onAction = useEffectEvent((action: PlaybackAction) => {
		if (activePlayer === id && active) actions[action]?.();
	});
	const previous = Boolean(actions.previous);
	const toggle = Boolean(actions.toggle);
	const next = Boolean(actions.next);
	const previousLabel = t("previous");
	const toggleLabel = t(playing ? "pause" : "play");
	const nextLabel = t("next");

	useEffect(() => {
		const playback = window.zenstreamDesktop?.playback;
		if (!playback || !active) return;
		const unsubscribe = playback.onAction((action) => onAction(action));
		return () => {
			unsubscribe();
			if (players.delete(id)) publishPlayback(playback);
		};
	}, [active, id]);

	useEffect(() => {
		const playback = window.zenstreamDesktop?.playback;
		if (!playback || !active) return;
		players.set(id, {
			priority: (playing ? 2 : 0) + (kind === "video" ? 1 : 0),
			state: {
				kind,
				title,
				playing,
				previous: { enabled: previous, label: previousLabel },
				toggle: { enabled: toggle, label: toggleLabel },
				next: { enabled: next, label: nextLabel },
			},
		});
		publishPlayback(playback);
	}, [
		active,
		id,
		kind,
		next,
		nextLabel,
		playing,
		previous,
		previousLabel,
		toggle,
		toggleLabel,
		title,
	]);
}
