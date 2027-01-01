import { useMemo, useRef, useState } from "react";
import { Cloud, Droplet, Snowflake, Wind as WindIcon, CalendarDays } from "lucide-react";
import type { CurrentWeather, DailySummary } from "@/lib/weather";
import { weatherImageFromIcon } from "@/lib/weather";
import type { OMHour, OMDay } from "@/lib/openmeteo";
import { weatherImageForWmo } from "@/lib/openmeteo";
import {
  convertWind,
  windUnitLabel,
  formatPrecip,
  resolveTemperatureUnit,
  type UnitSettings,
} from "@/lib/locations-store";
import { formatHourL, formatDayL, formatTimeL, type Lang } from "@/lib/i18n";
import type { Highlight } from "@/lib/highlights";
import type { WeatherAlert } from "@/lib/alerts";
import type { MetricKey } from "@/components/MetricDetail";
import { temperatureStrokeColor } from "@/components/MetricDetail";
import { AlertCard, HighlightCard } from "@/components/NoticeCards";
import { MoonCard } from "@/components/MoonCard";
import { MapCard } from "@/components/MapCard";
import { PrecipColumn, PrecipDayBars, PrecipIcon, WindBand, WindSpark } from "@/components/Strips";
import { Tile, type TileCtx } from "@/components/WeatherCards";
import { Segmented, type SegmentedItem } from "@/lib/segmented";
import {
  combinePrecipKinds,
  precipIconKind,
  precipKindOf,
  precipSummaryKind,
  type PrecipKind,
} from "@/lib/precip";
import sunriseIcon from "@/assets/images/sunrise.png";
import sunsetIcon from "@/assets/images/sunset.png";

type Mode = "weather" | "precip" | "wind";

/* ---------------------------------------------------------------------------
   Dashboard

   One CSS grid; the paper's four layouts are four `grid-template-areas`
   declarations in styles.css, selected by `data-layout`. Nothing here computes
   a breakpoint — the JSX is the same in every case and only the row-a contents
   change, which is what keeps the variants from drifting apart.
   --------------------------------------------------------------------------- */

