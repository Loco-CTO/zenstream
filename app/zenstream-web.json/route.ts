import { version } from "../../package.json";

export function GET() {
	return Response.json(
		{ version, apiVersion: 2 },
		{
			headers: { "Cache-Control": "no-store" },
		},
	);
}
