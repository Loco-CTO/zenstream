"use client";

import { useEffect } from "react";

export function ServiceWorkerRegistration() {
	useEffect(() => {
		if (
			window.zenstreamDesktop ||
			process.env.NODE_ENV !== "production" ||
			!("serviceWorker" in navigator)
		)
			return;

		void navigator.serviceWorker.register("/sw.js", {
			scope: "/",
			updateViaCache: "none",
		});
	}, []);

	return null;
}
