/**
 * China AQI (HJ 633-2012).
 *
 * OpenWeather reports a 1–5 index, which is meaningless to a Chinese reader:
 * the standard here is 0–500, computed per pollutant as an IAQI and reported as
 * the worst one. The 24-hour breakpoints below are the official table, so the
 * number shown matches 中国环境监测总站's published AQI rather than being an
 * invented scale.
 */

export type ChinaAqiCategory = "优" | "良" | "轻度污染" | "中度污染" | "重度污染" | "严重污染";

export interface AqiResult {
  aqi: number;
  category: ChinaAqiCategory;
  /** Pollutant that produced the reported AQI. */
  primary: string;
}

export interface Pollutants {
  pm2_5?: number; // µg/m³, 24 h
  pm10?: number; // µg/m³, 24 h
  o3?: number; // µg/m³, 8 h
  no2?: number; // µg/m³, 24 h
  so2?: number; // µg/m³, 24 h
  co?: number; // µg/m³, 24 h
}

/* [concentration breakpoints, IAQI breakpoints] — HJ 633-2012 表 1. */
const TABLE: Record<string, [number[], number[]]> = {
  pm2_5: [
    [0, 35, 75, 115, 150, 250, 350, 500],
    [0, 50, 100, 150, 200, 300, 400, 500],
  ],
  pm10: [
    [0, 50, 150, 250, 350, 420, 500, 600],
    [0, 50, 100, 150, 200, 300, 400, 500],
  ],
  o3: [
    [0, 100, 160, 215, 265, 800],
    [0, 50, 100, 150, 200, 300],
  ],
  no2: [
    [0, 40, 80, 180, 280, 565, 750, 940],
    [0, 50, 100, 150, 200, 300, 400, 500],
  ],
  so2: [
    [0, 50, 150, 475, 800, 1600, 2100, 2620],
    [0, 50, 100, 150, 200, 300, 400, 500],
  ],
  // CO is reported by both APIs in µg/m³; the table is in mg/m³.
  co: [
    [0, 2, 4, 14, 24, 36, 48, 60],
    [0, 50, 100, 150, 200, 300, 400, 500],
  ],
};

const LABEL: Record<string, string> = {
  pm2_5: "PM2.5",
  pm10: "PM10",
  o3: "O₃",
  no2: "NO₂",
  so2: "SO₂",
  co: "CO",
};

function iaqi(key: string, concentration: number): number {
  const [c, i] = TABLE[key];
  if (concentration <= c[0]) return 0;
  for (let k = 1; k < c.length; k++) {
    if (concentration <= c[k]) {
      const lo = c[k - 1];
      const hi = c[k];
      const loI = i[k - 1];
      const hiI = i[k];
      return Math.round(((hiI - loI) / (hi - lo)) * (concentration - lo) + loI);
    }
  }
  return 500;
}

/** English label for the category, for the en UI. */
const CATEGORY_EN: Record<ChinaAqiCategory, string> = {
  优: "Good",
  良: "Moderate",
  轻度污染: "Lightly polluted",
  中度污染: "Moderately polluted",
  重度污染: "Heavily polluted",
  严重污染: "Severely polluted",
};

export function categoryLabel(aqi: number, lang: "zh" | "en"): string {
  const c = categoryOf(aqi);
  return lang === "zh" ? c : CATEGORY_EN[c];
}

export function categoryOf(aqi: number): ChinaAqiCategory {
  if (aqi <= 50) return "优";
  if (aqi <= 100) return "良";
  if (aqi <= 150) return "轻度污染";
  if (aqi <= 200) return "中度污染";
  if (aqi <= 300) return "重度污染";
  return "严重污染";
}

export function chinaAqi(p: Pollutants): AqiResult | null {
  let best = { aqi: -1, primary: "" };
  for (const key of Object.keys(TABLE)) {
    const raw = p[key as keyof Pollutants];
    if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
    // CO arrives in µg/m³, the table is mg/m³.
    const value = key === "co" ? raw / 1000 : raw;
    const v = iaqi(key, value);
    if (v > best.aqi) best = { aqi: v, primary: LABEL[key] };
  }
  if (best.aqi < 0) return null;
  return { aqi: best.aqi, category: categoryOf(best.aqi), primary: best.primary };
}
