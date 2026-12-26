"use client";

import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";

export function DesktopWindowTitlebar() {
	const pathname = usePathname();
	const { t } = useI18n();
	return (
		<div className="zenstream-window-titlebar" aria-hidden="true">
			<div className="zenstream-window-drag">
				<span>
					{pathname === "/connect" ? t("serverSetupWindowTitle") : "ZenStream"}
				</span>
			</div>
		</div>
	);
}
