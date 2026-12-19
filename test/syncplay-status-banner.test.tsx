import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SyncplayStatusBanner } from "@/components/syncplay/status-banner";
import { I18nProvider } from "@/lib/i18n";
import type { SyncplayGroup } from "@/lib/syncplay";

const room: SyncplayGroup = {
	id: "room",
	name: "Room",
	hostUserId: "host",
	hostName: "Host",
	allowViewerControls: false,
	itemId: "movie",
	position: 10,
	playing: false,
	resumeWhenReady: false,
	revision: 1,
	updatedAt: 0,
	pauseReason: "command",
	members: [
		{
			userId: "sam",
			username: "Sam",
			role: "viewer",
			watchingTogether: true,
			viewing: true,
			loading: false,
			disconnected: false,
		},
	],
};

const show = (
	changes: Partial<React.ComponentProps<typeof SyncplayStatusBanner>> = {},
) => (
	<I18nProvider locale="en">
		<SyncplayStatusBanner
			room={room}
			interrupted={false}
			canControl={false}
			waitingForMembers={false}
			ended={false}
			onContinueSolo={() => {}}
			{...changes}
		/>
	</I18nProvider>
);

afterEach(() => vi.useRealTimers());

describe("SyncPlay player status", () => {
	it("shows an intentional room pause until playback resumes", () => {
		const view = render(show());
		expect(screen.getByRole("status")).toHaveTextContent("Room paused");
		expect(screen.getByRole("status")).toHaveTextContent(
			"The host can resume playback",
		);
		view.rerender(show({ room: { ...room, playing: true, pauseReason: null } }));
		expect(screen.queryByRole("status")).not.toBeInTheDocument();
	});

	it("labels a settled paused seek as a pause", () => {
		render(show({ room: { ...room, pauseReason: "seek" } }));
		expect(screen.getByRole("status")).toHaveTextContent("Room paused");
	});

	it("distinguishes a disconnected viewer from a viewer who stepped away", () => {
		const member = { ...room.members[0], viewing: false, loading: true };
		const view = render(
			show({
				room: {
					...room,
					pauseReason: "background",
					members: [{ ...member, disconnected: true }],
				},
			}),
		);
		expect(screen.getByRole("status")).toHaveTextContent("Sam disconnected");
		view.rerender(
			show({ room: { ...room, pauseReason: "background", members: [member] } }),
		);
		expect(screen.getByRole("status")).toHaveTextContent("Sam stepped away");
	});

	it("reports server loss over a playing room and clears after recovery", () => {
		vi.useFakeTimers();
		const playing = { ...room, playing: true, pauseReason: null };
		const view = render(show({ room: playing, interrupted: true }));
		expect(screen.getByRole("status")).toHaveTextContent(
			"Reconnecting to SyncPlay",
		);
		act(() => vi.advanceTimersByTime(12_000));
		expect(screen.getByRole("status")).toHaveTextContent(
			"Can’t reach the SyncPlay server",
		);
		view.rerender(show({ room: playing }));
		expect(screen.queryByRole("status")).not.toBeInTheDocument();
	});
});
