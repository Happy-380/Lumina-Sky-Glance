/**
 * Server-side providers for 预警. Never import this from a component — the
 * route at /api/alerts is the only caller.
 */

import type { AlertLevel, AlertSeverity, WeatherAlert } from "@/lib/alerts";
import { OWM_KEY } from "@/lib/weather";

/* ── geography ─────────────────────────────────────────────────────────── */

const inChina = (lat: number, lon: number) => lat > 17 && lat < 54.5 && lon > 73 && lon < 135.5;

const inUS = (lat: number, lon: number) => lat > 16.5 && lat < 72 && lon > -180 && lon < -62;

/* ── 中国: 中央气象台 预警信号 ───────────────────────────────────────────
   One keyless JSON call returns the whole national list (≈1600 entries,
   400 KB) with the issuing office encoded in the title:
     "浙江省杭州市萧山区气象台发布大风黄色预警信号"
   Entries carry no coordinates, so a warning is attributed to a city by the
   area name in that title — which is exactly how the office itself addresses
   the warning. The payload is cached in-process because it is identical for
   every visitor.                                                          */

interface NmcAlert {
  alertid: string;
  issuetime: string;
  title: string;
}

interface NmcPayload {
  data?: { page?: { list?: NmcAlert[] } };
}

const LEVELS: AlertLevel[] = ["蓝色", "黄色", "橙色", "红色"];

const LEVEL_SEVERITY: Record<AlertLevel, AlertSeverity> = {
  红色: "extreme",
  橙色: "severe",
  黄色: "moderate",
  蓝色: "minor",
};

const LEVEL_RANK: Record<AlertLevel, number> = {
  红色: 0,
  橙色: 1,
  黄色: 2,
  蓝色: 3,
};

/** 中国气象局 warning vocabulary → English, for the English UI. */
const EVENT_EN: Record<string, string> = {
  台风: "Typhoon",
  暴雨: "Rainstorm",
  暴雪: "Blizzard",
  寒潮: "Cold Wave",
  大风: "High Wind",
  沙尘暴: "Sandstorm",
  高温: "Extreme Heat",
  干旱: "Drought",
  雷电: "Lightning",
  冰雹: "Hail",
  霜冻: "Frost",
  大雾: "Dense Fog",
  道路结冰: "Icy Roads",
  霾: "Haze",
  强对流: "Severe Convection",
  雷暴大风: "Thunderstorm Wind",
  地质灾害: "Geohazard",
  山洪: "Flash Flood",
  森林火险: "Forest Fire Risk",
  低温: "Low Temperature",
  冰冻: "Freezing",
  大风沙尘: "Blowing Dust",
};

const LEVEL_EN: Record<AlertLevel, string> = {
  红色: "Red",
  橙色: "Orange",
  黄色: "Yellow",
  蓝色: "Blue",
};

/** "浙江省杭州市萧山区" → "浙江" */
const stripArea = (name: string) =>
  name.replace(/(省|市|自治区|特别行政区|自治州|地区|盟|区|县|旗|自治县|镇|乡)$/u, "");

let nmcCache: { at: number; list: NmcAlert[] } | null = null;
const NMC_TTL = 5 * 60 * 1000;

async function loadNmc(): Promise<NmcAlert[]> {
  if (nmcCache && Date.now() - nmcCache.at < NMC_TTL) return nmcCache.list;
  // One call returns every active warning in the country; `pageSize` is capped
  // well above the live count, so there is no pagination to chase.
  const r = await fetch("https://www.nmc.cn/rest/findAlarm?pageNo=1&pageSize=2000", {
    headers: { Accept: "application/json" },
  });
  if (!r.ok) throw new Error(`NMC ${r.status}`);
  const j = (await r.json()) as NmcPayload;
  const list = j.data?.page?.list ?? [];
  nmcCache = { at: Date.now(), list };
  return list;
}

