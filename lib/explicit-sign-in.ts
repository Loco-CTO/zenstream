import { authenticateByName } from "@/lib/media-api";
import type { DesktopDownloads } from "@/lib/desktop-downloads";

export class DesktopScopeClearError extends Error {
	constructor() {
		super("Could not prepare Desktop for sign-in.");
		this.name = "DesktopScopeClearError";
	}
}

export class DesktopLogoutBarrier {
	private pending: Promise<void> | undefined;
	track(work: Promise<void>) {
		this.pending = work;
		void work
			.finally(() => {
				if (this.pending === work) this.pending = undefined;
			})
			.catch(() => undefined);
	}
	run(start: () => Promise<void>) {
		if (this.pending) return this.pending;
		const operation = Promise.resolve().then(start);
		this.track(operation);
		return operation;
	}
	async wait() {
		if (!this.pending) return;
		try {
			await this.pending;
		} catch {
			throw new DesktopScopeClearError();
		}
	}
}

export const desktopLogoutBarrier = new DesktopLogoutBarrier();

/** Persist scope removal before remote logout while retaining its auth cookies. */
export function explicitDesktopLogout(
	desktop: Pick<DesktopDownloads, "prepareLogout" | "lock">,
	onPrepared: () => void,
	revoke: () => Promise<void>,
) {
	return desktopLogoutBarrier.run(async () => {
		if (!desktop.prepareLogout) throw new DesktopScopeClearError();
		try {
			await desktop.prepareLogout();
		} catch {
			throw new DesktopScopeClearError();
		}
		onPrepared();
		await revoke().catch(() => undefined);
		await desktop.lock();
	});
}

/** Only for an explicit sign-in; silent session refresh never clears local scope. */
export async function explicitSignIn(
	username: string,
	password: string,
	desktop?: Pick<DesktopDownloads, "signIn">,
	barrier?: DesktopLogoutBarrier,
) {
	if (desktop) {
		await barrier?.wait();
		if (!desktop.signIn) throw new DesktopScopeClearError();
		await desktop.signIn(username.trim(), password);
		return null;
	}
	return authenticateByName(username, password);
}
