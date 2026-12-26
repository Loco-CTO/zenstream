"use client";

import { Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
	getSubtitleUploadPermissions,
	getSubtitleUploadStatus,
	SubtitleUploadError,
	uploadBazarrSubtitle,
	type SubtitleWriteState,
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
	| "subtitleUploadDenied"
	| "subtitleUploadFailed";

const sessionKeys = new WeakMap<AuthSession, number>();
let nextSessionKey = 0;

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
	const { t } = useI18n();
	const [permissions, setPermissions] = useState<{
		allowUpload: boolean;
		allowReplacement: boolean;
	} | null>(null);
	const [file, setFile] = useState<File | null>(null);
	const [language, setLanguage] = useState("en");
	const [forced, setForced] = useState(false);
	const [hi, setHi] = useState(false);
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
	const blocked =
		!statusReady ||
		busy ||
		state === "processing" ||
		state === "uncertain" ||
		state === "busy";
	async function submit(replace: boolean) {
		if (submitting.current || !statusReady) return;
		if (!file || !/^[a-z]{2}$/.test(language)) {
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
				language,
				forced,
				hi,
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
				<label className="flex flex-col gap-1.5">
					{t("subtitleUploadFile")}
					<input
						type="file"
						accept=".srt,.ass,.ssa"
						disabled={blocked}
						onChange={(event) => {
							setFile(event.target.files?.[0] ?? null);
							setConfirm(false);
						}}
						className="text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white"
					/>
				</label>
				<label className="flex flex-col gap-1.5">
					{t("subtitleUploadLanguage")}
					<input
						value={language}
						maxLength={2}
						disabled={blocked}
						onChange={(event) => {
							setLanguage(event.target.value.toLowerCase());
							setConfirm(false);
						}}
						className="w-24 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-white"
					/>
				</label>
				<label className="flex items-center gap-2">
					<input
						type="checkbox"
						checked={forced}
						disabled={blocked}
						onChange={(event) => {
							setForced(event.target.checked);
							setConfirm(false);
						}}
					/>
					{t("subtitleUploadForced")}
				</label>
				<label className="flex items-center gap-2">
					<input
						type="checkbox"
						checked={hi}
						disabled={blocked}
						onChange={(event) => {
							setHi(event.target.checked);
							setConfirm(false);
						}}
					/>
					{t("subtitleUploadHi")}
				</label>
				<button
					type="button"
					onClick={() => void submit(false)}
					disabled={blocked || !file}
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
