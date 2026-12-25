import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	PosterCard,
	StackedPosterCard,
	SquareAudioCard,
	WideCard,
} from "@/components/home/media-card";
import { EpisodeCard } from "@/components/pages/detail-page";
import type { MediaItem } from "@/lib/media-api";
import { toMediaItem } from "@/lib/catalog";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const desktop = vi.hoisted(() => ({
	enabled: false,
	api: { enqueue: vi.fn().mockResolvedValue(undefined) },
	notify: vi.fn(),
}));
vi.mock("@/components/desktop/downloads-provider", () => ({
	useDesktopDownloads: () => (desktop.enabled ? desktop : null),
}));

vi.mock("@/components/audio/audio-player-provider", () => ({
	useAudioPlayer: () => ({ playAudioItem: vi.fn() }),
}));

const item = {
	Id: "item-1",
	Name: "Test title",
	Type: "Movie",
} as MediaItem;

const episode = {
	...item,
	Type: "Episode",
	IndexNumber: 1,
	Overview: "Episode description",
	UserData: { Played: true },
} satisfies MediaItem;
const session = { token: "token", userId: "user", username: "Alex" };

beforeEach(() => {
	desktop.enabled = false;
	desktop.api.enqueue.mockClear();
});

describe("media card sizing", () => {
	it("shows ordered co-release credits on album cards", () => {
		render(
			<SquareAudioCard
				item={{
					Id: "album-1",
					Name: "CALL",
					Type: "MusicAlbum",
					AlbumArtist: "ヰ世界情緒",
					ArtistCredits: [
						{ Id: "artist-one", Name: "ヰ世界情緒", JoinPhrase: "×" },
						{ Id: "artist-two", Name: "春猿火", JoinPhrase: "" },
					],
				}}
				session={{ token: "token", userId: "user", username: "Alex" }}
			/>,
		);

		expect(screen.getByText("ヰ世界情緒×春猿火")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "CALL" })).toHaveAttribute(
			"href",
			"/album/album-1",
		);
		expect(screen.getAllByRole("link")).toHaveLength(1);
	});

	it("maps canonical episode series titles for home cards", () => {
		const mediaItem = toMediaItem({
			id: "episode-1",
			libraryId: "shows",
			type: "episode",
			name: "Episode title",
			seriesId: "series-1",
			seriesName: "Example Series",
			seriesPrimaryImage: {
				url: "/api/catalog/items/series-1/images/Primary?language=en",
			},
			metadata: {},
		});

		expect(mediaItem.SeriesName).toBe("Example Series");
		expect(mediaItem.SeriesPrimaryImageTag).toBe(
			"/api/catalog/items/series-1/images/Primary?language=en",
		);
	});

	it.each([
		["movie", { ...item, Type: "Movie" }, "/show/item-1"],
		["series", { ...item, Type: "Series" }, "/show/item-1"],
		[
			"episode",
			{ ...item, Type: "Episode", SeriesId: "series-1" },
			"/show/series-1/episode/item-1",
		],
	])("links a %s card to its detail view", (_, mediaItem, href) => {
		render(<WideCard item={mediaItem} />);

		expect(screen.getByRole("link", { name: /Test title/ })).toHaveAttribute(
			"href",
			href,
		);
	});

	it("uses the enlarged landscape card width", () => {
		const { container } = render(<WideCard item={item} />);

		expect(container.firstElementChild).toHaveClass(
			"w-[min(calc((100vw-2.75rem)/2),180px)]",
			"md:w-[320px]",
		);
	});

	it("shows episode cards with a linked series name and formatted episode label", () => {
		render(
			<WideCard
				item={{
					...item,
					Type: "Episode",
					SeriesId: "series-1",
					SeriesName: "Example Series",
					ParentIndexNumber: 1,
					IndexNumber: 2,
				}}
			/>,
		);

		expect(screen.getByRole("link", { name: "Example Series" })).toHaveAttribute(
			"href",
			"/show/series-1",
		);
		expect(screen.getByText("S01E02・Test title")).toHaveAttribute(
			"href",
			"/show/series-1/episode/item-1",
		);
		expect(screen.getByRole("link", { name: "Example Series" })).toHaveClass(
			"hover:underline",
			"focus-visible:underline",
		);
	});

	it("routes the play button to the native player URL", () => {
		render(<WideCard item={item} />);

		expect(screen.getByRole("link", { name: /Test title/ })).toHaveAttribute(
			"href",
			"/show/item-1",
		);
		const playButton = screen.getByRole("button", { name: "Play Test title" });
		expect(playButton).toHaveClass("hover:scale-110", "focus:ring-2");
		expect(playButton).not.toHaveClass("shadow-lg", "shadow-black/40");
		playButton.click();

		expect(router.push).toHaveBeenCalledWith("/play/item-1");
	});

	it("uses the enlarged portrait card width", () => {
		const { container } = render(<PosterCard item={item} />);

		expect(container.firstElementChild).toHaveClass("w-[148px]", "md:w-[200px]");
	});

	it("does not render a hover preview on poster cards", () => {
		const { container } = render(<PosterCard item={item} />);

		expect(container.querySelector("video")).not.toBeInTheDocument();
	});

	it.each([
		["landscape", WideCard],
		["portrait", PosterCard],
	])("does not render an info action on %s cards", (_, Card) => {
		const { container } = render(<Card item={item} />);

		expect(container.querySelector(".lucide-info")).not.toBeInTheDocument();
		expect(container.querySelector(".lucide-play")).toBeInTheDocument();
	});

	it("does not render a Follow action on cards", () => {
		render(<PosterCard item={{ ...item, UserData: { IsFollowing: true } }} />);

		expect(
			screen.queryByRole("button", { name: "Unfollow" }),
		).not.toBeInTheDocument();
	});

	it("shows a year instead of season and episode numbers for stacked releases", () => {
		render(
			<StackedPosterCard
				items={[
					{
						...item,
						Id: "episode-2",
						Name: "Second",
						Type: "Episode",
						SeriesId: "series",
						SeriesName: "Series",
						SeriesPrimaryImageTag: "poster",
						ParentIndexNumber: 1,
						IndexNumber: 2,
						SeriesProductionYear: 2026,
					},
					{
						...item,
						Id: "episode-1",
						Name: "First",
						Type: "Episode",
						SeriesId: "series",
						SeriesName: "Series",
						ParentIndexNumber: 1,
						IndexNumber: 1,
						SeriesProductionYear: 2026,
					},
				]}
			/>,
		);

		expect(screen.getByText("2 EP")).toBeInTheDocument();
		expect(screen.getByText("2 EP")).toHaveClass("bg-black/40", "rounded-full");
		expect(screen.getByText("2026")).toBeInTheDocument();
		expect(screen.queryByText("S1:E2")).not.toBeInTheDocument();
	});

	it("uses the series title and episode label for an unstacked release", () => {
		render(
			<StackedPosterCard
				items={[
					{
						...item,
						Id: "episode-2",
						Name: "Second",
						Type: "Episode",
						SeriesId: "series",
						SeriesName: "Series",
						ParentIndexNumber: 1,
						IndexNumber: 2,
					},
				]}
			/>,
		);

		expect(screen.getByText("Series")).toBeInTheDocument();
		expect(screen.getByText(/S01E02.*Second/)).toBeInTheDocument();
	});

	it("uses a two-pixel progress bar on in-progress landscape cards", () => {
		const { container } = render(
			<WideCard
				item={{
					...item,
					UserData: { PlayedPercentage: 50 },
				}}
			/>,
		);

		expect(
			container.querySelector('[style="width: 50%;"]')?.parentElement,
		).toHaveClass("h-0.5");
	});

	it("shows progress on poster cards but omits it for parent series cards", () => {
		const { container, rerender } = render(
			<PosterCard item={{ ...item, UserData: { PlayedPercentage: 50 } }} />,
		);
		expect(container.querySelector('[style="width: 50%;"]')).toBeInTheDocument();

		rerender(
			<PosterCard
				item={{ ...item, Type: "Series", UserData: { PlayedPercentage: 50 } }}
			/>,
		);
		expect(
			container.querySelector('[style="width: 50%;"]'),
		).not.toBeInTheDocument();
	});

	it("shows watched badges for movies, episodes, and series", () => {
		const { rerender } = render(
			<PosterCard item={{ ...item, UserData: { Played: true } }} />,
		);
		expect(screen.getByLabelText("All episodes watched")).toHaveClass("text-xs");

		rerender(
			<PosterCard
				item={{ ...item, Type: "Series", UserData: { UnplayedItemCount: 4 } }}
			/>,
		);
		expect(screen.getByLabelText("4 unwatched")).toBeInTheDocument();
	});

	it("shows watch progress on horizontal detail episode thumbnails", () => {
		const { container } = render(
			<EpisodeCard
				seriesId="series-1"
				episode={{
					...item,
					Type: "Episode",
					SeriesId: "series-1",
					RunTimeTicks: 100,
					UserData: { PlaybackPositionTicks: 25 },
				}}
				horizontal
				active={false}
			/>,
		);

		expect(
			container.querySelector('[style="width: 25%;"]')?.parentElement,
		).toHaveClass("h-0.5");
	});

	it.each([
		{ platform: "Web", hasDesktopBridge: false },
		{ platform: "Desktop", hasDesktopBridge: true },
	])(
		"keeps horizontal episode cards uncluttered on $platform",
		({ hasDesktopBridge }) => {
			desktop.enabled = hasDesktopBridge;
			render(
				<EpisodeCard
					seriesId="series-1"
					episode={episode}
					horizontal
					active={false}
					session={session}
				/>,
			);

			expect(
				screen.queryByRole("button", { name: "Add to favorites" }),
			).not.toBeInTheDocument();
			expect(
				screen.queryByRole("button", { name: "More actions for Test title" }),
			).not.toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: "Play Test title" }),
			).toBeInTheDocument();
			expect(screen.getByRole("link", { name: /1\. Test title/ })).toHaveAttribute(
				"href",
				"/show/series-1/episode/item-1",
			);
			expect(screen.getByText("Episode description")).toBeInTheDocument();
			expect(screen.getByLabelText("All episodes watched")).toBeInTheDocument();
		},
	);

	it("keeps the episode download in the Desktop season list menu", async () => {
		desktop.enabled = true;
		render(
			<EpisodeCard
				seriesId="series-1"
				episode={episode}
				horizontal={false}
				active={false}
				session={session}
			/>,
		);

		fireEvent.click(
			screen.getByRole("button", { name: "More actions for Test title" }),
		);
		fireEvent.click(
			await screen.findByRole("menuitem", { name: "Download episode" }),
		);
		await waitFor(() =>
			expect(desktop.api.enqueue).toHaveBeenCalledExactlyOnceWith([episode]),
		);
	});

	it("shows watch progress on vertical detail episode thumbnails", () => {
		const { container } = render(
			<EpisodeCard
				seriesId="series-1"
				episode={{
					...item,
					Type: "Episode",
					SeriesId: "series-1",
					RunTimeTicks: 100,
					UserData: { PlaybackPositionTicks: 25 },
				}}
				horizontal={false}
				active={false}
			/>,
		);
		expect(container.querySelector('[style="width: 25%;"]')).toBeInTheDocument();
	});

	it("adds a playable overlay to vertical season episode rows", () => {
		render(
			<EpisodeCard
				seriesId="series-1"
				episode={{
					...item,
					Type: "Episode",
					SeriesId: "series-1",
					IndexNumber: 1,
				}}
				horizontal={false}
				active={false}
			/>,
		);

		expect(
			screen.getByRole("button", { name: "Play Test title" }),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /1\. Test title/ })).toHaveAttribute(
			"href",
			"/show/series-1/episode/item-1",
		);
	});

	it.each([
		["landscape", WideCard],
		["portrait", PosterCard],
	])(
		"shows season and episode numbers under episode titles on %s cards",
		(_, Card) => {
			render(
				<Card
					item={{
						...item,
						Type: "Episode",
						ParentIndexNumber: 1,
						IndexNumber: 3,
					}}
				/>,
			);

			expect(screen.getByText("S1:E3")).toBeInTheDocument();
		},
	);
});
