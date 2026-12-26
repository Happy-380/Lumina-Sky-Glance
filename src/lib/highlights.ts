import type { Lang } from "@/lib/i18n";
import type { OMHour } from "@/lib/openmeteo";
import { precipSummaryKind } from "@/lib/precip";

/**
 * 天气重点 — the one thing worth knowing about the day in front of you.
 *
 * The window follows the wall clock, not the data: until 20:00 local time the
 * tile summarizes *today*, after 20:00 it summarizes *tomorrow*. Once the day
 * is nearly over, "today" has nothing left to say, and mixing tomorrow's hours
 * into a "今天" sentence was the bug this replaces — every branch now reads
 * only from the selected day.
 *
 * This is not a warning (see lib/alerts.ts): it is our own read of the forecast,
 * so it only appears when something actually stands out.
 */

export type HighlightKind =
  "tempDrop" | "tempRise" | "rain" | "snow" | "storm" | "wind" | "heat" | "cold" | "fog" | "precip";

export interface Highlight {
  kind: HighlightKind;
  day: "today" | "tomorrow";
  text: string;
  /** The number that carries the point, e.g. "-8°" or "70%". */
  value: string;
  /** What that number is, e.g. "降温" / "降雨概率". */
  label: string;
}

interface DayLike {
  dt: number;
  min: number;
  max: number;
  pop?: number;
  precip?: number;
  windMax?: number;
  code?: number;
  sunrise?: number;
  sunset?: number;
}

/** Hour after which the tile looks at tomorrow instead of today. */
export const EVENING_CUTOFF_HOUR = 20;

