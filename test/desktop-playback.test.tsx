import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	type DesktopPlayback,
	useDesktopPlayback,
} from "@/lib/desktop-playback";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("routes taskbar controls to the active player and clears them when playback closes", () => {
	type Listener = Parameters<DesktopPlayback["onAction"]>[0];
	const listeners = new Set<Listener>();
	const update = vi.fn<DesktopPlayback["update"]>().mockResolvedValue(undefined);
	const playback: DesktopPlayback = {
		update,
		onAction(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	vi.stubGlobal("zenstreamDesktop", { playback });

	const audioToggle = vi.fn();
	const videoToggle = vi.fn();
	const videoNext = vi.fn();
	function Audio() {
		useDesktopPlayback("audio", true, true, { toggle: audioToggle });
		return null;
	}
	function Video({ playing }: { playing: boolean }) {
		useDesktopPlayback("video", true, playing, {
			toggle: videoToggle,
			next: videoNext,
		});
		return null;
	}

	const { rerender, unmount } = render(
		<>
			<Audio />
			<Video playing={false} />
		</>,
	);
	expect(update).toHaveBeenLastCalledWith(
		expect.objectContaining({
			playing: true,
			next: expect.objectContaining({ enabled: false }),
		}),
	);
	for (const listener of listeners) listener("toggle");
	expect(audioToggle).toHaveBeenCalledOnce();
	expect(videoToggle).not.toHaveBeenCalled();

	rerender(
		<>
			<Audio />
			<Video playing />
		</>,
	);
	expect(update).toHaveBeenLastCalledWith(
		expect.objectContaining({
			next: expect.objectContaining({ enabled: true }),
		}),
	);
	for (const listener of listeners) listener("next");
	expect(videoNext).toHaveBeenCalledOnce();

	rerender(
		<>
			<Audio />
		</>,
	);
	for (const listener of listeners) listener("toggle");
	expect(audioToggle).toHaveBeenCalledTimes(2);
	unmount();
	expect(update).toHaveBeenLastCalledWith(null);
	expect(listeners.size).toBe(0);
});
