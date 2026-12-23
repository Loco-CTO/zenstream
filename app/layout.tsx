import type { Metadata } from "next";
import { Noto_Sans } from "next/font/google";
import Script from "next/script";
import { Suspense } from "react";
import { ProgressProvider } from "@/components/status/progress-indicator";
import { ServiceWorkerRegistration } from "@/components/pwa/service-worker-registration";
import { AppRouteShell } from "@/components/app-route-shell";
import { DesktopDownloadsProvider } from "@/components/desktop/downloads-provider";
import { indexingDirectives } from "@/lib/indexing-policy.mjs";
import "./globals.css";

export const viewport = {
	themeColor: "#070707",
	width: "device-width",
	initialScale: 1,
	viewportFit: "cover",
} as const;

const notoSans = Noto_Sans({
	subsets: ["latin"],
	variable: "--font-noto-sans",
});

export const metadata: Metadata = {
	title: "ZenStream",
	description: "ZenStream home",
	robots: indexingDirectives,
	referrer: "no-referrer",
	icons: {
		icon: "/icon.png",
		apple: "/icon.png",
	},
	appleWebApp: {
		capable: true,
		statusBarStyle: "black-translucent",
		title: "ZenStream",
	},
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html
			lang="en"
			suppressHydrationWarning
			className={`dark ${notoSans.variable}`}
		>
			<body>
				<Script src="/runtime-config.js" strategy="beforeInteractive" />
				<ServiceWorkerRegistration />
				<div className="zenstream-window-titlebar" aria-hidden="true">
					<div className="zenstream-window-drag">
						<span>ZenStream</span>
					</div>
				</div>
				<div className="zenstream-window-content contents">
					<div className="zenstream-window-page contents">
						<ProgressProvider>
							<Suspense fallback={<div className="min-h-screen bg-background" />}>
								<DesktopDownloadsProvider>
									<AppRouteShell>{children}</AppRouteShell>
								</DesktopDownloadsProvider>
							</Suspense>
						</ProgressProvider>
					</div>
				</div>
			</body>
		</html>
	);
}