export function buildHighlight(args: {
  daily: DayLike[];
  hourly: OMHour[];
  tz: number;
  now: number;
  lang: Lang;
  units: "metric" | "imperial";
}): Highlight | null {
  const { daily, hourly, tz, now, lang, units } = args;
  if (!daily.length) return null;

  const zh = lang === "zh";
  const imperial = units === "imperial";

  const localHour = new Date((now + tz) * 1000).getUTCHours();
  const target = localHour >= EVENING_CUTOFF_HOUR ? 1 : 0;
  if (!daily[target]) return null;

  const picked = daily[target];
  const dayKey = (unix: number) => Math.floor((unix + tz) / 86400);
  const targetKey = dayKey(picked.dt);
  const dayHours = hourly.filter((h) => dayKey(h.dt) === targetKey);
  const when = target === 1 ? (zh ? "明天" : "tomorrow") : zh ? "今天" : "today";
  const which: "today" | "tomorrow" = target === 1 ? "tomorrow" : "today";

  /* Comparisons happen in the units the data is in (always °C / m/s — the app
     fetches metric); `imperial` only decides how numbers are printed. Comparing
     °C data against °F thresholds is how a 36 °C heatwave once went unnoticed. */
  const deg = imperial ? "°F" : "°";
  const fmtTemp = (c: number) => (imperial ? Math.round((c * 9) / 5 + 32) : Math.round(c));
  const fmtGust = (ms: number) => (imperial ? Math.round(ms * 2.23694) : Math.round(ms));
  const gustUnit = imperial ? "mph" : "m/s";
  const hotLimit = 35;
  const coldLimit = 0;
  const gustLimit = 15;
  const swingLimit = 5;

  /* ── 1. Day-over-day swing (only meaningful when looking at tomorrow) ── */
  const prev = daily[target - 1];
  if (prev) {
    const delta = picked.max - prev.max;
    if (delta <= -swingLimit)
      return {
        kind: "tempDrop",
        day: which,
        value: `-${Math.abs(Math.round(delta))}${deg}`,
        label: zh ? "降温" : "Drop",
        text: zh
          ? `${when}最高气温 ${fmtTemp(picked.max)}${deg}，比今天低 ${Math.abs(Math.round(delta))}°，注意添衣。`
          : `${when} peaks at ${fmtTemp(picked.max)}${deg}, ${Math.abs(Math.round(delta))}° colder than today.`,
      };
    if (delta >= swingLimit)
      return {
        kind: "tempRise",
        day: which,
        value: `+${Math.round(delta)}${deg}`,
        label: zh ? "升温" : "Rise",
        text: zh
          ? `${when}最高气温 ${fmtTemp(picked.max)}${deg}，比今天高 ${Math.round(delta)}°。`
          : `${when} peaks at ${fmtTemp(picked.max)}${deg}, ${Math.round(delta)}° warmer than today.`,
      };
  }

  /* ── 2. Precipitation inside the selected day only ── */
  const wet = dayHours.filter((h) => h.pop >= 0.5 || h.precip > 0.2);
  if (wet.length) {
    const peak = Math.max(...wet.map((h) => h.pop));
    const pct = `${Math.round(peak * 100)}%`;
    /* Only call the whole day "snow" when every wet hour is snow, and "rain"
       only when every wet hour is rain. The old `some(code 71–86)` check
       looked at a single snowy hour inside a rainy day (or a rain/snow mix)
       and reported the entire event as 降雪. Mixed / uncertain hours now use
       the neutral word 降水 instead of guessing. */
    const wetKind = precipSummaryKind(wet);
    if (wetKind === "snow")
      return {
        kind: "snow",
        day: which,
        value: pct,
        label: zh ? "降雪概率" : "Snow chance",
        text: zh ? `${when}有雪，降水概率 ${pct}。` : `Snow ${when}, ${pct} chance.`,
      };
    if (wetKind === "rain" && wet.some((h) => h.code >= 95))
      return {
        kind: "storm",
        day: which,
        value: pct,
        label: zh ? "雷雨概率" : "Storm chance",
        text: zh
          ? `${when}可能有雷雨，降水概率 ${pct}。`
          : `Thunderstorms possible ${when}, ${pct} chance.`,
      };
    if (wetKind === "rain")
      return {
        kind: "rain",
        day: which,
        value: pct,
        label: zh ? "降雨概率" : "Rain chance",
        text: zh
          ? `${when}有雨，降水概率 ${pct}，记得带伞。`
          : `Rain ${when}, ${pct} chance. Bring an umbrella.`,
      };
    return {
      kind: "precip",
      day: which,
      value: pct,
      label: zh ? "降水概率" : "Precip chance",
      text: zh
        ? `${when}有降水，降水概率 ${pct}，出门记得带伞。`
        : `Precipitation ${when}, ${pct} chance.`,
    };
  }

  /* ── 3. Wind ── */
  const gusty = dayHours.reduce<OMHour | null>((a, b) => (!a || b.gust > a.gust ? b : a), null);
  if (gusty && gusty.gust >= gustLimit) {
    const unit = gustUnit;
    return {
      kind: "wind",
      day: which,
      value: `${fmtGust(gusty.gust)} ${unit}`,
      label: zh ? "阵风" : "Gusts",
      text: zh
        ? `${when}阵风可达 ${fmtGust(gusty.gust)} ${unit}，注意高空坠物。`
        : `Gusts to ${fmtGust(gusty.gust)} ${unit} ${when}.`,
    };
  }

  /* ── 4. Extremes of the selected day ── */
  if (picked.max >= hotLimit)
    return {
      kind: "heat",
      day: which,
      value: `${fmtTemp(picked.max)}${deg}`,
      label: zh ? "最高气温" : "High",
      text: zh
        ? `${when}最高 ${fmtTemp(picked.max)}${deg}，注意防暑补水。`
        : `Highs of ${fmtTemp(picked.max)}${deg} ${when} — stay hydrated.`,
    };
  if (picked.min <= coldLimit)
    return {
      kind: "cold",
      day: which,
      value: `${fmtTemp(picked.min)}${deg}`,
      label: zh ? "最低气温" : "Low",
      text: zh
        ? `${when}最低 ${fmtTemp(picked.min)}${deg}，注意保暖防冻。`
        : `Lows near ${fmtTemp(picked.min)}${deg} ${when} — bundle up.`,
    };

  /* ── 5. Fog ── */
  const foggy = dayHours.find((h) => h.visibility > 0 && h.visibility < 1000);
  if (foggy)
    return {
      kind: "fog",
      day: which,
      value: "<1 km",
      label: zh ? "能见度" : "Visibility",
      text: zh
        ? `${when}能见度不足 1 公里，出行注意安全。`
        : `Visibility below 1 km ${when}. Drive with care.`,
    };

  return null;
}
