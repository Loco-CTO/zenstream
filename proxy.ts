import { NextResponse, type NextRequest } from "next/server";
import { privacyHeaders } from "./lib/indexing-policy.mjs";
import {
	buildContentSecurityPolicy,
	buildRuntimeConfigScript,
	configuredOrchestratorUrl,
} from "./lib/runtime-config.mjs";

export function proxy(request: NextRequest) {
	const { pathname, search } = request.nextUrl;
	if (pathname !== "/" && pathname.endsWith("/")) {
		const location = pathname.slice(0, -1) + search;
		return NextResponse.redirect(new URL(location, request.url), {
			status: 308,
			headers: privacyHeaders,
		});
	}

	const orchestratorUrl = configuredOrchestratorUrl();

	if (pathname === "/runtime-config.js") {
		return new Response(buildRuntimeConfigScript(orchestratorUrl), {
			headers: {
				"Cache-Control": "no-store, no-cache, must-revalidate",
				"Content-Type": "application/javascript; charset=utf-8",
				"X-Content-Type-Options": "nosniff",
			},
		});
	}

	const response = NextResponse.next();
	response.headers.set(
		"Content-Security-Policy",
		buildContentSecurityPolicy(
			orchestratorUrl,
			process.env.NODE_ENV === "development",
			process.env.ZENSTREAM_DESKTOP === "1",
		),
	);
	return response;
}

export const config = {
	matcher: ["/((?!_next/static|_next/image|favicon.ico).*)", "/:path+/"],
};
