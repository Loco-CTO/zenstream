"use client";

import { Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
	getSubtitleUploadOptions,
	getSubtitleUploadPermissions,
	getSubtitleUploadStatus,
	SubtitleUploadError,
	uploadBazarrSubtitle,
	type SubtitleWriteState,
	type SubtitleUploadOption,
} from "@/lib/media-api";
import { useI18n } from "@/lib/i18n";
import type { AuthSession } from "@/lib/session";

type SubtitleUploadProps = {
	session: AuthSession;
	itemId: string;
	sourceId: string;
};
type UploadErrorKey =
	| "subtitleUploadStatusFailed"
	| "subtitleUploadInputError"
	| "subtitleUploadFileType"
	| "subtitleUploadDenied"
	| "subtitleUploadFailed";

const sessionKeys = new WeakMap<AuthSession, number>();
let nextSessionKey = 0;
const selectStyle =
	"w-fit max-w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-white disabled:opacity-50";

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
}: SubtitleUploadProps) {
	const { t, locale } = useI18n();
	const [permissions, setPermissions] = useState<{
		allowUpload: boolean;
		allowReplacement: boolean;
	} | null>(null);
	const [file, setFile] = useState<File | null>(null);
	const [dragging, setDragging] = useState(false);
	const [options, setOptions] = useState<SubtitleUploadOption[] | null>(null);
	const [selected, setSelected] = useState<SubtitleUploadOption | null>(null);
	const [optionsFailed, setOptionsFailed] = useState(false);
	const [optionsAttempt, setOptionsAttempt] = useState(0);
	const [busy, setBusy] = useState(false);
	const [confirm, setConfirm] = useState(false);
	const [error, setError] = useState<UploadErrorKey | null>(null);
	const [state, setState] = useState<SubtitleWriteState>("idle");
	const [statusReady, setStatusReady] = useState(false);
	const [checks, setChecks] = useState(0);
	const scopeGeneration = useRef(0);
	const statusGeneration = useRef(0);
	const submitting = useRef(false);

	useEffect(() => {
		const scopeRef = scopeGeneration;
		const statusRef = statusGeneration;
		const scope = ++scopeRef.current;
		const request = ++statusRef.current;
		void getSubtitleUploadPermissions(session)
			.then((value) => {
				if (scopeGeneration.current === scope) setPermissions(value);
			})
			.catch(() => {
				if (scopeGeneration.current === scope) setPermissions(null);
			});
		void getSubtitleUploadStatus(session, itemId, sourceId)
			.then((value) => {
				if (
					scopeGeneration.current === scope &&
					statusGeneration.current === request
				) {
					setState(value.state);
					setStatusReady(true);
				}
			})
			.catch(() => {
				if (
					scopeGeneration.current === scope &&
					statusGeneration.current === request
				) {
					setState("uncertain");
					setError("subtitleUploadStatusFailed");
					setStatusReady(true);
				}
			});
		return () => {
			if (scopeRef.current === scope) scopeRef.current++;
			if (statusRef.current === request) statusRef.current++;
		};
	}, [session, itemId, sourceId]);

	const allowUpload = permissions?.allowUpload === true;
	useEffect(() => {
		if (!allowUpload) return;
		const controller = new AbortController();
		void getSubtitleUploadOptions(session, itemId, sourceId, controller.signal)
			.then(({ options: available }) => {
				if (controller.signal.aborted) return;
				setOptions(available);
				setSelected(
					available.find(
						({ language, forced, hi }) => language === "en" && !forced && !hi,
					) ??
						available[0] ??
						null,
				);
			})
			.catch(() => {
				if (!controller.signal.aborted) setOptionsFailed(true);
			});
		return () => controller.abort();
	}, [allowUpload, session, itemId, sourceId, optionsAttempt]);

	useEffect(() => {
		if (state !== "processing" || checks >= 5) return;
		let active = true;
		const scope = scopeGeneration.current;
		const timer = window.setTimeout(() => {
			const request = ++statusGeneration.current;
			const current = () =>
				active &&
				scopeGeneration.current === scope &&
				statusGeneration.current === request;
			void getSubtitleUploadStatus(session, itemId, sourceId)
				.then((value) => {
					if (current()) setState(value.state);
				})
				.catch(() => {
					if (current()) setState("uncertain");
				})
				.finally(() => {
					if (current()) setChecks((count) => count + 1);
				});
		}, 3000);
		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [state, checks, session, itemId, sourceId]);

	if (!permissions?.allowUpload) return null;
	const languages = Array.from(
		new Set(options?.map(({ language }) => language)),
	);
	const languageNames = new Intl.DisplayNames(locale, { type: "language" });
	const variants =
		options?.filter(({ language }) => language === selected?.language) ?? [];
	function choose(option: SubtitleUploadOption | undefined) {
		setSelected(option ?? null);
		setConfirm(false);
	}
	function chooseFile(value: File | null) {
		setFile(value);
		setConfirm(false);
	}
	function toggleVariant(flag: "forced" | "hi") {
		const other = flag === "forced" ? "hi" : "forced";
		const alternatives = variants.filter(
			(option) => option[flag] !== selected?.[flag],
		);
		choose(
			alternatives.find((option) => option[other] === selected?.[other]) ??
				alternatives[0],
		);
	}
	const blocked =
		!statusReady ||
		busy ||
		state === "processing" ||
		state === "uncertain" ||
		state === "busy";
	async function submit(replace: boolean) {
		if (submitting.current || !statusReady) return;
		if (!file || !selected) {
			setError("subtitleUploadInputError");
			return;
		}
		const scope = scopeGeneration.current;
		++statusGeneration.current;
		submitting.current = true;
		setBusy(true);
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
			if (scopeGeneration.current !== scope) return;
			setState(result.state);
			setChecks(0);
		} catch (failure) {
			if (scopeGeneration.current !== scope) return;
			if (
				failure instanceof SubtitleUploadError &&
				failure.status === 409 &&
				failure.code === "SUBTITLE_EXISTS" &&
				permissions?.allowReplacement
			)
				setConfirm(true);
			else if (failure instanceof SubtitleUploadError)
				setError(
					failure.status === 403 ? "subtitleUploadDenied" : "subtitleUploadFailed",
				);
			else setState("uncertain");
		} finally {
			if (scopeGeneration.current === scope) {
				submitting.current = false;
				setBusy(false);
			}
		}
	}
	async function checkStatus() {
		const scope = scopeGeneration.current;
		const request = ++statusGeneration.current;
		setError(null);
		try {
			const result = await getSubtitleUploadStatus(session, itemId, sourceId);
			if (
				scopeGeneration.current !== scope ||
				statusGeneration.current !== request
			)
				return;
			setState(result.state);
			setStatusReady(true);
			setChecks(0);
		} catch {
			if (
				scopeGeneration.current === scope &&
				statusGeneration.current === request
			) {
				setState("uncertain");
				setStatusReady(true);
				setError("subtitleUploadStatusFailed");
			}
		}
	}
	return (
		<section
			className="mt-6 border-t border-white/10 pt-5"
			aria-labelledby="subtitle-upload-title"
		>
			<h3
				id="subtitle-upload-title"
				className="text-sm font-semibold text-white/85"
			>
				{t("subtitleUploadTitle")}
			</h3>
			<div className="mt-3 flex flex-col gap-3 text-xs text-white/75">
				<label
					className={`relative flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-5 text-center focus-within:ring-2 focus-within:ring-violet-300/70 ${dragging ? "border-violet-300 bg-violet-400/15" : "border-white/25 bg-white/5"} ${blocked ? "opacity-60" : "cursor-pointer hover:bg-white/10"}`}
					onDragOver={(event) => {
						event.preventDefault();
						if (!blocked) setDragging(true);
					}}
					onDragLeave={() => setDragging(false)}
					onDrop={(event) => {
						event.preventDefault();
						setDragging(false);
						if (blocked) return;
						const dropped = event.dataTransfer.files;
						if (dropped.length === 1 && /\.(srt|ass|ssa)$/i.test(dropped[0].name)) {
							chooseFile(dropped[0]);
							setError(null);
						} else {
							setError("subtitleUploadFileType");
						}
					}}
				>
					<input
						type="file"
						aria-label={t("subtitleUploadFile")}
						accept=".srt,.ass,.ssa"
						disabled={blocked}
						onChange={(event) => {
							chooseFile(event.target.files?.[0] ?? null);
							setError(null);
						}}
						className="sr-only"
					/>
					<Upload aria-hidden="true" className="size-5 text-white/70" />
					<span className="max-w-full break-all font-semibold text-white">
						{file?.name ?? t("subtitleUploadDrop")}
					</span>
					<span>{t("subtitleUploadFormats")}</span>
				</label>
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					<label className="flex flex-col gap-1.5">
						{t("subtitleUploadLanguage")}
						<select
							value={selected?.language ?? ""}
							disabled={blocked || !selected}
							onChange={(event) =>
								choose(options?.find(({ language }) => language === event.target.value))
							}
							className={selectStyle}
						>
							{!selected && <option value="">—</option>}
							{languages.map((language) => (
								<option key={language} value={language}>
									{languageNames.of(language) ?? language}
								</option>
							))}
						</select>
					</label>
					{(["forced", "hi"] as const).map((flag) => (
						<label
							key={flag}
							className="inline-flex min-h-9 items-center gap-2 has-disabled:opacity-50"
						>
							<input
								type="checkbox"
								checked={selected?.[flag] ?? false}
								disabled={
									blocked ||
									!variants.some((option) => option[flag] !== selected?.[flag])
								}
								onChange={() => toggleVariant(flag)}
							/>
							{t(flag === "forced" ? "subtitleUploadForced" : "subtitleUploadHi")}
						</label>
					))}
				</div>
				{optionsFailed ? (
					<div role="alert">
						{t("subtitleUploadOptionsFailed")}{" "}
						<button
							type="button"
							className="underline"
							onClick={() => {
								setOptionsFailed(false);
								setOptionsAttempt((attempt) => attempt + 1);
							}}
						>
							{t("retry")}
						</button>
					</div>
				) : !options ? (
					<p role="status">{t("loading")}</p>
				) : options.length === 0 ? (
					<p role="status">{t("subtitleUploadNoOptions")}</p>
				) : null}
				<button
					type="button"
					onClick={() => void submit(false)}
					disabled={blocked || !file || !selected}
					className="inline-flex min-h-9 w-fit items-center gap-2 rounded-lg bg-white px-3.5 font-semibold text-black disabled:opacity-50"
				>
					<Upload className="h-4 w-4" />
					{t("subtitleUploadAction")}
				</button>
				{confirm && (
					<div
						role="alert"
						className="rounded-lg border border-amber-300/25 bg-amber-400/5 p-3"
					>
						<p>{t("subtitleUploadConfirm")}</p>
						<div className="mt-3 flex gap-3">
							<button
								type="button"
								onClick={() => void submit(true)}
								disabled={busy}
								className="rounded-lg bg-white px-3 py-2 font-semibold text-black"
							>
								{t("subtitleUploadReplace")}
							</button>
							<button
								type="button"
								onClick={() => setConfirm(false)}
								className="rounded-lg px-3 py-2"
							>
								{t("cancel")}
							</button>
						</div>
					</div>
				)}
				{!statusReady && (
					<div role="status">
						<p>{t("loading")}</p>
						<button
							type="button"
							onClick={() => void checkStatus()}
							className="mt-2 underline"
						>
							{t("subtitleUploadCheck")}
						</button>
					</div>
				)}
				{statusReady && state !== "idle" && (
					<div role="status" className="rounded-lg border border-white/10 p-3">
						<p>
							{state === "processing"
								? t("subtitleUploadProcessing")
								: state === "unconfirmed"
									? t("subtitleUploadUnconfirmed")
									: state === "failed"
										? t("subtitleUploadFailed")
										: t("subtitleUploadUncertain")}
						</p>
						{(state === "processing" ||
							state === "uncertain" ||
							state === "busy") && (
							<button
								type="button"
								onClick={() => void checkStatus()}
								className="mt-2 underline"
							>
								{t("subtitleUploadCheck")}
							</button>
						)}
					</div>
				)}
				{error && (
					<p role="alert" className="text-red-200">
						{t(error)}
					</p>
				)}
			</div>
		</section>
	);
}
