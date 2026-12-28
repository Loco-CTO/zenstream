import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPage } from "@/components/pages/settings-page";
import {
	PlaybackBehaviorPreferencesProvider,
	playbackBehaviorStorageKey,
} from "@/components/playback-behavior-preferences-provider";
import { HomeLayoutPreferencesProvider } from "@/components/home-layout-preferences-provider";
import {
	SubtitlePreferencesProvider,
	useSubtitlePreferences,
} from "@/components/subtitle-preferences-provider";
import { I18nProvider, translate } from "@/lib/i18n";
import * as mediaApi from "@/lib/media-api";
import { homeLayoutStorageKey } from "@/lib/home-layout";
import { SUBTITLE_STYLE_STORAGE_KEY } from "@/lib/subtitle-preferences";

const router = vi.hoisted(() => ({
	back: vi.fn(),
	push: vi.fn(),
}));
const session = { token: "token", userId: "user-1", username: "Alex" };

function installLocalStorage() {
	const storage = new Map<string, string>();
	Object.defineProperty(window, "localStorage", {
		configurable: true,
		value: {
			getItem: (key: string) => storage.get(key) ?? null,
			setItem: (key: string, value: string) => storage.set(key, value),
			removeItem: (key: string) => storage.delete(key),
			clear: () => storage.clear(),
		},
	});
}

vi.mock("next/navigation", () => ({
	useRouter: () => router,
}));

vi.mock("@/lib/use-account-server-availability", () => ({
	useAccountServerAvailability: () => ({
		available: true,
		isAvailable: () => true,
	}),
}));

function openSection(name: string) {
	fireEvent.click(screen.getByRole("button", { name }));
}

function SubtitleStyleProbe() {
	const { style } = useSubtitlePreferences();
	return (
		<output data-testid="subtitle-style">
			{style.fontFamily}:{style.renderer}
		</output>
	);
}

