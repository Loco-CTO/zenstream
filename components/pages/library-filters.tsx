"use client";

import {
	Bookmark,
	CalendarDays,
	Check,
	ChevronDown,
	ChevronRight,
	CircleCheck,
	Disc3,
	Heart,
	Search,
	Shapes,
	Shield,
	SlidersHorizontal,
	UserRound,
	X,
} from "lucide-react";
import { startTransition, useId, useOptimistic, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { CatalogFilterOptions, CatalogFilters } from "@/lib/media-api";

type ChoiceField = keyof CatalogFilterOptions;
type Facet = ChoiceField | "year" | "watchState" | "favoritesOnly";
type Panel = Facet | "more";

const FACETS = {
	genres: { label: "filterGenre", icon: Shapes },
	year: { label: "filterReleaseYear", icon: CalendarDays },
	watchState: { label: "filterWatchState", icon: CircleCheck },
	officialRatings: { label: "filterOfficialRating", icon: Shield },
	favoritesOnly: { label: "filterFavoritesOnly", icon: Heart },
	artists: { label: "filterArtist", icon: UserRound },
	albumArtists: { label: "filterAlbumArtist", icon: Disc3 },
	albumTypes: { label: "filterAlbumType", icon: Bookmark },
	more: { label: "filterMore", icon: SlidersHorizontal },
} as const;

const CHOICE_LABELS = {
	genres: ["filterSearchGenres", "filterNoGenres"],
	officialRatings: ["filterSearchRatings", "filterNoRatings"],
	artists: ["filterSearchArtists", "filterNoArtists"],
	albumArtists: ["filterSearchAlbumArtists", "filterNoAlbumArtists"],
	albumTypes: ["filterSearchAlbumTypes", "filterNoAlbumTypes"],
} as const;

const PILL =
	"inline-flex min-h-9 min-w-0 items-center gap-2 rounded-full border border-white/15 bg-white/[0.035] px-3 py-1.5 text-left text-xs font-semibold text-white/80 transition hover:border-white/35 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70 disabled:opacity-40";
const SELECTED = "border-white/55 bg-white/10 text-white";

export function emptyCatalogFilters(): CatalogFilters {
	return {
		genres: [],
		officialRatings: [],
		yearFrom: null,
		yearTo: null,
		watchState: null,
		favoritesOnly: false,
		artists: [],
		albumArtists: [],
		albumTypes: [],
	};
}

export function LibraryFilters({
	options,
	value,
	isMusicLibrary,
	onApply,
	disabled,
}: {
	options: CatalogFilterOptions | null;
	value: CatalogFilters;
	isMusicLibrary: boolean;
	onApply: (filters: CatalogFilters) => void;
	disabled: boolean;
}) {
	const { t } = useI18n();
	const id = useId();
	const triggers = useRef<Partial<Record<Panel, HTMLButtonElement>>>({});
	const [panel, setPanel] = useState<Panel | null>(null);
	const [filters, setOptimisticFilters] = useOptimistic(value);
	const primary: Panel[] = isMusicLibrary
		? ["genres", "year", "artists", "more"]
		: ["genres", "year", "watchState", "more"];
	const more: Facet[] = isMusicLibrary
		? ["albumArtists", "albumTypes", "favoritesOnly"]
		: ["officialRatings", "favoritesOnly"];
	const selections: { field: Facet; label: string }[] = [];
	const watchLabel =
		filters.watchState === "watched" ? t("filterWatched") : t("filterUnwatched");
	const yearLabel =
		filters.yearFrom !== null && filters.yearTo !== null
			? filters.yearFrom === filters.yearTo
				? String(filters.yearFrom)
				: filters.yearFrom + "–" + filters.yearTo
			: filters.yearFrom !== null
				? t("filterYearSince", { year: filters.yearFrom })
				: filters.yearTo !== null
					? t("filterYearThrough", { year: filters.yearTo })
					: null;

	for (const field of [
		...primary.filter((field): field is Facet => field !== "more"),
		...more,
	]) {
		if (field === "year") {
			if (yearLabel) selections.push({ field, label: yearLabel });
		} else if (field === "watchState") {
			if (filters.watchState) selections.push({ field, label: watchLabel });
		} else if (field === "favoritesOnly") {
			if (filters.favoritesOnly)
				selections.push({ field, label: t("filterFavoritesOnly") });
		} else {
			for (const label of filters[field]) selections.push({ field, label });
		}
	}

	const fromMore = panel !== null && panel !== "more" && more.includes(panel);
	const shownPanel = disabled ? null : panel;
	const parent = fromMore ? "more" : shownPanel;
	const PanelIcon = shownPanel ? FACETS[shownPanel].icon : null;

	function apply(next: CatalogFilters) {
		startTransition(() => {
			setOptimisticFilters(next);
			onApply(next);
		});
	}

	function toggle(field: ChoiceField, option: string) {
		const selected = filters[field];
		apply({
			...filters,
			[field]: selected.includes(option)
				? selected.filter((item) => item !== option)
				: [...selected, option].sort((a, b) => a.localeCompare(b)),
		});
	}

	function close() {
		setPanel(null);
		if (parent) triggers.current[parent]?.focus();
	}

	function clear(field: Facet, label: string) {
		const facetTrigger = more.includes(field) ? "more" : field;
		triggers.current[facetTrigger]?.focus();
		switch (field) {
			case "year":
				return apply({ ...filters, yearFrom: null, yearTo: null });
			case "watchState":
				return apply({ ...filters, watchState: null });
			case "favoritesOnly":
				return apply({ ...filters, favoritesOnly: false });
			default:
				return toggle(field, label);
		}
	}

	return (
		<section
			aria-label={t("libraryFilters")}
			className="mb-4 space-y-3"
			onKeyDown={(event) => {
				if (event.key !== "Escape" || !shownPanel) return;
				event.stopPropagation();
				close();
			}}
		>
			<div className="flex flex-wrap items-center gap-2">
				{primary.map((field) => {
					const { icon: Icon, label } = FACETS[field];
					const open = parent === field;
					const count = selections.filter((selection) =>
						field === "more"
							? more.includes(selection.field)
							: selection.field === field,
					).length;
					return (
						<button
							key={field}
							type="button"
							ref={(node) => {
								if (node) triggers.current[field] = node;
							}}
							className={PILL + (open ? " " + SELECTED : "")}
							aria-expanded={open}
							aria-controls={open ? id : undefined}
							disabled={disabled}
							onClick={() => setPanel(open ? null : field)}
						>
							<Icon aria-hidden="true" className="size-4 shrink-0" />
							{t(label)}
							{count > 0 && (
								<span className="rounded-full bg-white px-1.5 text-[10px] text-black">
									{count}
								</span>
							)}
							<ChevronDown aria-hidden="true" className="size-3 shrink-0" />
						</button>
					);
				})}
			</div>

			{shownPanel && PanelIcon && (
				<section
					id={id}
					aria-labelledby={id + "-title"}
					className="space-y-3 rounded-xl border border-white/15 bg-card px-4 pt-2 pb-4"
				>
					<div className="flex items-center justify-between gap-2">
						<h2
							id={id + "-title"}
							className="flex items-center gap-2 text-sm font-semibold"
						>
							<PanelIcon
								aria-hidden="true"
								className="size-4 shrink-0 text-white/55"
							/>
							{t(FACETS[shownPanel].label)}
						</h2>
						<div className="flex items-center gap-1">
							{fromMore && (
								<button
									type="button"
									className="min-h-8 rounded-md px-2 text-xs text-white/70 hover:text-white"
									onClick={() => {
										setPanel("more");
										triggers.current.more?.focus();
									}}
								>
									{t("back")}
								</button>
							)}
							<button
								type="button"
								aria-label={t("close")}
								className="grid size-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
								onClick={close}
							>
								<X aria-hidden="true" className="size-4" />
							</button>
						</div>
					</div>

					{shownPanel === "more" ? (
						<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
							{more.map((field) => {
								const { icon: Icon, label } = FACETS[field];
								const summary = selections
									.filter((selection) => selection.field === field)
									.map((selection) => selection.label)
									.join(", ");
								return (
									<button
										key={field}
										type="button"
										className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-left text-xs hover:border-white/30"
										onClick={() => {
											setPanel(field);
											triggers.current.more?.focus();
										}}
									>
										<Icon aria-hidden="true" className="size-4 shrink-0 text-white/65" />
										<span>{t(label)}</span>
										<span className="ml-auto min-w-0 truncate text-white/65">
											{summary || t("filterAny")}
										</span>
										<ChevronRight aria-hidden="true" className="size-3 shrink-0" />
									</button>
								);
							})}
						</div>
					) : shownPanel === "year" ? (
						<YearChoices
							from={filters.yearFrom}
							to={filters.yearTo}
							onChange={(yearFrom, yearTo) => apply({ ...filters, yearFrom, yearTo })}
						/>
					) : shownPanel === "watchState" ? (
						<div className="flex flex-wrap gap-2">
							{([null, "unwatched", "watched"] as const).map((watchState) => (
								<Choice
									key={watchState ?? "any"}
									label={
										watchState === null
											? t("filterAny")
											: t(watchState === "watched" ? "filterWatched" : "filterUnwatched")
									}
									selected={filters.watchState === watchState}
									onClick={() => apply({ ...filters, watchState })}
								/>
							))}
						</div>
					) : shownPanel === "favoritesOnly" ? (
						<div className="flex flex-wrap gap-2">
							<Choice
								label={t("filterAny")}
								selected={!filters.favoritesOnly}
								onClick={() => apply({ ...filters, favoritesOnly: false })}
							/>
							<Choice
								label={t("filterFavoritesOnly")}
								selected={filters.favoritesOnly}
								onClick={() => apply({ ...filters, favoritesOnly: true })}
							/>
						</div>
					) : (
						<FilterChoices
							key={shownPanel}
							field={shownPanel}
							options={options?.[shownPanel] ?? []}
							selected={filters[shownPanel]}
							onToggle={(choice) => toggle(shownPanel, choice)}
						/>
					)}
				</section>
			)}

			{selections.length > 0 && (
				<div
					aria-label={t("filterApplied")}
					className="flex flex-wrap items-center gap-2"
				>
					{selections.map(({ field, label }) => (
						<button
							key={field + ":" + label}
							type="button"
							disabled={disabled}
							aria-label={t("filterRemove", {
								category: t(FACETS[field].label),
								value: label,
							})}
							className={PILL + " border-transparent bg-white/10 text-white"}
							onClick={() => clear(field, label)}
						>
							<span className="break-all">{label}</span>
							<X aria-hidden="true" className="size-3 shrink-0" />
						</button>
					))}
					<button
						type="button"
						disabled={disabled}
						className="min-h-9 rounded-full px-2 text-xs font-medium text-white/70 hover:text-white disabled:opacity-40"
						onClick={() => {
							triggers.current.genres?.focus();
							apply(emptyCatalogFilters());
						}}
					>
						{t("clearFilters")}
					</button>
				</div>
			)}
		</section>
	);
}

function Choice({
	label,
	selected,
	onClick,
}: {
	label: string;
	selected: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onClick}
			className={PILL + (selected ? " " + SELECTED : "")}
		>
			{selected && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
			<span className="[overflow-wrap:anywhere]">{label}</span>
		</button>
	);
}

function FilterChoices({
	field,
	options,
	selected,
	onToggle,
}: {
	field: ChoiceField;
	options: string[];
	selected: string[];
	onToggle: (choice: string) => void;
}) {
	const { t } = useI18n();
	const [search, setSearch] = useState("");
	const [searchLabel, noChoices] = CHOICE_LABELS[field];
	const choices = [...new Set([...options, ...selected])];
	const visible = choices.filter((choice) =>
		choice.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
	);
	return (
		<div className="space-y-3">
			{(choices.length > 8 || search) && (
				<label className="flex min-h-10 max-w-80 items-center gap-2 rounded-lg border border-white/15 px-3 focus-within:border-white/45">
					<Search aria-hidden="true" className="size-4 shrink-0 text-white/65" />
					<input
						type="search"
						aria-label={t(searchLabel)}
						placeholder={t(searchLabel)}
						value={search}
						onChange={(event) => setSearch(event.target.value)}
						className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-white/55"
					/>
				</label>
			)}
			{visible.length ? (
				<div className="flex max-h-64 flex-wrap content-start gap-2 overflow-y-auto p-1">
					{visible.map((choice) => (
						<Choice
							key={choice}
							label={choice}
							selected={selected.includes(choice)}
							onClick={() => onToggle(choice)}
						/>
					))}
				</div>
			) : (
				<p className="text-sm text-white/65">
					{t(choices.length ? "filterNoOptionsMatch" : noChoices)}
				</p>
			)}
		</div>
	);
}

function YearChoices({
	from,
	to,
	onChange,
}: {
	from: number | null;
	to: number | null;
	onChange: (from: number | null, to: number | null) => void;
}) {
	const { t } = useI18n();
	const latestDecade = Math.floor(new Date().getFullYear() / 10) * 10;
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap gap-2">
				<Choice
					label={t("filterAny")}
					selected={from === null && to === null}
					onClick={() => onChange(null, null)}
				/>
				{[latestDecade, latestDecade - 10, latestDecade - 20].map((year) => (
					<Choice
						key={year}
						label={t("filterDecade", { year })}
						selected={from === year && to === year + 9}
						onClick={() => onChange(year, year + 9)}
					/>
				))}
			</div>
			<YearRange
				key={String(from) + ":" + String(to)}
				from={from}
				to={to}
				onChange={onChange}
			/>
		</div>
	);
}

