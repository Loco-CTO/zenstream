import type { Metadata } from "next";
import { ConnectServer } from "@/components/desktop/connect-server";

export const metadata: Metadata = { title: "ZenStream — Server setup" };

export default function Page() {
	return <ConnectServer />;
}
