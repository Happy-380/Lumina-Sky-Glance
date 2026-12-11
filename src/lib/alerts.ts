/**
 * 预警 — official weather warnings.
 *
 * These are *not* derived from the forecast. A warning has an issuer, an
 * official level and a legal meaning, so it can only come from the agency that
 * publishes it:
 *
 *   中国  中央气象台 / 国家预警信息发布中心  (www.nmc.cn 预警信号接口)
 *   美国  National Weather Service        (api.weather.gov, keyless CAP feed)
 *
 * Everything else has no keyless public feed, so it gets no warning tile at
 * all — the layout already has a variant for "no warning", and inventing one
 * would be worse than showing nothing.
 *
 * The providers can only be reached server-side (no CORS, and the Chinese feed
 * is a 400 KB national payload worth caching), so this module is just the
 * contract plus the call to our own `/api/alerts` route.
 */

export type AlertLevel = "红色" | "橙色" | "黄色" | "蓝色";
export type AlertSeverity = "extreme" | "severe" | "moderate" | "minor";

export interface WeatherAlert {
  id: string;
  /** Official wording, e.g. "暴雨黄色预警". */
  title: string;
  /** Warning type without the level, e.g. "暴雨" / "Blizzard Warning". */
  event: string;
  level?: AlertLevel;
  /** Issuing office, e.g. "浙江省杭州市气象台". */
  issuer?: string;
  /** Unix seconds the warning was issued. */
  issuedAt?: number;
  severity: AlertSeverity;
  /** How many sub-districts issued the same warning. */
  count?: number;
  source: "中央气象台" | "NWS";
}

export const LEVEL_COLOR: Record<AlertLevel, string> = {
  红色: "#ef4444",
  橙色: "#f97316",
  黄色: "#eab308",
  蓝色: "#38bdf8",
};

export const SEVERITY_COLOR: Record<AlertSeverity, string> = {
  extreme: "#ef4444",
  severe: "#f97316",
  moderate: "#eab308",
  minor: "#38bdf8",
};

export const alertAccent = (a: WeatherAlert) =>
  a.level ? LEVEL_COLOR[a.level] : SEVERITY_COLOR[a.severity];

export interface AlertQuery {
  lat: number;
  lon: number;
  /** Display name of the place, used to match Chinese district-level warnings. */
  place: string;
  lang: "zh" | "en";
}

export async function getAlerts({ lat, lon, place, lang }: AlertQuery): Promise<WeatherAlert[]> {
  const qs = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    place,
    lang,
  });
  const r = await fetch(`/api/alerts?${qs}`);
  if (!r.ok) return [];
  const j = (await r.json()) as { alerts?: WeatherAlert[] };
  return j.alerts ?? [];
}
