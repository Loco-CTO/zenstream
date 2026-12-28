"use client";

import { useEffect, useMemo, useState } from "react";
import {
	authenticatedFetch,
	orchestratorBaseUrl,
} from "@/lib/authenticated-request";
import type { AuthSession } from "@/lib/session";

const CHECK_INTERVAL = 15_000;
const CHECK_TIMEOUT = 5_000;
const CHECK_MAX_AGE = 25_000;

export function useAccountServerAvailability(
	session: AuthSession | undefined,
	permitted: boolean,
) {
	const serverUrl = orchestratorBaseUrl();
	const scope = useMemo(
		() => ({ session, permitted, serverUrl }),
		[session, permitted, serverUrl],
	);
	const [checked, setChecked] = useState<{
		scope: typeof scope;
		available: boolean;
		checkedAt: number;
	} | null>(null);

	useEffect(() => {
		const { session, permitted } = scope;
		if (!session?.userId || !permitted || session.downloads) return;
		const userId = session.userId;
		let disposed = false;
		let request: AbortController | null = null;
		let timeout: number | undefined;
		const check = () => {
			request?.abort();
			window.clearTimeout(timeout);
			setChecked((current) =>
				current?.scope === scope && Date.now() - current.checkedAt >= CHECK_MAX_AGE
					? null
					: current,
			);
			if (!navigator.onLine) {
				setChecked({ scope, available: false, checkedAt: Date.now() });
				return;
			}
			const controller = new AbortController();
			request = controller;
			timeout = window.setTimeout(() => {
				controller.abort();
				if (!disposed)
					setChecked({ scope, available: false, checkedAt: Date.now() });
			}, CHECK_TIMEOUT);
			void authenticatedFetch(
				session,
				"/api/auth/me",
				{
					cache: "no-store",
					signal: controller.signal,
				},
				{ notifyOnUnauthorized: false },
			)
				.then(async (response) => {
					const data = response.ok
						? ((await response.json()) as { user?: { id?: unknown } })
						: null;
					if (!disposed && !controller.signal.aborted)
						setChecked({
							scope,
							available: data?.user?.id === userId,
							checkedAt: Date.now(),
						});
				})
				.catch(() => {
					if (!disposed && !controller.signal.aborted)
						setChecked({ scope, available: false, checkedAt: Date.now() });
				})
				.finally(() => {
					if (request === controller) window.clearTimeout(timeout);
				});
		};
		const offline = () => {
			request?.abort();
			window.clearTimeout(timeout);
			setChecked({ scope, available: false, checkedAt: Date.now() });
		};
		const onVisibility = () => {
			if (document.visibilityState === "visible") check();
		};
		check();
		const interval = window.setInterval(check, CHECK_INTERVAL);
		window.addEventListener("online", check);
		window.addEventListener("offline", offline);
		window.addEventListener("focus", check);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			disposed = true;
			request?.abort();
			window.clearTimeout(timeout);
			window.clearInterval(interval);
			window.removeEventListener("online", check);
			window.removeEventListener("offline", offline);
			window.removeEventListener("focus", check);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, [scope]);

	const available = Boolean(
		permitted &&
		session &&
		!session.downloads &&
		checked?.scope === scope &&
		checked.available,
	);
	// Check the age again at the moment a user initiates a mutation.
	const isAvailable = () =>
		Boolean(
			available &&
			checked &&
			Date.now() - checked.checkedAt < CHECK_MAX_AGE &&
			navigator.onLine,
		);
	return { available, isAvailable };
}
