import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, X } from "lucide-react";
import type { RefObject } from "react";
import logoMark from "@/assets/icons/logo.png";
import { makeT, type Lang } from "@/lib/i18n";

const REPOSITORY = "https://github.com/Happy-380/Lumina-Sky-Glance";

const DATA_SOURCES = [
  {
    name: { zh: "Open-Meteo", en: "Open-Meteo" },
    url: "https://open-meteo.com/",
    zh: "逐小时和多日预报、空气质量、城市搜索，以及用于气候平均值计算的历史天气。",
    en: "Hourly and multi-day forecasts, air quality, city search, and historical weather used to calculate climate averages.",
  },
  {
    name: { zh: "OpenWeather（OpenWeatherMap）", en: "OpenWeather (OpenWeatherMap)" },
    url: "https://openweathermap.org/",
    zh: "当前天气和天气状况、备用预报和空气污染数据、城市搜索及经纬度反查地名。",
    en: "Current conditions, fallback weather forecasts and air pollution data, city search, and reverse geocoding.",
  },
  {
    name: { zh: "中国天气网", en: "China Weather Network (weather.com.cn)" },
    url: "https://www.weather.com.cn/",
    zh: "匹配中国城市并读取可用的实况 AQI 和 PM₂.₅ 数据。",
    en: "Matches Chinese cities and supplies observed AQI and PM₂.₅ where available.",
  },
  {
    name: { zh: "中国中央气象台（NMC）", en: "China’s National Meteorological Center (NMC)" },
    url: "https://www.nmc.cn/",
    zh: "中国地区官方天气预警。",
    en: "Official weather alerts in China.",
  },
  {
    name: { zh: "美国国家气象局（NWS）", en: "U.S. National Weather Service (NWS)" },
    url: "https://www.weather.gov/",
    zh: "美国国家气象局覆盖区域的官方天气预警。",
    en: "Official weather alerts in the U.S. National Weather Service coverage area.",
  },
  {
    name: { zh: "RainViewer", en: "RainViewer" },
    url: "https://www.rainviewer.com/",
    zh: "降水雷达时间帧与地图叠加图层。",
    en: "Precipitation radar frames and overlay tiles.",
  },
  {
    name: { zh: "高德地图", en: "Amap (AutoNavi)" },
    url: "https://www.amap.com/",
    zh: "降水雷达使用的底图瓦片。",
    en: "Basemap tiles beneath the precipitation radar overlay.",
  },
];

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

              <section className="mt-4 rounded-2xl border border-detail-line bg-detail-surface p-4 text-sm">
                <h2 className="font-semibold">{zh ? "数据来源" : "Data sources"}</h2>
                <ul className="mt-1 divide-y divide-detail-line">
                  {DATA_SOURCES.map((source) => (
                    <li key={source.url} className="py-2.5">
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium underline decoration-current/40 underline-offset-2 hover:decoration-current"
                      >
                        {source.name[lang]}
                      </a>
                      <p className="mt-0.5 text-detail-muted">{source[lang]}</p>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-detail-line pt-2.5 text-detail-muted">
                  {zh
                    ? "授权后，浏览器定位提供设备坐标；月相等月球信息由应用本地计算。数据覆盖和可用性因地区而异。"
                    : "With permission, browser geolocation supplies device coordinates. Lunar information such as moon phases is calculated locally. Data coverage and availability vary by region."}
                </p>
              </section>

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
