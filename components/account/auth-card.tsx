import Image from "next/image";
import type { FormEventHandler, ReactNode } from "react";

export function AuthCard({
	children,
	onSubmit,
	title,
}: {
	children: ReactNode;
	onSubmit: FormEventHandler<HTMLFormElement>;
	title: string;
}) {
	return (
		<main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-8 sm:px-6 sm:py-10">
			<div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(124,58,237,0.18),transparent_36%),linear-gradient(180deg,#111,#080808_50%)]" />
			<form
				onSubmit={onSubmit}
				className="relative w-full max-w-sm rounded-xl border border-white/10 bg-white/[0.045] p-5 shadow-2xl shadow-black/40 backdrop-blur-2xl sm:p-7"
			>
				<header className="flex flex-col gap-7 [[data-zenstream-window]_&]:flex-row [[data-zenstream-window]_&]:items-center [[data-zenstream-window]_&]:gap-3.5">
					<Image
						src="/icon.png"
						alt="ZenStream"
						width={48}
						height={48}
						loading="eager"
						className="size-12 shrink-0 object-contain [[data-zenstream-window]_&]:size-10"
					/>
					<h1 className="min-w-0 text-3xl font-black tracking-normal text-white [[data-zenstream-window]_&]:text-balance [[data-zenstream-window]_&]:text-2xl [[data-zenstream-window]_&]:font-bold">
						{title}
					</h1>
				</header>
				{children}
			</form>
		</main>
	);
}
