"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { PrimaryActionButton } from "@/components/ui/primary-action-button";
import { useI18n } from "@/lib/i18n";
import {
	StatusIllustration,
	type StatusIllustrationKind,
} from "./status-illustration";

function subscribeToConnection(listener: () => void) {
	window.addEventListener("online", listener);
	window.addEventListener("offline", listener);
	return () => {
		window.removeEventListener("online", listener);
		window.removeEventListener("offline", listener);
	};
}

export function ErrorContent({
	kind = "server-unavailable",
	statusCode,
	title,
	message,
	action,
	onRetry,
	retryLabel,
	variant = "page",
	className = "",
}: {
	kind?: StatusIllustrationKind;
	statusCode?: string;
	title: string;
	message?: string | null;
	action?: ReactNode;
	onRetry?: () => void;
	retryLabel?: string;
	variant?: "page" | "section" | "player" | "inline";
	className?: string;
}) {
	const { t } = useI18n();
	const offline = useSyncExternalStore(
		subscribeToConnection,
		() => !navigator.onLine,
		() => false,
	);
	const showOffline = offline && kind === "server-unavailable";
	const compact = variant === "inline";
	const player = variant === "player";
	const page = variant === "page";
	const isError = kind !== "no-results" && kind !== "empty-watchlist";
	const Heading = page ? "h1" : "h2";

	return (
		<section
			role={isError ? "alert" : undefined}
			className={`relative flex flex-col items-center justify-center px-4 text-center text-foreground ${
				page
					? "min-h-svh py-24"
					: compact
						? "py-4"
						: player
							? "max-h-full overflow-auto py-3"
							: "min-h-[min(55svh,26rem)] py-8"
			} ${className}`}
		>
			<StatusIllustration
				kind={showOffline ? "offline" : kind}
				className={`h-auto max-w-full shrink-0 ${
					compact ? "w-24" : player ? "w-[clamp(5rem,21vh,10rem)]" : "w-48 sm:w-56"
				}`}
			/>
			{statusCode && <p className="mt-1 text-sm text-white/60">{statusCode}</p>}
			<Heading
				className={`mt-2 max-w-xl break-words font-bold leading-tight ${
					page
						? "text-3xl sm:text-4xl md:text-5xl"
						: compact
							? "text-base"
							: player
								? "text-lg"
								: "text-2xl"
				}`}
			>
				{showOffline ? t("connectionOfflineTitle") : title}
			</Heading>
			{(showOffline || (message && message !== title)) && (
				<p className="mt-2 max-w-md break-words text-sm leading-relaxed text-white/70">
					{showOffline ? t("connectionOfflineMessage") : message}
				</p>
			)}
			{(action || onRetry) && (
				<div className="mt-4 flex flex-wrap items-center justify-center gap-2">
					{onRetry && (
						<PrimaryActionButton type="button" onClick={onRetry}>
							<RotateCcw aria-hidden="true" className="h-4 w-4" />
							{retryLabel ?? t("retry")}
						</PrimaryActionButton>
					)}
					{action}
				</div>
			)}
		</section>
	);
}
