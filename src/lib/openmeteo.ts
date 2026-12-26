/**
 * OpenWeather's free plan only exposes 3-hourly / 5-day forecasts
 * (One Call 3.0, /forecast/hourly and /forecast/daily all return 401).
 * Open-Meteo is key-less and gives true 1-hour steps and 10-day dailies,
 * so we use it for the hourly + daily timelines and keep OpenWeather for
 * current conditions and air quality.
 */

export interface OMHour {
  dt: number;
  temp: number;
  feels: number;
  pop: number; // 0..1
  precip: number; // mm
  /** Phase split from the same hourly model run, used for rain/sleet/snow. */
  rain?: number; // mm
  showers?: number; // mm
  snowfall?: number; // cm
  wind: number;
  gust: number;
  windDeg: number;
  /** Mean sea-level pressure, hPa — the same quantity OpenWeather reports. */
  pressure: number;
  humidity: number;
  visibility: number; // meters
  uv: number;
  clouds: number;
  isDay: boolean;
  icon: string;
  description: string;
  code: number;
}

export interface OMDay {
  dt: number;
  min: number;
  max: number;
  pop: number;
  precip: number;
  windMax: number;
  uvMax?: number;
  windDeg: number;
  icon: string;
  description: string;
  code: number;
  sunrise: number;
  sunset: number;
}

export interface OMForecast {
  hourly: OMHour[];
  daily: OMDay[];
  utcOffset: number;
}

/**
 * Map an Open-Meteo WMO weather code (and day/night flag) to the bundled
 * custom weather image asset in /src/assets/images/. Used by the 24-hour,
 * 10-day, and detail-panel icon slots so they render the local Apple-style
 * icons instead of the remote OWM PNGs.
 */
import wClear from "@/assets/images/clear.png";
import wClearNight from "@/assets/images/clear-night.png";
import wPartlyCloudy from "@/assets/images/partlycloudy.png";
import wPartlyCloudyNight from "@/assets/images/partlycloudy-night.png";
import wCloudy from "@/assets/images/cloudy.png";
import wCloud from "@/assets/images/cloud.png";
import wDrizzle from "@/assets/images/drizzle.png";
import wDrizzleNight from "@/assets/images/drizzle-night.png";
import wRain from "@/assets/images/rain.png";
import wHeavyRain from "@/assets/images/heavyrain.png";
import wFreezingRain from "@/assets/images/freezingrain.png";
import wThunderstorm from "@/assets/images/thunderstorm.png";
import wSnow from "@/assets/images/snow.png";
import wHeavySnow from "@/assets/images/heavysnow.png";
import wMist from "@/assets/images/mist.png";
import wFog from "@/assets/images/fog.png";
import wHaze from "@/assets/images/haze.png";

const WMO_IMAGE_FALLBACK = wCloud;

export function weatherImageForWmo(code: number, night = false): string {
  switch (code) {
    case 0:
    case 1:
      return night ? wClearNight : wClear;
    case 2:
      return night ? wPartlyCloudyNight : wPartlyCloudy;
    case 3:
      return wCloudy;
    case 45:
    case 48:
      return night ? wFog : wFog;
    case 51:
    case 53:
    case 55:
      return night ? wDrizzleNight : wDrizzle;
    case 56:
    case 57:
      return wFreezingRain;
    case 61:
      return wRain;
    case 63:
    case 65:
      return wHeavyRain;
    case 66:
    case 67:
      return wFreezingRain;
    case 71:
    case 73:
      return wSnow;
    case 75:
    case 77:
      return wHeavySnow;
    case 80:
    case 81:
    case 82:
      return wHeavyRain;
    case 85:
    case 86:
      return wHeavySnow;
    case 95:
    case 96:
    case 99:
      return wThunderstorm;
    default:
      return code >= 40 && code < 49 ? wMist : WMO_IMAGE_FALLBACK;
  }
}

const WMO: Record<number, { d: string; n: string; zh: string; en: string }> = {
  0: { d: "01d", n: "01n", zh: "晴", en: "Clear sky" },
  1: { d: "01d", n: "01n", zh: "大致晴朗", en: "Mainly clear" },
  2: { d: "02d", n: "02n", zh: "局部多云", en: "Partly cloudy" },
  3: { d: "04d", n: "04n", zh: "阴", en: "Overcast" },
  45: { d: "50d", n: "50n", zh: "雾", en: "Fog" },
  48: { d: "50d", n: "50n", zh: "雾凇", en: "Rime fog" },
  51: { d: "09d", n: "09n", zh: "小毛毛雨", en: "Light drizzle" },
  53: { d: "09d", n: "09n", zh: "毛毛雨", en: "Drizzle" },
  55: { d: "09d", n: "09n", zh: "强毛毛雨", en: "Dense drizzle" },
  56: { d: "09d", n: "09n", zh: "冻毛毛雨", en: "Freezing drizzle" },
  57: { d: "09d", n: "09n", zh: "强冻毛毛雨", en: "Freezing drizzle" },
  61: { d: "10d", n: "10n", zh: "小雨", en: "Light rain" },
  63: { d: "10d", n: "10n", zh: "中雨", en: "Rain" },
  65: { d: "10d", n: "10n", zh: "大雨", en: "Heavy rain" },
  66: { d: "13d", n: "13n", zh: "冻雨", en: "Freezing rain" },
  67: { d: "13d", n: "13n", zh: "强冻雨", en: "Freezing rain" },
  71: { d: "13d", n: "13n", zh: "小雪", en: "Light snow" },
  73: { d: "13d", n: "13n", zh: "中雪", en: "Snow" },
  75: { d: "13d", n: "13n", zh: "大雪", en: "Heavy snow" },
  77: { d: "13d", n: "13n", zh: "雪粒", en: "Snow grains" },
  80: { d: "09d", n: "09n", zh: "阵雨", en: "Rain showers" },
  81: { d: "09d", n: "09n", zh: "强阵雨", en: "Rain showers" },
  82: { d: "09d", n: "09n", zh: "暴雨", en: "Violent showers" },
  85: { d: "13d", n: "13n", zh: "阵雪", en: "Snow showers" },
  86: { d: "13d", n: "13n", zh: "强阵雪", en: "Snow showers" },
  95: { d: "11d", n: "11n", zh: "雷暴", en: "Thunderstorm" },
  96: { d: "11d", n: "11n", zh: "雷暴伴冰雹", en: "Thunderstorm with hail" },
  99: { d: "11d", n: "11n", zh: "强雷暴伴冰雹", en: "Thunderstorm with hail" },
};

