"use client";

import { ErrorContent } from "@/components/status/error-content";
import { I18nProvider, useI18n } from "@/lib/i18n";
import "./globals.css";

export default function GlobalError({ reset }: { reset: () => void }) {
	return (
		<html lang="en" className="dark">
			<body>
				<I18nProvider locale="en">
					<GlobalErrorContent onRetry={reset} />
				</I18nProvider>
			</body>
		</html>
	);
}

function GlobalErrorContent({ onRetry }: { onRetry: () => void }) {
	const { t } = useI18n();

	return (
		<main className="min-h-svh bg-background">
			<ErrorContent
				title={t("unexpectedErrorTitle")}
				message={t("unexpectedErrorMessage")}
				onRetry={onRetry}
			/>
		</main>
	);
}
