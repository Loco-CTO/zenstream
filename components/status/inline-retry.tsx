"use client";

import { useI18n } from "@/lib/i18n";

export function InlineRetry({
	message,
	onRetry,
}: {
	message: string;
	onRetry: () => void;
}) {
	const { t } = useI18n();
	return (
		<div
			role="alert"
			className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 py-3 text-sm text-white/65"
		>
			<p>{message}</p>
			<button
				type="button"
				className="min-h-8 rounded-md border border-white/15 px-3 text-xs font-semibold text-white/85 hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2"
				onClick={onRetry}
			>
				{t("retry")}
			</button>
		</div>
	);
}
