import { Activity, useRef } from "react";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	type CapturableVideo,
	useDesktopPictureInPicture,
} from "@/components/player/desktop-picture-in-picture";

class CapturedStream extends EventTarget {
	private tracks: MediaStreamTrack[] = [];

	getTracks() {
		return this.tracks;
	}

	getVideoTracks() {
		return this.tracks;
	}

	getAudioTracks() {
		return [];
	}

	addTrack(track: MediaStreamTrack) {
		this.tracks.push(track);
	}

	removeTrack(track: MediaStreamTrack) {
		this.tracks = this.tracks.filter((current) => current !== track);
	}
}

function createPopup() {
	const popup = Object.assign(new EventTarget(), {
		document: document.implementation.createHTMLDocument(),
		closed: false,
		close: vi.fn(),
	});
	vi.stubGlobal("MediaStream", CapturedStream);
	vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
	vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	return popup;
}

function Player({
	itemId,
	stream,
}: {
	itemId: string;
	stream: CapturedStream;
}) {
	const video = useRef<CapturableVideo | null>(null);
	const { open } = useDesktopPictureInPicture(itemId);
	return (
		<>
			<video ref={video} />
			<button
				onClick={() => {
					if (!video.current) return;
					video.current.captureStream = () => stream as unknown as MediaStream;
					open(video.current, "Test episode");
				}}
			>
				Open PiP
			</button>
		</>
	);
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("keeps PiP open while React hides the player and releases it if the hidden player is removed", async () => {
	const popup = createPopup();
	const stream = new CapturedStream();
	const stop = vi.fn();
	stream.addTrack({ stop } as unknown as MediaStreamTrack);
	const { rerender, unmount } = render(
		<Activity mode="visible">
			<Player itemId="first" stream={stream} />
		</Activity>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Open PiP" }));
	expect(popup.document.querySelector("video")).not.toBeNull();
	rerender(
		<Activity mode="hidden">
			<Player itemId="first" stream={stream} />
		</Activity>,
	);
	expect(popup.close).not.toHaveBeenCalled();
	expect(stop).not.toHaveBeenCalled();

	unmount();
	await waitFor(() => expect(popup.close).toHaveBeenCalledOnce());
	expect(stop).toHaveBeenCalledOnce();
	expect(popup.document.querySelector("video")).toBeNull();
});

it("closes PiP when a different item takes over the same player", () => {
	const popup = createPopup();
	const stream = new CapturedStream();
	const { rerender } = render(<Player itemId="first" stream={stream} />);
	fireEvent.click(screen.getByRole("button", { name: "Open PiP" }));

	rerender(<Player itemId="second" stream={stream} />);
	expect(popup.close).toHaveBeenCalledOnce();
});

it("keeps PiP open on Escape during a focus change and releases it on close", () => {
	const popup = createPopup();
	const stream = new CapturedStream();
	const stop = vi.fn();
	stream.addTrack({ stop } as unknown as MediaStreamTrack);
	render(<Player itemId="first" stream={stream} />);
	fireEvent.click(screen.getByRole("button", { name: "Open PiP" }));

	popup.dispatchEvent(new FocusEvent("blur"));
	popup.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
	expect(popup.close).not.toHaveBeenCalled();
	expect(stop).not.toHaveBeenCalled();

	popup.dispatchEvent(new Event("pagehide"));
	expect(popup.close).toHaveBeenCalledOnce();
	expect(stop).toHaveBeenCalledOnce();
});