describe("SettingsPage", () => {
	beforeEach(() => {
		router.back.mockClear();
		router.push.mockClear();
		installLocalStorage();
	});

	it("shows a settings index and opens Appearance for language changes", async () => {
		const onLocaleChange = vi.fn().mockResolvedValue(undefined);
		render(
			<SettingsPage
				displayName="Alex"
				userId="user-1"
				locale="en"
				onLocaleChange={onLocaleChange}
				onLogout={() => undefined}
			/>,
		);

		expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
		expect(
			screen.getByRole("navigation", { name: "Settings" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Appearance" }),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Home" })).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Notifications" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("region", { name: "Playback" }),
		).not.toBeInTheDocument();

		openSection("Appearance");
		expect(
			screen.getByRole("heading", { name: "Appearance" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("region", { name: "Appearance" }),
		).toBeInTheDocument();
		fireEvent.click(screen.getByRole("combobox", { name: "Language" }));
		fireEvent.click(screen.getByRole("option", { name: "Japanese" }));
		await waitFor(() => expect(onLocaleChange).toHaveBeenCalledWith("ja"));
	});

	it("stores the default-off network-aware video preference only for this browser account", () => {
		render(
			<PlaybackBehaviorPreferencesProvider userId={session.userId}>
				<SettingsPage
					displayName={session.username}
					userId={session.userId}
					locale="en"
					onLocaleChange={vi.fn()}
					onLogout={() => undefined}
				/>
			</PlaybackBehaviorPreferencesProvider>,
		);
		openSection("Playback");
		const auto = screen.getByRole("switch", { name: "Network-aware Video Auto" });
		expect(auto).toHaveAttribute("aria-checked", "false");
		fireEvent.click(auto);
		expect(auto).toHaveAttribute("aria-checked", "true");
		const value = window.localStorage.getItem(
			playbackBehaviorStorageKey(session.userId),
		);
		expect(JSON.parse(value ?? "{}")).toMatchObject({
			initialVideoAutoQuality: true,
		});
		expect(
			window.localStorage.getItem(playbackBehaviorStorageKey("other")),
		).toBeNull();
		fireEvent.click(auto);
		expect(
			window.localStorage.getItem(playbackBehaviorStorageKey(session.userId)),
		).not.toContain("initialVideoAutoQuality");
	});

	it("returns to the index from a category and keeps logout on the index", () => {
		const onLogout = vi.fn();
		render(
			<PlaybackBehaviorPreferencesProvider userId="user-1">
				<SettingsPage
					displayName="Alex"
					userId="user-1"
					locale="en"
					onLocaleChange={vi.fn()}
					onLogout={onLogout}
				/>
			</PlaybackBehaviorPreferencesProvider>,
		);

		openSection("Playback");
		const autoplay = screen.getByRole("switch", {
			name: "Autoplay Next Episode",
		});
		fireEvent.click(autoplay);
		expect(autoplay).toHaveAttribute("aria-checked", "false");
		const browseAutoplay = screen.getByRole("switch", {
			name: "Autoplay on Browse",
		});
		fireEvent.click(browseAutoplay);
		expect(browseAutoplay).toHaveAttribute("aria-checked", "false");
		expect(
			window.localStorage.getItem(playbackBehaviorStorageKey("user-1")),
		).toBe(
			JSON.stringify({
				continueVideoInMiniPlayer: true,
				autoplayNextEpisode: false,
				autoplayBrowse: false,
				useHeroTrailer: true,
			}),
		);
		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(
			screen.getByRole("navigation", { name: "Settings" }),
		).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Log out" }));
		expect(onLogout).toHaveBeenCalledOnce();
	});

	it("shows and persists the Home hero trailer preference", () => {
		render(
			<PlaybackBehaviorPreferencesProvider userId="user-1">
				<SettingsPage
					displayName="Alex"
					userId="user-1"
					locale="en"
					onLocaleChange={vi.fn()}
					onLogout={() => undefined}
				/>
			</PlaybackBehaviorPreferencesProvider>,
		);

		openSection("Home");
		const toggle = screen.getByRole("switch", { name: "Use trailers in hero" });
		expect(toggle).toHaveAttribute("aria-checked", "true");
		fireEvent.click(toggle);

		expect(toggle).toHaveAttribute("aria-checked", "false");
		expect(
			window.localStorage.getItem(playbackBehaviorStorageKey("user-1")),
		).toBe(
			JSON.stringify({
				continueVideoInMiniPlayer: true,
				autoplayNextEpisode: true,
				autoplayBrowse: true,
				useHeroTrailer: false,
			}),
		);
	});

	it("loads available Home rows and persists their visibility from Settings", async () => {
		const homeData: mediaApi.HomeData = {
			latestItems: [],
			continueWatching: [{ Id: "continue", Type: "Movie" } as mediaApi.MediaItem],
			nextUp: [],
			libraryRows: [],
		};
		const fetchHome = vi
			.spyOn(mediaApi, "fetchHomeData")
			.mockResolvedValue(homeData);
		const serverUrl = "https://server.example";
		render(
			<HomeLayoutPreferencesProvider serverUrl={serverUrl} userId="user-1">
				<PlaybackBehaviorPreferencesProvider userId="user-1">
					<SettingsPage
						displayName="Alex"
						userId="user-1"
						session={session}
						locale="en"
						onLocaleChange={vi.fn()}
						onLogout={() => undefined}
					/>
				</PlaybackBehaviorPreferencesProvider>
			</HomeLayoutPreferencesProvider>,
		);

		openSection("Home");
		const rowLabel = await screen.findByText("Continue watching");
		const row = rowLabel.closest('[data-testid="home-layout-row"]');
		expect(row).not.toBeNull();
		const toggle = within(row as HTMLElement).getByRole("switch");
		fireEvent.click(toggle);

		await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
		expect(row).toBeInTheDocument();
		expect(
			JSON.parse(
				window.localStorage.getItem(homeLayoutStorageKey(serverUrl, "user-1"))!,
			),
		).toEqual({ order: [], hidden: ["home:continueWatching"] });
		fetchHome.mockRestore();
	});

	it("shows only the server-provided playback languages and saves selections", async () => {
		const onPlaybackPreferenceChange = vi.fn().mockResolvedValue(undefined);
		render(
			<SettingsPage
				displayName="Alex"
				userId="user-1"
				locale="en"
				onLocaleChange={vi.fn()}
				onPlaybackPreferenceChange={onPlaybackPreferenceChange}
				playbackPreference={{
					audioLanguage: null,
					subtitleLanguage: null,
					audioLanguages: [{ value: "en", label: "English" }],
					subtitleLanguages: [{ value: "ja", label: "Japanese" }],
				}}
				onLogout={() => undefined}
			/>,
		);
		openSection("Playback");
		fireEvent.click(screen.getByRole("combobox", { name: "Audio Language" }));
		expect(screen.getByRole("option", { name: "English" })).toBeInTheDocument();
		expect(
			screen.queryByRole("option", { name: "Spanish" }),
		).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("option", { name: "English" }));
		await waitFor(() =>
			expect(onPlaybackPreferenceChange).toHaveBeenCalledWith(
				"audioLanguage",
				"en",
			),
		);
	});

	it("uses the persisted Watch History toggle without exposing Music Data Saver in Privacy", async () => {
		const onWatchHistoryChange = vi.fn().mockResolvedValue(undefined);
		render(
			<SettingsPage
				displayName="Alex"
				userId="user-1"
				locale="en"
				onLocaleChange={vi.fn()}
				watchHistoryEnabled
				onWatchHistoryChange={onWatchHistoryChange}
				onLogout={() => undefined}
			/>,
		);

		openSection("Privacy & Data");
		const toggle = screen.getByRole("switch", { name: "Watch History" });
		expect(toggle).toHaveAttribute("aria-checked", "true");
		fireEvent.click(toggle);
		await waitFor(() => expect(onWatchHistoryChange).toHaveBeenCalledWith(false));
		expect(toggle).toHaveAttribute("aria-checked", "true");
		expect(
			screen.queryByRole("switch", { name: "Music Data Saver" }),
		).not.toBeInTheDocument();
	});

	it("makes Music Data Saver an opt-in Playback setting saved in this browser", () => {
		render(
			<PlaybackBehaviorPreferencesProvider userId="user-1">
				<SettingsPage
					displayName="Alex"
					userId="user-1"
					locale="en"
					onLocaleChange={vi.fn()}
					onLogout={() => undefined}
				/>
			</PlaybackBehaviorPreferencesProvider>,
		);
		openSection("Playback");
		const setting = screen.getByRole("switch", { name: "Music Data Saver" });
		expect(setting).toHaveAttribute("aria-checked", "false");
		fireEvent.click(setting);
		expect(setting).toHaveAttribute("aria-checked", "true");
		expect(
			JSON.parse(
				window.localStorage.getItem(playbackBehaviorStorageKey("user-1"))!,
			),
		).toMatchObject({ musicDataSaver: true });
	});

	it("requires confirmation before clearing watch history", async () => {
		const onClearWatchHistory = vi.fn().mockResolvedValue(undefined);
		render(
			<SettingsPage
				displayName="Alex"
				userId="user-1"
				locale="en"
				onLocaleChange={vi.fn()}
				onClearWatchHistory={onClearWatchHistory}
				onLogout={() => undefined}
			/>,
		);

		openSection("Privacy & Data");
		fireEvent.click(screen.getByRole("button", { name: /^Clear$/ }));
		const dialog = screen.getByRole("dialog", { name: "Clear watch history?" });
		expect(dialog).toHaveTextContent(
			"This permanently removes your playback progress, watched status, play counts, and watched timestamps. This action is irreversible.",
		);

		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(onClearWatchHistory).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: /^Clear$/ }));
		fireEvent.pointerDown(screen.getByRole("dialog").parentElement!);
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(onClearWatchHistory).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: /^Clear$/ }));
		fireEvent.keyDown(window, { key: "Escape" });
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: /^Clear$/ }));
		fireEvent.click(
			screen.getByRole("button", { name: /^Clear watch history$/ }),
		);
		await waitFor(() => expect(onClearWatchHistory).toHaveBeenCalledOnce());
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("keeps the clear modal open and reports failures", async () => {
		const onClearWatchHistory = vi
			.fn()
			.mockRejectedValue(new Error("clear failed"));
		render(
			<SettingsPage
				displayName="Alex"
				userId="user-1"
				locale="en"
				onLocaleChange={vi.fn()}
				onClearWatchHistory={onClearWatchHistory}
				onLogout={() => undefined}
			/>,
		);

		openSection("Privacy & Data");
		fireEvent.click(screen.getByRole("button", { name: /^Clear$/ }));
		fireEvent.click(
			screen.getByRole("button", { name: /^Clear watch history$/ }),
		);
		await waitFor(() =>
			expect(screen.getByRole("alert")).toHaveTextContent(
				"Could not clear watch history. Please try again.",
			),
		);
		expect(screen.getByRole("dialog")).toBeInTheDocument();
	});

	it("shows subtitle controls only in the Subtitles category and saves changes", async () => {
		const style = {
			renderer: "native" as const,
			fontFamily: "serif" as const,
			bold: false,
			textScale: 100,
			bottomSpacing: 48,
			fontColor: "#ffffff",
			borderSize: 0,
			borderColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 0,
		};
		window.localStorage.setItem(
			SUBTITLE_STYLE_STORAGE_KEY,
			JSON.stringify(style),
		);
		const fetchMock = vi.spyOn(globalThis, "fetch");
		render(
			<SubtitlePreferencesProvider>
				<SettingsPage
					displayName="Alex"
					userId="user-1"
					locale="en"
					onLocaleChange={vi.fn()}
					onLogout={() => undefined}
				/>
			</SubtitlePreferencesProvider>,
		);

		expect(
			screen.queryByRole("combobox", { name: "Subtitle font" }),
		).not.toBeInTheDocument();
		openSection("Subtitles");
		fireEvent.click(screen.getByRole("combobox", { name: "Subtitle font" }));
		fireEvent.click(screen.getByRole("option", { name: "Noto Sans" }));
		await waitFor(() =>
			expect(
				JSON.parse(localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY)!),
			).toEqual({
				...style,
				fontFamily: "sans",
			}),
		);
		expect(
			fetchMock.mock.calls.filter(([url]) =>
				String(url).includes("/api/preferences/subtitles"),
			),
		).toHaveLength(0);
		expect(screen.queryByText("Autoplay Next Episode")).not.toBeInTheDocument();
	});

	it("persists native subtitle bottom spacing across its bounds without a network request", async () => {
		const style = {
			renderer: "native" as const,
			fontFamily: "sans" as const,
			bold: false,
			textScale: 100,
			bottomSpacing: 48,
			fontColor: "#ffffff",
			borderSize: 2,
			borderColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 0,
		};
		window.localStorage.setItem(
			SUBTITLE_STYLE_STORAGE_KEY,
			JSON.stringify(style),
		);
		const fetchMock = vi.spyOn(globalThis, "fetch");
		render(
			<SubtitlePreferencesProvider>
				<SettingsPage
					displayName="Alex"
					userId="user-1"
					locale="en"
					onLocaleChange={vi.fn()}
					onLogout={() => undefined}
				/>
			</SubtitlePreferencesProvider>,
		);

		openSection("Subtitles");
		const spacing = screen.getByRole("spinbutton", {
			name: "Bottom spacing",
		});
		expect(spacing).toHaveValue(48);
		expect(spacing).toHaveAttribute("min", "0");
		expect(spacing).toHaveAttribute("max", "300");
		expect(spacing).toHaveAttribute("step", "1");

		fireEvent.change(spacing, { target: { value: "0" } });
		fireEvent.blur(spacing);
		await waitFor(() =>
			expect(
				JSON.parse(localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY)!),
			).toEqual({
				...style,
				bottomSpacing: 0,
			}),
		);

		const maxSpacing = screen.getByRole("spinbutton", {
			name: "Bottom spacing",
		});
		fireEvent.change(maxSpacing, { target: { value: "300" } });
		fireEvent.blur(maxSpacing);
		await waitFor(() =>
			expect(
				JSON.parse(localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY)!),
			).toEqual({
				...style,
				bottomSpacing: 300,
			}),
		);
		expect(
			fetchMock.mock.calls.filter(([url]) =>
				String(url).includes("/api/preferences/subtitles"),
			),
		).toHaveLength(0);
	});

	it("updates from a subtitle style change in another browser tab", async () => {
		const initialStyle = {
			renderer: "native" as const,
			fontFamily: "sans" as const,
			bold: false,
			textScale: 100,
			bottomSpacing: 48,
			fontColor: "#ffffff",
			borderSize: 2,
			borderColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 0,
		};
		const nextStyle = { ...initialStyle, renderer: "overlay" as const };
		window.localStorage.setItem(
			SUBTITLE_STYLE_STORAGE_KEY,
			JSON.stringify(initialStyle),
		);
		render(
			<SubtitlePreferencesProvider>
				<SubtitleStyleProbe />
			</SubtitlePreferencesProvider>,
		);
		expect(screen.getByTestId("subtitle-style")).toHaveTextContent("sans:native");

		window.localStorage.setItem(
			SUBTITLE_STYLE_STORAGE_KEY,
			JSON.stringify(nextStyle),
		);
		window.dispatchEvent(
			new StorageEvent("storage", {
				key: SUBTITLE_STYLE_STORAGE_KEY,
				newValue: JSON.stringify(nextStyle),
			}),
		);

		await waitFor(() =>
			expect(screen.getByTestId("subtitle-style")).toHaveTextContent(
				"sans:overlay",
			),
		);
	});

	it("opens the change-password form, validates it, and completes sign-in handoff", async () => {
		const changePassword = vi
			.spyOn(mediaApi, "changeAccountPassword")
			.mockResolvedValue(undefined);
		const onPasswordChanged = vi.fn();
		render(
			<SettingsPage
				displayName="Alex"
				userId="user-1"
				session={session}
				locale="en"
				onLocaleChange={vi.fn()}
				onPasswordChanged={onPasswordChanged}
				onLogout={() => undefined}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: /Account/ }));
		fireEvent.click(screen.getByRole("button", { name: "Change Password" }));
		expect(
			screen.getByRole("dialog", { name: "Change Password" }),
		).toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("Current password"), {
			target: { value: "current-password" },
		});
		fireEvent.change(screen.getByLabelText("New password"), {
			target: { value: "short" },
		});
		fireEvent.change(screen.getByLabelText("Confirm new password"), {
			target: { value: "short" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(screen.getByRole("alert")).toHaveTextContent(
			"Password must be at least 8 characters.",
		);
		expect(changePassword).not.toHaveBeenCalled();

		fireEvent.change(screen.getByLabelText("New password"), {
			target: { value: "new-password" },
		});
		fireEvent.change(screen.getByLabelText("Confirm new password"), {
			target: { value: "new-password" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(changePassword).toHaveBeenCalledWith(
				session,
				"current-password",
				"new-password",
				"new-password",
			),
		);
		expect(
			screen.getByRole("heading", { name: "Password changed" }),
		).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Continue to sign in" }));
		expect(onPasswordChanged).toHaveBeenCalledOnce();
	});

	it("closes the change-password modal when a pointer lands outside it", () => {
		render(
			<SettingsPage
				displayName="Alex"
				userId="user-1"
				session={session}
				locale="en"
				onLocaleChange={vi.fn()}
				onLogout={() => undefined}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: /Account/ }));
		fireEvent.click(screen.getByRole("button", { name: "Change Password" }));
		expect(
			screen.getByRole("dialog", { name: "Change Password" }),
		).toBeInTheDocument();

		fireEvent.pointerDown(
			screen.getByRole("dialog", { name: "Change Password" }).parentElement!,
		);

		expect(
			screen.queryByRole("dialog", { name: "Change Password" }),
		).not.toBeInTheDocument();
	});

	it("saves the selected subtitle renderer", async () => {
		const style = {
			renderer: "native" as const,
			fontFamily: "sans" as const,
			bold: false,
			textScale: 100,
			bottomSpacing: 48,
			fontColor: "#ffffff",
			borderSize: 0,
			borderColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 0,
		};
		window.localStorage.setItem(
			SUBTITLE_STYLE_STORAGE_KEY,
			JSON.stringify(style),
		);
		const fetchMock = vi.spyOn(globalThis, "fetch");
		render(
			<SubtitlePreferencesProvider>
				<SettingsPage
					displayName="Alex"
					userId="user-1"
					locale="en"
					onLocaleChange={vi.fn()}
					onLogout={() => undefined}
				/>
			</SubtitlePreferencesProvider>,
		);

		openSection("Subtitles");
		fireEvent.click(screen.getByRole("combobox", { name: "Subtitle Renderer" }));
		fireEvent.click(screen.getByRole("option", { name: /Overlay/ }));
		await waitFor(() =>
			expect(
				JSON.parse(localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY)!),
			).toEqual({
				...style,
				renderer: "overlay",
			}),
		);
		expect(
			screen.getByRole("spinbutton", { name: "Bottom spacing" }),
		).toHaveValue(48);
		expect(
			fetchMock.mock.calls.filter(([url]) =>
				String(url).includes("/api/preferences/subtitles"),
			),
		).toHaveLength(0);
	});

	it("uses an in-app subtitle color popover", async () => {
		const style = {
			renderer: "native" as const,
			fontFamily: "sans" as const,
			bold: false,
			textScale: 100,
			bottomSpacing: 48,
			fontColor: "#ffffff",
			borderSize: 0,
			borderColor: "#000000",
			backgroundColor: "#000000",
			backgroundOpacity: 0,
		};
		window.localStorage.setItem(
			SUBTITLE_STYLE_STORAGE_KEY,
			JSON.stringify(style),
		);
		render(
			<SubtitlePreferencesProvider>
				<SettingsPage
					displayName="Alex"
					userId="user-1"
					locale="en"
					onLocaleChange={vi.fn()}
					onLogout={() => undefined}
				/>
			</SubtitlePreferencesProvider>,
		);

		openSection("Subtitles");
		const fontColorControl = screen.getByRole("button", {
			name: "Subtitle font color",
		});
		expect(fontColorControl).toHaveAttribute("aria-haspopup", "dialog");
		fireEvent.click(fontColorControl);
		const colorDialog = screen.getByRole("dialog", {
			name: "Subtitle font color",
		});
		expect(colorDialog).toBeInTheDocument();
		expect(colorDialog.closest(".overflow-hidden")).toBeNull();
		const hexInput = screen.getByRole("textbox", {
			name: "Subtitle font color hex",
		});
		const storageBeforeEdit = localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY);
		fireEvent.change(hexInput, { target: { value: "#818cf8" } });
		expect(localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY)).toBe(
			storageBeforeEdit,
		);
		fireEvent.blur(hexInput);
		await waitFor(() =>
			expect(
				JSON.parse(localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY)!),
			).toEqual({
				...style,
				fontColor: "#818cf8",
			}),
		);
	});

	it("localizes the settings index and category controls", () => {
		const settings = translate("ja", "settings");
		const home = translate("ja", "home");
		const playback = translate("ja", "playback");
		const privacy = translate("ja", "privacyData");
		const autoplay = translate("ja", "autoplayNextEpisode");
		const heroUseTrailer = translate("ja", "heroUseTrailer");
		render(
			<I18nProvider locale="ja">
				<SettingsPage
					displayName="Alex"
					userId="user-1"
					locale="ja"
					onLocaleChange={vi.fn()}
					onLogout={() => undefined}
				/>
			</I18nProvider>,
		);

		expect(screen.getByRole("heading", { name: settings })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: home })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: playback })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: privacy })).toBeInTheDocument();
		openSection(playback);
		expect(screen.getByRole("switch", { name: autoplay })).toBeInTheDocument();
		fireEvent.click(
			screen.getByRole("button", { name: translate("ja", "back") }),
		);
		openSection(home);
		expect(
			screen.getByRole("switch", { name: heroUseTrailer }),
		).toBeInTheDocument();
		expect(screen.queryByText("Change Password")).not.toBeInTheDocument();
	});

	it("uses browser history when leaving the settings index", () => {
		window.history.pushState({}, "", "/show/item-1");
		window.history.pushState({}, "", "/settings");
		render(
			<SettingsPage
				displayName="Alex"
				userId="user-1"
				locale="en"
				onLocaleChange={vi.fn()}
				onLogout={() => undefined}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(router.back).toHaveBeenCalledOnce();
		expect(router.push).not.toHaveBeenCalled();
	});
});
