"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";

export function ChangeServerLink({ className }: { className?: string }) {
	const { t } = useI18n();
	const desktop = useDesktopDownloads();
	if (!desktop?.api.serverAddress) return null;
	return (
		<Link
			href="/connect"
			className={
				className ??
				"inline-flex min-h-10 items-center rounded-md px-3 text-sm font-medium text-white/60 transition hover:text-white"
			}
		>
			{t("downloadChangeServer")}
		</Link>
	);
}
