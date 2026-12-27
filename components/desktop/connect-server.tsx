"use client";

import Link from "next/link";
import {
	useEffect,
	useState,
	useSyncExternalStore,
	type FormEvent,
} from "react";
import { AuthCard } from "@/components/account/auth-card";
import { useDesktopDownloads } from "@/components/desktop/downloads-provider";
import { PrimaryActionButton } from "@/components/ui/primary-action-button";

import { Pencil, Plus, Server, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
type Profile = { address: string; name: string };

const inputClass =
	"mt-1.5 h-11 w-full rounded-md border border-white/10 bg-white/[0.06] px-3 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-violet-400/70 read-only:text-white/60";
const subscribeBridge = () => () => {};
const browserHasSetup = () => Boolean(window.zenstreamDesktop?.connectServer);
const serverHasSetup = () => true;

export function ConnectServer() {
	const desktop = useDesktopDownloads();
	const api = desktop?.api;
	const hasSetup = useSyncExternalStore(
		subscribeBridge,
		browserHasSetup,
		serverHasSetup,
	);
	const [configured, setConfigured] = useState<string | null>(null);
	const [draft, setDraft] = useState<string>();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string>();
	const { t, locale } = useI18n();
	const [profiles, setProfiles] = useState<Profile[]>([]);
	const [editing, setEditing] = useState<Profile | null>(null);
	const [name, setName] = useState("");
	const showList = profiles.length > 0 && !editing;
	function edit(value: Profile | null) {
		setDraft(value?.address);
		setName(value?.name ?? "");
		setEditing(value);
		setError(undefined);
	}
	async function remove(value: string) {
		if (!api?.forgetServer || pending) return;
		setPending(true);
		try {
			await api.forgetServer(value);
			setProfiles((items) => items.filter((item) => item.address !== value));
			edit(null);
		} catch {
			setError(t("serverFailure"));
		} finally {
			setPending(false);
		}
	}
	const address = draft ?? configured ?? "";
	const downloadsAvailable =
		desktop?.snapshot?.profile &&
		(desktop.snapshot.offline || !desktop.snapshot.connected);

	useEffect(() => {
		let active = true;
		void api
			?.serverProfiles?.()
			.then((items) => {
				if (active) setProfiles(items);
			})
			.catch(() => {});
		void api
			?.serverAddress?.()
			.then((value) => {
				if (active) setConfigured(value);
			})
			.catch(() => {});
		return () => {
			active = false;
		};
	}, [api]);

	const connect = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!showList) await open(address.trim(), name);
	};
	const open = async (value: string, label?: string) => {
		if (!api || pending) return;
		setError(undefined);
		setPending(true);
		try {
			const result = await api.connectServer(value, label);
			if (result.error) {
				setError(locale === "en" ? result.error : t("serverFailure"));
				setPending(false);
			}
		} catch {
			setError(t("serverFailure"));
			setPending(false);
		}
	};

	if (!hasSetup) {
		return (
			<main className="mx-auto max-w-md p-8 text-center">
				<h1 className="text-xl font-semibold">
					Server setup is available in ZenStream Desktop.
				</h1>
				<Link href="/" className="mt-4 inline-block underline">
					Go home
				</Link>
			</main>
		);
	}

	return (
		<AuthCard
			onSubmit={connect}
			title={t(showList ? "serverChoose" : "serverConnectTitle")}
		>
			{showList ? (
				<>
					<ul className="mt-5 max-h-[min(45vh,16rem)] divide-y divide-white/10 overflow-auto">
						{profiles.map((profile) => (
							<li key={profile.address} className="flex items-center gap-1">
								<button
									type="button"
									disabled={pending}
									onClick={() => void open(profile.address)}
									className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-md px-2.5 py-2 text-start hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-400"
								>
									<Server size={18} className="shrink-0 text-white/60" />
									<span className="min-w-0">
										<span className="block truncate text-sm font-semibold">
											{profile.name}
										</span>
										<span className="block break-all text-xs text-white/60">
											{profile.address}
										</span>
										{configured === profile.address && (
											<span className="text-xs text-violet-300">{t("serverCurrent")}</span>
										)}
									</span>
								</button>
								<button
									type="button"
									disabled={pending}
									aria-label={t("serverEdit") + " " + profile.name}
									onClick={() => edit(profile)}
									className="flex size-9 shrink-0 items-center justify-center rounded-md text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-violet-400"
								>
									<Pencil size={15} />
								</button>
							</li>
						))}
					</ul>
					<PrimaryActionButton
						type="button"
						disabled={pending}
						onClick={() => edit({ address: "", name: "" })}
						className="mt-5 w-full"
					>
						<Plus size={17} />
						{t("serverAdd")}
					</PrimaryActionButton>
					{pending && (
						<p role="status" className="mt-3 text-center text-sm text-white/65">
							{t("serverPending")}
						</p>
					)}
				</>
			) : (
				<>
					<label
						htmlFor="zenstream-server-address"
						className="mt-5 block text-sm font-medium text-white/70"
					>
						{t("serverAddressLabel")}
					</label>
					<input
						id="zenstream-server-address"
						value={address}
						onChange={(event) => {
							setDraft(event.target.value);
							setError(undefined);
						}}
						readOnly={!!editing?.address}
						placeholder="https://zenstream.example.com"
						inputMode="url"
						autoCapitalize="none"
						autoComplete="url"
						spellCheck={false}
						required
						maxLength={2048}
						disabled={pending}
						className={inputClass}
					/>
					{api?.serverProfiles && (
						<>
							<label
								htmlFor="server-name"
								className="mt-4 block text-sm font-medium text-white/70"
							>
								{t("serverNameLabel")}
							</label>
							<input
								id="server-name"
								value={name}
								onChange={(event) => setName(event.target.value)}
								maxLength={80}
								disabled={pending}
								className={inputClass}
							/>
						</>
					)}
					<PrimaryActionButton
						type="submit"
						aria-busy={pending}
						disabled={!api || pending}
						className="mt-5 w-full"
					>
						{t(pending ? "serverPending" : "serverOpen")}
					</PrimaryActionButton>
					{editing?.address && editing.address !== configured && (
						<div className="mt-4 text-center">
							<button
								type="button"
								disabled={pending}
								onClick={() => void remove(editing.address)}
								className="inline-flex items-center gap-1 text-sm text-red-300"
							>
								<X size={14} />
								{t("serverRemove")}
							</button>
							<p className="mt-1 text-xs text-white/60">{t("serverRemoveHint")}</p>
						</div>
					)}
				</>
			)}
			{error && (
				<p role="alert" className="mt-3 text-sm text-red-300">
					{error}
				</p>
			)}
			{editing ? (
				<button
					type="button"
					disabled={pending}
					className="mt-2 min-h-10 w-full text-sm text-white/65 hover:text-white"
					onClick={() => edit(null)}
				>
					{t("cancel")}
				</button>
			) : (
				configured && (
					<Link
						href={downloadsAvailable ? "/downloads" : "/"}
						className="mt-2 flex min-h-10 items-center justify-center rounded-md text-sm text-white/65 hover:text-white"
					>
						{t("back")}
					</Link>
				)
			)}
		</AuthCard>
	);
}
