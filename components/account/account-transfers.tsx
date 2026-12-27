"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { authenticatedFetch } from "@/lib/authenticated-request";
import type { DesktopDownloads } from "@/lib/desktop-downloads";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import type { AuthSession } from "@/lib/session";

const path = "/api/account/consolidation-preparations";
const actionStyle =
	"min-h-10 rounded-lg border border-white/10 px-3 text-sm font-medium text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400 disabled:opacity-40";
const recordLabels = {
	user_library_access: "transferLibraries",
	notifications: "notifications",
	user_follow_targets: "transferFollows",
	account_preferences: "transferPreferences",
	user_item_state: "transferItemState",
	user_play_events: "transferPlayEvents",
	user_playlists: "transferPlaylists",
	offline_selections: "transferSelections",
	offline_asset_reservations: "transferReservations",
} satisfies Record<string, TranslationKey>;

type Preparation = {
	operationId: string;
	serverInstanceId: string;
	sourceAccountId: string;
	destinationAccountId: string;
	state: "preparing" | "cancelled" | "expired";
};

type Review = Omit<Preparation, "state"> & {
	reviewId: string;
	nativeRevision: string;
	serverChanges: {
		sourceRecords: Record<string, number>;
		history: "transfer" | "keep-separate";
	};
	deviceChanges: Record<string, { client: string }>;
	collisionChoices: {
		native: Record<string, Record<string, "keep-source" | "keep-destination">>;
	};
};

type Notice = { key: TranslationKey; error?: true };

export function AccountTransfers({
	session,
	stage,
}: {
	session: AuthSession;
	stage?: DesktopDownloads["stageAccountTransfer"];
}) {
	const { t } = useI18n();
	const [preparations, setPreparations] = useState<Preparation[]>([]);
	const [loadError, setLoadError] = useState(false);
	const [retry, setRetry] = useState(0);
	const sessionRef = useRef(session);
	useEffect(() => {
		sessionRef.current = session;
	}, [session]);
	useEffect(() => {
		const controller = new AbortController();
		void (async () => {
			try {
				const response = await authenticatedFetch(sessionRef.current, path, {
					signal: controller.signal,
					cache: "no-store",
				});
				if (response.status === 404) return;
				if (!response.ok) throw new Error("Could not load transfers.");
				const data = (await response.json()) as {
					preparations: Preparation[];
				};
				if (!controller.signal.aborted) {
					setPreparations(
						data.preparations.filter(
							(item) =>
								item.state === "preparing" &&
								[item.sourceAccountId, item.destinationAccountId].includes(
									sessionRef.current.userId,
								),
						),
					);
					setLoadError(false);
				}
			} catch {
				if (!controller.signal.aborted) setLoadError(true);
			}
		})();
		return () => controller.abort();
	}, [session.userId, retry]);

	if (!preparations.length && !loadError) return null;
	return (
		<section className="space-y-4 border-t border-white/5 px-4 py-4">
			<h3 className="text-sm font-semibold text-white">{t("accountTransfer")}</h3>
			{loadError && (
				<div className="flex flex-wrap items-center gap-3">
					<p role="alert" className="text-sm text-red-300">
						{t("transferLoadFailed")}
					</p>
					<button
						type="button"
						className={actionStyle}
						onClick={() => setRetry((value) => value + 1)}
					>
						{t("retry")}
					</button>
				</div>
			)}
			{preparations.map((item) => (
				<TransferOperation
					key={item.operationId}
					item={item}
					session={session}
					stage={stage}
				/>
			))}
		</section>
	);
}

