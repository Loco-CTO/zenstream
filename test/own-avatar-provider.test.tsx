import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	OwnAvatarProvider,
	useCachedOwnAvatar,
} from "@/components/account/own-avatar-provider";
import {
	lastOwnAvatarServer,
	readOwnAvatar,
	refreshOwnAvatar,
	OWN_AVATAR_INVALIDATED,
} from "@/lib/own-avatar-cache";

vi.mock("@/lib/authenticated-request", () => ({
	orchestratorBaseUrl: () => "https://server.example",
}));
vi.mock("@/lib/own-avatar-cache", () => ({
	OWN_AVATAR_INVALIDATED: "zenstream:own-avatar-invalidated",
	clearOwnAvatarCache: vi.fn(),
	isOwnAvatarInvalidation: () => true,
	lastOwnAvatarServer: vi.fn(() => null),
	ownAvatarKey: (server: string, user: string) => `${server}:${user}`,
	readOwnAvatar: vi.fn(),
	refreshOwnAvatar: vi.fn(),
}));

const session = {
	token: "",
	userId: "user-1",
	username: "Alex",
	avatarVersion: "v1",
};
const cached = {
	version: "v1",
	blob: new Blob(["image"], { type: "image/webp" }),
};
function Probe() {
	const avatar = useCachedOwnAvatar();
	return (
		<output>{avatar?.src ? `${avatar.userId}:${avatar.src}` : "none"}</output>
	);
}

describe("own avatar provider", () => {
	beforeEach(() => {
		vi.mocked(lastOwnAvatarServer).mockReset();
		vi.mocked(readOwnAvatar).mockReset();
		vi.mocked(refreshOwnAvatar).mockReset();
		Object.defineProperty(URL, "createObjectURL", {
			configurable: true,
			value: vi.fn(() => "blob:cached"),
		});
		Object.defineProperty(URL, "revokeObjectURL", {
			configurable: true,
			value: vi.fn(),
		});
	});

	it("shows the stored avatar without contacting an unavailable server", async () => {
		vi.mocked(readOwnAvatar).mockResolvedValue(cached);
		render(
			<OwnAvatarProvider userId="user-1" session={null} serverAvailable={false}>
				<Probe />
			</OwnAvatarProvider>,
		);
		await waitFor(() =>
			expect(screen.getByText("user-1:blob:cached")).toBeInTheDocument(),
		);
		expect(readOwnAvatar).toHaveBeenCalledWith(
			"https://server.example",
			"user-1",
		);
		expect(refreshOwnAvatar).not.toHaveBeenCalled();
	});

	it("reads the last verified server's image when runtime configuration is unavailable", async () => {
		vi.mocked(lastOwnAvatarServer).mockReturnValue("https://previous.example");
		vi.mocked(readOwnAvatar).mockResolvedValue(cached);
		render(
			<OwnAvatarProvider userId="user-1" session={null} serverAvailable={false}>
				<Probe />
			</OwnAvatarProvider>,
		);
		await waitFor(() =>
			expect(screen.getByText("user-1:blob:cached")).toBeInTheDocument(),
		);
		expect(readOwnAvatar).toHaveBeenCalledWith(
			"https://previous.example",
			"user-1",
		);
		expect(refreshOwnAvatar).not.toHaveBeenCalled();
	});

	it("keeps the cached image on a failed refresh and clears it on invalidation", async () => {
		vi.mocked(readOwnAvatar).mockResolvedValue(cached);
		vi.mocked(refreshOwnAvatar).mockRejectedValue(new TypeError("offline"));
		render(
			<OwnAvatarProvider
				userId="user-1"
				session={{ ...session, avatarVersion: "v2" }}
				serverAvailable
			>
				<Probe />
			</OwnAvatarProvider>,
		);
		await waitFor(() => expect(refreshOwnAvatar).toHaveBeenCalledOnce());
		await waitFor(() =>
			expect(screen.getByText("user-1:blob:cached")).toBeInTheDocument(),
		);
		act(() => window.dispatchEvent(new Event(OWN_AVATAR_INVALIDATED)));
		await waitFor(() => expect(screen.getByText("none")).toBeInTheDocument());
	});

	it("never renders the previous account image after switching accounts", async () => {
		vi
			.mocked(readOwnAvatar)
			.mockImplementation(async (_server, user) =>
				user === "user-1" ? cached : null,
			);
		const { rerender } = render(
			<OwnAvatarProvider userId="user-1" session={session} serverAvailable={false}>
				<Probe />
			</OwnAvatarProvider>,
		);
		await waitFor(() =>
			expect(screen.getByText("user-1:blob:cached")).toBeInTheDocument(),
		);
		rerender(
			<OwnAvatarProvider userId="user-2" session={null} serverAvailable={false}>
				<Probe />
			</OwnAvatarProvider>,
		);
		expect(screen.getByText("none")).toBeInTheDocument();
		await waitFor(() =>
			expect(readOwnAvatar).toHaveBeenCalledWith(
				"https://server.example",
				"user-2",
			),
		);
	});
});
