"use client";

import { FileText, Upload, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Dropdown } from "@/components/ui/dropdown";
import { PrimaryActionButton } from "@/components/ui/primary-action-button";
import {
	getSubtitleUploadOptions,
	getSubtitleUploadPermissions,
	getSubtitleUploadStatus,
	SubtitleUploadError,
	uploadBazarrSubtitle,
	type SubtitleWriteState,
	type SubtitleUploadOption,
} from "@/lib/media-api";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import type { AuthSession } from "@/lib/session";

type SubtitleUploadProps = {
	session: AuthSession;
	itemId: string;
	sourceId: string;
	active?: boolean;
	onClose?: () => void;
	onAvailabilityChange?: (available: boolean) => void;
	onBusyChange?: (busy: boolean) => void;
	onDirtyChange?: (dirty: boolean) => void;
};
type UploadErrorKey =
	| "subtitleUploadStatusFailed"
	| "subtitleUploadInputError"
	| "subtitleUploadFileType"
	| "subtitleUploadSizeError"
	| "subtitleUploadEmptyFile"
	| "subtitleUploadPostprocessingUnsafe"
	| "subtitleUploadSyncDebugUnsafe"
	| "subtitleUploadSyncDestinationExists"
	| "subtitleUploadSettingsChanged"
	| "subtitleUploadDenied"
	| "subtitleUploadFailed";

const sessionKeys = new WeakMap<AuthSession, number>();
let nextSessionKey = 0;
const maxFileBytes = 10 * 1024 * 1024;
const focusStyle =
	"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";
const secondaryStyle =
	"inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--c-glass-border)] px-4 text-sm font-medium text-white/70 transition hover:bg-[var(--c-glass)] hover:text-white disabled:opacity-40 " +
	focusStyle;

const variants: Array<{
	forced: boolean;
	hi: boolean;
	title: TranslationKey;
	description: TranslationKey;
}> = [
	{
		forced: false,
		hi: false,
		title: "subtitleStandard",
		description: "subtitleStandardDescription",
	},
	{
		forced: true,
		hi: false,
		title: "subtitleUploadForced",
		description: "subtitleForcedDescription",
	},
	{
		forced: false,
		hi: true,
		title: "subtitleUploadHi",
		description: "subtitleSdhDescription",
	},
	{
		forced: true,
		hi: true,
		title: "subtitleForcedSdh",
		description: "subtitleForcedSdhDescription",
	},
];

function inferOption(filename: string, options: SubtitleUploadOption[]) {
	const parts = filename.split(".");
	if (parts.length < 3) return undefined;
	parts.pop();
	let forced = false;
	let hi = false;
	while (parts.length > 1) {
		const token = parts[parts.length - 1].toLowerCase();
		if (token === "forced") forced = true;
		else if (token === "hi" || token === "sdh" || token === "cc") hi = true;
		else break;
		parts.pop();
	}
	const tag = parts[parts.length - 1].replaceAll("_", "-").toLowerCase();
	return (
		options.find(
			(option) =>
				[option.language, option.languageTag].some(
					(value) => value?.toLowerCase() === tag,
				) &&
				option.forced === forced &&
				option.hi === hi,
		) ??
		options.find(
			(option) =>
				[option.language, option.languageTag].some(
					(value) => value?.toLowerCase() === tag,
				) &&
				!option.forced &&
				!option.hi,
		)
	);
}

export function SubtitleUpload(props: SubtitleUploadProps) {
	let sessionKey = sessionKeys.get(props.session);
	if (sessionKey === undefined) {
		sessionKey = ++nextSessionKey;
		sessionKeys.set(props.session, sessionKey);
	}
	return (
		<SubtitleUploadScope
			key={JSON.stringify([
				sessionKey,
				props.session.userId,
				props.itemId,
				props.sourceId,
			])}
			{...props}
		/>
	);
}

