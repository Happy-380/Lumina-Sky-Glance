/**
 * 中国气象局 实况 (中国天气网) — server route.
 *
 * For Chinese cities the official observation is the one to trust: it carries
 * the AQI 中国环境监测总站 publishes, in the 0–500 scale, alongside the
 * station pressure, visibility and wind that 中央气象台 reports. OpenWeather's
 * 1–5 index and its occasionally-zero ozone cannot stand in for that.
 *
 * The three endpoints below are the ones weather.com.cn's own pages call. They
 * only answer with a weather.com.cn Referer, and they send no CORS headers, so
 * the fetch happens here and the browser receives a normalised object.
 */

interface CnObservation {
  cityId: string;
  name: string;
  /** °C */
  temp: number;
  /** m/s */
  wind?: number;
  /** degrees, only when we could map the Chinese direction */
  windDeg?: number;
  windText?: string;
  /** % */
  humidity?: number;
  /** hPa (本站气压) */
  pressure?: number;
  /** km */
  visibility?: number;
  /** 0–500, official */
  aqi?: number;
  /** µg/m³ */
  pm25?: number;
  weather?: string;
  /** HH:mm local */
  observedAt?: string;
}

const REFERER = "http://www.weather.com.cn/";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const CN_WIND_DEG: Record<string, number> = {
  北风: 0,
  东北风: 45,
  东风: 90,
  东南风: 135,
  南风: 180,
  西南风: 225,
  西风: 270,
  西北风: 315,
};

async function get(url: string): Promise<string> {
  const r = await fetch(url, { headers: { Referer: REFERER, "User-Agent": UA } });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.text();
}

/** "北京" → "101010100", via the site's own search. */
async function resolveCityId(name: string): Promise<string | null> {
  const candidates = [name, name.split(" ")[0], name.replace(/市$/, "")];
  for (const q of candidates) {
    if (!q) continue;
    try {
      const text = await get(`http://toy1.weather.com.cn/search?cityname=${encodeURIComponent(q)}`);
      const ref = /"ref":"(\d+)~/.exec(text);
      if (ref) return ref[1];
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

const num = (v: unknown): number | undefined => {
  if (typeof v !== "string") return undefined;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : undefined;
};

export async function fetchCnObservation(name: string): Promise<CnObservation | null> {
  const cityId = await resolveCityId(name);
  if (!cityId) return null;

  const text = await get(`http://d1.weather.com.cn/sk_2d/${cityId}.html`);
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const d = JSON.parse(json) as Record<string, string>;

  const windKmh = num((d.wse ?? "").replace(/[^\d.]/g, ""));
  const wind = windKmh !== undefined ? windKmh / 3.6 : undefined;

  return {
    cityId,
    name: d.cityname ?? name,
    temp: num(d.temp) ?? 0,
    wind,
    windDeg: CN_WIND_DEG[d.WD ?? ""],
    windText: d.WD,
    humidity: num((d.sd ?? "").replace(/[^\d.]/g, "")),
    pressure: num(d.qy),
    visibility: num((d.njd ?? "").replace(/[^\d.]/g, "")),
    aqi: num(d.aqi),
    pm25: num(d.aqi_pm25),
    weather: d.weather,
    observedAt: d.time,
  };
}