function YearRange({
	from,
	to,
	onChange,
}: {
	from: number | null;
	to: number | null;
	onChange: (from: number | null, to: number | null) => void;
}) {
	const { t } = useI18n();
	const [start, setStart] = useState(from?.toString() ?? "");
	const [end, setEnd] = useState(to?.toString() ?? "");
	const invalid = start !== "" && end !== "" && Number(start) > Number(end);
	return (
		<form
			className="flex flex-wrap items-end gap-2"
			onSubmit={(event) => {
				event.preventDefault();
				if (!invalid)
					onChange(
						start === "" ? null : Number(start),
						end === "" ? null : Number(end),
					);
			}}
		>
			{(
				[
					{ label: "filterYearFrom", value: start, setter: setStart },
					{ label: "filterYearTo", value: end, setter: setEnd },
				] as const
			).map(({ label, value, setter }) => (
				<label key={label} className="grid gap-1 text-xs text-white/70">
					{t(label)}
					<input
						type="number"
						inputMode="numeric"
						min={1800}
						max={2200}
						value={value}
						onChange={(event) => setter(event.target.value)}
						className="h-9 w-28 rounded-lg border border-white/15 bg-white/[0.035] px-2 text-sm text-white"
					/>
				</label>
			))}
			<button type="submit" className={PILL} disabled={invalid}>
				{t("applyFilters")}
			</button>
			{invalid && (
				<p role="alert" className="basis-full text-xs text-red-300">
					{t("filterYearOrder")}
				</p>
			)}
		</form>
	);
}
