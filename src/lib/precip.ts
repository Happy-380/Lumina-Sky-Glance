/**
 * Rain / sleet / snow classification for precipitation colours and wording.
 *
 * WMO weather codes alone are not enough to name a day's precipitation:
 * "rain and snow mixed" has no reliable hourly code in Open-Meteo, and one
 * snowy hour inside an otherwise rainy day is still mostly rain. We therefore
 * prefer the model's phase amounts (`rain`, `showers`, `snowfall`) when they
 * are present, then fall back to the WMO code, then to temperature.
 */

export type PrecipKind = "rain" | "sleet" | "snow";

export interface PrecipHourLike {
  code?: number;
  temp?: number;
  precip?: number;
  pop?: number;
  /** Liquid rain, mm. */
  rain?: number;
  /** Convective liquid showers, mm. */
  showers?: number;
  /** Snowfall, cm. */
  snowfall?: number;
}

const WMO_SNOW = new Set([71, 73, 75, 77, 85, 86]);
/** WMO 68/69: rain or drizzle and snow. Not always emitted, but handle it. */
const WMO_SLEET = new Set([68, 69]);
const WMO_RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
const EPS = 0.001;

/**
 * Phase of one forecast hour, or `null` when the hour is dry. Amounts win over
 * codes: both liquid and snow present ⇒ sleet, only snow ⇒ snow, only liquid
 * ⇒ rain. OWM condition ids (2xx–6xx, used by the fallback forecast) are also
 * understood so the fallback never labels rain as snow.
 */
export function precipKindOf(hour: PrecipHourLike): PrecipKind | null {
  const hasSnowAmount = typeof hour.snowfall === "number";
  const hasRainAmount = typeof hour.rain === "number" || typeof hour.showers === "number";
  const snow = hasSnowAmount ? (hour.snowfall ?? 0) : 0;
  const liquid = (hour.rain ?? 0) + (hour.showers ?? 0);

  const code = hour.code;
  const wmoWet =
    typeof code === "number" && (WMO_SNOW.has(code) || WMO_SLEET.has(code) || WMO_RAIN.has(code));
  // OpenWeather condition ids live in 2xx–6xx (7xx/8xx are atmosphere/clouds).
  const owmSnow = typeof code === "number" && code >= 600 && code < 700;
  const owmRain = typeof code === "number" && code >= 200 && code < 600;
  const wet =
    snow > EPS || liquid > EPS || wmoWet || owmSnow || owmRain || (hour.precip ?? 0) > EPS;
  if (!wet) return null;

  if (hasSnowAmount || hasRainAmount) {
    if (snow > EPS && liquid > EPS) return "sleet";
    if (snow > EPS) return "snow";
    if (liquid > EPS) return "rain";
  }

  if (typeof code === "number") {
    if (WMO_SLEET.has(code)) return "sleet";
    if (WMO_SNOW.has(code) || owmSnow) return "snow";
    if (WMO_RAIN.has(code) || owmRain) return "rain";
  }

  // Last resort when only total precipitation / probability is available:
  // near-freezing air can make the phase ambiguous, so call it sleet.
  if (typeof hour.temp === "number") {
    if (hour.temp <= -1.5) return "snow";
    if (hour.temp <= 1) return "sleet";
  }
  return "rain";
}

/** CSS colour token for a phase. Used by strips, daily bars and the detail chart. */
export function precipColor(kind: PrecipKind | null | undefined): string {
  if (kind === "snow") return "var(--weather-snow)";
  if (kind === "sleet") return "var(--weather-sleet)";
  return "var(--weather-rain)";
}

/**
 * Combine the phases of several hours into one 2-hour bucket. A bucket that
 * contains both liquid and frozen precipitation is drawn purple (sleet).
 */
export function combinePrecipKinds(kinds: Array<PrecipKind | null | undefined>): PrecipKind | null {
  const present = kinds.filter((kind): kind is PrecipKind => !!kind);
  if (!present.length) return null;
  const first = present[0];
  return present.every((kind) => kind === first) ? first : "sleet";
}

/**
 * Icon phase for a day's probability readout. Any frozen precipitation turns
 * the droplet into a snowflake (white when actual snow is involved, purple
 * when the day is only a rain/snow mix).
 */
export function precipIconKind(hours: PrecipHourLike[]): "rain" | "sleet" | "snow" | null {
  const kinds = hours.map(precipKindOf).filter((kind): kind is PrecipKind => kind !== null);
  if (!kinds.length) return null;
  if (kinds.every((kind) => kind === "rain")) return "rain";
  if (kinds.some((kind) => kind === "snow")) return "snow";
  return "sleet";
}

/**
 * Conservative wording for the 天气重点 card: only call it "snow" when every
 * wet hour is snow, and only call it "rain" when every wet hour is rain.
 * Mixed / sleet / indeterminate hours return `null`, which the caller prints
 * as generic "precipitation" rather than risking "rain written as snow".
 */
export function precipSummaryKind(hours: PrecipHourLike[]): "rain" | "snow" | null {
  const kinds = hours.map(precipKindOf).filter((kind): kind is PrecipKind => kind !== null);
  if (!kinds.length) return null;
  if (kinds.every((kind) => kind === "snow")) return "snow";
  if (kinds.every((kind) => kind === "rain")) return "rain";
  return null;
}