function TransferOperation({
	item,
	session,
	stage,
}: {
	item: Preparation;
	session: AuthSession;
	stage?: DesktopDownloads["stageAccountTransfer"];
}) {
	const { t } = useI18n();
	const [review, setReview] = useState<Review>();
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState<Notice>();
	const [approved, setApproved] = useState(false);
	const [confirmStage, setConfirmStage] = useState(false);
	const [confirm, setConfirm] = useState(false);
	const [committed, setCommitted] = useState(false);
	const active = useRef<AbortController | null>(null);
	const isSource = session.userId === item.sourceAccountId;

	useEffect(() => () => active.current?.abort(), []);

	async function run(action: (signal: AbortSignal) => Promise<void>) {
		if (active.current) return;
		const controller = new AbortController();
		active.current = controller;
		setBusy(true);
		setNotice(undefined);
		try {
			await action(controller.signal);
		} catch {
			if (!controller.signal.aborted)
				setNotice({ key: "transferActionFailed", error: true });
		} finally {
			active.current = null;
			if (!controller.signal.aborted) setBusy(false);
		}
	}

	function post(action: string, signal: AbortSignal, body?: object) {
		return authenticatedFetch(
			session,
			`${path}/${encodeURIComponent(item.operationId)}/${action}`,
			{
				method: "POST",
				signal,
				cache: "no-store",
				body: body ? JSON.stringify(body) : undefined,
			},
		);
	}

	function loadReview() {
		void run(async (signal) => {
			const response = await post("review", signal);
			if (signal.aborted) return;
			if (response.status === 409) {
				setReview(undefined);
				setApproved(false);
				setConfirm(false);
				setNotice({ key: "transferReviewUnavailable", error: true });
				return;
			}
			if (!response.ok) throw new Error("Could not load review.");
			const plan = (await response.json()) as Review;
			if (
				plan.operationId !== item.operationId ||
				plan.serverInstanceId !== item.serverInstanceId ||
				plan.sourceAccountId !== item.sourceAccountId ||
				plan.destinationAccountId !== item.destinationAccountId ||
				!plan.reviewId ||
				!plan.nativeRevision ||
				!plan.serverChanges?.sourceRecords ||
				!["transfer", "keep-separate"].includes(plan.serverChanges.history) ||
				!plan.deviceChanges ||
				!plan.collisionChoices?.native
			) {
				throw new Error("Review identity differs from the preparation.");
			}
			if (signal.aborted) return;
			setApproved(false);
			setConfirm(false);
			setReview(plan);
		});
	}

	function approve(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!review || active.current) return;
		const form = event.currentTarget;
		const password = new FormData(form).get("currentPassword");
		form.reset();
		if (typeof password !== "string" || !password) return;
		void run(async (signal) => {
			const result = await post("approve", signal, {
				reviewId: review.reviewId,
				currentPassword: password,
			});
			if (signal.aborted) return;
			if (result.status === 403) {
				setNotice({ key: "transferApprovalDenied", error: true });
				return;
			}
			if (!result.ok || (await result.json()).approved !== true)
				throw new Error("Approval did not complete.");
			if (signal.aborted) return;
			setApproved(true);
			setNotice({ key: "transferApproved" });
		});
	}

	function commit() {
		if (!review || !isSource || !confirm || !approved) return;
		void run(async (signal) => {
			const response = await post("commit", signal, {
				reviewId: review.reviewId,
			});
			if (signal.aborted) return;
			if (response.status === 403) {
				setNotice({ key: "transferApprovalsRequired", error: true });
				return;
			}
			if (!response.ok) throw new Error("Transfer did not complete.");
			const receipt = await response.json();
			if (
				receipt.state !== "committed" ||
				receipt.operationId !== item.operationId ||
				receipt.serverInstanceId !== item.serverInstanceId ||
				receipt.destinationAccountId !== item.destinationAccountId
			) {
				throw new Error("Transfer receipt differs from the preparation.");
			}
			if (!signal.aborted) setCommitted(true);
		});
	}

	if (committed)
		return (
			<p role="status" className="text-sm">
				{t("transferCommitted")}
			</p>
		);

	return (
		<article aria-busy={busy} className="space-y-3 text-sm">
			<p className="text-white/75">
				{t(isSource ? "transferSource" : "transferDestination")}
			</p>
			<p className="break-all text-white/75">
				{t(isSource ? "transferDestinationAccount" : "transferSourceAccount")}
				{" · "}
				{isSource ? item.destinationAccountId : item.sourceAccountId}
			</p>
			<div className="flex flex-wrap gap-2">
				{stage && (
					<button
						type="button"
						disabled={busy}
						className={actionStyle}
						aria-expanded={confirmStage}
						onClick={() => setConfirmStage((open) => !open)}
					>
						{t("transferStageDevice")}
					</button>
				)}
				<button
					type="button"
					disabled={busy}
					className={actionStyle}
					onClick={loadReview}
				>
					{t("transferReview")}
				</button>
			</div>
			{stage && confirmStage && (
				<div
					role="group"
					aria-label={t("transferStageReview")}
					className="space-y-2 rounded-lg bg-white/5 p-3"
				>
					<p className="text-white/75">{t("transferStageConsequences")}</p>
					<div className="flex flex-wrap gap-2">
						<button
							type="button"
							disabled={busy}
							className={actionStyle}
							onClick={() => {
								setConfirmStage(false);
								void run(async (signal) => {
									const result = await stage(item.operationId);
									if (!signal.aborted && result?.state === "staged") {
										setNotice({ key: "transferDeviceStaged" });
									}
								});
							}}
						>
							{t("transferStageConfirm")}
						</button>
						<button
							type="button"
							className={actionStyle}
							onClick={() => setConfirmStage(false)}
						>
							{t("cancel")}
						</button>
					</div>
				</div>
			)}
			{review && (
				<>
					<div className="space-y-2 rounded-lg bg-white/5 p-3">
						<p>{t("transferConsequences")}</p>
						<p>
							{t(
								review.serverChanges.history === "transfer"
									? "transferHistoryMoves"
									: "transferHistorySeparate",
							)}
						</p>
						<dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-white/75">
							{Object.entries(recordLabels).map(([key, label]) => {
								const count = review.serverChanges.sourceRecords[key];
								return typeof count === "number" && count > 0 ? (
									<div key={key} className="contents">
										<dt>{t(label)}</dt>
										<dd>{count}</dd>
									</div>
								) : null;
							})}
						</dl>
						<details>
							<summary className="cursor-pointer">{t("transferDeviceReview")}</summary>
							<dl className="break-all text-white/75">
								<dt>{t("transferSourceAccount")}</dt>
								<dd>{review.sourceAccountId}</dd>
								<dt>{t("transferDestinationAccount")}</dt>
								<dd>{review.destinationAccountId}</dd>
							</dl>
							<p>
								{t("transferStagedDeviceCount")}{" "}
								{Object.keys(review.deviceChanges).length}
							</p>
							<ul>
								{Object.entries(review.collisionChoices.native).flatMap(
									([device, choices]) =>
										Object.entries(choices).map(([media, choice]) => (
											<li key={JSON.stringify([device, media])} className="break-all">
												{media} ·{" "}
												{t(
													choice === "keep-source"
														? "transferKeepSource"
														: "transferKeepDestination",
												)}
											</li>
										)),
								)}
							</ul>
						</details>
					</div>
					<form onSubmit={approve} className="space-y-2">
						<label className="block">
							{t("currentPassword")}
							<input
								name="currentPassword"
								type="password"
								autoComplete="current-password"
								required
								disabled={busy}
								className="mt-1 block min-h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-white"
							/>
						</label>
						<button type="submit" disabled={busy} className={actionStyle}>
							{t("transferApprove")}
						</button>
					</form>
					{isSource && approved && (
						<div className="space-y-2">
							<label className="flex items-start gap-2">
								<input
									type="checkbox"
									checked={confirm}
									disabled={busy}
									onChange={(event) => setConfirm(event.currentTarget.checked)}
								/>
								{t("transferConfirm")}
							</label>
							<button
								type="button"
								className={actionStyle}
								onClick={commit}
								disabled={busy || !confirm}
							>
								{t("transferCommit")}
							</button>
						</div>
					)}
				</>
			)}
			{notice && (
				<p
					role={notice.error ? "alert" : "status"}
					className={notice.error ? "text-red-300" : "text-white/75"}
				>
					{t(notice.key)}
				</p>
			)}
		</article>
	);
}
