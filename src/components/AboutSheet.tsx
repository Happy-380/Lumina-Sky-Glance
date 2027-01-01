import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, X } from "lucide-react";
import type { RefObject } from "react";
import logoMark from "@/assets/icons/logo.png";
import { makeT, type Lang } from "@/lib/i18n";

const REPOSITORY = "https://github.com/Happy-380/Lumina-Sky-Glance";

export function AboutSheet({
  lang,
  onClose,
  returnFocus,
}: {
  lang: Lang;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = makeT(lang);
  const zh = lang === "zh";

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay
          data-glass-ignore
          className="detail-fade-enter fixed inset-0 z-[60] bg-detail-overlay backdrop-blur-sm"
        />
        <div className="pointer-events-none fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-5">
          <Dialog.Content
            className="detail-sheet-enter pointer-events-auto relative flex max-h-[92dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-[28px] border border-detail-line bg-detail-panel text-detail-foreground shadow-2xl backdrop-blur-2xl sm:max-h-[86dvh] sm:rounded-[28px]"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              returnFocus.current?.focus();
            }}
          >
            <header className="relative flex h-16 shrink-0 items-center justify-center border-b border-detail-line px-16">
              <Dialog.Title className="text-lg font-semibold">{t("about")}</Dialog.Title>
              <Dialog.Close
                type="button"
                className="absolute right-4 grid h-10 w-10 place-items-center rounded-full bg-detail-control text-detail-foreground transition hover:bg-detail-control-hover"
                aria-label={t("close")}
              >
                <X className="h-5 w-5" />
              </Dialog.Close>
            </header>

            <div className="detail-scroll min-h-0 overflow-y-auto overscroll-contain px-5 pb-9 pt-5 sm:px-6">
              <div className="flex items-center gap-4 rounded-2xl border border-detail-line bg-detail-surface p-4">
                <img src={logoMark} alt="" width={48} height={48} className="shrink-0 rounded-xl" />
                <div className="min-w-0">
                  <h2 className="text-base font-semibold">Lumina Sky Glance</h2>
                  <Dialog.Description className="mt-1 text-sm text-detail-muted">
                    {zh
                      ? "一款天气应用，可查看收藏城市的实时天气、逐小时与多日预报、空气质量和天气预警。"
                      : "A weather app for checking current conditions, hourly and multi-day forecasts, air quality, and alerts for your saved cities."}
                  </Dialog.Description>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-detail-line bg-detail-surface p-4 text-sm">
                <h2 className="font-semibold">{zh ? "天气数据来源" : "Weather data sources"}</h2>
                <p className="mt-1 text-detail-muted">
                  {zh
                    ? "天气与空气质量数据来自 Open-Meteo 和 OpenWeather；部分地区的预警来自中国中央气象台或美国国家气象局。"
                    : "Weather and air quality data come from Open-Meteo and OpenWeather. Regional alerts come from China's National Meteorological Center or the U.S. National Weather Service."}
                </p>
              </div>

              <a
                href={REPOSITORY}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-detail-line bg-detail-surface p-4 text-sm font-semibold transition hover:bg-detail-control"
              >
                {zh ? "在 GitHub 上查看项目" : "View project on GitHub"}
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