/** "…气象台发布大风黄色预警信号" → issuer / event / level. */
function parseNmc(title: string) {
  const m = title.match(/^(.*?)发布(.*?)(预警信号|预警)$/u);
  if (!m) return null;
  const [, issuer, rest] = m;
  const level = LEVELS.find((l) => rest.endsWith(l));
  if (!level) return null;
  const event = rest.slice(0, rest.length - level.length).trim();
  if (!event) return null;
  return { issuer, event, level };
}

/** "2026/12/07 21:31" — Beijing time, always. */
function nmcTime(s: string) {
  const m = s.match(/(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})/);
  if (!m) return undefined;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 1000 - 8 * 3600;
}

/** Every Chinese name OpenWeather knows for this point, best first. */
async function chineseNames(lat: number, lon: number, place: string): Promise<string[]> {
  const out: string[] = [];
  const hasCjk = /[\u4e00-\u9fa5]/.test(place);
  try {
    const r = await fetch(
      `https://api.openweathermap.org/geo/1.0/reverse?lat=${lat}&lon=${lon}&limit=1&appid=${OWM_KEY}`,
    );
    if (r.ok) {
      const j = (await r.json()) as { name?: string; local_names?: Record<string, string> }[];
      const zh = j[0]?.local_names?.zh;
      if (zh) out.push(zh);
      if (j[0]?.name) out.push(j[0].name);
    }
  } catch {
    /* offline geocoder is not fatal: the display name still works */
  }
  if (hasCjk) out.unshift(place);
  return [...new Set(out)].filter(Boolean);
}

