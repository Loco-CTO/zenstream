import { Clock } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function AudioTrackTableHeader() {
	const { t } = useI18n();

	return (
		<div className="audio-track-grid mb-1 items-center px-2 pb-2 text-[11px] font-semibold tracking-widest text-white/22 uppercase">
			<span className="text-center">#</span>
			<span>{t("track")}</span>
			<span className="hidden sm:block">{t("artist")}</span>
			<span className="hidden text-right [overflow-wrap:anywhere] sm:block">
				{t("playCount")}
			</span>
			<span className="flex justify-end pr-1" aria-label={t("duration")}>
				<Clock className="size-3.5" />
			</span>
			<span aria-hidden="true" />
		</div>
	);
}
