import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import {
	SettingsPage,
	DownloadSettingsPage,
} from "@/components/pages/settings-page";

const preferences = vi.hoisted(() => vi.fn());
const updatePreferences = vi.hoisted(() => ({
	snapshot: vi.fn(),
	configure: vi.fn(),
	check: vi.fn(),
	download: vi.fn(),
	cancel: vi.fn(),
	apply: vi.fn(),
}));
const { push, storage, folder } = vi.hoisted(() => ({
	push: vi.fn(),
	storage: vi.fn().mockResolvedValue(undefined),
	folder: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push, back: vi.fn() }),
}));
vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => ({
		api: { preferences, storage, folder, updatePreferences },
		snapshot: {
			offline: true,
			entries: [],
			quality: "original",
			storage: {
				usedBytes: 100,
				limitBytes: 0,
				freeBytes: 1000000,
				autoDownload: true,
				ahead: 3,
				folder: "D:/Media",
			},
		},
	}),
}));

it("saves the Desktop channel and startup policy through the device bridge", async () => {
	updatePreferences.snapshot.mockResolvedValue({
		channel: "stable",
		startup: true,
		canInstall: false,
	});
	updatePreferences.configure.mockImplementation(async (value) => ({
		...value,
		canInstall: false,
	}));
	render(
		<SettingsPage
			displayName="Alex"
			userId="test"
			locale="en"
			onLocaleChange={async () => {}}
			onLogout={() => {}}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Versions" }));
	const channel = await screen.findByRole("combobox", {
		name: "Update channel",
	});
	fireEvent.change(channel, { target: { value: "preview" } });
	await waitFor(() => expect(channel).toHaveValue("preview"));
	const startup = screen.getByRole("switch", {
		name: "Check for updates on startup",
	});
	fireEvent.click(startup);
	await waitFor(() => expect(startup).toHaveAttribute("aria-checked", "false"));
	expect(updatePreferences.configure).toHaveBeenLastCalledWith({
		channel: "preview",
		startup: false,
	});
});

it("requires separate manual checks, download and restart actions", async () => {
	const initial = { channel: "stable", startup: false, canInstall: true };
	updatePreferences.snapshot.mockResolvedValue({ ...initial, status: "idle" });
	updatePreferences.check.mockResolvedValue({
		...initial,
		status: "available",
		available: "1.13.0",
	});
	updatePreferences.download.mockResolvedValue({
		...initial,
		status: "ready",
		available: "1.13.0",
	});
	updatePreferences.apply.mockResolvedValue({
		...initial,
		status: "installing",
		available: "1.13.0",
	});
	render(
		<SettingsPage
			displayName="Alex"
			userId="test"
			locale="en"
			onLocaleChange={async () => {}}
			onLogout={() => {}}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Versions" }));
	fireEvent.click(
		await screen.findByRole("button", { name: "Check for updates" }),
	);
	expect(
		await screen.findByRole("link", { name: "Release notes" }),
	).toHaveAttribute("href", "https://zenstream.dev/download/desktop/#v1.13.0");
	expect(updatePreferences.download).not.toHaveBeenCalled();
	fireEvent.click(
		await screen.findByRole("button", { name: "Download update" }),
	);
	expect(updatePreferences.apply).not.toHaveBeenCalled();
	fireEvent.click(
		await screen.findByRole("button", { name: "Install and restart" }),
	);
	expect(updatePreferences.apply).toHaveBeenCalledTimes(1);
});

it("keeps tray and Discord sharing separate and requires a public application ID", async () => {
	const initial = { background: false, discord: false, discordId: "" };
	preferences.mockImplementation(async (patch) => Object.assign(initial, patch));
	render(
		<SettingsPage
			displayName="Alex"
			userId="test"
			locale="en"
			onLocaleChange={async () => {}}
			onLogout={() => {}}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Desktop" }));
	const sharing = await screen.findByRole("switch", {
		name: "Discord Rich Presence",
	});
	expect(sharing).toBeDisabled();
	const tray = screen.getByRole("switch", { name: /system tray/ });
	fireEvent.click(tray);
	await waitFor(() => expect(tray).toHaveAttribute("aria-checked", "true"));
	expect(initial.discord).toBe(false);
	const id = "123456789012345678";
	fireEvent.change(
		screen.getByRole("textbox", { name: "Discord application ID" }),
		{ target: { value: id } },
	);
	fireEvent.click(sharing);
	await waitFor(() => expect(sharing).toHaveAttribute("aria-checked", "true"));
	expect(preferences).toHaveBeenLastCalledWith({ discord: true, discordId: id });
	fireEvent.click(sharing);
	await waitFor(() => expect(sharing).toHaveAttribute("aria-checked", "false"));
	expect(initial.background).toBe(true);
});
it("opens Downloads as its own settings destination and supports offline controls", () => {
	const view = render(
		<SettingsPage
			displayName="Alex"
			userId="test"
			locale="en"
			onLocaleChange={async () => {}}
			onLogout={() => {}}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Downloads" }));
	expect(push).toHaveBeenCalledWith("/settings?tab=downloads");
	view.rerender(<DownloadSettingsPage />);
	expect(screen.getByRole("heading", { name: "Downloads" })).toBeInTheDocument();
	expect(screen.getByText("D:/Media")).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
	expect(folder).toHaveBeenCalledWith("en");
	fireEvent.click(
		screen.getByRole("switch", { name: "Automatically download new episodes" }),
	);
	expect(storage).toHaveBeenCalledWith({ autoDownload: false });
});
