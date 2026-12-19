import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	type DownloadSelection,
	useDetailDownload,
} from "@/components/desktop/detail-download";

const { enqueue, followSeries, notify, push, desktop } = vi.hoisted(() => {
	const enqueue = vi.fn().mockResolvedValue(undefined);
	const followSeries = vi.fn().mockResolvedValue(undefined);
	const notify = vi.fn();
	return {
		enqueue,
		followSeries,
		notify,
		push: vi.fn(),
		desktop: {
			api: { enqueue, followSeries },
			snapshot: {
				connected: true,
				offline: false,
				entries: [],
				followedSeries: [] as Array<{ id: string; title: string }>,
			},
			notify,
		},
	};
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => desktop,
}));

function Action({ selection }: { selection: DownloadSelection }) {
	const { action } = useDetailDownload(selection);
	return action ? (
		<button disabled={action.disabled} onClick={action.onSelect}>
			{action.label}
		</button>
	) : null;
}

beforeEach(() => {
	vi.clearAllMocks();
	desktop.snapshot.followedSeries = [];
});
afterEach(cleanup);

it("queues the whole season directly from its download action", async () => {
	const episodes = [
		{ Id: "ep-1", Type: "Episode", Name: "First" },
		{ Id: "ep-2", Type: "Episode", Name: "Second" },
	];
	render(
		<Action
			selection={{ label: "downloadSeasonAction", load: () => episodes }}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Download season" }));
	await waitFor(() => expect(enqueue).toHaveBeenCalledExactlyOnceWith(episodes));
	expect(notify).toHaveBeenLastCalledWith("downloadAdded");
	expect(screen.queryByRole("dialog")).toBeNull();
});

it("starts and stops automatic downloads directly from the series action", async () => {
	const selection = {
		label: "downloadSeriesAction",
		seriesId: "show-1",
	} as const;
	const { rerender } = render(<Action selection={selection} />);
	fireEvent.click(screen.getByRole("button", { name: "Download series" }));
	await waitFor(() => expect(followSeries).toHaveBeenCalledWith("show-1", true));
	desktop.snapshot.followedSeries = [{ id: "show-1", title: "A show" }];
	rerender(<Action selection={selection} />);
	fireEvent.click(screen.getByRole("button", { name: "Stop auto-downloading" }));
	await waitFor(() =>
		expect(followSeries).toHaveBeenLastCalledWith("show-1", false),
	);
	expect(enqueue).not.toHaveBeenCalled();
	expect(screen.queryByRole("dialog")).toBeNull();
});
