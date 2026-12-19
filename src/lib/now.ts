/**
 * One "now" for the whole app.
 *
 * The page mixes two providers: OpenWeather for current conditions and air
 * quality, Open-Meteo for the hourly and daily series. They disagree — not by
 * much, but enough that a tile could read 1022 hPa while the chart beside it was
 * drawn from 1028 hPa (the two report *different* pressures), or show wind at
 * 4 m/s while the curve under it started at 3.
 *
 * So every readout of "now" is built once, here, from the series the charts are
 * drawn from, and OpenWeather only fills the gaps:
 *
 *   Open-Meteo   temperature, feels-like, humidity, pressure (now MSL),
 *                wind, gusts, cloud cover, UV — i.e. everything that also
 *                appears as a curve or a bar somewhere on the page
 *   OpenWeather  the condition text/icon (localised), visibility (capped and
 *                reliable, whereas Open-Meteo occasionally reports 0), sunrise
 *                and sunset
 *
 * The result is a `CurrentWeather` with the same shape, so nothing downstream
 * needed reshaping — the numbers simply agree.
 */

import type { CurrentWeather } from "@/lib/weather";
import type { OMHour } from "@/lib/openmeteo";

/** The hourly sample closest to `now`, or null when there is no series. */
export function nearestHour(hourly: OMHour[] | undefined, now: number): OMHour | null {
  if (!hourly?.length) return null;
  let best = hourly[0];
  let bestDiff = Math.abs(best.dt - now);
  for (const h of hourly) {
    const d = Math.abs(h.dt - now);
    if (d < bestDiff) {
      bestDiff = d;
      best = h;
    }
  }
  // More than an hour and a half away means the series does not cover "now".
  return bestDiff <= 5400 ? best : null;
}

/** Anything that isn't a finite number becomes the fallback — a NaN in a tile
 *  renders as "NaN" (or, with truncation, as nothing at all). */
const finite = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

export function mergeNow(cur: CurrentWeather, hourly: OMHour[] | undefined): CurrentWeather {
  const h = nearestHour(hourly, cur.dt);
  if (!h) {
    // Even the observation alone can be missing fields for some coordinates.
    return {
      ...cur,
      main: {
        ...cur.main,
        temp: finite(cur.main?.temp, 0),
        feels_like: finite(cur.main?.feels_like, finite(cur.main?.temp, 0)),
        humidity: finite(cur.main?.humidity, 0),
        pressure: finite(cur.main?.pressure, 1013),
      },
      wind: { speed: finite(cur.wind?.speed, 0), deg: finite(cur.wind?.deg, 0) },
      visibility: finite(cur.visibility, 10000),
      clouds: { all: finite(cur.clouds?.all, 0) },
    };
  }
  return {
    ...cur,
    main: {
      ...cur.main,
      temp: finite(h.temp, finite(cur.main?.temp, 0)),
      feels_like: finite(h.feels, finite(cur.main?.temp, 0)),
      humidity: finite(h.humidity, 0) || finite(cur.main?.humidity, 0),
      pressure: finite(h.pressure, 0) || finite(cur.main?.pressure, 1013),
    },
    wind: { speed: finite(h.wind, 0), deg: finite(h.windDeg, 0) || finite(cur.wind?.deg, 0) },
    clouds: { all: finite(h.clouds, 0) },
    // Visibility from the observation, not the model: Open-Meteo reports 0 for
    // "not available" and a 0 on a fog tile is worse than a 10 km default.
    visibility: cur.visibility,
  };
}

/**
 * Short-term trend of a series, in the metric's own units.
 *
 * The pressure tile and the pressure sheet both print "rising / falling", and
 * they used to compute it from different windows (next 3 hours vs the whole
 * day), so one could say 上升 while the other said 下降. One function, one
 * answer: the change across the next `span` hours.
 */
export function seriesTrend(
  values: { dt: number; value: number }[],
  now: number,
  span = 3,
): number {
  if (values.length < 2) return 0;
  let idx = 0;
  let best = Infinity;
  for (let i = 0; i < values.length; i++) {
    const d = Math.abs(values[i].dt - now);
    if (d < best) {
      best = d;
      idx = i;
    }
  }
  const a = values[idx];
  const b = values[Math.min(idx + span, values.length - 1)];
  if (!a || !b) return 0;
  return b.value - a.value;
}

export function pressureTrend(hours: { dt: number; pressure: number }[], now: number): number {
  return seriesTrend(
    hours.map((h) => ({ dt: h.dt, value: h.pressure })),
    now,
  );
}
