import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import { ProgressProvider } from "@/components/status/progress-indicator";
import * as jellyfin from "@/lib/media-api";
import * as preferences from "@/lib/preferences";
import * as session from "@/lib/session";

const playbackPreference: preferences.PlaybackPreference = {
	audioLanguage: "en",
	subtitleLanguage: "ja",
	audioLanguages: [{ value: "en", label: "English" }],
	subtitleLanguages: [{ value: "ja", label: "Japanese" }],
};

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
}

function renderSettings(
	auth = { token: "", userId: "user", username: "Alex" },
) {
	vi.spyOn(session, "getAuthSession").mockReturnValue(auth);
	return render(
		<ProgressProvider>
			<AppShell />
		</ProgressProvider>,
	);
}

async function openAppearance() {
	fireEvent.click(await screen.findByRole("button", { name: "Appearance" }));
	await waitFor(() =>
		screen
			.getAllByRole("combobox")
			.forEach((select) => expect(select).toBeEnabled()),
	);
	return screen.getAllByRole("combobox");
}

function accountProbeResponse(input: RequestInfo | URL) {
	return String(input).endsWith("/api/auth/me")
		? new Response(JSON.stringify({ user: { id: "user" } }), {
				headers: { "Content-Type": "application/json" },
			})
		: null;
}

async function waitUntilEnabled(element: HTMLElement) {
	await waitFor(() => expect(element).toBeEnabled());
}

vi.mock("next/navigation", () => ({
	usePathname: () => "/settings",
	useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
	useSearchParams: () => new URLSearchParams(),
}));

// Shell fixtures use synthetic sessions; SyncPlay suites cover transport recovery.
vi.mock("@/lib/syncplay", async () => {
	const actual =
		await vi.importActual<typeof import("@/lib/syncplay")>("@/lib/syncplay");
	return {
		...actual,
		SyncplayProvider: ({
			children,
		}: Parameters<typeof actual.SyncplayProvider>[0]) => children,
	};
});

