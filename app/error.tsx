"use client";

import { ErrorPage } from "@/components/status/error-page";

export default function Error({ reset }: { reset: () => void }) {
	return (
		<ErrorPage
			titleKey="unexpectedErrorTitle"
			onRetry={reset}
			messageKey="unexpectedErrorMessage"
		/>
	);
}
