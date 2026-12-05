"use client";

import { ErrorContent } from "@/components/status/error-content";
import { type TranslationKey, useI18n } from "@/lib/i18n";

export function ErrorPanel({
	title,
	titleKey,
	message,
	messageKey,
	onRetry,
	variant,
	kind,
}: {
	title?: string;
	titleKey?: TranslationKey;
	message?: string | null;
	messageKey?: TranslationKey;
	onRetry: () => void;
	variant?: "page" | "section" | "inline";
	kind?: "server-unavailable" | "not-found";
}) {
	const { t } = useI18n();
	return (
		<ErrorContent
			title={title ?? t(titleKey ?? "libraryLoadFailed")}
			message={messageKey ? t(messageKey) : message}
			onRetry={onRetry}
			variant={variant}
			kind={kind}
		/>
	);
}
