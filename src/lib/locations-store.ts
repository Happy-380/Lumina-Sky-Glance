import { useEffect, useState } from "react";

export interface SavedLocation {
  id: string;
  name: string;
  country: string;
  state?: string;
  lat: number;
  lon: number;
  /** True for the entry created by geolocation ("我的位置"). */
  isCurrent?: boolean;
}

const KEY = "vertex-weather-locations";
const ACTIVE_KEY = "vertex-weather-active";
const UNITS_KEY = "vertex-weather-units";
const FONT_KEY = "vertex-weather-font";
const EVT = "locations-changed";

export type FontPref = "default" | "handwriting";

/* 首次使用（本地从未写入过城市列表）时预置的默认城市。一旦用户增删，
   就写入真实存储并覆盖默认值。 */
const DEFAULT_LOCATIONS: SavedLocation[] = [
  { id: "39.904_116.407", name: "北京", country: "CN", lat: 39.9042, lon: 116.4074 },
  {
    id: "40.713_-74.006",
    name: "New York",
    country: "US",
    state: "NY",
    lat: 40.7128,
    lon: -74.006,
  },
];

function read(): SavedLocation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return DEFAULT_LOCATIONS;
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function write(locs: SavedLocation[]) {
  localStorage.setItem(KEY, JSON.stringify(locs));
  window.dispatchEvent(new Event(EVT));
}

export function useLocations() {
  const [locs, setLocs] = useState<SavedLocation[]>([]);
  useEffect(() => {
    setLocs(read());
    const h = () => setLocs(read());
    window.addEventListener(EVT, h);
    return () => window.removeEventListener(EVT, h);
  }, []);
  return locs;
}

/**
 * Set (or replace) the geolocated entry. Any previous one loses the flag, so
 * the list can only ever have one 我的位置.
 */
export function upsertCurrentLocation(loc: SavedLocation) {
  const rest = read().filter((l) => !l.isCurrent && l.id !== loc.id);
  write([loc, ...rest]);
  setActiveId(loc.id);
}

export function addLocation(loc: SavedLocation) {
  const cur = read();
  if (cur.some((l) => l.id === loc.id)) return;
  write([...cur, loc]);
}

export function removeLocation(id: string) {
  write(read().filter((l) => l.id !== id));
}

export function makeId(lat: number, lon: number) {
  return `${lat.toFixed(3)}_${lon.toFixed(3)}`;
}

/* ---------- active location ---------- */

export function setActiveId(id: string) {
  localStorage.setItem(ACTIVE_KEY, id);
  window.dispatchEvent(new Event(EVT));
}

export function useActiveId() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    setId(localStorage.getItem(ACTIVE_KEY));
    const h = () => setId(localStorage.getItem(ACTIVE_KEY));
    window.addEventListener(EVT, h);
    return () => window.removeEventListener(EVT, h);
  }, []);
  return id;
}

/* ---------- units ---------- */

export type Units = "metric" | "imperial";

export type TempUnit = "celsius" | "fahrenheit" | "system";
export type WindUnit = "beaufort" | "mph" | "kmh" | "ms" | "kn";
export type PrecipUnit = "mm" | "in";
export type PressureUnit = "mbar" | "inHg" | "mmHg" | "hpa" | "kpa";
export type DistanceUnit = "mi" | "km";

export interface UnitSettings {
  temperature: TempUnit;
  wind: WindUnit;
  precipitation: PrecipUnit;
  pressure: PressureUnit;
  distance: DistanceUnit;
}

/* Wind defaults to m/s, which is what 中国气象局 publishes and what the app's
   own texts ("风速（米/秒）") assume. Beaufort stays selectable, it is just no
   longer the out-of-the-box choice. */
export const DEFAULT_UNITS: UnitSettings = {
  temperature: "system",
  wind: "ms",
  precipitation: "mm",
  pressure: "hpa",
  distance: "km",
};

/* Settings written before this version carried the old wind default; migrate
   them once so existing users see m/s too. */
const UNIT_SETTINGS_VERSION = 2;
const UNIT_SETTINGS_VERSION_KEY = "vertex-weather-unit-settings-version";

const UNIT_SETTINGS_KEY = "vertex-weather-unit-settings";

export function getUnitSettings(): UnitSettings {
  try {
    const raw = localStorage.getItem(UNIT_SETTINGS_KEY);
    if (!raw) return DEFAULT_UNITS;
    const stored = JSON.parse(raw) as Partial<UnitSettings>;
    const version = Number(localStorage.getItem(UNIT_SETTINGS_VERSION_KEY) ?? 0);
    if (version < UNIT_SETTINGS_VERSION && stored.wind === "beaufort") {
      stored.wind = "ms";
      localStorage.setItem(UNIT_SETTINGS_KEY, JSON.stringify(stored));
    }
    localStorage.setItem(UNIT_SETTINGS_VERSION_KEY, String(UNIT_SETTINGS_VERSION));
    return { ...DEFAULT_UNITS, ...stored };
  } catch {
    return DEFAULT_UNITS;
  }
}

export function setUnitSettings(s: UnitSettings) {
  localStorage.setItem(UNIT_SETTINGS_KEY, JSON.stringify(s));
  window.dispatchEvent(new Event(EVT));
}

export function getFontPref(): FontPref {
  try {
    return (localStorage.getItem(FONT_KEY) as FontPref) ?? "default";
  } catch {
    return "default";
  }
}

export function setFontPref(v: FontPref) {
  localStorage.setItem(FONT_KEY, v);
  window.dispatchEvent(new Event("font-changed"));
}

