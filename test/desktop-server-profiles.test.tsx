import { act, render, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ConnectServer } from "@/components/desktop/connect-server";
import { I18nProvider } from "@/lib/i18n";

vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => ({ api: window.zenstreamDesktop }),
}));
afterEach(() => {
	vi.unstubAllGlobals();
});

it("shows a connecting status for a saved server and restores the selector on failure", async () => {
	const connecting = Promise.withResolvers<{ error?: string }>();
	const api = {
		serverAddress: async () => "https://home.invalid/",
		serverProfiles: async () => [
			{ address: "https://home.invalid/", name: "Home" },
			{ address: "https://work.invalid/", name: "Work" },
		],
		connectServer: vi.fn().mockReturnValue(connecting.promise),
	};
	vi.stubGlobal("zenstreamDesktop", api);
	render(
		<I18nProvider locale="en">
			<ConnectServer />
		</I18nProvider>,
	);

	const work = await screen.findByRole("button", {
		name: /^Work/,
	});
	fireEvent.click(work);
	expect(screen.getByRole("status")).toHaveTextContent("Connecting…");
	expect(work).toBeDisabled();
	fireEvent.click(work);
	expect(api.connectServer).toHaveBeenCalledOnce();

	await act(async () =>
		connecting.resolve({ error: "Could not reach the server." }),
	);
	expect(screen.getByRole("alert")).toHaveTextContent(
		"Could not reach the server.",
	);
	expect(screen.queryByRole("status")).not.toBeInTheDocument();
	expect(work).toBeEnabled();
});
it("removes a saved shortcut without switching, then opens a named profile", async () => {
	const api = {
		serverAddress: async () => "https://home.invalid/",
		serverProfiles: async () => [
			{ address: "https://home.invalid/", name: "Home" },
			{ address: "https://work.invalid/", name: "Work" },
		],
		forgetServer: vi.fn().mockResolvedValue(undefined),
		connectServer: vi.fn().mockResolvedValue({}),
	};
	vi.stubGlobal("zenstreamDesktop", api);
	render(
		<I18nProvider locale="en">
			<ConnectServer />
		</I18nProvider>,
	);
	fireEvent.click(await screen.findByLabelText("Edit server Work"));
	fireEvent.click(screen.getByText("Remove shortcut"));
	fireEvent.click(await screen.findByText("Add server"));
	expect(api.forgetServer).toHaveBeenCalledWith("https://work.invalid/");
	expect(api.connectServer).not.toHaveBeenCalled();
	fireEvent.change(screen.getByLabelText("Server address"), {
		target: { value: "https://new.invalid/" },
	});
	fireEvent.change(screen.getByLabelText("Name (optional)"), {
		target: { value: "New" },
	});
	fireEvent.click(screen.getByText("Connect"));
	expect(api.connectServer).toHaveBeenCalledWith("https://new.invalid/", "New");
});