export function wmoInfo(code: number, night: boolean, lang: "zh" | "en") {
  const w = WMO[code] ?? WMO[3];
  return { icon: night ? w.n : w.d, description: lang === "zh" ? w.zh : w.en };
}

export async function getOpenMeteo(
  lat: number,
  lon: number,
  units: "metric" | "imperial",
  lang: "zh" | "en",
): Promise<OMForecast> {
  const tempUnit = units === "metric" ? "celsius" : "fahrenheit";
  const windUnit = units === "metric" ? "ms" : "mph";
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,visibility,uv_index,cloud_cover,precipitation_probability,precipitation,rain,showers,snowfall,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,pressure_msl,is_day` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_direction_10m_dominant,uv_index_max,sunrise,sunset` +
    `&forecast_days=10&timeformat=unixtime&timezone=auto` +
    `&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}`;

  const r = await fetch(url);
  if (!r.ok) throw new Error(`Open-Meteo failed: ${r.status}`);
  const d = (await r.json()) as any;

  const h = d.hourly;
  const hourly: OMHour[] = h.time.map((t: number, i: number) => {
    const code = h.weather_code[i] ?? 3;
    const isDay = h.is_day[i] !== 0;
    const info = wmoInfo(code, !isDay, lang);
    return {
      dt: t,
      temp: h.temperature_2m[i] ?? 0,
      feels: h.apparent_temperature?.[i] ?? h.temperature_2m[i] ?? 0,
      pop: (h.precipitation_probability?.[i] ?? 0) / 100,
      precip: h.precipitation?.[i] ?? 0,
      rain: h.rain?.[i],
      showers: h.showers?.[i],
      snowfall: h.snowfall?.[i],
      wind: h.wind_speed_10m[i] ?? 0,
      gust: h.wind_gusts_10m?.[i] ?? 0,
      windDeg: h.wind_direction_10m[i] ?? 0,
      /* MSL, not `surface_pressure`: OpenWeather reports sea-level pressure, and
         comparing a station pressure against it made the chart read ~5 hPa off
         the figure printed beside it. */
      pressure: h.pressure_msl?.[i] ?? 0,
      humidity: h.relative_humidity_2m?.[i] ?? 0,
      visibility: h.visibility?.[i] ?? 0,
      uv: h.uv_index?.[i] ?? 0,
      clouds: h.cloud_cover?.[i] ?? 0,
      isDay,
      code,
      ...info,
    };
  });

  const dd = d.daily;
  const daily: OMDay[] = dd.time.map((t: number, i: number) => {
    const code = dd.weather_code[i] ?? 3;
    const info = wmoInfo(code, false, lang);
    return {
      dt: t,
      min: dd.temperature_2m_min[i],
      max: dd.temperature_2m_max[i],
      pop: (dd.precipitation_probability_max?.[i] ?? 0) / 100,
      precip: dd.precipitation_sum?.[i] ?? 0,
      windMax: dd.wind_speed_10m_max?.[i] ?? 0,
      windDeg: dd.wind_direction_10m_dominant?.[i] ?? 0,
      uvMax: dd.uv_index_max?.[i] ?? 0,
      sunrise: dd.sunrise?.[i] ?? 0,
      sunset: dd.sunset?.[i] ?? 0,
      code,
      ...info,
    };
  });

  return { hourly, daily, utcOffset: d.utc_offset_seconds ?? 0 };
}

/**
 * Air quality from Open-Meteo.
 *
 * OpenWeather's 1–5 index cannot be turned into the 0–500 AQI Chinese readers
 * expect, and its ozone field comes back as 0 for some Chinese grid cells. This
 * endpoint returns the six pollutants in µg/m³, so lib/aqi.ts can do the
 * standard calculation properly.
 */
export interface OMAir {
  pm2_5: number;
  pm10: number;
  o3: number;
  no2: number;
  so2: number;
  co: number;
}

export async function getAirQuality(lat: number, lon: number): Promise<OMAir> {
  const url =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
    `&current=pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Open-Meteo air quality ${r.status}`);
  const j = (await r.json()) as {
    current?: {
      pm2_5?: number;
      pm10?: number;
      ozone?: number;
      nitrogen_dioxide?: number;
      sulphur_dioxide?: number;
      carbon_monoxide?: number;
    };
  };
  const c = j.current ?? {};
  return {
    pm2_5: c.pm2_5 ?? 0,
    pm10: c.pm10 ?? 0,
    o3: c.ozone ?? 0,
    no2: c.nitrogen_dioxide ?? 0,
    so2: c.sulphur_dioxide ?? 0,
    co: c.carbon_monoxide ?? 0,
  };
}