/* The choice lives on <html> so it reaches everything — cards, sheets, and the
   overlays that are portaled to <body>. Same idiom as the `.dark` class. */
function applyFontPref(v: FontPref) {
  const root = document.documentElement;
  if (v === "handwriting") root.dataset.font = "handwriting";
  else delete root.dataset.font;
}

export function useFontPref(): FontPref {
  const [f, setF] = useState<FontPref>("default");
  useEffect(() => {
    const sync = () => {
      const v = getFontPref();
      setF(v);
      applyFontPref(v);
    };
    sync();
    window.addEventListener("font-changed", sync);
    return () => window.removeEventListener("font-changed", sync);
  }, []);
  return f;
}

export function useUnitSettings(): UnitSettings {
  /* Constant first value so SSR and hydration both start from the same state;
     localStorage is only read after mount (see useUnits above). */
  const [s, setS] = useState<UnitSettings>(DEFAULT_UNITS);
  useEffect(() => {
    setS(getUnitSettings());
    const h = () => setS(getUnitSettings());
    window.addEventListener(EVT, h);
    return () => window.removeEventListener(EVT, h);
  }, []);
  return s;
}

/* ---------- unit conversion helpers ---------- */

const BEAUFORT_BANDS = [0.3, 1.5, 3.3, 5.4, 7.9, 10.7, 13.8, 17.1, 20.7, 24.4, 28.4, 32.6];

export function toBeaufort(ms: number): number {
  for (let i = 0; i < BEAUFORT_BANDS.length; i++) {
    if (ms < BEAUFORT_BANDS[i]) return i;
  }
  return 12;
}

export function convertWind(ms: number, unit: WindUnit): { value: number; label: string } {
  switch (unit) {
    case "beaufort":
      return { value: toBeaufort(ms), label: "" };
    case "mph":
      return { value: ms * 2.23694, label: "mph" };
    case "kmh":
      return { value: ms * 3.6, label: "km/h" };
    case "kn":
      return { value: ms * 1.94384, label: "kn" };
    case "ms":
    default:
      return { value: ms, label: "m/s" };
  }
}

export function formatWind(ms: number, unit: WindUnit, lang: "zh" | "en"): string {
  const { value, label } = convertWind(ms, unit);
  const rounded = unit === "beaufort" ? value : Math.round(value);
  if (unit === "beaufort") {
    return lang === "zh" ? `${rounded} 级` : `${rounded}`;
  }
  return lang === "zh" ? `${rounded} ${label}` : `${rounded} ${label}`;
}

export function windUnitLabel(unit: WindUnit, lang: "zh" | "en"): string {
  const map: Record<WindUnit, { zh: string; en: string }> = {
    beaufort: { zh: "级", en: "" },
    mph: { zh: "英里/时", en: "mph" },
    kmh: { zh: "公里/时", en: "km/h" },
    ms: { zh: "米/秒", en: "m/s" },
    kn: { zh: "节", en: "kn" },
  };
  return map[unit][lang];
}

export function convertPrecip(mm: number, unit: PrecipUnit): { value: number; label: string } {
  if (unit === "in") {
    return { value: mm / 25.4, label: "in" };
  }
  return { value: mm, label: "mm" };
}

export function formatPrecip(mm: number, unit: PrecipUnit): string {
  const { value, label } = convertPrecip(mm, unit);
  return `${Math.round(value)} ${label}`;
}

export function convertPressure(hpa: number, unit: PressureUnit): { value: number; label: string } {
  switch (unit) {
    case "mbar":
      return { value: hpa, label: "mbar" };
    case "inHg":
      return { value: hpa / 33.864, label: "inHg" };
    case "mmHg":
      return { value: hpa * 0.750062, label: "mmHg" };
    case "kpa":
      return { value: hpa / 10, label: "kPa" };
    case "hpa":
    default:
      return { value: hpa, label: "hPa" };
  }
}

export function formatPressure(hpa: number, unit: PressureUnit): string {
  const { value, label } = convertPressure(hpa, unit);
  return `${Math.round(value)} ${label}`;
}

export function convertDistance(km: number, unit: DistanceUnit): { value: number; label: string } {
  if (unit === "mi") {
    return { value: km * 0.621371, label: "mi" };
  }
  return { value: km, label: "km" };
}

export function formatDistance(km: number, unit: DistanceUnit): string {
  const { value, label } = convertDistance(km, unit);
  return `${Math.round(value)} ${label}`;
}

/**
 * Convert a temperature *difference*, which is not the same sum as an absolute
 * temperature: a 1 °C drop is 1.8 °F, not 33.8 °F. Every place that prints a
 * delta (平均) has to use this — using the absolute formula is what made a
 * "1° below normal" read as 30 °F.
 */
export function convertTempDelta(celsius: number, unit: "c" | "f"): number {
  return unit === "f" ? celsius * 1.8 : celsius;
}

export function resolveTemperatureUnit(settings: UnitSettings, systemUnits: Units): "c" | "f" {
  if (settings.temperature === "celsius") return "c";
  if (settings.temperature === "fahrenheit") return "f";
  return systemUnits === "metric" ? "c" : "f";
}

export function setUnitsPref(u: Units) {
  localStorage.setItem(UNITS_KEY, u);
  window.dispatchEvent(new Event(EVT));
}

export function useUnits(): Units {
  const [u, setU] = useState<Units>("metric");
  useEffect(() => {
    const get = () => (localStorage.getItem(UNITS_KEY) as Units) || "metric";
    setU(get());
    const h = () => setU(get());
    window.addEventListener(EVT, h);
    return () => window.removeEventListener(EVT, h);
  }, []);
  return u;
}