function SubtitleUploadScope({
	session,
	itemId,
	sourceId,
	active = true,
	onClose,
	onAvailabilityChange,
	onBusyChange,
	onDirtyChange,
}: SubtitleUploadProps) {
	const { t, locale } = useI18n();
	const inputId = useId();
	const groupId = useId();
	const inputRef = useRef<HTMLInputElement>(null);
	const scope = useRef(0);
	const statusRequest = useRef(0);
	const submitting = useRef(false);
	const manualLanguage = useRef(false);
	const fileRef = useRef<File | null>(null);
	const [permissions, setPermissions] = useState<{
		allowUpload: boolean;
		allowReplacement: boolean;
	} | null>(null);
	const [file, setFile] = useState<File | null>(null);
	const [dragging, setDragging] = useState(false);
	const [options, setOptions] = useState<SubtitleUploadOption[] | null>(null);
	const [selected, setSelected] = useState<SubtitleUploadOption | null>(null);
	const [optionsFailed, setOptionsFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [busy, setBusy] = useState(false);
	const [confirm, setConfirm] = useState(false);
	const [error, setError] = useState<UploadErrorKey | null>(null);
	const [state, setState] = useState<SubtitleWriteState>("idle");
	const [statusReady, setStatusReady] = useState(false);
	const [checks, setChecks] = useState(0);

	useEffect(() => {
		onDirtyChange?.(file !== null);
	}, [file, onDirtyChange]);

	useEffect(() => {
		const lifecycle = scope;
		const requests = statusRequest;
		const current = ++scope.current;
		const request = ++statusRequest.current;
		void getSubtitleUploadPermissions(session).then(
			(value) => {
				if (scope.current === current) setPermissions(value);
			},
			() => {
				if (scope.current === current) setPermissions(null);
			},
		);
		void getSubtitleUploadStatus(session, itemId, sourceId).then(
			(value) => {
				if (scope.current === current && statusRequest.current === request) {
					setState(value.state);
					setStatusReady(true);
				}
			},
			() => {
				if (scope.current === current && statusRequest.current === request) {
					setState("uncertain");
					setError("subtitleUploadStatusFailed");
					setStatusReady(true);
				}
			},
		);
		return () => {
			lifecycle.current++;
			requests.current++;
		};
	}, [session, itemId, sourceId]);

	const allowUpload = permissions?.allowUpload === true;
	useEffect(() => {
		onAvailabilityChange?.(allowUpload);
	}, [allowUpload, onAvailabilityChange]);

	useEffect(() => {
		if (!allowUpload) return;
		const controller = new AbortController();
		void getSubtitleUploadOptions(
			session,
			itemId,
			sourceId,
			controller.signal,
		).then(
			({ options: available }) => {
				if (controller.signal.aborted) return;
				setOptions(available);
				const inferred =
					fileRef.current && !manualLanguage.current
						? inferOption(fileRef.current.name, available)
						: undefined;
				setSelected(
					inferred ??
						available.find(
							(option) => option.language === "en" && !option.forced && !option.hi,
						) ??
						available[0] ??
						null,
				);
			},
			() => {
				if (!controller.signal.aborted) setOptionsFailed(true);
			},
		);
		return () => controller.abort();
	}, [allowUpload, session, itemId, sourceId, attempt]);

	useEffect(() => {
		if (state !== "processing") return;
		const current = scope.current;
		// Synchronization can take minutes. Back off while the dialog remains open.
		const delay = checks < 5 ? 3000 : checks < 15 ? 15000 : 30000;
		const timer = window.setTimeout(() => {
			const request = ++statusRequest.current;
			void getSubtitleUploadStatus(session, itemId, sourceId).then(
				(value) => {
					if (scope.current === current && statusRequest.current === request) {
						setState(value.state);
						setChecks((count) => count + 1);
					}
				},
				() => {
					if (scope.current === current && statusRequest.current === request)
						setState("uncertain");
				},
			);
		}, delay);
		return () => window.clearTimeout(timer);
	}, [state, checks, session, itemId, sourceId]);

	const blocked =
		!statusReady ||
		busy ||
		state === "processing" ||
		state === "uncertain" ||
		state === "busy";
	const languages = Array.from(
		new Set(options?.map((option) => option.language)),
	);
	const languageNames = new Intl.DisplayNames(locale, {
		type: "language",
		fallback: "none",
	});
	function languageLabel(language: string) {
		const option = options?.find((item) => item.language === language);
		const tag = option?.languageTag || language;
		try {
			const name = languageNames.of(tag) || option?.languageName || language;
			const nativeName = new Intl.DisplayNames(tag, {
				type: "language",
				fallback: "none",
			}).of(tag);
			return nativeName &&
				nativeName.toLocaleLowerCase() !== name.toLocaleLowerCase()
				? name + " (" + nativeName + ")"
				: name;
		} catch {
			return option?.languageName || language;
		}
	}
	const availableVariants =
		options?.filter((option) => option.language === selected?.language) ?? [];
	function choose(option: SubtitleUploadOption | undefined) {
		if (!option) return;
		setSelected(option);
		setConfirm(false);
	}
	function chooseLanguage(language: string) {
		manualLanguage.current = true;
		choose(
			options?.find(
				(option) =>
					option.language === language &&
					option.forced === selected?.forced &&
					option.hi === selected?.hi,
			) ??
				options?.find(
					(option) => option.language === language && !option.forced && !option.hi,
				) ??
				options?.find((option) => option.language === language),
		);
	}
	function rejectFile(reason: UploadErrorKey) {
		fileRef.current = null;
		setFile(null);
		setError(reason);
	}
	function chooseFile(value: File | null) {
		if (blocked) return;
		setConfirm(false);
		if (value && !/\.(srt|ass|ssa)$/i.test(value.name)) {
			rejectFile("subtitleUploadFileType");
			return;
		}
		if (value && value.size > maxFileBytes) {
			rejectFile("subtitleUploadSizeError");
			return;
		}
		if (value && value.size === 0) {
			rejectFile("subtitleUploadEmptyFile");
			return;
		}
		fileRef.current = value;
		setFile(value);
		setError(null);
		if (!value) manualLanguage.current = false;
		if (value && options && !manualLanguage.current)
			choose(inferOption(value.name, options));
	}
	async function submit(replace: boolean) {
		if (submitting.current || blocked) return;
		if (!file || !selected) {
			setError("subtitleUploadInputError");
			return;
		}
		const current = scope.current;
		++statusRequest.current;
		submitting.current = true;
		setBusy(true);
		onBusyChange?.(true);
		setError(null);
		setConfirm(false);
		try {
			const result = await uploadBazarrSubtitle(
				session,
				itemId,
				sourceId,
				file,
				selected.language,
				selected.forced,
				selected.hi,
				replace,
			);
			if (scope.current !== current) return;
			setState(result.state);
			setChecks(0);
		} catch (failure) {
			if (scope.current !== current) return;
			if (
				failure instanceof SubtitleUploadError &&
				failure.status === 409 &&
				failure.code === "SUBTITLE_EXISTS" &&
				permissions?.allowReplacement
			)
				setConfirm(true);
			else if (failure instanceof SubtitleUploadError) {
				const reasons: Record<string, UploadErrorKey> = {
					SUBTITLE_POSTPROCESSING_UNSAFE: "subtitleUploadPostprocessingUnsafe",
					SUBTITLE_SYNC_DEBUG_UNSAFE: "subtitleUploadSyncDebugUnsafe",
					SUBTITLE_SYNC_DESTINATION_EXISTS: "subtitleUploadSyncDestinationExists",
					SUBTITLE_SETTINGS_CHANGED: "subtitleUploadSettingsChanged",
				};
				setError(
					(failure.code && reasons[failure.code]) ||
						(failure.status === 403
							? "subtitleUploadDenied"
							: "subtitleUploadFailed"),
				);
			} else setState("uncertain");
		} finally {
			if (scope.current === current) {
				submitting.current = false;
				setBusy(false);
				onBusyChange?.(false);
			}
		}
	}
	async function checkStatus() {
		const current = scope.current;
		const request = ++statusRequest.current;
		setError(null);
		try {
			const result = await getSubtitleUploadStatus(session, itemId, sourceId);
			if (scope.current !== current || statusRequest.current !== request) return;
			setState(result.state);
			setStatusReady(true);
			setChecks(0);
		} catch {
			if (scope.current !== current || statusRequest.current !== request) return;
			setState("uncertain");
			setStatusReady(true);
			setError("subtitleUploadStatusFailed");
		}
	}
	if (!allowUpload) return null;
	return (
		<section
			aria-label={t("subtitleUploadTitle")}
			className={active ? "flex min-h-0 flex-1 flex-col" : "hidden"}
		>
			<div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-5 [scrollbar-gutter:stable] sm:px-6 sm:pb-6">
				<div className="space-y-2">
					<h3 className="text-sm font-semibold text-white/85">
						{t("subtitleUploadFile")}
					</h3>
					<input
						ref={inputRef}
						id={inputId}
						type="file"
						hidden
						aria-label={t("subtitleUploadFile")}
						accept=".srt,.ass,.ssa"
						disabled={blocked}
						onChange={(event) => {
							chooseFile(event.target.files?.[0] ?? null);
							event.target.value = "";
						}}
					/>
					{file ? (
						<div className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-[var(--c-glass-border)] bg-[var(--c-glass)] p-3 sm:flex-nowrap">
							<div className="flex min-w-0 flex-1 basis-full items-start gap-3 sm:basis-0">
								<FileText
									aria-hidden="true"
									className="size-5 shrink-0 text-white/65"
								/>
								<div className="min-w-0">
									<p className="break-words text-sm font-medium text-white/90">
										{file.name}
									</p>
									<p className="text-xs text-white/55">
										{new Intl.NumberFormat(locale, {
											style: "unit",
											unit: file.size < 1024 ? "byte" : "kilobyte",
											unitDisplay: "short",
											maximumFractionDigits: 1,
										}).format(file.size < 1024 ? file.size : file.size / 1024)}{" "}
										· {file.name.split(".").pop()?.toUpperCase()}
									</p>
								</div>
							</div>
							<div className="ml-auto flex shrink-0 items-center gap-1">
								<button
									type="button"
									className={secondaryStyle}
									disabled={blocked}
									onClick={() => inputRef.current?.click()}
								>
									{t("subtitleUploadReplaceFile")}
								</button>
								<button
									type="button"
									className={
										"inline-flex size-10 items-center justify-center rounded-lg text-white/65 hover:bg-white/10 hover:text-white " +
										focusStyle
									}
									disabled={blocked}
									aria-label={t("subtitleUploadRemoveFile")}
									onClick={() => chooseFile(null)}
								>
									<X aria-hidden="true" className="size-4" />
								</button>
							</div>
						</div>
					) : (
						<button
							type="button"
							disabled={blocked}
							className={
								"flex min-h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-3 py-3 text-center transition motion-reduce:transition-none " +
								focusStyle +
								(dragging
									? " border-white/45 bg-white/10"
									: " border-white/20 bg-[var(--c-glass)] hover:bg-white/10") +
								(blocked ? " cursor-not-allowed opacity-50" : "")
							}
							onClick={() => inputRef.current?.click()}
							onDragOver={(event) => {
								event.preventDefault();
								if (!blocked) setDragging(true);
							}}
							onDragLeave={() => setDragging(false)}
							onDrop={(event) => {
								event.preventDefault();
								setDragging(false);
								if (blocked) return;
								if (event.dataTransfer.files.length !== 1) {
									rejectFile("subtitleUploadFileType");
									return;
								}
								chooseFile(event.dataTransfer.files[0]);
							}}
						>
							<Upload aria-hidden="true" className="mb-1 size-6 text-white/65" />
							<span className="text-sm font-semibold text-white/90">
								{t("subtitleUploadDrop")}
							</span>
							<span className="text-xs text-white/55">{t("subtitleDropHint")}</span>
							<span className="mt-1 text-xs text-white/45">
								{t("subtitleUploadFormats")}
							</span>
						</button>
					)}
				</div>
				<div className="space-y-2">
					<p className="text-sm font-semibold text-white/85">
						{t("subtitleUploadLanguage")}
					</p>
					{optionsFailed ? (
						<div role="alert" className="text-sm text-white/70">
							{t("subtitleUploadOptionsFailed")}{" "}
							<button
								type="button"
								className={"underline " + focusStyle}
								onClick={() => {
									setOptionsFailed(false);
									setOptions(null);
									setAttempt((value) => value + 1);
								}}
							>
								{t("retry")}
							</button>
						</div>
					) : !options ? (
						<p
							role="status"
							className="rounded-lg border border-[var(--c-glass-border)] bg-[var(--c-glass)] px-3 py-3 text-sm text-white/55"
						>
							{t("subtitleUploadLoadingLanguages")}
						</p>
					) : !languages.length ? (
						<p role="status" className="text-sm text-white/60">
							{t("subtitleUploadNoOptions")}
						</p>
					) : (
						<Dropdown
							aria-label={t("subtitleUploadLanguage")}
							value={selected?.language ?? ""}
							options={languages.map((language) => ({
								value: language,
								label: languageLabel(language),
							}))}
							onChange={chooseLanguage}
							disabled={blocked}
							className="min-h-11 w-full text-sm"
						/>
					)}
				</div>
				{options && languages.length > 0 && (
					<fieldset className="space-y-2">
						<legend className="mb-2 text-sm font-semibold text-white/85">
							{t("subtitleType")}
						</legend>
						{variants.map((variant) => {
							const option = availableVariants.find(
								(value) => value.forced === variant.forced && value.hi === variant.hi,
							);
							if (variant.forced && variant.hi && !option) return null;
							const checked =
								selected?.forced === variant.forced && selected?.hi === variant.hi;
							return (
								<label
									key={variant.title}
									className={
										"flex min-h-12 items-center gap-3 rounded-xl border px-3 py-1.5 transition motion-reduce:transition-none " +
										(checked
											? "border-white/30 bg-white/[.09]"
											: "border-[var(--c-glass-border)] bg-[var(--c-glass)]") +
										(blocked || !option
											? " cursor-not-allowed opacity-45"
											: " cursor-pointer hover:bg-white/[.09]")
									}
								>
									<input
										type="radio"
										name={groupId}
										checked={checked}
										disabled={blocked || !option}
										onChange={() => choose(option)}
										className="peer sr-only"
									/>
									<span
										aria-hidden="true"
										className="flex size-4 shrink-0 items-center justify-center rounded-full border border-white/35 peer-checked:border-white peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--ring)]"
									>
										{checked && <span className="size-2 rounded-full bg-white" />}
									</span>
									<span className="min-w-0">
										<span className="block text-sm font-medium text-white/90">
											{t(variant.title)}
										</span>
										<span className="block text-xs leading-5 text-white/55">
											{t(variant.description)}
										</span>
									</span>
								</label>
							);
						})}
					</fieldset>
				)}
				{confirm && (
					<div
						role="alert"
						className="rounded-lg border border-[var(--c-glass-border)] p-3 text-sm text-white/80"
					>
						<p>{t("subtitleUploadConfirm")}</p>
						<div className="mt-3 flex flex-wrap gap-2">
							<button
								type="button"
								className={secondaryStyle}
								disabled={busy}
								onClick={() => void submit(true)}
							>
								{t("subtitleUploadReplace")}
							</button>
							<button
								type="button"
								className={secondaryStyle}
								onClick={() => setConfirm(false)}
							>
								{t("cancel")}
							</button>
						</div>
					</div>
				)}
				{busy && (
					<p role="status" className="text-sm text-white/65">
						{t("subtitleUploadSending")}
					</p>
				)}
				{statusReady && state !== "idle" && (
					<div
						role="status"
						className="rounded-lg border border-[var(--c-glass-border)] bg-[var(--c-glass)] p-3 text-sm text-white/75"
					>
						<p>
							{t(
								state === "processing"
									? "subtitleUploadProcessing"
									: state === "unconfirmed"
										? "subtitleUploadUnconfirmed"
										: state === "failed"
											? "subtitleUploadFailed"
											: "subtitleUploadUncertain",
							)}
						</p>
						{(state === "processing" ||
							state === "uncertain" ||
							state === "busy") && (
							<button
								type="button"
								className={"mt-2 underline " + focusStyle}
								onClick={() => void checkStatus()}
							>
								{t("subtitleUploadCheck")}
							</button>
						)}
					</div>
				)}
				{error && (
					<p role="alert" className="text-sm text-red-300">
						{t(error)}
					</p>
				)}
				{!statusReady && (
					<div role="status" className="text-sm text-white/60">
						<p>{t("loading")}</p>
						<button
							type="button"
							className={"mt-2 underline " + focusStyle}
							onClick={() => void checkStatus()}
						>
							{t("subtitleUploadCheck")}
						</button>
					</div>
				)}
			</div>
			<footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[var(--c-glass-border)] px-5 py-4 sm:px-6">
				{onClose && (
					<button
						type="button"
						className={secondaryStyle}
						disabled={busy}
						onClick={onClose}
					>
						{t("cancel")}
					</button>
				)}
				<PrimaryActionButton
					type="button"
					disabled={blocked || !file || !selected}
					onClick={() => void submit(false)}
					className="h-10 rounded-lg px-4 shadow-none"
				>
					<Upload aria-hidden="true" className="size-4" />
					{t("subtitleUploadAction")}
				</PrimaryActionButton>
			</footer>
		</section>
	);
}