describe("settings route", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		// The settings controls require a matching authenticated reachability probe.
		// Other shell requests must not reach a running local Orchestrator.
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const response = accountProbeResponse(input);
			if (response) return response;
			throw new Error("No network response configured for this settings test");
		});
		vi
			.spyOn(jellyfin, "validateBrowserSession")
			.mockImplementation(async (value) => value);
		vi.spyOn(jellyfin, "fetchHomeData").mockResolvedValue({} as never);
		vi.spyOn(preferences, "getLocalePreference").mockResolvedValue("en");
		vi.spyOn(preferences, "getMetadataLanguages").mockResolvedValue(["en", "ja"]);
		vi.spyOn(preferences, "getMetadataLanguagePreference").mockResolvedValue({
			mode: "auto",
			language: "en",
		});
		vi
			.spyOn(preferences, "getPlaybackPreference")
			.mockResolvedValue(playbackPreference);
		vi
			.spyOn(preferences, "getWatchHistoryPreference")
			.mockResolvedValue({ enabled: true });
	});

	it("does not render the home navigation while home data is loading", async () => {
		vi.spyOn(session, "getAuthSession").mockReturnValue({
			token: "token",
			userId: "user",
			username: "Alex",
		});
		vi
			.spyOn(jellyfin, "fetchHomeData")
			.mockReturnValue(new Promise(() => undefined));

		render(
			<ProgressProvider>
				<AppShell />
			</ProgressProvider>,
		);

		expect(
			await screen.findByRole("heading", { name: "Settings" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("navigation", { name: "Settings" }),
		).toBeInTheDocument();
	});

	it("revokes an explicit browser session only once", async () => {
		const auth = { token: "", userId: "user", username: "Alex" };
		vi.spyOn(session, "getAuthSession").mockReturnValue(auth);
		const revoke = vi
			.spyOn(jellyfin, "revokeAuthSession")
			.mockResolvedValue(undefined);

		render(
			<ProgressProvider>
				<AppShell />
			</ProgressProvider>,
		);

		const logout = await screen.findByRole("button", { name: /log out/i });
		fireEvent.click(logout);
		fireEvent.click(logout);
		expect(revoke).toHaveBeenCalledOnce();
	});

	it("serializes locale changes and ignores a stale failed mutation", async () => {
		const first = deferred<"ja">();
		const second = deferred<"en">();
		const save = vi
			.spyOn(preferences, "setLocalePreference")
			.mockImplementationOnce(() => first.promise)
			.mockImplementationOnce(() => second.promise);
		renderSettings();

		let [localeSelect] = await openAppearance();
		fireEvent.click(localeSelect);
		fireEvent.click(await screen.findByRole("option", { name: "Japanese" }));
		localeSelect = screen.getAllByRole("combobox")[0];
		fireEvent.click(localeSelect);
		fireEvent.click(await screen.findByRole("option", { name: "英語" }));

		expect(save).toHaveBeenCalledTimes(1);
		expect(save.mock.calls[0]?.[1]).toBe("ja");
		await act(async () => {
			first.reject(new Error("first write failed"));
			await Promise.resolve();
		});
		await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
		expect(save.mock.calls[1]?.[1]).toBe("en");
		await act(async () => second.resolve("en"));

		await waitFor(() =>
			expect(screen.getAllByRole("combobox")[0]).toHaveTextContent("English"),
		);
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("reloads playback languages when the Playback section opens", async () => {
		const load = vi.mocked(preferences.getPlaybackPreference);
		load.mockReset();
		load
			.mockRejectedValueOnce(new Error("initial playback load failed"))
			.mockResolvedValue(playbackPreference);
		renderSettings();

		await screen.findByRole("heading", { name: "Settings" });
		fireEvent.click(screen.getByRole("button", { name: "Playback" }));
		await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
		await waitFor(() =>
			expect(
				screen.getByRole("combobox", { name: "Audio Language" }),
			).toHaveTextContent("English"),
		);
		await waitUntilEnabled(
			screen.getByRole("combobox", { name: "Audio Language" }),
		);
	});

	it("keeps rapid audio and subtitle changes ordered", async () => {
		const first = deferred<preferences.PlaybackPreference>();
		const second = deferred<preferences.PlaybackPreference>();
		const save = vi
			.spyOn(preferences, "setPlaybackPreference")
			.mockImplementationOnce(() => first.promise)
			.mockImplementationOnce(() => second.promise);
		renderSettings();

		fireEvent.click(await screen.findByRole("button", { name: "Playback" }));
		await waitFor(() =>
			expect(
				screen.getByRole("combobox", { name: "Audio Language" }),
			).toHaveTextContent("English"),
		);

		fireEvent.click(screen.getByRole("combobox", { name: "Audio Language" }));
		fireEvent.click(await screen.findByRole("option", { name: "English" }));
		fireEvent.click(screen.getByRole("combobox", { name: "Subtitle Language" }));
		fireEvent.click(await screen.findByRole("option", { name: "Japanese" }));

		expect(save).toHaveBeenCalledTimes(1);
		expect(save.mock.calls[0]?.[1]).toEqual({
			audioLanguage: "en",
			subtitleLanguage: "ja",
		});
		await act(async () =>
			first.resolve({ ...playbackPreference, subtitleLanguage: null }),
		);
		await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
		expect(save.mock.calls[1]?.[1]).toEqual({
			audioLanguage: "en",
			subtitleLanguage: "ja",
		});
		await act(async () => second.resolve(playbackPreference));
		await waitFor(() =>
			expect(
				screen.getByRole("combobox", { name: "Subtitle Language" }),
			).toHaveTextContent("Japanese"),
		);
	});

	it("serializes Watch History changes and keeps the latest value", async () => {
		const first = deferred<preferences.WatchHistoryPreference>();
		const second = deferred<preferences.WatchHistoryPreference>();
		const save = vi
			.spyOn(preferences, "setWatchHistoryPreference")
			.mockImplementationOnce(() => first.promise)
			.mockImplementationOnce(() => second.promise);
		renderSettings();

		fireEvent.click(
			await screen.findByRole("button", { name: "Privacy & Data" }),
		);
		const toggle = await screen.findByRole("switch", { name: "Watch History" });
		await waitUntilEnabled(toggle);
		fireEvent.click(toggle);
		fireEvent.click(toggle);

		await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
		expect(save.mock.calls[0]?.[1]).toBe(false);
		await act(async () => first.resolve({ enabled: false }));
		await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
		expect(save.mock.calls[1]?.[1]).toBe(true);
		await act(async () => second.resolve({ enabled: true }));
		await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("rolls Watch History back when saving fails", async () => {
		vi
			.spyOn(preferences, "setWatchHistoryPreference")
			.mockRejectedValue(new Error("save failed"));
		renderSettings();

		fireEvent.click(
			await screen.findByRole("button", { name: "Privacy & Data" }),
		);
		const toggle = await screen.findByRole("switch", { name: "Watch History" });
		await waitUntilEnabled(toggle);
		fireEvent.click(toggle);

		await waitFor(() =>
			expect(screen.getByRole("alert")).toHaveTextContent(
				"Could not save the Watch History setting.",
			),
		);
		expect(toggle).toHaveAttribute("aria-checked", "true");
	});

	it("serializes metadata-language changes and ignores a stale failed mutation", async () => {
		const first = deferred<preferences.MetadataLanguagePreference>();
		const second = deferred<preferences.MetadataLanguagePreference>();
		const save = vi
			.spyOn(preferences, "setMetadataLanguagePreference")
			.mockImplementationOnce(() => first.promise)
			.mockImplementationOnce(() => second.promise);
		renderSettings();

		let metadataSelect = (await openAppearance())[1];
		fireEvent.click(metadataSelect);
		fireEvent.click(await screen.findByRole("option", { name: "Japanese" }));
		metadataSelect = screen.getAllByRole("combobox")[1];
		fireEvent.click(metadataSelect);
		fireEvent.click(await screen.findByRole("option", { name: "English" }));

		expect(save).toHaveBeenCalledTimes(1);
		expect(save.mock.calls[0]?.[1]).toBe("ja");
		await act(async () => {
			first.reject(new Error("first write failed"));
			await Promise.resolve();
		});
		await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
		expect(save.mock.calls[1]?.[1]).toBe("en");
		await act(async () => second.resolve({ mode: "explicit", language: "en" }));

		await waitFor(() =>
			expect(screen.getAllByRole("combobox")[1]).toHaveTextContent("English"),
		);
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("returns Settings to login when a locale mutation receives 401", async () => {
		vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
			const response = accountProbeResponse(input);
			if (response) return response;
			const url = String(input);
			if (url.includes("/api/auth/refresh"))
				return new Response(null, { status: 401 });
			if (url.includes("/api/preferences/locale") && init?.method === "PATCH")
				return new Response(null, { status: 401 });
			throw new Error("No network response configured for this settings test");
		});
		renderSettings();

		const [localeSelect] = await openAppearance();
		fireEvent.click(localeSelect);
		fireEvent.click(await screen.findByRole("option", { name: "Japanese" }));

		expect(
			await screen.findByRole("heading", {
				name: /Welcome back|おかえりなさい/,
			}),
		).toBeInTheDocument();
		expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
	});
});