async function nmcAlerts(
  lat: number,
  lon: number,
  place: string,
  lang: "zh" | "en",
): Promise<WeatherAlert[]> {
  const [list, names] = await Promise.all([loadNmc(), chineseNames(lat, lon, place)]);
  const keys = names.map(stripArea).filter((n) => n.length >= 2);
  if (!keys.length) return [];

  type Hit = { event: string; level: AlertLevel; issuer: string; issuedAt?: number; id: string };
  const hits: Hit[] = [];
  for (const a of list) {
    const p = parseNmc(a.title);
    if (!p) continue;
    if (!keys.some((k) => p.issuer.includes(k))) continue;
    hits.push({
      event: p.event,
      level: p.level,
      issuer: p.issuer,
      issuedAt: nmcTime(a.issuetime),
      id: a.alertid,
    });
  }

  /* One warning is usually re-issued by every district office. Collapse them
     into a single card that says how many offices are warning, and lead with
     the most senior issuer (the shortest name is the 市/省 office). */
  const groups = new Map<string, Hit[]>();
  for (const h of hits) {
    const k = `${h.event}|${h.level}`;
    const g = groups.get(k);
    if (g) g.push(h);
    else groups.set(k, [h]);
  }

  const isZh = lang === "zh";
  return [...groups.values()]
    .map((g) => {
      const lead = g.reduce((a, b) => (b.issuer.length < a.issuer.length ? b : a));
      const event = isZh ? lead.event : (EVENT_EN[lead.event] ?? lead.event);
      const levelText = isZh ? lead.level : LEVEL_EN[lead.level];
      const alert: WeatherAlert = {
        id: lead.id,
        title: isZh ? `${lead.event}${lead.level}预警` : `${event} ${levelText} Warning`,
        event,
        level: lead.level,
        issuer: lead.issuer,
        issuedAt: lead.issuedAt,
        severity: LEVEL_SEVERITY[lead.level],
        count: g.length,
        source: "中央气象台",
      };
      return { alert, rank: LEVEL_RANK[lead.level] };
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 4)
    .map((x) => x.alert);
}

/* ── 美国: National Weather Service ────────────────────────────────────── */

const NWS_EVENT_ZH: Record<string, string> = {
  "Tornado Warning": "龙卷风预警",
  "Tornado Watch": "龙卷风监视",
  "Severe Thunderstorm Warning": "强雷暴预警",
  "Severe Thunderstorm Watch": "强雷暴监视",
  "Flash Flood Warning": "山洪预警",
  "Flash Flood Watch": "山洪监视",
  "Flood Warning": "洪水预警",
  "Flood Watch": "洪水监视",
  "Flood Advisory": "洪水提醒",
  "Winter Storm Warning": "暴风雪预警",
  "Winter Storm Watch": "暴风雪监视",
  "Blizzard Warning": "暴雪预警",
  "Lake Effect Snow Warning": "湖效应降雪预警",
  "Winter Weather Advisory": "冬季天气提醒",
  "Ice Storm Warning": "冰冻预警",
  "High Wind Warning": "大风预警",
  "High Wind Watch": "大风监视",
  "Wind Advisory": "大风提醒",
  "Heat Advisory": "高温提醒",
  "Excessive Heat Warning": "酷热预警",
  "Extreme Heat Warning": "极端高温预警",
  "Excessive Heat Watch": "酷热监视",
  "Cold Weather Advisory": "低温提醒",
  "Freeze Warning": "霜冻预警",
  "Hard Freeze Warning": "强霜冻预警",
  "Dense Fog Advisory": "浓雾提醒",
  "Dust Storm Warning": "沙尘暴预警",
  "Wind Chill Advisory": "风寒提醒",
  "Special Weather Statement": "特殊天气声明",
  "High Surf Advisory": "大浪提醒",
  "Rip Current Statement": "离岸流通告",
  "Fire Weather Watch": "火险天气监视",
  "Red Flag Warning": "红旗火险预警",
  "Storm Warning": "风暴预警",
  "Hurricane Warning": "飓风预警",
  "Hurricane Watch": "飓风监视",
  "Tropical Storm Warning": "热带风暴预警",
  "Coastal Flood Advisory": "海岸洪水提醒",
};

const NWS_SEVERITY: Record<string, AlertSeverity> = {
  Extreme: "extreme",
  Severe: "severe",
  Moderate: "moderate",
  Minor: "minor",
  Unknown: "minor",
};

async function nwsAlerts(lat: number, lon: number, lang: "zh" | "en"): Promise<WeatherAlert[]> {
  const r = await fetch(`https://api.weather.gov/alerts/active?point=${lat},${lon}`, {
    headers: {
      Accept: "application/geo+json",
      // NWS asks API consumers to identify themselves.
      "User-Agent": "Lumina Sky Glance (weather app)",
    },
  });
  if (!r.ok) throw new Error(`NWS ${r.status}`);
  const j = (await r.json()) as {
    features?: {
      properties?: {
        id?: string;
        event?: string;
        severity?: string;
        headline?: string;
        sent?: string;
      };
    }[];
  };
  const out: WeatherAlert[] = [];
  for (const f of j.features ?? []) {
    const p = f.properties;
    if (!p?.event) continue;
    const event = lang === "zh" ? (NWS_EVENT_ZH[p.event] ?? p.event) : p.event;
    out.push({
      id: p.id ?? p.event,
      title: event,
      event,
      issuer: "National Weather Service",
      issuedAt: p.sent ? Math.floor(Date.parse(p.sent) / 1000) : undefined,
      severity: NWS_SEVERITY[p.severity ?? "Unknown"] ?? "minor",
      source: "NWS",
    });
  }
  return out.sort((a, b) => rank(b.severity) - rank(a.severity)).slice(0, 4);
}

const rank = (s: AlertSeverity) => ({ extreme: 4, severe: 3, moderate: 2, minor: 1 })[s];

/* ── entry point ───────────────────────────────────────────────────────── */

export async function fetchOfficialAlerts(args: {
  lat: number;
  lon: number;
  place: string;
  lang: "zh" | "en";
}): Promise<WeatherAlert[]> {
  const { lat, lon, place, lang } = args;
  try {
    if (inChina(lat, lon)) return await nmcAlerts(lat, lon, place, lang);
    if (inUS(lat, lon)) return await nwsAlerts(lat, lon, lang);
  } catch {
    /* A provider being down must not break the page — no tile, no error. */
  }
  return [];
}
