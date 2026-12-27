"use client";

import { useState } from "react";
import Link from "next/link";
import { AuthCard } from "@/components/account/auth-card";
import { ChangeServerLink } from "@/components/desktop/change-server-link";
import { useProgress } from "@/components/status/progress-indicator";
import { useI18n } from "@/lib/i18n";
import { DesktopScopeClearError } from "@/lib/explicit-sign-in";

export function LoginPage({
	onLogin,
	showDownloads = false,
}: {
	onLogin: (username: string, password: string) => Promise<void>;
	showDownloads?: boolean;
}) {
	const { start } = useProgress();
	const { t } = useI18n();
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [submitting, setSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const submit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (submitting) return;

		setSubmitting(true);
		setError(null);
		const finishProgress = start();
		try {
			await onLogin(username.trim(), password);
		} catch (error) {
			setError(
				t(
					error instanceof DesktopScopeClearError
						? "desktopSignInStorageFailed"
						: "loginFailed",
				),
			);
		} finally {
			finishProgress();
			setSubmitting(false);
		}
	};

	return (
		<AuthCard onSubmit={submit} title={t("welcome")}>
			<p className="mt-2 text-sm leading-6 text-white/40">
				{t("loginDescription")}
			</p>
			<label className="mt-7 block text-xs font-semibold uppercase tracking-[0.14em] text-white/35">
				{t("username")}
			</label>
			<input
				value={username}
				onChange={(event) => setUsername(event.target.value)}
				className="mt-2 h-11 w-full rounded-md border border-white/10 bg-white/[0.06] px-3 text-sm text-white outline-none transition focus:border-violet-400/70"
				autoComplete="username"
				required
			/>
			<label className="mt-4 block text-xs font-semibold uppercase tracking-[0.14em] text-white/35">
				{t("password")}
			</label>
			<input
				value={password}
				onChange={(event) => setPassword(event.target.value)}
				type="password"
				className="mt-2 h-11 w-full rounded-md border border-white/10 bg-white/[0.06] px-3 text-sm text-white outline-none transition focus:border-violet-400/70"
				autoComplete="current-password"
				required
			/>
			{error && (
				<p role="alert" className="mt-4 text-sm text-red-300">
					{error}
				</p>
			)}
			<button
				type="submit"
				disabled={submitting}
				className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-white text-xs font-bold uppercase tracking-[0.12em] text-black shadow-lg shadow-black/30 transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
			>
				{t("login")}
			</button>
			{showDownloads && (
				<Link
					href="/downloads"
					className="mt-3 flex min-h-10 items-center justify-center rounded-md text-sm text-white/65 hover:text-white"
				>
					{t("downloads")}
				</Link>
			)}
			<ChangeServerLink className="mt-3 flex min-h-10 items-center justify-center rounded-md text-sm text-white/65 hover:text-white" />
		</AuthCard>
	);
}
