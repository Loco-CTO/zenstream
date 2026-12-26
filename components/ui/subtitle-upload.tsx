"use client";

import { Upload } from "lucide-react";
import { useEffect, useState } from "react";
import {
	getSubtitleUploadPermissions,
	getSubtitleUploadStatus,
	SubtitleUploadError,
	uploadBazarrSubtitle,
	type SubtitleWriteState,
} from "@/lib/media-api";
import { useI18n } from "@/lib/i18n";
import type { AuthSession } from "@/lib/session";

export function SubtitleUpload({
	session,
	itemId,
	sourceId,
}: {
	session: AuthSession;
	itemId: string;
	sourceId: string;
}) {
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
	const [error, setError] = useState("");
	const [state, setState] = useState<SubtitleWriteState>("idle");
	const [checks, setChecks] = useState(0);

	useEffect(() => {
		let active = true;
		void getSubtitleUploadPermissions(session)
			.then((value) => {
				if (active) setPermissions(value);
			})
			.catch(() => {
				if (active) setPermissions(null);
			});
		void getSubtitleUploadStatus(session, itemId, sourceId)
			.then((value) => {
				if (active) setState(value.state);
			})
			.catch(() => {});
		return () => {
			active = false;
		};
	}, [session, itemId, sourceId]);

	useEffect(() => {
		if (state !== "processing" || checks >= 5) return;
		let active = true;
		const timer = window.setTimeout(() => {
			void getSubtitleUploadStatus(session, itemId, sourceId)
				.then((value) => {
					if (active) setState(value.state);
				})
				.catch(() => {
					if (active) setState("uncertain");
				})
				.finally(() => {
					if (active) setChecks((count) => count + 1);
				});
		}, 3000);
		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [state, checks, session, itemId, sourceId]);

	if (!permissions?.allowUpload) return null;
	const blocked =
		busy || state === "processing" || state === "uncertain" || state === "busy";
	async function submit(replace: boolean) {
		if (!file || !/^[a-z]{2}$/.test(language)) {
			setError(t("subtitleUploadInputError"));
			return;
		}
		setBusy(true);
		setError("");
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
			setState(result.state);
			setChecks(0);
		} catch (failure) {
			if (
				failure instanceof SubtitleUploadError &&
				failure.status === 409 &&
				failure.code === "SUBTITLE_EXISTS" &&
				permissions?.allowReplacement
			)
				setConfirm(true);
			else if (failure instanceof SubtitleUploadError)
				setError(
					failure.status === 403
						? t("subtitleUploadDenied")
						: t("subtitleUploadFailed"),
				);
			else setState("uncertain");
		} finally {
			setBusy(false);
		}
	}
	async function checkStatus() {
		setError("");
		try {
			setState((await getSubtitleUploadStatus(session, itemId, sourceId)).state);
			setChecks(0);
		} catch {
			setError(t("subtitleUploadStatusFailed"));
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
				{state !== "idle" && (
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
						{error}
					</p>
				)}
			</div>
		</section>
	);
}
