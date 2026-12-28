"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
	ChevronLeft,
	ChevronRight,
	Copy,
	GripVertical,
	LogOut,
} from "lucide-react";
import { useI18n, type Locale } from "@/lib/i18n";
import {
	downloadSettingsHref,
	downloadSize as size,
	type DownloadQuality,
} from "@/lib/desktop-downloads";
import { Dropdown } from "@/components/ui/dropdown";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import type {
	DesktopAppScaling,
	DesktopAppScaleSnapshot,
	DesktopDiagnosticsState,
	DesktopPreferences,
	DesktopUpdatePreferences,
} from "@/lib/desktop-downloads";
import { Toggle } from "@/components/ui/toggle";
import { AvatarEditModal } from "@/components/account/avatar-edit-modal";
import { AccountTransfers } from "@/components/account/account-transfers";
import { ChangePasswordModal } from "@/components/account/change-password-modal";
import { ClearWatchHistoryModal } from "@/components/account/clear-watch-history-modal";
import { UserAvatar } from "@/components/account/user-avatar";
import { useSubtitlePreferences } from "@/components/subtitle-preferences-provider";
import { usePlaybackBehaviorPreferences } from "@/components/playback-behavior-preferences-provider";
import { useHomeLayoutPreferences } from "@/components/home-layout-preferences-provider";
import { useAudioRowReorder } from "@/components/audio/use-audio-row-reorder";
import {
	SUBTITLE_FONT_STACKS,
	subtitleOuterShadow,
} from "@/lib/subtitle-preferences";
import { fetchOrchestratorVersion, zenstreamVersion } from "@/lib/version";
import type { AuthSession } from "@/lib/session";
import type {
	MetadataLanguagePreference,
	PlaybackPreference,
} from "@/lib/preferences";
import { fetchHomeData, type HomeData } from "@/lib/media-api";
import { getHomeCarouselSections, orderHomeSections } from "@/lib/home-layout";
import { useAccountServerAvailability } from "@/lib/use-account-server-availability";

type SettingsPageProps = {
	displayName: string;
	userId: string;
	session?: AuthSession;
	avatarVersion?: string | null;
	onAvatarVersionChange?: (avatarVersion: string | null) => void;
	locale: Locale;
	onLocaleChange: (locale: Locale) => Promise<void>;
	metadataLanguages?: string[];
	metadataLanguage?: MetadataLanguagePreference;
	onMetadataLanguageChange?: (language: string | null) => Promise<void>;
	playbackPreference?: PlaybackPreference;
	onPlaybackPreferenceChange?: (
		field: "audioLanguage" | "subtitleLanguage",
		value: string | null,
	) => Promise<void>;
	onPlaybackPreferenceLoad?: () => void;
	watchHistoryEnabled?: boolean;
	onWatchHistoryChange?: (enabled: boolean) => Promise<void>;
	onClearWatchHistory?: () => Promise<void>;
	onPasswordChanged?: () => void;
	onLogout: () => void;
};

type SettingsSectionName =
	| "root"
	| "account"
	| "home"
	| "appearance"
	| "playback"
	| "subtitles"
	| "privacy"
	| "desktop"
	| "versions";

