import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { privacyHeaders } from "./lib/indexing-policy.mjs";
import { buildContentSecurityPolicy } from "./lib/runtime-config.mjs";

export { buildContentSecurityPolicy };

const appRoot = dirname(fileURLToPath(import.meta.url));

const allowedDevOrigins = (process.env.NEXT_ALLOWED_DEV_ORIGINS ?? "")
	.split(",")
	.map((value) => value.trim())
	.filter(Boolean);

/** @type {import('next').NextConfig} */
const nextConfig = {
	reactStrictMode: true,
	...(process.env.ZENSTREAM_DESKTOP === "1"
		? {
				agentRules: false,
				devIndicators: false,
				experimental: {
					agentUpgrade: false,
					// Keep generated cache files out of the Windows installation tree.
					isrFlushToDisk: false,
				},
			}
		: {}),
	...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
	output: "standalone",
	// Next.js drops configured headers from its own redirects. Proxy handles this one.
	skipTrailingSlashRedirect: true,
	images: { minimumCacheTTL: 300, unoptimized: true },
	turbopack: {
		root: appRoot,
		rules: {
			"*.yaml": {
				loaders: ["yaml-loader"],
				as: "*.js",
			},
		},
	},
	webpack(config) {
		config.resolve.alias = {
			...(config.resolve.alias ?? {}),
			"@": appRoot,
		};
		config.module.rules.push({
			test: /\.ya?ml$/i,
			use: "yaml-loader",
		});
		return config;
	},
	async headers() {
		return [
			{
				source: "/:path*",
				headers: [
					...Object.entries(privacyHeaders).map(([key, value]) => ({
						key,
						value,
					})),
					{ key: "X-Content-Type-Options", value: "nosniff" },
					{ key: "X-Frame-Options", value: "DENY" },
					{
						key: "Strict-Transport-Security",
						value: "max-age=31536000; includeSubDomains",
					},
				],
			},
			{
				source: "/sw.js",
				headers: [
					{
						key: "Cache-Control",
						value: "no-cache, no-store, must-revalidate",
					},
				],
			},
		];
	},
};

export default nextConfig;
