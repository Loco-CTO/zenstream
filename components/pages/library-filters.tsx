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
type Selection = { field: Facet; label: string };
type Translate = ReturnType<typeof useI18n>["t"];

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

/** Create the filter state used by a new library or after clearing selections. */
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

/** Label a bounded, open-ended, or exact year selection. */
function formatYearRange(filters: CatalogFilters, t: Translate): string | null {
	const { yearFrom: from, yearTo: to } = filters;
	if (from === null)
		return to === null ? null : t("filterYearThrough", { year: to });
	if (to === null) return t("filterYearSince", { year: from });
	return from === to ? String(from) : `${from}–${to}`;
}

/** Build removable chips in the order the visible facets appear. */
function collectSelections(
	fields: readonly Facet[],
	filters: CatalogFilters,
	t: Translate,
): Selection[] {
	return fields.flatMap<Selection>((field) => {
		switch (field) {
			case "year": {
				const label = formatYearRange(filters, t);
				return label ? [{ field, label }] : [];
			}
			case "watchState": {
				if (filters.watchState === null) return [];
				const label =
					filters.watchState === "watched" ? "filterWatched" : "filterUnwatched";
				return [{ field, label: t(label) }];
			}
			case "favoritesOnly":
				return filters.favoritesOnly
					? [{ field, label: t("filterFavoritesOnly") }]
					: [];
			default:
				return filters[field].map((label) => ({ field, label }));
		}
	});
}

/** Render the filter controls and keep selections responsive during page transitions. */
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
	const selections = collectSelections(
		[...primary.filter((field): field is Facet => field !== "more"), ...more],
		filters,
		t,
	);
	const shownPanel = disabled ? null : panel;
	const fromMore =
		shownPanel !== null && shownPanel !== "more" && more.includes(shownPanel);
	const parent = fromMore ? "more" : shownPanel;
	const PanelIcon = shownPanel ? FACETS[shownPanel].icon : null;

	/** Update the controls immediately while the page processes the new filters. */
	function apply(next: CatalogFilters) {
		startTransition(() => {
			setOptimisticFilters(next);
			onApply(next);
		});
	}

	/** Add or remove a facet value while keeping the selection ordered. */
	function toggle(field: ChoiceField, option: string) {
		const selected = filters[field];
		apply({
			...filters,
			[field]: selected.includes(option)
				? selected.filter((item) => item !== option)
				: [...selected, option].sort((a, b) => a.localeCompare(b)),
		});
	}

	/** Dismiss the open panel and restore focus to its toolbar control. */
	function close() {
		setPanel(null);
		if (parent) triggers.current[parent]?.focus();
	}

	/** Remove an applied chip and focus the control for that facet. */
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
								triggers.current[field] = node ?? undefined;
							}}
							className={open ? `${PILL} ${SELECTED}` : PILL}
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
					aria-labelledby={`${id}-title`}
					className="space-y-3 rounded-xl border border-white/15 bg-card px-4 pt-2 pb-4"
				>
					<div className="flex items-center justify-between gap-2">
						<h2
							id={`${id}-title`}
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

					<FilterPanelChoices
						panel={shownPanel}
						more={more}
						selections={selections}
						options={options}
						filters={filters}
						onApply={apply}
						onToggle={toggle}
						onOpenFacet={(field) => {
							setPanel(field);
							triggers.current.more?.focus();
						}}
					/>
				</section>
			)}

			{selections.length > 0 && (
				<div
					aria-label={t("filterApplied")}
					className="flex flex-wrap items-center gap-2"
				>
					{selections.map(({ field, label }) => (
						<button
							key={`${field}:${label}`}
							type="button"
							disabled={disabled}
							aria-label={t("filterRemove", {
								category: t(FACETS[field].label),
								value: label,
							})}
							className={`${PILL} border-transparent bg-white/10 text-white`}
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

/** Render the choice controls for the active facet or the More filters menu. */
function FilterPanelChoices({
	panel,
	more,
	selections,
	options,
	filters,
	onApply,
	onToggle,
	onOpenFacet,
}: {
	panel: Panel;
	more: Facet[];
	selections: Selection[];
	options: CatalogFilterOptions | null;
	filters: CatalogFilters;
	onApply: (filters: CatalogFilters) => void;
	onToggle: (field: ChoiceField, value: string) => void;
	onOpenFacet: (field: Facet) => void;
}) {
	const { t } = useI18n();

	switch (panel) {
		case "more":
			return (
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
								onClick={() => onOpenFacet(field)}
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
			);
		case "year":
			return (
				<YearChoices
					from={filters.yearFrom}
					to={filters.yearTo}
					onChange={(yearFrom, yearTo) => onApply({ ...filters, yearFrom, yearTo })}
				/>
			);
		case "watchState":
			return (
				<div className="flex flex-wrap gap-2">
					{(
						[
							[null, "filterAny"],
							["unwatched", "filterUnwatched"],
							["watched", "filterWatched"],
						] as const
					).map(([watchState, label]) => (
						<Choice
							key={label}
							label={t(label)}
							selected={filters.watchState === watchState}
							onClick={() => onApply({ ...filters, watchState })}
						/>
					))}
				</div>
			);
		case "favoritesOnly":
			return (
				<div className="flex flex-wrap gap-2">
					<Choice
						label={t("filterAny")}
						selected={!filters.favoritesOnly}
						onClick={() => onApply({ ...filters, favoritesOnly: false })}
					/>
					<Choice
						label={t("filterFavoritesOnly")}
						selected={filters.favoritesOnly}
						onClick={() => onApply({ ...filters, favoritesOnly: true })}
					/>
				</div>
			);
		default:
			return (
				<FilterChoices
					key={panel}
					field={panel}
					options={options?.[panel] ?? []}
					selected={filters[panel]}
					onToggle={(choice) => onToggle(panel, choice)}
				/>
			);
	}
}

/** Render a toggle with a visible and accessible selected state. */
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
			className={selected ? `${PILL} ${SELECTED}` : PILL}
		>
			{selected && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
			<span className="[overflow-wrap:anywhere]">{label}</span>
		</button>
	);
}

/** Search the facet choices while keeping already selected values available. */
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

/** Offer decade presets alongside the custom year range form. */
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
			<YearRange key={`${from}:${to}`} from={from} to={to} onChange={onChange} />
		</div>
	);
}

/** Apply custom years only when the entered range is in order. */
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