export function SettingsPage({
	displayName,
	userId,
	session,
	avatarVersion = null,
	onAvatarVersionChange = () => undefined,
	locale,
	onLocaleChange,
	metadataLanguages = ["en"],
	metadataLanguage = { mode: "auto", language: "en" },
	onMetadataLanguageChange = async () => undefined,
	playbackPreference = {
		audioLanguage: null,
		subtitleLanguage: null,
		audioLanguages: [],
		subtitleLanguages: [],
	},
	onPlaybackPreferenceChange = async () => undefined,
	onPlaybackPreferenceLoad = () => undefined,
	watchHistoryEnabled = true,
	onWatchHistoryChange = async () => undefined,
	onClearWatchHistory = async () => undefined,
	onPasswordChanged = () => undefined,
	onLogout,
}: SettingsPageProps) {
	const router = useRouter();
	const { t } = useI18n();
	const desktop = useDesktopDownloads();
	const desktopApi = desktop?.api;
	const { available: accountAvailable, isAvailable } =
		useAccountServerAvailability(
			session,
			!desktop ||
				Boolean(
					desktop.snapshot?.connected &&
					!desktop.snapshot.offline &&
					!desktop.snapshot.unavailable &&
					desktop.snapshot.serverAvailable !== false,
				),
		);
	const desktopScaling = desktopApi?.appScaling;
	const build = desktopApi?.build;
	const appearanceTitle = t(desktopScaling ? "settingsDisplay" : "appearance");
	const {
		style,
		update: updateSubtitleStyle,
		error: subtitleError,
	} = useSubtitlePreferences();
	const {
		initialVideoAutoQuality,
		setInitialVideoAutoQuality,
		continueVideoInMiniPlayer,
		setContinueVideoInMiniPlayer,
		autoplayNextEpisode,
		autoplayBrowse,
		useHeroTrailer,
		musicDataSaver,
		setMusicDataSaver,
		setAutoplayNextEpisode,
		setAutoplayBrowse,
		setUseHeroTrailer,
	} = usePlaybackBehaviorPreferences();
	const [localeError, setLocaleError] = useState(false);
	const [metadataLanguageError, setMetadataLanguageError] = useState(false);
	const [watchHistoryError, setWatchHistoryError] = useState(false);
	const [subtitlePreview, setSubtitlePreview] = useState(false);
	const [section, setSection] = useState<SettingsSectionName>("root");
	const [avatarModalOpen, setAvatarModalOpen] = useState(false);
	const [passwordModalOpen, setPasswordModalOpen] = useState(false);
	const [clearHistoryModalOpen, setClearHistoryModalOpen] = useState(false);
	const [orchestratorVersion, setOrchestratorVersion] = useState<string | null>(
		null,
	);
	const playbackPreferenceRef = useRef(playbackPreference);

	useEffect(() => {
		playbackPreferenceRef.current = playbackPreference;
	}, [playbackPreference]);

	useEffect(() => {
		void fetchOrchestratorVersion().then(setOrchestratorVersion);
	}, []);

	const changeLocale = async (nextLocale: Locale) => {
		if (!isAvailable()) return;
		setLocaleError(false);
		try {
			await onLocaleChange(nextLocale);
		} catch {
			setLocaleError(true);
		}
	};

	const changeMetadataLanguage = async (value: string) => {
		if (!isAvailable()) return;
		setMetadataLanguageError(false);
		try {
			await onMetadataLanguageChange(value === "auto" ? null : value);
		} catch {
			setMetadataLanguageError(true);
		}
	};

	const changePlaybackPreference = async (
		field: "audioLanguage" | "subtitleLanguage",
		value: string,
	) => {
		if (!isAvailable()) return;
		const nextValue =
			value === "auto"
				? null
				: value === "off" && field === "subtitleLanguage"
					? "off"
					: value;
		playbackPreferenceRef.current = {
			...playbackPreferenceRef.current,
			[field]: nextValue,
		};
		try {
			await onPlaybackPreferenceChange(field, nextValue);
		} catch {
			// The parent restores the last confirmed value and can surface its own error.
		}
	};

	const changeWatchHistory = async (enabled: boolean) => {
		if (!isAvailable()) return;
		setWatchHistoryError(false);
		try {
			await onWatchHistoryChange(enabled);
		} catch {
			setWatchHistoryError(true);
		}
	};

	const openSection = (nextSection: Exclude<SettingsSectionName, "root">) => {
		setSection(nextSection);
		if (nextSection === "playback") onPlaybackPreferenceLoad();
	};

	const goBack = () => {
		if (section !== "root") {
			setSection("root");
			return;
		}
		if (window.history.length > 1) {
			router.back();
			return;
		}
		router.push("/");
	};

	const avatarSession =
		session ??
		({ token: "", userId, username: displayName } satisfies AuthSession);

	return (
		<>
			<SettingsFrame
				goBack={goBack}
				title={
					section === "root"
						? t("settings")
						: section === "account"
							? t("account")
							: section === "home"
								? t("home")
								: section === "appearance"
									? appearanceTitle
									: section === "playback"
										? t("playback")
										: section === "subtitles"
											? t("subtitles")
											: section === "privacy"
												? t("privacyData")
												: section === "desktop"
													? t("desktopOptions")
													: t("versions")
				}
			>
				<SettingsContent>
					{!accountAvailable &&
						["account", "appearance", "playback", "privacy"].includes(section) && (
							<p role="status" className="px-4 py-3 text-sm text-white/65">
								{t("accountServerUnavailable")}
							</p>
						)}
					{section === "root" && (
						<SettingsIndex
							displayName={displayName}
							userId={userId}
							avatarVersion={avatarVersion}
							appearanceTitle={appearanceTitle}
							onOpenSection={openSection}
							onLogout={onLogout}
						/>
					)}

					{section === "account" && (
						<SettingsSection title={t("account")}>
							<div className="flex items-center gap-4 border-b border-white/5 px-4 py-4">
								<UserAvatar
									displayName={displayName}
									userId={userId}
									avatarVersion={avatarVersion}
								/>
								<p className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
									{displayName}
								</p>
								<button
									type="button"
									disabled={!accountAvailable}
									onClick={() => isAvailable() && setAvatarModalOpen(true)}
									className="text-xs font-medium text-violet-400 transition hover:text-violet-300 disabled:cursor-not-allowed disabled:opacity-40"
								>
									{t("edit")}
								</button>
							</div>
							<SettingsRow
								label={t("changePassword")}
								disabled={!accountAvailable}
								border={false}
								onClick={() => isAvailable() && setPasswordModalOpen(true)}
								right={<ChevronRight className="h-4 w-4 icon-muted" />}
							/>
							{session && accountAvailable && (
								<AccountTransfers
									key={session.userId}
									session={session}
									stage={desktopApi?.stageAccountTransfer}
								/>
							)}
						</SettingsSection>
					)}

					{section === "home" && (
						<SettingsSection title={t("home")}>
							<SettingsRow
								label={t("heroUseTrailer")}
								sub={t("heroUseTrailerDescription")}
								border={false}
								right={
									<Toggle
										label={t("heroUseTrailer")}
										checked={useHeroTrailer}
										onChange={setUseHeroTrailer}
									/>
								}
							/>
							<HomeSectionsEditor session={session} />
						</SettingsSection>
					)}

					{section === "appearance" && (
						<SettingsSection title={appearanceTitle}>
							<SettingsRow
								label={t("language")}
								sub={t("languageDescription")}
								border={false}
								right={
									<Dropdown
										aria-label={t("language")}
										disabled={!accountAvailable}
										value={locale}
										onChange={(value) => void changeLocale(value as Locale)}
										options={[
											{ value: "en", label: t("english") },
											{ value: "ja", label: t("japanese") },
										]}
									/>
								}
							/>
							{localeError && (
								<p
									role="alert"
									className="border-t border-white/5 px-4 py-3 text-xs text-red-300"
								>
									{t("localeSaveFailed")}
								</p>
							)}
							<SettingsRow
								label={t("preferredMetadataLanguage")}
								sub={t("preferredMetadataLanguageDescription")}
								border={Boolean(desktopScaling)}
								right={
									<Dropdown
										aria-label={t("preferredMetadataLanguage")}
										disabled={!accountAvailable}
										value={
											metadataLanguage.mode === "auto" ? "auto" : metadataLanguage.language
										}
										onChange={(value) => void changeMetadataLanguage(value)}
										options={[
											{ value: "auto", label: t("metadataLanguageAutomatic") },
											...metadataLanguages.map((value) => ({
												value,
												label:
													new Intl.DisplayNames([locale], { type: "language" }).of(value) ??
													value,
											})),
										]}
									/>
								}
							/>
							{metadataLanguageError && (
								<p
									role="alert"
									className="border-t border-white/5 px-4 py-3 text-xs text-red-300"
								>
									{t("metadataLanguageSaveFailed")}
								</p>
							)}
							{desktopScaling && <DesktopAppScalingRow scaling={desktopScaling} />}
						</SettingsSection>
					)}

					{section === "playback" && (
						<SettingsSection title={t("playback")}>
							<SettingsRow
								label={t("audioLanguage")}
								right={
									<SettingsSelect
										label={t("audioLanguage")}
										disabled={!accountAvailable}
										value={playbackPreference.audioLanguage ?? "auto"}
										options={[
											["auto", t("languageAutomatic")],
											...playbackPreference.audioLanguages.map(
												(option) => [option.value, option.label] as [string, string],
											),
										]}
										onChange={(value) =>
											void changePlaybackPreference("audioLanguage", value)
										}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleLanguage")}
								right={
									<SettingsSelect
										label={t("subtitleLanguage")}
										disabled={!accountAvailable}
										value={playbackPreference.subtitleLanguage ?? "auto"}
										options={[
											["auto", t("languageAutomatic")],
											...playbackPreference.subtitleLanguages.map(
												(option) => [option.value, option.label] as [string, string],
											),
											["off", t("off")],
										]}
										onChange={(value) =>
											void changePlaybackPreference("subtitleLanguage", value)
										}
									/>
								}
							/>
							<SettingsRow
								label={t("initialVideoAutoQuality")}
								sub={t("initialVideoAutoQualityDescription")}
								right={
									<Toggle
										label={t("initialVideoAutoQuality")}
										checked={initialVideoAutoQuality}
										onChange={setInitialVideoAutoQuality}
									/>
								}
							/>
							<SettingsRow
								label={t("leavingVideoPlayer")}
								right={
									<SettingsSelect
										label={t("leavingVideoPlayer")}
										value={continueVideoInMiniPlayer ? "mini" : "stop"}
										options={[
											["mini", t("continueInMiniPlayer")],
											["stop", t("stopPlayback")],
										]}
										onChange={(value) => setContinueVideoInMiniPlayer(value === "mini")}
									/>
								}
							/>
							<SettingsRow
								label={t("autoplayNextEpisode")}
								right={
									<Toggle
										label={t("autoplayNextEpisode")}
										checked={autoplayNextEpisode}
										onChange={setAutoplayNextEpisode}
									/>
								}
							/>
							<SettingsRow
								label={t("musicDataSaver")}
								sub={t("musicDataSaverDescription")}
								right={
									<Toggle
										label={t("musicDataSaver")}
										checked={musicDataSaver}
										onChange={setMusicDataSaver}
									/>
								}
							/>
							<SettingsRow
								label={t("autoplayBrowse")}
								sub={t("autoplayBrowseDescription")}
								border={false}
								right={
									<Toggle
										label={t("autoplayBrowse")}
										checked={autoplayBrowse}
										onChange={setAutoplayBrowse}
									/>
								}
							/>
						</SettingsSection>
					)}

					{section === "subtitles" && (
						<SettingsSection title={t("subtitles")}>
							<SettingsRow
								label={t("subtitleRenderer")}
								right={
									<SettingsSelect
										label={t("subtitleRenderer")}
										value={style.renderer}
										options={[
											["native", t("subtitleRendererNative")],
											["overlay", t("subtitleRendererOverlay")],
										]}
										onChange={(value) =>
											void updateSubtitleStyle({
												renderer: value as typeof style.renderer,
											})
										}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleFont")}
								right={
									<SettingsSelect
										label={t("subtitleFont")}
										value={style.fontFamily}
										options={[
											["sans", "Noto Sans"],
											["serif", "Serif"],
											["mono", "Monospace"],
										]}
										onChange={(value) =>
											void updateSubtitleStyle({
												fontFamily: value as typeof style.fontFamily,
											})
										}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleBold")}
								right={
									<Toggle
										label={t("subtitleBold")}
										checked={style.bold}
										onChange={(value) => void updateSubtitleStyle({ bold: value })}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitlePreview")}
								border={false}
								right={
									<Toggle
										label={t("subtitlePreview")}
										checked={subtitlePreview}
										onChange={setSubtitlePreview}
									/>
								}
							/>
							{subtitlePreview && (
								<div className="border-t border-white/5 bg-black/30 px-4 py-8 text-center">
									<span
										className="inline-block max-w-full"
										style={{
											color: style.fontColor,
											backgroundColor: hexToRgba(
												style.backgroundColor,
												style.backgroundOpacity,
											),
											fontFamily: SUBTITLE_FONT_STACKS[style.fontFamily],
											fontSize: `clamp(16px, ${style.textScale / 20}vh, 72px)`,
											fontWeight: style.bold ? 700 : 400,
											lineHeight: 1.15,
											padding: style.backgroundOpacity ? "0.08em 0.2em" : undefined,
											textShadow: subtitleOuterShadow(style.borderSize, style.borderColor),
										}}
									>
										{t("subtitlePreviewText")}
									</span>
								</div>
							)}
							<SettingsRow
								label={t("subtitleTextSize")}
								right={
									<RangeControl
										key={style.textScale}
										label={t("subtitleTextSize")}
										min={50}
										max={200}
										value={style.textScale}
										suffix="%"
										onChange={(value) => void updateSubtitleStyle({ textScale: value })}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleBottomSpacing")}
								right={
									<RangeControl
										key={style.bottomSpacing}
										label={t("subtitleBottomSpacing")}
										min={0}
										max={300}
										step={1}
										value={style.bottomSpacing}
										suffix="px"
										onChange={(value) =>
											void updateSubtitleStyle({ bottomSpacing: value })
										}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleFontColor")}
								right={
									<ColorControl
										label={t("subtitleFontColor")}
										value={style.fontColor}
										onChange={(value) => void updateSubtitleStyle({ fontColor: value })}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleBorderSize")}
								right={
									<RangeControl
										key={style.borderSize}
										label={t("subtitleBorderSize")}
										min={0}
										max={8}
										step={1}
										value={style.borderSize}
										suffix="px"
										onChange={(value) => void updateSubtitleStyle({ borderSize: value })}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleBorderColor")}
								right={
									<ColorControl
										label={t("subtitleBorderColor")}
										value={style.borderColor}
										onChange={(value) => void updateSubtitleStyle({ borderColor: value })}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleBackgroundColor")}
								right={
									<ColorControl
										label={t("subtitleBackgroundColor")}
										value={style.backgroundColor}
										onChange={(value) =>
											void updateSubtitleStyle({ backgroundColor: value })
										}
									/>
								}
							/>
							<SettingsRow
								label={t("subtitleBackgroundOpacity")}
								right={
									<RangeControl
										key={style.backgroundOpacity}
										label={t("subtitleBackgroundOpacity")}
										min={0}
										max={100}
										value={style.backgroundOpacity}
										suffix="%"
										onChange={(value) =>
											void updateSubtitleStyle({ backgroundOpacity: value })
										}
									/>
								}
							/>
							{subtitleError && (
								<p
									role="alert"
									className="border-t border-white/5 px-4 py-3 text-xs text-red-300"
								>
									{t("subtitleSaveFailed")}
								</p>
							)}
						</SettingsSection>
					)}

					{section === "privacy" && (
						<SettingsSection title={t("privacyData")}>
							<SettingsRow
								label={t("watchHistory")}
								sub={t("watchHistoryDescription")}
								right={
									<Toggle
										label={t("watchHistory")}
										disabled={!accountAvailable}
										checked={watchHistoryEnabled}
										onChange={(value) => void changeWatchHistory(value)}
									/>
								}
							/>
							{watchHistoryError && (
								<p
									role="alert"
									className="border-b border-white/5 px-4 pb-3 text-xs text-red-300"
								>
									{t("watchHistorySaveFailed")}
								</p>
							)}
							<SettingsRow
								label={t("clearWatchHistory")}
								border={false}
								right={
									<button
										type="button"
										disabled={!accountAvailable}
										onClick={() => isAvailable() && setClearHistoryModalOpen(true)}
										className="text-xs font-medium text-red-400/70 transition hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
									>
										{t("clear")}
									</button>
								}
							/>
						</SettingsSection>
					)}

					{section === "desktop" && (
						<>
							<DesktopOptions />
							<DesktopDiagnostics />
						</>
					)}
					{section === "versions" && (
						<SettingsSection title={t("versions")}>
							<SettingsRow
								label={t("zenstreamVersion")}
								right={
									<span className="text-xs text-white/45">
										{zenstreamVersion}
										{build?.webSha && " / " + build.webSha.slice(0, 8)}
									</span>
								}
							/>
							{build && (
								<SettingsRow
									label="ZenStream Desktop"
									right={
										<span className="text-xs text-white/60">
											v{build.desktopVersion}
											{build.desktopSha && " / " + build.desktopSha.slice(0, 8)}
										</span>
									}
								/>
							)}
							<SettingsRow
								label={t("orchestratorVersion")}
								border={false}
								right={
									<span className="text-xs text-white/45">
										{orchestratorVersion ?? t("versionUnavailable")}
									</span>
								}
							/>
							<DesktopUpdateSettings />
						</SettingsSection>
					)}
				</SettingsContent>
			</SettingsFrame>
			{avatarModalOpen && (
				<AvatarEditModal
					canSubmit={isAvailable}
					serverAvailable={accountAvailable}
					session={avatarSession}
					displayName={displayName}
					userId={userId}
					avatarVersion={avatarVersion}
					onClose={() => setAvatarModalOpen(false)}
					onSaved={(nextAvatarVersion) => {
						onAvatarVersionChange(nextAvatarVersion);
						setAvatarModalOpen(false);
					}}
				/>
			)}
			{passwordModalOpen && (
				<ChangePasswordModal
					canSubmit={isAvailable}
					serverAvailable={accountAvailable}
					session={avatarSession}
					onClose={() => setPasswordModalOpen(false)}
					onContinueToLogin={onPasswordChanged}
				/>
			)}
			{clearHistoryModalOpen && (
				<ClearWatchHistoryModal
					canSubmit={isAvailable}
					serverAvailable={accountAvailable}
					onClose={() => setClearHistoryModalOpen(false)}
					onConfirm={onClearWatchHistory}
				/>
			)}
		</>
	);
}

function DesktopUpdateSettings() {
	const api = useDesktopDownloads()?.api.updatePreferences;
	const { t } = useI18n();
	const [value, setValue] = useState<DesktopUpdatePreferences>();
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		let active = true;
		void api?.snapshot().then(
			(snapshot) => {
				if (active) setValue(snapshot);
			},
			() => {
				if (active) setFailed(true);
			},
		);
		return () => {
			active = false;
		};
	}, [api]);
	useEffect(() => {
		if (!api || !value?.canInstall) return;
		let active = true;
		const interval = window.setInterval(() => {
			void api.snapshot().then(
				(snapshot) => {
					if (active) setValue(snapshot);
				},
				() => {
					if (active) setFailed(true);
				},
			);
		}, 750);
		return () => {
			active = false;
			window.clearInterval(interval);
		};
	}, [api, value?.canInstall]);
	if (!api) return null;
	const update = async (
		next: Pick<DesktopUpdatePreferences, "channel" | "startup">,
	) => {
		if (busy) return;
		setBusy(true);
		setFailed(false);
		try {
			setValue(await api.configure(next));
		} catch {
			setFailed(true);
		} finally {
			setBusy(false);
		}
	};
	const run = async (action: "check" | "download" | "cancel" | "apply") => {
		const invoke = api[action];
		if (!invoke) return;
		setFailed(false);
		try {
			setValue(await invoke());
		} catch {
			setFailed(true);
		}
	};
	const status = value?.status;
	return (
		<>
			{value && (
				<>
					<SettingsRow
						label={t("desktopUpdateChannel")}
						right={
							<select
								aria-label={t("desktopUpdateChannel")}
								disabled={busy}
								value={value.channel}
								className="rounded-lg border border-white/10 bg-neutral-900 px-3 py-2 text-sm"
								onChange={(event) =>
									void update({
										startup: value.startup,
										channel: event.target.value === "preview" ? "preview" : "stable",
									})
								}
							>
								<option value="stable">{t("desktopUpdateStable")}</option>
								<option value="preview">{t("desktopUpdatePreview")}</option>
							</select>
						}
					/>
					<SettingsRow
						label={t("desktopUpdateStartup")}
						right={
							<Toggle
								label={t("desktopUpdateStartup")}
								checked={value.startup}
								disabled={busy}
								onChange={(startup) => void update({ channel: value.channel, startup })}
							/>
						}
					/>
					{!value.canInstall && (
						<p className="px-4 py-2 text-xs text-white/60">
							{t("desktopVerifiedUpdatesUnavailable")}
						</p>
					)}
					{value.canInstall && (
						<div className="space-y-3 px-4 py-3 text-sm">
							{value.available && (
								<p aria-live="polite">
									{t("desktopUpdateAvailable")} {value.available} ·{" "}
									<a
										className="underline"
										target="_blank"
										rel="noreferrer"
										href={`https://zenstream.dev/download/desktop/#v${encodeURIComponent(value.available)}`}
									>
										{t("desktopUpdateNotes")}
									</a>
								</p>
							)}
							{status === "current" && (
								<p role="status">{t("desktopUpdateCurrent")}</p>
							)}
							{status === "checking" && (
								<p role="status">{t("desktopUpdateChecking")}</p>
							)}
							{status === "installing" && (
								<p role="status">{t("desktopUpdateInstalling")}</p>
							)}
							{status?.endsWith("-failed") && (
								<p role="alert">
									{t(
										value.error === "space"
											? "desktopUpdateSpace"
											: "desktopUpdateFailed",
									)}
								</p>
							)}
							{status === "downloading" && (
								<progress
									className="block w-full"
									aria-label={t("desktopUpdateDownload")}
									value={value.total ? (value.received ?? 0) : undefined}
									max={value.total ?? undefined}
								/>
							)}
							<div className="flex flex-wrap gap-3">
								{[
									"idle",
									"available",
									"check-failed",
									"install-failed",
									"current",
								].includes(status ?? "idle") && (
									<button type="button" onClick={() => void run("check")}>
										{t("desktopCheckUpdate")}
									</button>
								)}
								{value.available &&
									["available", "download-failed", "install-failed"].includes(
										status ?? "",
									) && (
										<button type="button" onClick={() => void run("download")}>
											{t("desktopUpdateDownload")}
										</button>
									)}
								{status === "downloading" && (
									<button type="button" onClick={() => void run("cancel")}>
										{t("desktopUpdateCancel")}
									</button>
								)}
								{status === "ready" && (
									<button type="button" onClick={() => void run("apply")}>
										{t("desktopUpdateInstall")}
									</button>
								)}
							</div>
						</div>
					)}
				</>
			)}
			{failed && (
				<p role="alert" className="px-4 py-2 text-xs text-red-300">
					{t("desktopError")}
				</p>
			)}
		</>
	);
}

function DesktopOptions() {
	const { t } = useI18n();
	const preferences = useDesktopDownloads()?.api.preferences;
	const [prefs, setPrefs] = useState<DesktopPreferences>();
	const [id, setId] = useState("");
	const [error, setError] = useState(false);
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		if (!preferences) return;
		void preferences()
			.then((p) => {
				setPrefs(p);
				setId(p.discordId);
			})
			.catch(() => setError(true));
	}, [preferences]);
	async function save(patch: Partial<DesktopPreferences>) {
		if (!preferences) return;
		setBusy(true);
		setError(false);
		try {
			setPrefs(await preferences(patch));
		} catch {
			setError(true);
		} finally {
			setBusy(false);
		}
	}
	const valid = /^\d{17,20}$/.test(id);
	return (
		<SettingsSection title={t("desktopOptions")}>
			{prefs && (
				<>
					<SettingsRow
						label={t("desktopBackground")}
						sub={t("desktopBackgroundHint")}
						right={
							<Toggle
								label={t("desktopBackground")}
								checked={prefs.background}
								disabled={busy}
								onChange={(background) => void save({ background })}
							/>
						}
					/>
					<SettingsRow
						label={t("desktopDiscordId")}
						right={
							<input
								className="w-52 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white focus:border-violet-300"
								aria-label={t("desktopDiscordId")}
								placeholder="123456789012345678"
								value={id}
								disabled={prefs.discord || busy}
								inputMode="numeric"
								maxLength={20}
								aria-invalid={!!id && !valid}
								onChange={(e) => setId(e.target.value.replace(/\D/g, ""))}
							/>
						}
					/>
					<SettingsRow
						label="Discord Rich Presence"
						sub={t("desktopPresenceHint")}
						border={false}
						right={
							<Toggle
								label="Discord Rich Presence"
								checked={prefs.discord}
								disabled={busy || !valid}
								onChange={(discord) => void save({ discord, discordId: id })}
							/>
						}
					/>
				</>
			)}
			{error && (
				<p className="p-4 text-sm text-red-300" role="alert">
					{t("desktopError")}
				</p>
			)}
		</SettingsSection>
	);
}

function DesktopDiagnostics() {
	const { t } = useI18n();
	const api = useDesktopDownloads()?.api.diagnostics;
	const [settings, setSettings] = useState<DesktopDiagnosticsState>();
	const [message, setMessage] = useState<"saved" | "failed">();
	const [busy, setBusy] = useState(false);
	const requestInFlight = useRef(false);
	useEffect(() => {
		if (!api) return;
		let mounted = true;
		void api.state().then(
			(value) => {
				if (mounted) setSettings(value);
			},
			() => {
				if (mounted) setMessage("failed");
			},
		);
		return () => {
			mounted = false;
		};
	}, [api]);
	if (!api) return null;

	async function run(operation: () => Promise<void>) {
		if (requestInFlight.current) return;
		requestInFlight.current = true;
		setBusy(true);
		setMessage(undefined);
		try {
			await operation();
		} catch {
			setMessage("failed");
		} finally {
			requestInFlight.current = false;
			setBusy(false);
		}
	}
	const button =
		"rounded-md border border-white/10 px-3 py-1.5 text-sm hover:bg-white/10 disabled:opacity-50";
	return (
		<SettingsSection title={t("desktopDiagnostics")}>
			<SettingsRow
				label={t("desktopDiagnosticsHostVersion")}
				right={settings?.desktopVersion ?? t("versionUnavailable")}
			/>
			<SettingsRow
				label={t("desktopDiagnosticsWebVersion")}
				right={settings?.webVersion ?? t("versionUnavailable")}
			/>
			<SettingsRow
				label={t("desktopDiagnosticsVerbose")}
				sub={t("desktopDiagnosticsVerboseHint")}
				right={
					<Toggle
						label={t("desktopDiagnosticsVerbose")}
						checked={settings?.verbose ?? false}
						disabled={busy || !settings}
						onChange={(enabled) =>
							void run(async () => setSettings(await api.state(enabled)))
						}
					/>
				}
			/>
			<SettingsRow
				label={t("desktopDiagnosticsLogs")}
				border={false}
				right={
					<div className="flex flex-wrap gap-2">
						<button
							type="button"
							className={button}
							disabled={busy}
							onClick={() => void run(api.open)}
						>
							{t("desktopDiagnosticsOpen")}
						</button>
						<button
							type="button"
							className={button}
							disabled={busy}
							onClick={() =>
								void run(async () => {
									if (await api.export()) setMessage("saved");
								})
							}
						>
							{t("desktopDiagnosticsExport")}
						</button>
					</div>
				}
			/>
			{message && (
				<p
					role={message === "failed" ? "alert" : "status"}
					className="px-4 pb-3 text-sm text-white/65"
				>
					{t(
						message === "failed"
							? "desktopDiagnosticsFailed"
							: "desktopDiagnosticsExported",
					)}
				</p>
			)}
		</SettingsSection>
	);
}

function SettingsSection({
	title,
	children,
}: {
	title: string;
	children: React.ReactNode;
}) {
	return (
		<section aria-label={title}>
			<p className="mb-3 px-1 text-xs uppercase tracking-[0.14em] text-white/25">
				{title}
			</p>
			<div className="overflow-visible rounded-xl border border-white/6 bg-white/[0.025]">
				{children}
			</div>
		</section>
	);
}

function HomeSectionsEditor({ session }: { session?: AuthSession }) {
	const { t } = useI18n();
	const { preference, reorder, setHidden } = useHomeLayoutPreferences();
	const [data, setData] = useState<Partial<HomeData> | null>(null);
	const [loading, setLoading] = useState(Boolean(session));
	const [error, setError] = useState(!session);

	const requestSections = useCallback(
		() =>
			session
				? fetchHomeData(session)
				: Promise.reject(new Error("Session required")),
		[session],
	);

	const loadSections = useCallback(() => {
		if (!session) {
			return;
		}
		setLoading(true);
		setError(false);
		void requestSections()
			.then((result) => setData(result))
			.catch(() => setError(true))
			.finally(() => setLoading(false));
	}, [requestSections, session]);

	useEffect(() => {
		if (!session) return;
		let active = true;
		void requestSections()
			.then((result) => {
				if (active) setData(result);
			})
			.catch(() => {
				if (active) setError(true);
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [requestSections, session]);

	const sections = orderHomeSections(
		getHomeCarouselSections(data ?? {}),
		preference,
	);
	const reorderRows = useCallback(
		(from: number, to: number) => {
			const next = sections.map((section) => section.id);
			const [moving] = next.splice(from, 1);
			next.splice(to, 0, moving);
			reorder(
				sections.map((section) => section.id),
				next,
			);
		},
		[reorder, sections],
	);
	const drag = useAudioRowReorder(sections.length, reorderRows, "home-settings");
	const hiddenIds = new Set(preference.hidden);

	return (
		<div className="border-t border-white/5 px-4 py-4">
			<p className="mb-3 text-xs leading-5 text-white/35">
				{t("homeSectionsDescription")}
			</p>
			{loading && (
				<p className="py-3 text-sm text-white/45">{t("loadingHomeSections")}</p>
			)}
			{error && (
				<div role="alert" className="flex items-center justify-between gap-3 py-3">
					<p className="text-sm text-red-300">{t("homeSectionsLoadFailed")}</p>
					<button
						type="button"
						onClick={loadSections}
						className="rounded-lg px-3 py-2 text-xs font-medium text-violet-300 transition hover:bg-white/[0.06] hover:text-violet-200"
					>
						{t("retry")}
					</button>
				</div>
			)}
			{!loading && !error && sections.length === 0 && (
				<p className="py-3 text-sm text-white/45">{t("noHomeSections")}</p>
			)}
			{!loading && !error && sections.length > 0 && (
				<div
					data-audio-reorder-list
					onPointerDown={drag.onPointerDown}
					onClickCapture={drag.onClickCapture}
					className="space-y-2"
				>
					{sections.map((section, index) => {
						const label =
							section.title ??
							(section.titleKey ? t(section.titleKey, section.titleValues) : "");
						const visible = !hiddenIds.has(section.id);
						return (
							<div
								key={section.id}
								data-testid="home-layout-row"
								data-audio-reorder-scope="home-settings"
								data-audio-reorder-index={index}
								className="flex min-h-14 items-center gap-3 rounded-lg border border-white/5 bg-white/[0.02] px-3"
							>
								<button
									type="button"
									data-audio-reorder-handle
									aria-label={t("reorderHomeSection", { section: label })}
									className="touch-none rounded p-1 text-white/30 transition hover:bg-white/[0.06] hover:text-white/70"
								>
									<GripVertical className="h-4 w-4" aria-hidden="true" />
								</button>
								<p className="min-w-0 flex-1 text-sm text-white/80">{label}</p>
								<Toggle
									label={t("showHomeSection", { section: label })}
									checked={visible}
									onChange={(nextVisible) => setHidden(section.id, !nextVisible)}
								/>
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
}

function SettingsIndex({
	displayName,
	userId,
	avatarVersion,
	appearanceTitle,
	onOpenSection,
	onLogout,
}: {
	displayName: string;
	userId: string;
	avatarVersion?: string | null;
	appearanceTitle: string;
	onOpenSection: (section: Exclude<SettingsSectionName, "root">) => void;
	onLogout: () => void;
}) {
	const { t } = useI18n();
	const desktop = useDesktopDownloads()?.api;
	const router = useRouter();

	return (
		<div className="space-y-4">
			<nav
				aria-label={t("settings")}
				className="overflow-hidden rounded-xl border border-white/6 bg-white/[0.025]"
			>
				<SettingsMenuItem
					label={t("account")}
					sub={displayName}
					leading={
						<UserAvatar
							displayName={displayName}
							userId={userId}
							avatarVersion={avatarVersion}
						/>
					}
					onClick={() => onOpenSection("account")}
				/>
				{desktop && (
					<SettingsMenuItem
						label={t("downloads")}
						onClick={() => router.push(downloadSettingsHref)}
					/>
				)}
				{desktop?.preferences && (
					<SettingsMenuItem
						label={t("desktopOptions")}
						onClick={() => onOpenSection("desktop")}
					/>
				)}
				<SettingsMenuItem label={t("home")} onClick={() => onOpenSection("home")} />
				<SettingsMenuItem
					label={appearanceTitle}
					onClick={() => onOpenSection("appearance")}
				/>
				<SettingsMenuItem
					label={t("playback")}
					onClick={() => onOpenSection("playback")}
				/>
				<SettingsMenuItem
					label={t("subtitles")}
					onClick={() => onOpenSection("subtitles")}
				/>
				<SettingsMenuItem
					label={t("privacyData")}
					onClick={() => onOpenSection("privacy")}
				/>
				<SettingsMenuItem
					label={t("versions")}
					border={false}
					onClick={() => onOpenSection("versions")}
				/>
			</nav>
			<button
				type="button"
				onClick={onLogout}
				className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-400/15 bg-red-400/[0.04] px-4 py-3 text-sm font-medium text-red-300 transition hover:bg-red-400/[0.1] hover:text-red-200"
			>
				<LogOut className="h-4 w-4" />
				{t("logout")}
			</button>
		</div>
	);
}

function SettingsMenuItem({
	label,
	sub,
	leading,
	border = true,
	onClick,
}: {
	label: string;
	sub?: string;
	leading?: React.ReactNode;
	border?: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={`flex w-full items-center gap-3 px-4 py-4 text-left transition hover:bg-white/[0.04] ${border ? "border-b border-white/5" : ""}`}
		>
			{leading}
			<div className="min-w-0 flex-1">
				<p className="text-sm font-medium text-white/85">{label}</p>
				{sub && <p className="mt-0.5 truncate text-xs text-white/35">{sub}</p>}
			</div>
			<ChevronRight className="h-4 w-4 shrink-0 icon-muted" />
		</button>
	);
}

function SettingsRow({
	label,
	sub,
	right,
	border = true,
	disabled = false,
	onClick,
}: {
	label: string;
	sub?: string;
	right: React.ReactNode;
	border?: boolean;
	disabled?: boolean;
	onClick?: () => void;
}) {
	const content = (
		<>
			<div className="min-w-0 flex-1">
				<p className="text-sm text-white/80">{label}</p>
				{sub && <p className="mt-0.5 text-xs leading-5 text-white/30">{sub}</p>}
			</div>
			<div className="shrink-0">{right}</div>
		</>
	);
	const className = `flex w-full flex-wrap items-start gap-3 px-4 py-4 text-left ${border ? "border-b border-white/5" : ""}`;

	return onClick ? (
		<button
			type="button"
			disabled={disabled}
			onClick={onClick}
			className={`${className} transition hover:bg-white/[0.04] disabled:cursor-not-allowed disabled:opacity-40`}
		>
			{content}
		</button>
	) : (
		<div className={className}>{content}</div>
	);
}

function DesktopAppScalingRow({ scaling }: { scaling: DesktopAppScaling }) {
	const { t, locale } = useI18n();
	const [snapshot, setSnapshot] = useState<DesktopAppScaleSnapshot>();
	const [error, setError] = useState<
		"appScalingLoadFailed" | "appScalingSaveFailed"
	>();

	useEffect(() => {
		let active = true;
		let updated = false;
		const unsubscribe = scaling.onChange((next) => {
			updated = true;
			setSnapshot(next);
			setError(undefined);
		});
		void scaling.get().then(
			(next) => {
				if (active && !updated) setSnapshot(next);
			},
			() => {
				if (active && !updated) setError("appScalingLoadFailed");
			},
		);
		return () => {
			active = false;
			unsubscribe();
		};
	}, [scaling]);

	const format = new Intl.NumberFormat(locale, { style: "percent" });
	return (
		<>
			<SettingsRow
				label={t("appScaling")}
				border={false}
				right={
					snapshot && (
						<SettingsSelect
							label={t("appScaling")}
							value={String(snapshot.percentage)}
							options={snapshot.options.map((percentage) => [
								String(percentage),
								format.format(percentage / 100),
							])}
							onChange={(value) => {
								setError(undefined);
								void scaling
									.set(Number(value))
									.catch(() => setError("appScalingSaveFailed"));
							}}
						/>
					)
				}
			/>
			{error && (
				<p
					role="alert"
					className="border-t border-white/5 px-4 py-3 text-xs text-red-300"
				>
					{t(error)}
				</p>
			)}
		</>
	);
}

function SettingsSelect({
	label,
	value,
	options,
	onChange,
	disabled = false,
}: {
	label: string;
	value: string;
	options: Array<[string, string]>;
	onChange: (value: string) => void;
	disabled?: boolean;
}) {
	return (
		<Dropdown
			disabled={disabled}
			aria-label={label}
			value={value}
			onChange={onChange}
			options={options.map(([optionValue, optionLabel]) => ({
				value: optionValue,
				label: optionLabel,
			}))}
			className="w-36 max-w-[calc(100vw-3rem)] min-w-0"
		/>
	);
}

function RangeControl({
	label,
	min,
	max,
	step = 1,
	value,
	suffix,
	onChange,
}: {
	label: string;
	min: number;
	max: number;
	step?: number;
	value: number;
	suffix: string;
	onChange: (value: number) => void;
}) {
	const [draft, setDraft] = useState(value);
	const clamp = (next: number) =>
		Math.min(max, Math.max(min, Number.isFinite(next) ? next : min));
	const commit = () => {
		const next = clamp(draft);
		setDraft(next);
		if (next !== value) onChange(next);
	};
	return (
		<div className="flex items-center gap-2">
			<input
				aria-label={label}
				type="number"
				min={min}
				max={max}
				step={step}
				value={draft}
				onChange={(event) => setDraft(Number(event.target.value))}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						event.preventDefault();
						commit();
						event.currentTarget.blur();
					}
				}}
				className="w-12 rounded border border-white/10 bg-white/5 px-1.5 py-1 text-right text-xs text-white/70 outline-none focus:border-violet-400 sm:w-14"
			/>
			<span className="w-5 text-xs text-white/40">{suffix}</span>
			<input
				aria-label={`${label} slider`}
				type="range"
				min={min}
				max={max}
				step={step}
				value={draft}
				onChange={(event) => setDraft(Number(event.target.value))}
				onPointerUp={commit}
				onKeyUp={(event) => {
					if (
						["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(
							event.key,
						)
					)
						commit();
				}}
				className="w-20 accent-violet-400 sm:w-28"
			/>
		</div>
	);
}

function ColorControl({
	label,
	value,
	onChange,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const [position, setPosition] = useState<ColorPickerPosition>("below");
	const controlRef = useRef<HTMLDivElement>(null);
	const pickerRef = useRef<HTMLDivElement>(null);
	const squareRef = useRef<HTMLDivElement>(null);
	const hueRef = useRef<HTMLDivElement>(null);
	const labelId = useId();
	const [draftHsv, setDraftHsv] = useState(() => hexToHsv(value));
	const draftHsvRef = useRef(draftHsv);
	const lastHueRef = useRef(draftHsv.h);
	const activePickerRef = useRef<"square" | "hue" | null>(null);
	const [hexDraft, setHexDraft] = useState(() => value.toUpperCase());
	const [copied, setCopied] = useState(false);
	const vividColor = hsvToHex({ h: draftHsv.h, s: 1, v: 1 });
	const updatePickerPosition = useCallback(() => {
		const rect = controlRef.current?.getBoundingClientRect();
		if (!rect) return;
		const edgeAndGap = 20;
		const height = Math.min(
			pickerRef.current?.scrollHeight ?? COLOR_PICKER_HEIGHT,
			window.innerHeight * 0.7,
		);
		const below = window.innerHeight - rect.bottom - edgeAndGap;
		const above = rect.top - edgeAndGap;
		setPosition(below >= height ? "below" : above >= height ? "above" : "center");
	}, []);

	useEffect(() => {
		if (!open) return;
		updatePickerPosition();
		const observer =
			typeof ResizeObserver === "undefined"
				? null
				: new ResizeObserver(updatePickerPosition);
		if (controlRef.current) observer?.observe(controlRef.current);
		if (pickerRef.current) observer?.observe(pickerRef.current);
		window.addEventListener("resize", updatePickerPosition);
		window.addEventListener("scroll", updatePickerPosition, true);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", updatePickerPosition);
			window.removeEventListener("scroll", updatePickerPosition, true);
		};
	}, [open, updatePickerPosition]);

	useEffect(() => {
		if (!open) return;
		const closeWhenOutside = (event: MouseEvent) => {
			if (!controlRef.current?.contains(event.target as Node)) setOpen(false);
		};
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		document.addEventListener("mousedown", closeWhenOutside);
		document.addEventListener("keydown", closeOnEscape);
		return () => {
			document.removeEventListener("mousedown", closeWhenOutside);
			document.removeEventListener("keydown", closeOnEscape);
		};
	}, [open]);

	const updateDraftHsv = (next: Hsv) => {
		const color = hsvToHex(next);
		draftHsvRef.current = next;
		lastHueRef.current = next.h;
		setDraftHsv(next);
		setHexDraft(color.toUpperCase());
	};

	const commitDraftColor = (next = draftHsvRef.current) =>
		onChange(hsvToHex(next));

	const updateSquare = (event: React.PointerEvent<HTMLDivElement>) => {
		const rect = squareRef.current?.getBoundingClientRect();
		if (!rect) return;
		const current = draftHsvRef.current;
		updateDraftHsv({
			h: current.h,
			s: clamp((event.clientX - rect.left) / rect.width),
			v: 1 - clamp((event.clientY - rect.top) / rect.height),
		});
	};

	const updateHue = (event: React.PointerEvent<HTMLDivElement>) => {
		const rect = hueRef.current?.getBoundingClientRect();
		if (!rect) return;
		const current = draftHsvRef.current;
		updateDraftHsv({
			h: clamp((event.clientX - rect.left) / rect.width) * 360,
			s: current.s,
			v: current.v,
		});
	};

	const startDrag = (
		picker: "square" | "hue",
		event: React.PointerEvent<HTMLDivElement>,
		update: (event: React.PointerEvent<HTMLDivElement>) => void,
	) => {
		event.preventDefault();
		activePickerRef.current = picker;
		event.currentTarget.setPointerCapture(event.pointerId);
		update(event);
	};

	const finishDrag = (picker: "square" | "hue") => {
		if (activePickerRef.current !== picker) return;
		activePickerRef.current = null;
		commitDraftColor();
	};

	return (
		<div ref={controlRef} className="relative shrink-0">
			<span id={labelId} className="sr-only">
				{label}
			</span>
			<button
				type="button"
				aria-labelledby={labelId}
				aria-haspopup="dialog"
				aria-expanded={open}
				onClick={() => {
					if (open) {
						setOpen(false);
					} else {
						const fromValue = hexToHsv(value);
						const next =
							fromValue.s > 0.02 ? fromValue : { ...fromValue, h: lastHueRef.current };
						draftHsvRef.current = next;
						lastHueRef.current = next.h;
						setDraftHsv(next);
						setHexDraft(value.toUpperCase());
						updatePickerPosition();
						setOpen(true);
					}
				}}
				className="flex h-8 w-12 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] p-1.5 shadow-sm transition hover:border-violet-300/60 hover:bg-white/[0.08] focus:outline-none focus:ring-2 focus:ring-violet-400/70"
			>
				<span
					aria-hidden="true"
					className="h-full w-full rounded-[4px] ring-1 ring-inset ring-black/25"
					style={{ backgroundColor: value }}
				/>
			</button>
			{open && (
				<div
					ref={pickerRef}
					role="dialog"
					aria-labelledby={labelId}
					className={`z-30 max-h-[min(70dvh,calc(100dvh-1.5rem))] w-64 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-xl border border-white/10 bg-black/35 p-3 shadow-2xl shadow-black/50 backdrop-blur-xl ${
						position === "center"
							? "fixed inset-x-3 top-1/2 -translate-y-1/2"
							: position === "above"
								? "absolute bottom-full right-0 mb-2"
								: "absolute right-0 top-full mt-2"
					}`}
				>
					<div className="mb-3 flex items-center gap-2 border-b border-white/[0.075] pb-2">
						<span
							aria-hidden="true"
							className="h-8 w-8 shrink-0 rounded-md border border-white/15"
							style={{ backgroundColor: value }}
						/>
						<div className="min-w-0">
							<p className="font-mono text-sm font-semibold text-white/90">
								{value.toUpperCase()}
							</p>
						</div>
					</div>
					<div
						ref={squareRef}
						className="relative mb-3 h-24 cursor-crosshair touch-none overflow-hidden rounded-lg"
						style={{
							background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${vividColor})`,
						}}
						onPointerDown={(event) => {
							startDrag("square", event, updateSquare);
						}}
						onPointerMove={(event) => {
							if (activePickerRef.current === "square") updateSquare(event);
						}}
						onPointerUp={() => finishDrag("square")}
						onPointerCancel={() => {
							activePickerRef.current = null;
						}}
					>
						<span
							aria-hidden="true"
							className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm"
							style={{
								left: `${draftHsv.s * 100}%`,
								top: `${(1 - draftHsv.v) * 100}%`,
							}}
						/>
					</div>
					<div
						ref={hueRef}
						className="relative mb-3 h-3 cursor-pointer touch-none rounded-full"
						style={{
							background:
								"linear-gradient(to right, #ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff2d55, #ff3b30)",
						}}
						onPointerDown={(event) => {
							startDrag("hue", event, updateHue);
						}}
						onPointerMove={(event) => {
							if (activePickerRef.current === "hue") updateHue(event);
						}}
						onPointerUp={() => finishDrag("hue")}
						onPointerCancel={() => {
							activePickerRef.current = null;
						}}
					>
						<span
							aria-hidden="true"
							className="pointer-events-none absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm"
							style={{
								left: `${(draftHsv.h / 360) * 100}%`,
								backgroundColor: value,
							}}
						/>
					</div>
					<div className="flex items-center gap-2">
						<input
							aria-label={`${label} hex`}
							value={hexDraft}
							onBlur={() => {
								if (hexToRgb(hexDraft)) commitDraftColor();
								else setHexDraft(value.toUpperCase());
							}}
							onChange={(event) => {
								setHexDraft(event.target.value.toUpperCase());
								const parsed = hexToRgb(event.target.value);
								if (parsed) {
									updateDraftHsv(
										preserveHueForNeutral(rgbToHsv(parsed), draftHsvRef.current.h),
									);
								}
							}}
							onKeyDown={(event) => {
								if (event.key !== "Enter") return;
								event.currentTarget.blur();
							}}
							spellCheck={false}
							maxLength={7}
							className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-3 font-mono text-sm uppercase tracking-wide text-white/80 outline-none transition focus:border-violet-400/70 focus:ring-2 focus:ring-violet-400/30"
						/>
						<button
							type="button"
							aria-label="Copy color"
							title={copied ? "Copied" : "Copy color"}
							onClick={async () => {
								await navigator.clipboard?.writeText(value.toUpperCase());
								setCopied(true);
								window.setTimeout(() => setCopied(false), 900);
							}}
							className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/10 text-white/55 transition hover:border-white/25 hover:bg-white/[0.055] hover:text-white focus:outline-none focus:ring-2 focus:ring-violet-400/70"
						>
							<Copy className="h-4 w-4 icon-muted" />
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

type Hsv = { h: number; s: number; v: number };
type Rgb = { r: number; g: number; b: number };
type ColorPickerPosition = "above" | "below" | "center";

const COLOR_PICKER_HEIGHT = 260;

function clamp(value: number) {
	return Math.min(1, Math.max(0, value));
}

function hexToRgb(value: string): Rgb | null {
	const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
	if (!match) return null;
	const hex = match[1];
	return {
		r: Number.parseInt(hex.slice(0, 2), 16),
		g: Number.parseInt(hex.slice(2, 4), 16),
		b: Number.parseInt(hex.slice(4, 6), 16),
	};
}

function rgbToHsv({ r, g, b }: Rgb): Hsv {
	const red = r / 255;
	const green = g / 255;
	const blue = b / 255;
	const max = Math.max(red, green, blue);
	const min = Math.min(red, green, blue);
	const delta = max - min;
	let h = 0;
	if (delta) {
		if (max === red) h = 60 * (((green - blue) / delta) % 6);
		else if (max === green) h = 60 * ((blue - red) / delta + 2);
		else h = 60 * ((red - green) / delta + 4);
	}
	return { h: (h + 360) % 360, s: max ? delta / max : 0, v: max };
}

function hexToHsv(value: string): Hsv {
	return rgbToHsv(hexToRgb(value) ?? { r: 0, g: 0, b: 0 });
}

function preserveHueForNeutral(next: Hsv, currentHue: number): Hsv {
	return next.s > 0.02 ? next : { ...next, h: currentHue };
}

function hsvToHex({ h, s, v }: Hsv) {
	const chroma = v * s;
	const segment = (((h % 360) + 360) % 360) / 60;
	const offset = chroma * (1 - Math.abs((segment % 2) - 1));
	const [red, green, blue] =
		segment < 1
			? [chroma, offset, 0]
			: segment < 2
				? [offset, chroma, 0]
				: segment < 3
					? [0, chroma, offset]
					: segment < 4
						? [0, offset, chroma]
						: segment < 5
							? [offset, 0, chroma]
							: [chroma, 0, offset];
	const base = v - chroma;
	return `#${[red, green, blue]
		.map((component) =>
			Math.round((component + base) * 255)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

function hexToRgba(hex: string, opacity: number) {
	const value = hex.slice(1);
	const red = Number.parseInt(value.slice(0, 2), 16);
	const green = Number.parseInt(value.slice(2, 4), 16);
	const blue = Number.parseInt(value.slice(4, 6), 16);
	return `rgba(${red}, ${green}, ${blue}, ${opacity / 100})`;
}

function SettingsContent({ children }: { children: React.ReactNode }) {
	return (
		<div className="space-y-7 px-4 py-6 sm:px-6 sm:py-8 md:px-14">{children}</div>
	);
}
function SettingsFrame({
	title,
	goBack,
	children,
}: {
	title: string;
	goBack: () => void;
	children: React.ReactNode;
}) {
	const { t } = useI18n();
	return (
		<main className="min-h-screen bg-background pb-12 text-foreground">
			<header className="sticky top-0 z-40 flex items-center gap-3 border-b border-white/5 bg-[var(--c-nav-from)] px-4 pb-4 pt-[calc(1rem+env(safe-area-inset-top))] backdrop-blur-xl sm:gap-4 sm:px-6 md:px-14 md:py-4">
				<button
					type="button"
					onClick={goBack}
					aria-label={t("back")}
					className="flex h-8 w-8 items-center justify-center rounded-full text-white/40 transition hover:bg-white/8 hover:text-white"
				>
					<ChevronLeft className="h-4 w-4 icon-muted" />
				</button>
				<h1 className="text-lg font-bold tracking-tight text-white">{title}</h1>
			</header>

			{children}
		</main>
	);
}

export function DownloadSettingsPage() {
	const desktop = useDesktopDownloads();
	const router = useRouter();
	const { t, locale } = useI18n();
	const [stopping, setStopping] = useState<string | null>(null);
	const snapshot = desktop?.snapshot;
	if (!desktop) return <div className="min-h-screen bg-background" />;
	if (!snapshot)
		return (
			<SettingsFrame
				title={t("downloads")}
				goBack={() => router.replace("/downloads")}
			>
				<SettingsContent>
					<DesktopDiagnostics />
				</SettingsContent>
			</SettingsFrame>
		);
	const { api, notify } = desktop;
	const { storage, followedSeries = [] } = snapshot;
	const total =
		storage?.usedBytes ??
		snapshot.entries.reduce(
			(sum, e) => sum + (e.status === "saved" ? e.total : e.received),
			0,
		);
	function change(result?: Promise<void>) {
		void result?.catch(() => notify("desktopError", true));
	}
	function onQuality(value: DownloadQuality) {
		void api
			.settings(value)
			.catch(() => notify("downloadSaveQualityFailed", true));
	}
	async function onStopSeries(id: string) {
		try {
			await api.followSeries(id, false);
			notify("downloadSeriesStopped");
		} catch {
			notify("downloadUpdateFailed", true);
		}
	}
	const action =
		"inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm font-medium text-white/75 transition hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-300/60";

	return (
		<SettingsFrame
			title={t("downloads")}
			goBack={() =>
				window.history.length > 1 ? router.back() : router.replace("/downloads")
			}
		>
			<SettingsContent>
				{(snapshot.offline || !snapshot.connected || !snapshot.profile) && (
					<DesktopDiagnostics />
				)}
				<SettingsSection title={t("downloadSettings")}>
					<SettingsRow
						label={t("downloadDefaultQuality")}
						sub={t("downloadDefaultQualityHint")}
						border={false}
						right={
							<Dropdown
								aria-label={t("downloadDefaultQuality")}
								value={snapshot.quality}
								onChange={(value) => onQuality(value as DownloadQuality)}
								options={[
									{ value: "original", label: t("downloadOriginal") },
									{ value: "video-1080p", label: "1080p" },
									{ value: "video-720p", label: "720p" },
								]}
								className="w-36"
							/>
						}
					/>
				</SettingsSection>
				<SettingsSection title={t("downloadStorage")}>
					<SettingsRow
						label={t("downloadStorageHint")}
						border={!!storage}
						right={<strong className="text-sm">{size(total, locale)}</strong>}
					/>
					{storage && (
						<>
							<SettingsRow
								label={t("downloadFolder")}
								sub={t("downloadFolderHint")}
								right={
									<button
										className={action}
										disabled={storage.moving}
										aria-busy={storage.moving}
										onClick={() => change(api.folder?.(locale))}
									>
										{t(storage.moving ? "downloadMoving" : "downloadChoose")}
									</button>
								}
							/>
							<div className="border-b border-white/5 px-4 py-3 text-xs text-white/50">
								<p className="break-all">{storage.folder}</p>
								{storage.freeBytes !== null && (
									<p className="mt-1">
										{t("downloadFree")} · {size(storage.freeBytes, locale)}
									</p>
								)}
							</div>
							<SettingsRow
								label={t("downloadLimit")}
								border={false}
								right={
									<Dropdown
										aria-label={t("downloadLimit")}
										value={String(storage.limitBytes)}
										options={[0, 5, 10, 25, 50, 100, 250, 500, 1000].map((n) => ({
											value: String(n * 1e9),
											label: n ? size(n * 1e9, locale) : t("downloadUnlimited"),
										}))}
										onChange={(value) =>
											change(api.storage?.({ limitBytes: Number(value) }))
										}
									/>
								}
							/>
						</>
					)}
				</SettingsSection>
				{storage && (
					<SettingsSection title={t("downloadSmart")}>
						<SettingsRow
							label={t("downloadFuture")}
							right={
								<Toggle
									label={t("downloadFuture")}
									checked={storage.autoDownload}
									onChange={(autoDownload) => change(api.storage?.({ autoDownload }))}
								/>
							}
						/>
						<SettingsRow
							label={t("downloadAhead")}
							sub={t("downloadAheadHint")}
							border={false}
							right={
								<Dropdown
									aria-label={t("downloadAhead")}
									value={String(storage.ahead)}
									options={[0, 1, 3, 5, 10, 20].map((n) => ({
										value: String(n),
										label: n ? String(n) : t("all"),
									}))}
									onChange={(value) => change(api.storage?.({ ahead: Number(value) }))}
								/>
							}
						/>
					</SettingsSection>
				)}
				{followedSeries.length > 0 && (
					<section aria-labelledby="download-followed-series" className="space-y-3">
						<h2 id="download-followed-series" className="font-medium">
							{t("downloadFollowedSeries")}
						</h2>
						<ul className="divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.035]">
							{followedSeries.map(({ id, title }) => (
								<li
									key={id}
									className="flex flex-wrap items-center justify-between gap-3 p-4"
								>
									<span className="text-sm">{title}</span>
									<button
										type="button"
										aria-label={t("downloadStopSeriesFor", { title })}
										disabled={stopping !== null}
										className={action + " disabled:opacity-50"}
										onClick={() => {
											setStopping(id);
											void onStopSeries(id).finally(() => setStopping(null));
										}}
									>
										{t(stopping === id ? "loading" : "downloadStopSeries")}
									</button>
								</li>
							))}
						</ul>
					</section>
				)}
			</SettingsContent>
		</SettingsFrame>
	);
}
