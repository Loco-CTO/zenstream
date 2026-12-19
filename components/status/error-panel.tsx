"use client";

import type { ReactNode } from "react";
import { ErrorContent } from "@/components/status/error-content";
import { type TranslationKey, useI18n } from "@/lib/i18n";

export function ErrorPanel({
	title,
	titleKey,
	message,
	messageKey,
	onRetry,
	action,
	variant,
	kind,
}: {
	title?: string;
	titleKey?: TranslationKey;
	message?: string | null;
	messageKey?: TranslationKey;
	onRetry: () => void;
	action?: ReactNode;
	variant?: "page" | "section";
	kind?: "server-unavailable" | "not-found";
}) {
	const { t } = useI18n();
	return (
		<ErrorContent
			title={title ?? t(titleKey ?? "libraryLoadFailed")}
			message={messageKey ? t(messageKey) : message}
			onRetry={onRetry}
			action={action}
			variant={variant}
			kind={kind}
		/>
	);
}
