import Image from "next/image";
import type { FormEventHandler, ReactNode } from "react";

export function AuthCard({
	children,
	onSubmit,
}: {
	children: ReactNode;
	onSubmit: FormEventHandler<HTMLFormElement>;
}) {
	return (
		<main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-8 sm:px-6 sm:py-10">
			<div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(124,58,237,0.18),transparent_36%),linear-gradient(180deg,#111,#080808_50%)]" />
			<form
				onSubmit={onSubmit}
				className="relative w-full max-w-sm rounded-xl border border-white/10 bg-white/[0.045] p-5 shadow-2xl shadow-black/40 backdrop-blur-2xl sm:p-7"
			>
				<Image
					src="/icon.png"
					alt="ZenStream"
					width={48}
					height={48}
					loading="eager"
					className="mb-7 h-12 w-12 object-contain"
				/>
				{children}
			</form>
		</main>
	);
}
