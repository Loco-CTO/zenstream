// @vitest-environment jsdom

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	DesktopDownloadsProvider,
	useDesktopDownloads,
} from "@/components/desktop/downloads-provider";
import type {
	DesktopDownloads,
	DownloadSnapshot,
} from "@/lib/desktop-downloads";

vi.mock("next/navigation", () => ({ usePathname: () => "/downloads" }));

const saved: DownloadSnapshot = {
	profile: "Fixture",
	accountId: "owner",
	offline: false,
	connected: true,
	authenticated: true,
	quality: "original",
	entries: [],
	followedSeries: [],
};

function View() {
	const state = useDesktopDownloads();
	return (
		<>
			<p>{state?.snapshot?.profile || "No profile"}</p>
			{state?.snapshotFailed && <span role="alert">Inventory read failed</span>}
			<button onClick={state?.retrySnapshot}>Retry</button>
		</>
	);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

it("keeps the last valid snapshot and ignores stale reads across an inventory change", async () => {
	const reads: Array<(snapshot: DownloadSnapshot) => void> = [];
	let changed: (snapshot: DownloadSnapshot) => void = () => {};
	let failed = () => {};
	const bridge: Pick<
		DesktopDownloads,
		"snapshot" | "onChange" | "onInventoryError"
	> = {
		snapshot: vi.fn(
			() => new Promise<DownloadSnapshot>((resolve) => reads.push(resolve)),
		),
		onChange(callback) {
			changed = callback;
			return () => {};
		},
		onInventoryError(callback) {
			failed = callback;
			return () => {};
		},
	};
	vi.stubGlobal("zenstreamDesktop", bridge);
	render(
		<DesktopDownloadsProvider>
			<View />
		</DesktopDownloadsProvider>,
	);
	act(() => changed(saved));
	await act(async () => reads[0]({ ...saved, profile: null }));
	expect(screen.getByText("Fixture")).toBeTruthy();

	act(() => failed());
	expect(screen.getByRole("alert").textContent).toBe("Inventory read failed");
	expect(screen.getByText("Fixture")).toBeTruthy();
	fireEvent.click(screen.getByText("Retry"));
	act(() => changed({ ...saved, profile: null }));
	await act(async () => reads[1](saved));
	expect(screen.queryByText("Fixture")).toBeNull();
	expect(screen.queryByRole("alert")).toBeNull();
});