export function Dashboard({
  cur,
  hourly,
  daily,
  tz,
  lang,
  T,
  units,
  unitSettings,
  air,
  pressureTrend,
  normalHigh,
  normals,
  hourNormals,
  highlight,
  alerts,
  onOpenAlerts,
  lat,
  lon,
  place,
  onOpen,
  allHours,
}: {
  cur: CurrentWeather;
  hourly: OMHour[];
  /** The full multi-day hourly series — the 10-day rows chart two-hour slices
     of it, which the 24-hour window cannot provide. */
  allHours: OMHour[];
  daily: (DailySummary & Partial<OMDay>)[];
  tz: number;
  lang: Lang;
  T: ReturnType<typeof import("@/lib/i18n").makeT>;
  units: "metric" | "imperial";
  unitSettings: UnitSettings;
  air?: { aqi: number; pm2_5: number; pm10: number; o3: number };
  pressureTrend: number;
  /** Ten-year mean high for today's date, °C. */
  normalHigh?: number;
  normals?: {
    dayMin: number;
    dayMax: number;
    monthly: { min: number; max: number }[];
    years: number;
  };
  hourNormals?: { min: number[]; max: number[]; mean: number[] };
  highlight: Highlight | null;
  alerts: WeatherAlert[];
  onOpenAlerts: () => void;
  lat: number;
  lon: number;
  place: string;
  onOpen: (m: MetricKey) => void;
}) {
  const [mode, setMode] = useState<Mode>("weather");
  const hourlyDrag = useRef<{ pointerId: number; x: number } | null>(null);
  const zh = lang === "zh";

  const tempUnit = resolveTemperatureUnit(unitSettings, units);
  const toDisplayTemp = (c: number) =>
    tempUnit === "f" ? Math.round((c * 9) / 5 + 32) : Math.round(c);
  const tempSuffix = tempUnit === "f" ? "°F" : "°";
  const windUnit = windUnitLabel(unitSettings.wind, lang);

  const rangeMin = daily.length ? Math.min(...daily.map((d) => d.min)) : 0;
  const rangeMax = daily.length ? Math.max(...daily.map((d) => d.max)) : 1;
  const todayHi = daily.length ? Math.round(daily[0].max) : Math.round(cur.main.temp);
  const nowPct = (() => {
    const span = rangeMax - rangeMin || 1;
    const t = cur.main.temp;
    return Math.min(Math.max(((t - rangeMin) / span) * 100, 0), 100);
  })();

  /* Hours grouped by the city's own calendar day. The 10-day rows chart
     two-hour slices of the same series the sheet draws from, so the row and the
     detail panel can't disagree about when the rain starts. */
  const hoursByDay = useMemo(() => {
    const m = new Map<number, OMHour[]>();
    for (const h of allHours) {
      const k = Math.floor((h.dt + tz) / 86400);
      const list = m.get(k);
      if (list) list.push(h);
      else m.set(k, [h]);
    }
    return m;
  }, [allHours, tz]);

  const dayKeyOf = (dt: number) => Math.floor((dt + tz) / 86400);
  const dayHours = (dt: number) => hoursByDay.get(dayKeyOf(dt)) ?? [];

  const bucketsFor = (dt: number) => {
    const day = daily.find((d) => dayKeyOf(d.dt) === dayKeyOf(dt));
    const mm = new Array(12).fill(0) as number[];
    const daylight = new Array(12).fill(false) as boolean[];
    const isNow = new Array(12).fill(false) as boolean[];
    const kinds = Array.from({ length: 12 }, () => [] as PrecipKind[]);
    for (const h of dayHours(dt)) {
      const localHour = new Date((h.dt + tz) * 1000).getUTCHours();
      const b = Math.min(11, Math.floor(localHour / 2));
      mm[b] += h.precip ?? 0;
      const kind = precipKindOf(h);
      if (kind) kinds[b].push(kind);
      const lit = day?.sunrise && day?.sunset ? h.dt >= day.sunrise && h.dt < day.sunset : h.isDay;
      if (lit) daylight[b] = true;
      if (cur.dt >= h.dt && cur.dt < h.dt + 3600) isNow[b] = true;
    }
    return mm.map((value, i) => ({
      mm: value,
      day: daylight[i],
      now: isNow[i],
      kind: combinePrecipKinds(kinds[i]),
    }));
  };

  /* One scale for every wind row, so a calm day and a windy day don't draw the
     same band. */
  const windScale = useMemo(() => {
    const peak = allHours.reduce((a, h) => Math.max(a, h.gust || 0, h.wind || 0), 0);
    return (peak || 1) * 1.15;
  }, [allHours]);

  const windRange = (dt: number, fallback?: number) => {
    const hours = dayHours(dt);
    const conv = (v: number) => convertWind(v, unitSettings.wind).value;
    if (!hours.length) return { min: 0, max: Math.round(conv(fallback ?? 0)) };
    return {
      min: Math.round(conv(Math.min(...hours.map((h) => h.wind)))),
      max: Math.round(conv(Math.max(...hours.map((h) => h.gust || h.wind)))),
    };
  };

  /* Which of the four grids applies depends on exactly two facts: is there a
     highlight, and is there an official warning in force. */
  const hl = highlight;
  const layout = `${hl ? "hl" : "nohl"}${alerts.length ? "al" : ""}`;

  const ctx: TileCtx = {
    cur,
    daily,
    T,
    lang,
    tz,
    units,
    unitSettings,
    air,
    pop: hourly[0]?.pop ?? 0,
    todayHi,
    pressureTrend,
    normalHigh,
    tomorrowSunrise: daily[1]?.sunrise,
    onOpen,
  };

  const summary = useMemo(() => {
    const maxWind = hourly.length
      ? Math.max(...hourly.slice(0, 12).map((h) => h.wind))
      : cur.wind.speed;
    const v = convertWind(maxWind, unitSettings.wind).value;
    const desc = cur.weather[0].description;
    if (zh) return `今天将持续${desc}。阵风风速最高 ${v.toFixed(0)} ${windUnit}。`;
    return `${desc.charAt(0).toUpperCase() + desc.slice(1)} conditions today. Wind gusts up to ${v.toFixed(0)} ${windUnit}.`;
  }, [cur, hourly, zh, windUnit, unitSettings.wind]);

  /* The precipitation panel's own label follows the next-24h phase. Only an
     unambiguous all-snow / all-rain window gets that word; a mixed window
     stays generic so the heading can never contradict the white and violet
     bars beneath it. */
  const precipWindow = precipSummaryKind(hourly);
  const precipModeIcon =
    precipWindow === "snow" ? <Snowflake className="h-4 w-4" /> : <Droplet className="h-4 w-4" />;

  const modes: Array<SegmentedItem<Mode>> = [
    {
      value: "weather",
      icon: <Cloud className="h-4 w-4" />,
      label: "",
      ariaLabel: T.t("modeWeather"),
    },
    { value: "precip", icon: precipModeIcon, label: "", ariaLabel: T.t("modePrecip") },
    {
      value: "wind",
      icon: <WindIcon className="h-4 w-4" />,
      label: "",
      ariaLabel: T.t("modeWind"),
    },
  ];

  const heading = {
    weather: {
      title: T.t("conditions"),
      sub: `${T.t("tempSub")} (${tempUnit === "f" ? "°F" : "°C"})`,
    },
    precip: {
      title: T.t("modePrecip"),
      sub:
        precipWindow === "snow"
          ? zh
            ? "强度 · 降雪概率"
            : "Intensity · Snow chance"
          : precipWindow === "rain"
            ? T.t("precipSub")
            : zh
              ? "强度 · 降水概率"
              : "Intensity · Precipitation chance",
    },
    wind: { title: T.t("modeWind"), sub: `${T.t("windSubSpeed")}（${windUnit}）· ${T.t("gusts")}` },
  }[mode];

  return (
    <div className="dash app-fade-up" data-layout={layout}>
      {hl && <HighlightCard hl={hl} lang={lang} area="hl" />}
      {alerts.length > 0 && (
        <AlertCard alerts={alerts} lang={lang} tz={tz} area="al" onOpen={onOpenAlerts} />
      )}

      {/* 24h预报 */}
      <section
        className="sky-card min-w-0 overflow-hidden"
        style={{ gridArea: "hr" }}
        title={summary}
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-3">
          <div className="min-w-0">
            <h2 className="truncate text-[17px] font-medium leading-tight">{heading.title}</h2>
            <p className="mt-0.5 truncate text-[13px] leading-tight text-white/70">{heading.sub}</p>
          </div>
          <Segmented
            className="shrink-0"
            ariaLabel={heading.title}
            iconMode
            items={modes}
            value={mode}
            onChange={setMode}
          />
        </div>

        {/* The strip. 天气 stays a row of icons; 降水 becomes the reference's
           column chart and 风 a band chart, so the three readouts no longer
           look like the same widget with different numbers in it. */}
        <div
          className="scrollbar-none select-none overflow-x-auto pb-1 [@media(any-pointer:fine)]:not-data-[dragging]:cursor-grab data-[dragging]:cursor-grabbing"
          role="region"
          aria-label={heading.title}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.pointerType !== "mouse" || event.button !== 0) return;
            const strip = event.currentTarget;
            if (strip.scrollWidth <= strip.clientWidth) return;
            strip.setPointerCapture(event.pointerId);
            hourlyDrag.current = {
              pointerId: event.pointerId,
              x: event.clientX,
            };
            strip.dataset.dragging = "";
          }}
          onPointerMove={(event) => {
            const drag = hourlyDrag.current;
            if (drag?.pointerId !== event.pointerId) return;
            event.currentTarget.scrollLeft += drag.x - event.clientX;
            drag.x = event.clientX;
          }}
          onLostPointerCapture={(event) => {
            if (hourlyDrag.current?.pointerId !== event.pointerId) return;
            hourlyDrag.current = null;
            delete event.currentTarget.dataset.dragging;
          }}
        >
          <div
            className={`relative ${mode === "wind" ? "flex flex-col" : ""}`}
            style={{ minWidth: `${hourly.length * 4.25}rem` }}
          >
            {/* Hour rules drawn as part of the column grid, so they line up with
               the labels and values above the band by construction. */}
            {mode === "wind" && (
              <div aria-hidden className="pointer-events-none absolute inset-0 flex">
                {hourly.map((h) => (
                  <span
                    key={h.dt}
                    className="w-[4.25rem] shrink-0 border-l border-white/10 last:border-r"
                  />
                ))}
              </div>
            )}
            {/* Content-driven height. A fixed box centred its children, so the
               overflow split top and bottom — and the top half was clipped by
               the card's overflow-hidden, which no scrollHeight check sees. */}
            <div className={`relative flex items-center ${mode === "wind" ? "shrink-0" : ""}`}>
              {hourly.map((h, i) => {
                const next = hourly[i + 1]?.dt ?? Infinity;
                const isSunrise =
                  mode === "weather" && h.dt <= cur.sys.sunrise && next > cur.sys.sunrise;
                const isSunset =
                  mode === "weather" && h.dt <= cur.sys.sunset && next > cur.sys.sunset;
                const marker = isSunrise ? "sunrise" : isSunset ? "sunset" : null;
                const pct = Math.round(h.pop * 100);
                return (
                  <div
                    key={h.dt}
                    className={`hour-col flex w-[4.25rem] shrink-0 flex-col items-center ${
                      mode === "weather" ? "gap-1.5" : "gap-1"
                    }`}
                  >
                    <span className="text-[13px] font-medium text-white/85">
                      {marker
                        ? formatTimeL(isSunrise ? cur.sys.sunrise : cur.sys.sunset, tz)
                        : i === 0
                          ? T.t("now")
                          : formatHourL(h.dt, tz, lang)}
                    </span>

                    {mode === "weather" && (
                      <>
                        <img
                          src={
                            marker
                              ? isSunrise
                                ? sunriseIcon
                                : sunsetIcon
                              : weatherImageForWmo(h.code, !h.isDay)
                          }
                          alt=""
                          draggable={false}
                          className="hour-icon h-8 w-8 object-contain"
                        />
                        <span className="text-[15px] font-medium">
                          {marker
                            ? T.t(isSunrise ? "sunrise" : "sunset")
                            : `${Math.round(h.temp)}°`}
                        </span>
                      </>
                    )}

                    {mode === "precip" && (
                      <PrecipColumn pct={pct} showDrop={pct > 0} kind={precipKindOf(h)} />
                    )}

                    {mode === "wind" && (
                      <span className="flex items-center justify-center text-[17px] font-medium leading-none">
                        {convertWind(h.wind, unitSettings.wind).value.toFixed(0)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* One band under all 24 columns: sustained wind along its floor,
               gusts along its ceiling, the past dashed and the present dotted. */}
            {mode === "wind" && hourly.length > 1 && (
              <div className="wind-band h-11 pt-1">
                <WindBand hours={hourly} unitLabel={windUnit} lang={lang} />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 10天预报 */}
      <section
        className="sky-card flex min-w-0 flex-col overflow-hidden"
        style={{ gridArea: "dy" }}
      >
        <h2 className="flex items-center gap-1.5 px-4 pb-1 pt-3.5 text-[17px] font-medium">
          <CalendarDays className="h-4 w-4 shrink-0 text-white/70" />
          <span className="truncate">{T.t("tenDay")}</span>
        </h2>
        <div className="flex min-h-0 flex-1 flex-col px-4 pb-2">
          <div className="flex flex-1 flex-col justify-between divide-y divide-white/12">
            {daily.map((d, i) => {
              const leftPct = ((d.min - rangeMin) / (rangeMax - rangeMin || 1)) * 100;
              const widthPct = ((d.max - d.min) / (rangeMax - rangeMin || 1)) * 100;
              const pop = Math.round((d.pop ?? 0) * 100);
              /* Daily probability icon: any snow in the day turns the droplet
                 into a snowflake; a rain/snow mix day also keeps the flake. */
              const dayPrecipKind = mode === "precip" ? precipIconKind(dayHours(d.dt)) : null;
              return (
                <div
                  key={d.dt}
                  className={`grid flex-1 items-center gap-x-2 py-2 ${
                    mode === "weather"
                      ? "grid-cols-[3.25rem_1.75rem_minmax(0,1fr)]"
                      : "grid-cols-[3.25rem_minmax(0,1fr)]"
                  }`}
                >
                  <span className="truncate text-[15px] text-white/90">
                    {formatDayL(d.dt, tz, lang, i === 0)}
                  </span>
                  {mode === "weather" && (
                    <img
                      src={
                        typeof d.code === "number"
                          ? weatherImageForWmo(d.code, false)
                          : weatherImageFromIcon(d.icon)
                      }
                      alt=""
                      className="h-7 w-7 object-contain"
                    />
                  )}

                  {mode === "weather" && (
                    <div className="flex min-w-0 items-center gap-2 text-[15px] tabular-nums">
                      <span className="w-8 shrink-0 text-right text-white/55">
                        {toDisplayTemp(d.min)}
                        {tempSuffix}
                      </span>
                      <div className="relative h-1.5 min-w-0 flex-1 rounded-full bg-white/20">
                        <div
                          className="absolute top-0 h-full rounded-full"
                          style={{
                            left: `${leftPct}%`,
                            width: `${Math.max(widthPct, 6)}%`,
                            /* Horizontal gradient sampled across the day's real
                               range so the bar matches the detail chart's scale. */
                            background: (() => {
                              const N = 12;
                              const parts: string[] = [];
                              for (let k = 0; k <= N; k++) {
                                parts.push(
                                  `${temperatureStrokeColor(d.min + (k / N) * (d.max - d.min))} ${((k / N) * 100).toFixed(2)}%`,
                                );
                              }
                              return `linear-gradient(to right, ${parts.join(", ")})`;
                            })(),
                          }}
                        />
                        {i === 0 && (
                          <span
                            className="absolute top-1/2 h-[7px] w-[7px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.45)]"
                            style={{ left: `${nowPct}%`, transform: "translate(-50%,-50%)" }}
                          />
                        )}
                      </div>
                      <span className="w-8 shrink-0 text-white">
                        {toDisplayTemp(d.max)}
                        {tempSuffix}
                      </span>
                    </div>
                  )}

                  {/* 降水: twelve two-hour columns, daylight ones at full
                     strength — the reference's dense row, not a progress bar. */}
                  {mode === "precip" && (
                    <div className="flex min-w-0 items-center gap-2 tabular-nums">
                      <PrecipDayBars buckets={bucketsFor(d.dt)} />
                      <span className="w-[3.75rem] shrink-0 text-sm text-white/85">
                        {formatPrecip(d.precip ?? 0, unitSettings.precipitation).replace(
                          /^([\d.]+)\s*(mm|cm|in)$/,
                          (_m, v, u) =>
                            `${v} ${zh ? ({ mm: "毫米", cm: "厘米", in: "英寸" } as Record<string, string>)[u] : u}`,
                        )}
                      </span>
                      <span className="flex w-11 shrink-0 items-center gap-1 text-sm text-white">
                        <PrecipIcon kind={dayPrecipKind} />
                        {pop}%
                      </span>
                    </div>
                  )}

                  {/* 风: the day as one band, gust on top and sustained below. */}
                  {mode === "wind" && (
                    <div className="flex min-w-0 items-center gap-2 tabular-nums">
                      <div className="min-w-0 flex-1">
                        <WindSpark hours={dayHours(d.dt)} max={windScale} />
                      </div>
                      <span className="flex w-[4.5rem] shrink-0 items-baseline gap-1 whitespace-nowrap text-sm text-white">
                        {windRange(d.dt, d.windMax).min}–{windRange(d.dt, d.windMax).max}
                        <span className="text-xs text-white/60">{windUnit}</span>
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 月相 */}
      <MoonCard
        now={cur.dt}
        tz={tz}
        lat={lat}
        lon={lon}
        lang={lang}
        area="mn"
        onClick={() => onOpen("moon")}
      />

      {/* 天气地图 */}
      <MapCard lat={lat} lon={lon} place={place} tz={tz} zh={zh} area="mp" />

      <Tile name="wd" ctx={ctx} />
      <Tile name="aq" ctx={ctx} />
      <Tile name="fs" ctx={ctx} />
      <Tile name="sr" ctx={ctx} />
      <Tile name="av" ctx={ctx} />
      <Tile name="pc" ctx={ctx} />
      <Tile name="vs" ctx={ctx} />
      <Tile name="hm" ctx={ctx} />
      <Tile name="cl" ctx={ctx} />
      <Tile name="pr" ctx={ctx} />
    </div>
  );
}
