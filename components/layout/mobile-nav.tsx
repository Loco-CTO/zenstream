"use client";

import Link from "next/link";
import {
	CalendarDays,
	Download,
	Home,
	LayoutGrid,
	Library,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";

export function MobileNav() {
	const { t } = useI18n();
	const pathname = usePathname();
	const desktop = useDesktopDownloads();
	return (
		<nav className="zenstream-mobile-nav fixed bottom-0 left-0 right-0 z-50 flex h-[calc(4rem+env(safe-area-inset-bottom))] items-center justify-around border-t border-white/5 bg-black/65 pb-[env(safe-area-inset-bottom)] backdrop-blur-2xl md:hidden">
			<Link
				href="/"
				className={`flex min-w-0 flex-1 flex-col items-center gap-1 px-0.5 py-2 ${pathname === "/" ? "text-violet-400" : "text-white/30"}`}
			>
				<Home
					className={`h-5 w-5 ${pathname === "/" ? "text-violet-400" : "icon-muted"}`}
				/>
				<span className="text-xs font-medium uppercase tracking-[0.12em]">
					{t("home")}
				</span>
			</Link>
			<Link
				href="/library"
				data-prefetch-media
				className={`flex min-w-0 flex-1 flex-col items-center gap-1 px-0.5 py-2 ${pathname === "/library" ? "text-violet-400" : "text-white/30"}`}
			>
				<Library
					className={`h-5 w-5 ${pathname === "/library" ? "text-violet-400" : "icon-muted"}`}
				/>
				<span className="text-xs font-medium uppercase tracking-[0.12em]">
					{t("library")}
				</span>
			</Link>
			{desktop && (
				<Link
					href="/downloads"
					aria-current={pathname === "/downloads" ? "page" : undefined}
					className={`flex min-w-0 flex-1 flex-col items-center gap-1 px-0.5 py-2 ${pathname === "/downloads" ? "text-violet-400" : "text-white/30"}`}
				>
					<Download
						className={`size-5 ${pathname === "/downloads" ? "text-violet-400" : "icon-muted"}`}
						aria-hidden="true"
					/>
					<span className="text-xs font-medium uppercase tracking-[0.12em]">
						{t("downloads")}
					</span>
				</Link>
			)}
			<Link
				href="/my-lists"
				className={`flex min-w-0 flex-1 flex-col items-center gap-1 px-0.5 py-2 ${pathname === "/my-lists" || pathname === "/favorites" || pathname.startsWith("/playlist/") || pathname.startsWith("/shared/playlist/") ? "text-violet-400" : "text-white/30"}`}
			>
				<LayoutGrid
					className={`h-5 w-5 ${pathname === "/my-lists" || pathname === "/favorites" || pathname.startsWith("/playlist/") || pathname.startsWith("/shared/playlist/") ? "text-violet-400" : "icon-muted"}`}
				/>
				<span className="text-xs font-medium uppercase tracking-[0.12em]">
					{t("myLists")}
				</span>
			</Link>
			<Link
				href="/calendar"
				className={`flex min-w-0 flex-1 flex-col items-center gap-1 px-0.5 py-2 ${pathname === "/calendar" ? "text-violet-400" : "text-white/30"}`}
			>
				<CalendarDays
					className={`h-5 w-5 ${pathname === "/calendar" ? "text-violet-400" : "icon-muted"}`}
				/>
				<span className="text-xs font-medium uppercase tracking-[0.12em]">
					{t("calendar")}
				</span>
			</Link>
		</nav>
	);
}
