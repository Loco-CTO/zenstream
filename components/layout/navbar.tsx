"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
	LogOut,
	Search,
	Server,
	Settings,
	ShieldCheck,
	Sparkles,
	WifiOff,
	X,
} from "lucide-react";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import { UserAvatar } from "@/components/account/user-avatar";
import { SearchOverlay } from "@/components/layout/search-overlay";
import { NotificationMenu } from "@/components/notifications/notification-menu";
import { SyncplayGroupMenu } from "@/components/syncplay/group-menu";
import { useI18n } from "@/lib/i18n";
import { getLumiModels } from "@/lib/lumi";
import type { AuthSession } from "@/lib/session";

export function Navbar({
	displayName,
	userId,
	avatarVersion = null,
	onLogout,
	session,
	localMode = false,
}: {
	displayName: string;
	userId: string;
	avatarVersion?: string | null;
	onLogout: () => void;
	session?: AuthSession;
	localMode?: boolean;
}) {
	const { t } = useI18n();
	const desktop = useDesktopDownloads();
	const pathname = usePathname();
	const router = useRouter();
	const searchParams = useSearchParams();
	const isSearchPage = pathname === "/search";
	const routeSearchQuery = isSearchPage ? (searchParams.get("q") ?? "") : "";
	const currentQuery = searchParams.toString();
	const lumiReturnTo =
		pathname && pathname !== "/lumi"
			? `${pathname}${currentQuery ? `?${currentQuery}` : ""}`
			: "/";
	const lumiHref = `/lumi?returnTo=${encodeURIComponent(lumiReturnTo)}`;
	const [searchOpen, setSearchOpen] = useState(false);
	const searchTriggerRef = useRef<HTMLButtonElement>(null);
	const [profileOpen, setProfileOpen] = useState(false);
	const [lumiAvailability, setLumiAvailability] = useState<{
		token: string;
		available: boolean;
	} | null>(null);
	const profileRef = useRef<HTMLDivElement>(null);
	const profileTriggerRef = useRef<HTMLButtonElement>(null);
	const lumiAvailable =
		session !== undefined &&
		lumiAvailability?.token === session.token &&
		lumiAvailability.available;

	const submitSearch = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const value = String(
			new FormData(event.currentTarget).get("query") ?? "",
		).trim();
		if (value === routeSearchQuery.trim()) {
			event.currentTarget.reset();
			return;
		}
		router.push(value ? `/search?q=${encodeURIComponent(value)}` : "/search");
	};

	const clearSearch = () => {
		router.push("/search");
	};

	useEffect(() => {
		if (!session || !profileOpen || localMode) return undefined;

		let active = true;
		let request: AbortController | null = null;
		const checkLumiAvailability = () => {
			request?.abort();
			const controller = new AbortController();
			request = controller;
			getLumiModels(session, controller.signal)
				.then(({ models }) => {
					if (active && !controller.signal.aborted) {
						setLumiAvailability({
							token: session.token,
							available: Array.isArray(models) && models.length > 0,
						});
					}
				})
				.catch(() => {
					if (active && !controller.signal.aborted) {
						setLumiAvailability({ token: session.token, available: false });
					}
				});
		};

		checkLumiAvailability();
		const refreshWhenVisible = () => {
			if (document.visibilityState === "visible") checkLumiAvailability();
		};
		window.addEventListener("focus", checkLumiAvailability);
		document.addEventListener("visibilitychange", refreshWhenVisible);
		return () => {
			active = false;
			request?.abort();
			window.removeEventListener("focus", checkLumiAvailability);
			document.removeEventListener("visibilitychange", refreshWhenVisible);
		};
	}, [localMode, profileOpen, session]);

	useEffect(() => {
		if (!profileOpen) return;
		const closeOnOutsidePointer = (event: PointerEvent) => {
			if (!profileRef.current?.contains(event.target as Node))
				setProfileOpen(false);
		};
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			setProfileOpen(false);
			profileTriggerRef.current?.focus();
		};
		document.addEventListener("pointerdown", closeOnOutsidePointer);
		document.addEventListener("keydown", closeOnEscape);
		return () => {
			document.removeEventListener("pointerdown", closeOnOutsidePointer);
			document.removeEventListener("keydown", closeOnEscape);
		};
	}, [profileOpen]);

	return (
		<>
			<nav className="zenstream-navbar absolute left-0 right-0 top-0 z-50 flex h-16 items-center gap-6 px-4 md:h-20 md:px-12">
				<div className="zenstream-navbar-row relative flex w-full items-center gap-8">
					<Link
						href="/"
						className="zenstream-navbar-brand flex shrink-0 items-center"
					>
						<Image
							src="/icon.png"
							alt="ZenStream"
							width={40}
							height={40}
							loading="eager"
							className="h-9 w-9 object-contain md:h-10 md:w-10"
						/>
					</Link>
					<div className="zenstream-navbar-links hidden shrink-0 items-center gap-1 md:flex">
						{
							<>
								{" "}
								<Link
									className={`rounded px-3 py-1.5 text-sm font-medium tracking-wide ${pathname === "/" ? "text-white" : "text-white/35 hover:text-white/70"}`}
									href="/"
								>
									{t("home")}
								</Link>
								<Link
									href="/library"
									data-prefetch-media
									className={`rounded px-3 py-1.5 text-sm font-medium tracking-wide ${pathname === "/library" ? "text-white" : "text-white/35 hover:text-white/70"}`}
								>
									{t("library")}
								</Link>
							</>
						}
						{desktop && (
							<Link
								href="/downloads"
								aria-current={pathname === "/downloads" ? "page" : undefined}
								className={`rounded px-3 py-1.5 text-sm font-medium tracking-wide ${pathname === "/downloads" ? "text-white" : "text-white/35 hover:text-white/70"}`}
							>
								{t("downloads")}
							</Link>
						)}
						<Link
							href="/my-lists"
							className={`rounded px-3 py-1.5 text-sm font-medium tracking-wide ${pathname === "/my-lists" || pathname === "/favorites" || pathname.startsWith("/playlist/") || pathname.startsWith("/shared/playlist/") ? "text-white" : "text-white/35 hover:text-white/70"}`}
						>
							{t("myLists")}
						</Link>
						{localMode ? (
							<span
								role="link"
								aria-disabled="true"
								className="rounded px-3 py-1.5 text-sm font-medium tracking-wide text-white/25"
							>
								{t("calendar")}
							</span>
						) : (
							<Link
								href="/calendar"
								className={`rounded px-3 py-1.5 text-sm font-medium tracking-wide ${pathname === "/calendar" ? "text-white" : "text-white/35 hover:text-white/70"}`}
							>
								{t("calendar")}
							</Link>
						)}
					</div>
					{isSearchPage && (
						<form
							key={routeSearchQuery}
							onSubmit={submitSearch}
							className="absolute left-0 right-0 top-14 z-10 xl:static xl:min-w-0 xl:max-w-[38rem] xl:flex-[1_1_19rem]"
						>
							<div className="flex h-11 w-full items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-4 shadow-2xl shadow-black/25 backdrop-blur-xl focus-within:border-violet-400/40 md:max-w-[38rem]">
								<Search className="h-[17px] w-[17px] shrink-0 icon-muted" />
								<input
									name="query"
									defaultValue={routeSearchQuery}
									placeholder={t("searchPlaceholder")}
									className="min-w-0 flex-1 bg-transparent text-sm font-medium text-white outline-none placeholder:text-white/25"
									aria-label={t("search")}
								/>
								{routeSearchQuery && (
									<button
										type="button"
										aria-label={t("close")}
										onClick={clearSearch}
										className="shrink-0 text-white/35 transition hover:text-white/75"
									>
										<X className="h-4 w-4 icon-muted" />
									</button>
								)}
							</div>
						</form>
					)}
					<div className="flex-1" />
					{desktop?.snapshot?.offline && (
						<button
							type="button"
							className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1.5 text-xs text-white/75 hover:text-white"
							aria-live="polite"
							aria-label={t("downloadOffline") + " · " + t("downloadGoOnline")}
							title={t("downloadGoOnline")}
							onClick={() =>
								void desktop.api
									.offline(false)
									.catch(() => desktop.notify("downloadReconnectFailed", true))
							}
						>
							<WifiOff className="size-4" aria-hidden="true" />
							<span className="hidden md:inline">{t("downloadOffline")}</span>
							<span className="hidden lg:inline">
								{desktop.snapshot.reconnectIssue
									? t(
											desktop.snapshot.reconnectIssue === "authentication"
												? "downloadSessionRequired"
												: desktop.snapshot.reconnectIssue === "identity"
													? "downloadIdentityChanged"
													: "downloadReconnectFailed",
										)
									: desktop.snapshot.serverAvailable
										? t("downloadReachable")
										: null}
							</span>
							<span className="hidden text-violet-200 sm:inline">
								{t("downloadGoOnline")}
							</span>
						</button>
					)}
					<div
						data-testid="header-actions"
						className="flex shrink-0 items-center gap-2 sm:gap-3"
					>
						<SyncplayGroupMenu
							userId={userId}
							avatarVersion={avatarVersion}
							disabled={localMode}
						/>
						<NotificationMenu
							displayPath={pathname}
							session={localMode ? undefined : session}
							disabled={localMode}
						/>
						<button
							ref={searchTriggerRef}
							type="button"
							aria-label={t("search")}
							aria-haspopup={session ? "dialog" : undefined}
							onClick={() => {
								setProfileOpen(false);
								if (session) setSearchOpen(true);
								else router.push("/search");
							}}
							className="flex h-11 w-11 items-center justify-center rounded-full text-white/40 transition hover:bg-white/10 hover:text-white"
						>
							<Search className="h-[22px] w-[22px] icon-muted" />
						</button>
						<div ref={profileRef} className="relative">
							<button
								ref={profileTriggerRef}
								type="button"
								aria-label={t("profile")}
								aria-expanded={profileOpen}
								onClick={() => {
									const opening = !profileOpen;
									if (opening) setLumiAvailability(null);
									setProfileOpen(opening);
								}}
								className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-white/8 text-white/70 transition hover:border-violet-400/60"
							>
								<UserAvatar
									key={userId}
									displayName={displayName}
									userId={userId}
									avatarVersion={avatarVersion}
									containerClassName="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white/8"
									fallbackClassName="text-sm font-semibold text-white"
								/>
							</button>
							{profileOpen && (
								<div
									data-testid="profile-popup"
									className="absolute right-0 top-full z-[90] mt-2 max-h-[min(70dvh,calc(100dvh-5rem))] w-56 overflow-y-auto overscroll-contain rounded-xl border border-white/10 bg-black/25 shadow-2xl shadow-black/40 backdrop-blur-xl"
								>
									<div className="border-b border-white/10 bg-white/[0.03] px-4 py-3">
										<p className="truncate text-xs font-semibold text-white">
											{displayName}
										</p>
									</div>
									{desktop?.api.serverAddress && (
										<Link
											href="/connect"
											onClick={() => setProfileOpen(false)}
											className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs text-white/75 transition hover:bg-white/[0.06] hover:text-white"
										>
											<Server className="size-3.5 icon-muted" />{" "}
											{t("downloadChangeServer")}
										</Link>
									)}
									{desktop?.snapshot?.profile && !localMode && (
										<button
											type="button"
											className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs text-white/75 transition hover:bg-white/[0.06] hover:text-white"
											onClick={async () => {
												try {
													await desktop.api.offline(true);
													setProfileOpen(false);
												} catch {
													desktop.notify("downloadOfflineFailed", true);
												}
											}}
										>
											<WifiOff className="size-3.5 icon-muted" /> {t("downloadGoOffline")}
										</button>
									)}
									{!localMode && (
										<Link
											href="/settings"
											onClick={() => setProfileOpen(false)}
											className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs text-white/70 transition hover:bg-white/[0.06] hover:text-white"
										>
											<Settings className="h-3.5 w-3.5 icon-muted" />
											{t("settings")}
										</Link>
									)}
									{!localMode && !desktop && session?.canAdminister === true && (
										<a
											href="/admin/"
											onClick={() => setProfileOpen(false)}
											className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs text-white/70 transition hover:bg-white/[0.06] hover:text-white"
										>
											<ShieldCheck className="size-3.5 icon-muted" aria-hidden="true" />
											{t("adminDashboard")}
										</a>
									)}
									{lumiAvailable && (
										<Link
											href={lumiHref}
											onClick={() => setProfileOpen(false)}
											className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs text-white/70 transition hover:bg-white/[0.06] hover:text-white"
										>
											<Sparkles
												className="h-3.5 w-3.5 shrink-0"
												color="url(#lumi-profile-menu-gradient)"
												aria-hidden="true"
											>
												<defs>
													<linearGradient
														id="lumi-profile-menu-gradient"
														x1="0"
														y1="0"
														x2="1"
														y2="1"
													>
														<stop offset="0%" stopColor="#c4b5fd" />
														<stop offset="55%" stopColor="#e879f9" />
														<stop offset="100%" stopColor="#7dd3fc" />
													</linearGradient>
												</defs>
											</Sparkles>
											<span className="min-w-0 flex-1">
												<span className="flex items-center justify-between gap-2">
													<span className="bg-gradient-to-r from-violet-300 via-fuchsia-200 to-sky-300 bg-clip-text text-transparent">
														{t("lumiHeading")}
													</span>
													<span className="shrink-0 rounded bg-violet-400/15 px-1.5 py-0.5 font-semibold uppercase tracking-wide text-violet-200">
														{t("lumiExperimental")}
													</span>
												</span>
											</span>
										</Link>
									)}
									<button
										onClick={onLogout}
										className="flex w-full items-center gap-2.5 border-t border-white/[0.06] px-4 py-3 text-left text-xs text-red-300/80 transition hover:bg-red-500/10 hover:text-red-300"
									>
										<LogOut className="h-3.5 w-3.5" />
										{t("logout")}
									</button>
								</div>
							)}
						</div>
					</div>
				</div>
			</nav>
			{searchOpen && session && (
				<SearchOverlay
					currentQuery={routeSearchQuery}
					session={session}
					onClose={() => setSearchOpen(false)}
					returnFocusRef={searchTriggerRef}
				/>
			)}
		</>
	);
}
