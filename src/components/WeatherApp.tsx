import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "@tanstack/react-router";
import { Loader2, List, MoreHorizontal, Check, Pencil, Navigation } from "lucide-react";
import {
  getCurrent,
  getForecast,
  getAir,
  summarizeDaily,
  reverseGeocode,
  type DailySummary,
} from "@/lib/weather";
import { getOpenMeteo, type OMDay, type OMHour } from "@/lib/openmeteo";
import {
  useLocations,
  useActiveId,
  useUnits,
  useUnitSettings,
  useFontPref,
  setUnitsPref,
  setFontPref,
  setActiveId,
  makeId,
  upsertCurrentLocation,
  resolveTemperatureUnit,
  type SavedLocation,
} from "@/lib/locations-store";
import { detectLang, makeT, formatTimeL, isNightAt, type Lang } from "@/lib/i18n";
import { weatherGradient } from "@/lib/gradient";
import { weatherBackgroundUrl } from "@/lib/weather-background";
import { buildHighlight } from "@/lib/highlights";
import { mergeNow, pressureTrend as pressureTrendOf } from "@/lib/now";
import { climateNormals, hourlyNormals } from "@/lib/climate";
import { chinaAqi } from "@/lib/aqi";
import { getAirQuality } from "@/lib/openmeteo";
import { getAlerts } from "@/lib/alerts";
import { Dashboard } from "@/components/Dashboard";
import { AlertSheet } from "@/components/NoticeCards";
import { CityOverlay } from "@/components/CityList";
import { UnitSettingsSheet } from "@/components/UnitSettings";
import { MetricDetail, type MetricKey } from "@/components/MetricDetail";
import logoMark from "@/assets/icons/logo.png";

const DEFAULT: SavedLocation = {
  id: makeId(40.7128, -74.006),
  name: "New York",
  country: "US",
  lat: 40.7128,
  lon: -74.006,
};

export function WeatherApp() {
  /* Deterministic initial value so SSR and the first client (hydration) render
     match. `navigator.language` is only read after mount — reading it during
     hydration would differ from the server and trigger a full-client re-render
     (the "page refresh" on load). */
  const [lang, setLang] = useState<Lang>("en");
  const T = useMemo(() => makeT(lang), [lang]);
  const owmLang = lang === "zh" ? "zh_cn" : "en";
  /* Everything persisted (language, saved cities, active city) is read on the
     first client effect. Do not start any request against the SSR fallback
     ("en" + New York) before that read has landed: it wasted a full set of
     requests and then switched city/language, so the slower cards were still
     loading long after the rest of the dashboard had appeared. */
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
    setLang(detectLang());
  }, []);

  const locations = useLocations();
  const activeId = useActiveId();
  const units = useUnits();
  const unitSettings = useUnitSettings();
  const tempUnit = resolveTemperatureUnit(unitSettings, units);
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<MetricKey | null>(null);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const fontPref = useFontPref();
  const [alertsOpen, setAlertsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const h = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menuOpen]);

  const active = locations.find((l) => l.id === activeId) ?? locations[0] ?? DEFAULT;

  /* Two separate problems lived in these four queries.
   *
   * 1. Units. They were fetched in the *display* unit, so an imperial user got
   *    °F back and the display code converted it again as if it were °C — hence
   *    "8° shows as 1170°F". Everything is fetched in metric now and converted
   *    exactly once, where it is printed.
   *
   * 2. Placeholder data. `placeholderData: previous` kept the last result no
   *    matter which city it belonged to, so switching city briefly showed the
   *    old city's numbers — "data from another city". The previous result is
   *    only reused when the coordinates match.
   */
  const samePlace = <T,>(
    previous: T | undefined,
    previousQuery: { queryKey: readonly unknown[] } | undefined,
  ) => {
    const [, lat, lon] = (previousQuery?.queryKey ?? []) as [string, number, number];
    return lat === active.lat && lon === active.lon ? previous : undefined;
  };

  const current = useQuery({
    queryKey: ["current", active.lat, active.lon, "metric", owmLang],
    queryFn: () => getCurrent(active.lat, active.lon, "metric", owmLang),
    enabled: hydrated,
    placeholderData: samePlace,
    retry: 1,
    retryDelay: 500,
    refetchOnWindowFocus: false,
  });
  const forecast = useQuery({
    queryKey: ["forecast", active.lat, active.lon, "metric", owmLang],
    queryFn: () => getForecast(active.lat, active.lon, "metric", owmLang),
    enabled: hydrated,
    placeholderData: samePlace,
    retry: 1,
    retryDelay: 500,
    refetchOnWindowFocus: false,
  });
  const air = useQuery({
    queryKey: ["air", active.lat, active.lon],
    queryFn: async () => {
      /* Start both providers at once. They used to run one after another, so
         a slow/failed Open-Meteo answer pushed the fallback's round-trip on
         top of it and the AQI card was the last thing to arrive. */
      const omPromise = getAirQuality(active.lat, active.lon);
      const legacyPromise = getAir(active.lat, active.lon);
      // The losing provider must not surface as an unhandled rejection.
      legacyPromise.catch(() => undefined);
      try {
        const om = await omPromise;
        if (om.pm2_5 > 0 || om.pm10 > 0) {
          const aqi = chinaAqi(om);
          if (aqi) return { ...om, ...aqi };
        }
      } catch {
        /* fall through to OpenWeather */
      }
      const legacy = await legacyPromise;
      const c = legacy.list[0].components as Record<string, number>;
      const converted = {
        pm2_5: c.pm2_5 ?? 0,
        pm10: c.pm10 ?? 0,
        o3: c.o3 ?? 0,
        no2: c.no2 ?? 0,
        so2: c.so2 ?? 0,
        co: c.co ?? 0,
      };
      const aqi = chinaAqi(converted);
      return { ...converted, aqi: aqi?.aqi ?? 0, category: aqi?.category, primary: aqi?.primary };
    },
    enabled: hydrated,
    placeholderData: samePlace,
    retry: 1,
    retryDelay: 500,
    refetchOnWindowFocus: false,
  });
  // 1-hour steps + 10 days (OpenWeather's free plan tops out at 3h / 5 days)
  const om = useQuery({
    queryKey: ["om", active.lat, active.lon, "metric", lang],
    queryFn: () => getOpenMeteo(active.lat, active.lon, "metric", lang),
    enabled: hydrated,
    placeholderData: samePlace,
    retry: 1,
    retryDelay: 500,
    refetchOnWindowFocus: false,
  });

  /* Everything below reads `cur`, never `current.data`: it is the observation
     with the model's series values folded in, so a tile and the chart behind it
     can never print two different numbers. */
  const cur = useMemo(
    () => (current.data ? mergeNow(current.data, om.data?.hourly) : undefined),
    [current.data, om.data],
  );

  const tz = cur?.timezone ?? om.data?.utcOffset ?? 0;
  const nowTs = cur?.dt ?? Math.floor(Date.now() / 1000);

  // Hourly: true 1h resolution when Open-Meteo answers, else OWM 3h steps.
  const hourly: OMHour[] = useMemo(() => {
    if (om.data) {
      return om.data.hourly.filter((h) => h.dt >= nowTs - 3600).slice(0, 24);
    }
    return (forecast.data?.list ?? []).slice(0, 10).map((i) => ({
      dt: i.dt,
      temp: i.main.temp,
      feels: i.main.temp,
      pop: i.pop ?? 0,
      precip: 0,
      wind: i.wind.speed,
      gust: i.wind.speed * 1.4,
      windDeg: 0,
      pressure: i.main.pressure ?? 0,
      humidity: i.main.humidity ?? 0,
      visibility: 10000,
      uv: 0,
      clouds: 0,
      isDay: true,
      icon: i.weather[0].icon,
      description: i.weather[0].description,
      code: i.weather[0].id,
    }));
  }, [om.data, forecast.data, nowTs]);

  // Daily: 10 days from Open-Meteo, falling back to the OWM 5-day summary.
  const daily = useMemo(() => {
    const base: (DailySummary & Partial<OMDay>)[] = om.data
      ? om.data.daily
      : forecast.data
        ? summarizeDaily(forecast.data.list, tz)
        : [];
    const list = base.slice();
    if (list.length && cur) {
      /* Keep today's bar honest: it has to contain the current reading, but a
         degenerate range (min === max) makes the temperature bar render as a
         single dot, which reads as broken data. Widen it by a degree instead. */
      let max = Math.max(list[0].max, cur.main.temp);
      const min = Math.min(list[0].min, cur.main.temp);
      if (!(max > min)) {
        max = Math.round(min + 1);
      }
      list[0] = { ...list[0], max, min };
    }
    return list;
  }, [om.data, forecast.data, cur, tz]);

  /* One trend for the tile and the sheet (next three hours, same series). */
  const pressureTrend = useMemo(
    () => pressureTrendOf(om.data?.hourly ?? hourly, nowTs),
    [om.data, hourly, nowTs],
  );

  const night = cur ? isNightAt(cur.dt, cur.sys.sunrise, cur.sys.sunset) : false;

  useEffect(() => {
    if (!cur) return;
    const root = document.documentElement;
    if (night) root.classList.add("dark");
    else root.classList.remove("dark");
  }, [night, cur]);

  const bg = weatherGradient(cur?.weather[0]?.id, night);
  // Full-page weather image (day/night + condition) that replaces the plain
  // gradient once the current weather is known; the gradient stays underneath
  // as the loading fallback.
  const bgImage = weatherBackgroundUrl(cur?.weather[0]?.id, night);

  /* 中国气象局 实况: used for the official AQI (0–500). The numeric forecast
     series stay on Open-Meteo — splicing a station reading into a model curve
     is what produced earlier "1028 vs 1022" mismatches. */
  const inChina = active.lat > 17 && active.lat < 54.5 && active.lon > 73 && active.lon < 135.5;
  const cnObs = useQuery({
    queryKey: ["cn-obs", active.name, active.lat, active.lon],
    queryFn: async () => {
      const r = await fetch(`/api/cn-weather?name=${encodeURIComponent(active.name)}`);
      if (!r.ok) return null;
      const j = (await r.json()) as { observation: { aqi?: number; pm25?: number } | null };
      return j.observation;
    },
    enabled: hydrated && inChina,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
    retryDelay: 500,
  });

  /* Ten-year normals for this calendar date — the baseline the 平均 tile
     compares today's high against. Cached for a day: it never moves. */
  const normals = useQuery({
    queryKey: ["normals", active.lat, active.lon, new Date().toDateString()],
    queryFn: () => climateNormals(active.lat, active.lon, new Date()),
    enabled: hydrated,
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  /* Hour-by-hour normal range for the same date — the band in the 平均 sheet. */
  const hourNormals = useQuery({
    queryKey: ["normals-hourly", active.lat, active.lon, new Date().toDateString()],
    queryFn: () => hourlyNormals(active.lat, active.lon, new Date()),
    enabled: hydrated,
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  /* The highlight needs the *selected day's* hours, which may be tomorrow, so it
     gets the full series rather than the 24-hour window. */
  const allHoursForHighlight = om.data?.hourly ?? hourly;

  /* Row a of the dashboard. `highlight` is our own read of today/tomorrow —
     the one thing worth knowing, not a warning. `alerts` are official
     warnings from the issuing agency. Together they pick the grid variant. */
  const highlight = useMemo(
    () => buildHighlight({ daily, hourly: allHoursForHighlight, tz, now: nowTs, lang, units }),
    [daily, allHoursForHighlight, tz, nowTs, lang, units],
  );

  const alertsQuery = useQuery({
    queryKey: ["alerts", active.lat, active.lon, active.name, lang],
    queryFn: () => getAlerts({ lat: active.lat, lon: active.lon, place: active.name, lang }),
    enabled: hydrated,
    /* Reuse the previous answer only for the same coordinates. Keeping another
       city's warnings on screen while the new city loaded was the other half
       of the "this notice appears and disappears" bug. */
    placeholderData: samePlace,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
    retry: 1,
    retryDelay: 500,
  });
  const alerts = alertsQuery.data ?? [];

  /* 0–500 China AQI. The official figure from 中国天气网 wins when we have it;
     otherwise it is computed from the Open-Meteo pollutant concentrations. */
  const airNow = useMemo(() => {
    const d = air.data;
    const official = cnObs.data?.aqi;
    if (typeof official === "number" && official > 0) {
      return {
        aqi: official,
        pm2_5: cnObs.data?.pm25 ?? d?.pm2_5 ?? 0,
        pm10: d?.pm10 ?? 0,
        o3: d?.o3 ?? 0,
        no2: d?.no2,
        so2: d?.so2,
        co: d?.co,
      };
    }
    if (!d) return undefined;
    return {
      aqi: d.aqi,
      pm2_5: d.pm2_5,
      pm10: d.pm10,
      o3: d.o3,
      no2: d.no2,
      so2: d.so2,
      co: d.co,
    };
  }, [air.data, cnObs.data]);

  const todayHi = daily.length ? Math.round(daily[0].max) : Math.round(cur?.main.temp ?? 0);
  const todayLo = daily.length ? Math.round(daily[0].min) : Math.round(cur?.main.temp ?? 0);

  const toDisplayTemp = (celsius: number) => {
    if (tempUnit === "f") return Math.round((celsius * 9) / 5 + 32);
    return Math.round(celsius);
  };
  const tempSuffix = tempUnit === "f" ? "°F" : "°";

  /* "我的位置" is whichever entry was created by geolocation, not simply the
     first one in the list. */
  const isMyLocation = !!active.isCurrent;

  /* One line of status for the top bar: offline beats updating beats idle. */
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const busy = current.isFetching || om.isFetching || forecast.isFetching || air.isFetching;
  const status = !online
    ? { text: T.t("offline"), tone: "warn" as const }
    : busy
      ? { text: T.t("updating"), tone: "info" as const }
      : { text: "", tone: "info" as const };

  /* The row-a cards (天气重点 / 预警 / AQI) read from the slower sources:
     the forecast series, the official warning feed and the air-quality
     lookup. Rendering the dashboard as soon as `cur` arrived made those three
     pop in later — and changed the grid from one variant to another after the
     user had already started reading it. Wait until every source that decides
     their presence has settled, then paint the dashboard once. Failures settle
     too (React Query marks the query as errored), so a broken optional feed
     can never hold the page hostage. */
  const forecastSourceReady = !!om.data || (!om.isPending && !forecast.isPending);
  const dashboardReady =
    !!cur &&
    forecastSourceReady &&
    !air.isPending &&
    !alertsQuery.isPending &&
    (!inChina || !cnObs.isPending);

  /* Geolocation: browser position → reverse geocode → the "我的位置" entry. */
  const [locating, setLocating] = useState(false);
  const locate = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        let name = T.t("myLocation");
        let country = "";
        let state: string | undefined;
        try {
          const [geo] = await reverseGeocode(lat, lon);
          if (geo) {
            name = geo.name;
            country = geo.country;
            state = geo.state;
          }
        } catch {
          /* keep the generic label */
        }
        const loc = { id: makeId(lat, lon), name, country, state, lat, lon, isCurrent: true };
        upsertCurrentLocation(loc);
        setLocating(false);
      },
      () => setLocating(false),
      { timeout: 10000, maximumAge: 60000 },
    );
  };

  return (
    <>
      {/* Viewport backdrop. Fixed to the viewport, outside the transformed
         `.page-enter` subtree, so scrolling the page never drags it along.
         The image is scaled with `object-fit: cover` (aspect ratio preserved)
         until it covers the whole viewport; its top edge stays at the top and
         the horizontal crop is centred. No ratio maths, no blurred padding
         band below the picture. The weather gradient underneath is the
         loading/fallback colour. */}
      <SkyBackdrop gradient={bg} image={hydrated ? bgImage : undefined} />
      <div className="page-enter relative z-10 min-h-screen w-full overflow-x-hidden text-white">
        {/* City list overlay, opened from the top-left button on every layout:
         a floating panel on wide screens, a bottom sheet on phones and
         portrait tablets. Portaled to body so the `.page-enter` transform on
         this page can't become its containing block. */}
        {hydrated && <CityOverlay open={drawerOpen} onClose={() => setDrawerOpen(false)} />}
        {/* Corner controls. Portaled to <body>: `.page-enter` keeps
         `will-change: transform`, which would trap `position: fixed` inside the
         page box and drag the buttons along with the content column. */}
        {hydrated &&
          createPortal(
            <div className="pointer-events-none fixed inset-x-0 top-0 z-40">
              <div className="flex items-start justify-between px-3 pt-[max(0.5rem,env(safe-area-inset-top))]">
                <button
                  onClick={() => setDrawerOpen(true)}
                  data-glass-ignore
                  className="sky-chip pointer-events-auto inline-flex h-10 w-10 items-center justify-center text-white"
                  aria-label={T.t("cityList")}
                >
                  <List className="h-4 w-4" />
                </button>

                <div className="relative pointer-events-auto" ref={menuRef}>
                  <button
                    onClick={() => setMenuOpen((v) => !v)}
                    data-glass-ignore
                    className="sky-chip inline-flex h-10 w-10 items-center justify-center text-white"
                    aria-label="Menu"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  {menuOpen && (
                    <div
                      data-glass-ignore
                      className="menu-pop absolute right-0 top-full z-40 mt-2 w-52 overflow-hidden rounded-2xl border border-white/15 bg-[rgba(12,18,28,0.92)] text-sm text-white backdrop-blur-2xl shadow-2xl"
                    >
                      <MenuItem
                        icon={<Pencil className="h-4 w-4" />}
                        label={T.t("editList")}
                        to="/cities"
                        onClick={() => setMenuOpen(false)}
                      />
                      <div className="h-px bg-white/10" />
                      <MenuItem
                        icon={<Navigation className="h-4 w-4" />}
                        label={T.t("useMyLocation")}
                        onClick={() => {
                          setMenuOpen(false);
                          locate();
                        }}
                      />
                      <div className="h-px bg-white/10" />
                      <MenuItem
                        icon={<span className="w-4 text-center">°C</span>}
                        label={T.t("celsius")}
                        checked={units === "metric"}
                        onClick={() => {
                          setUnitsPref("metric");
                          setMenuOpen(false);
                        }}
                      />
                      <MenuItem
                        icon={<span className="w-4 text-center">°F</span>}
                        label={T.t("fahrenheit")}
                        checked={units === "imperial"}
                        onClick={() => {
                          setUnitsPref("imperial");
                          setMenuOpen(false);
                        }}
                      />
                      <div className="h-px bg-white/10" />
                      <MenuItem
                        icon={<span className="w-4 text-center text-xs">U</span>}
                        label={T.t("units")}
                        onClick={() => {
                          setMenuOpen(false);
                          setUnitsOpen(true);
                        }}
                      />
                      <div className="h-px bg-white/10" />
                      <MenuItem
                        icon={<span className="w-4 text-center text-xs">Aa</span>}
                        label={T.t("fontDefault")}
                        checked={fontPref === "default"}
                        onClick={() => {
                          setFontPref("default");
                          setMenuOpen(false);
                        }}
                      />
                      <MenuItem
                        icon={<span className="w-4 text-center text-xs italic">Aa</span>}
                        label={T.t("fontHandwriting")}
                        checked={fontPref === "handwriting"}
                        onClick={() => {
                          setFontPref("handwriting");
                          setMenuOpen(false);
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Status band: it sits *above* the page, and the page is pushed down by
         exactly its height — the message never competes with the buttons. */}
        <div
          className="status-band"
          data-visible={status.text ? "true" : "false"}
          aria-live="polite"
        >
          <div className="flex h-9 items-center justify-center px-14 text-center">
            <span
              key={status.text}
              className={`status-line truncate text-[13px] ${
                status.tone === "warn" ? "text-amber-200" : "text-white/70"
              }`}
            >
              {status.text}
            </span>
          </div>
        </div>

        <div
          className="page-shift relative mx-auto flex min-h-screen w-full min-w-0 max-w-2xl flex-col px-4 pb-6 pt-14 md:px-6 lg:max-w-[86rem] lg:pb-8"
          data-band={status.text ? "true" : "false"}
        >
          {/* Top bar. The city list button sits at the top left on every
           layout: a side panel on wide screens, a bottom sheet on phones and
           portrait tablets (see CityOverlay). */}
          <main className="flex min-w-0 flex-1 flex-col gap-4">
            {!dashboardReady && !current.isError && (
              <div className="flex flex-col items-center justify-center gap-3 py-24">
                <img
                  src={logoMark}
                  alt="Lumina Sky Glance"
                  className="h-20 w-20 select-none object-contain drop-shadow-[0_4px_16px_rgba(0,0,0,0.25)]"
                  draggable={false}
                />
                <Loader2 className="h-5 w-5 animate-spin text-white/70" />
              </div>
            )}
            {!cur && current.isError && (
              <div className="rounded-2xl border border-red-300/30 bg-red-500/20 p-4 text-sm">
                {T.t("errorLoad")}
              </div>
            )}
            {dashboardReady && cur && (
              <>
                {/* Hero — same vertical rhythm as the iOS app: place label, city,
                 reading, high/low, then feels-like. Nothing else competes. */}
                <section className="sky-hero-shadow px-2 pb-2 pt-1 text-center">
                  {/* Opaque tints, never white/alpha: the shadow paints beneath
                      the glyphs, so a translucent fill lets it bleed through
                      the strokes and makes the text look dirty. */}
                  {isMyLocation && <p className="text-sm text-[#e8f1fb]">{T.t("myLocation")}</p>}
                  <h1 className="text-[28px] font-medium leading-tight tracking-tight text-white md:text-[32px]">
                    {active.name}
                  </h1>
                  <div className="mt-0.5 flex items-start justify-center">
                    <span
                      className="font-thin leading-[0.94] tracking-[-0.03em] text-white"
                      style={{ fontSize: "clamp(68px, 19vw, 104px)" }}
                    >
                      {toDisplayTemp(cur.main.temp)}
                    </span>
                    <span
                      className="font-thin leading-none text-[#e8f1fb]"
                      style={{ fontSize: "clamp(26px, 7vw, 38px)" }}
                    >
                      {tempSuffix}
                    </span>
                  </div>
                  {/* High/low inline: stacked single characters (最 over 高) read
                   as broken type at this size. */}
                  <div className="mt-1.5 flex items-baseline justify-center gap-4 text-[15px] text-[#e1edf9]">
                    <span className="flex items-baseline gap-1.5">
                      <span className="text-[#e1edf9]">{T.t("high")}</span>
                      <span className="text-[17px] font-medium tabular-nums text-white">
                        {toDisplayTemp(todayHi)}
                        {tempSuffix}
                      </span>
                    </span>
                    <span className="h-3.5 w-px self-center bg-white/25" aria-hidden />
                    <span className="flex items-baseline gap-1.5">
                      <span className="text-[#e1edf9]">{T.t("low")}</span>
                      <span className="text-[17px] font-medium tabular-nums text-white">
                        {toDisplayTemp(todayLo)}
                        {tempSuffix}
                      </span>
                    </span>
                  </div>
                  <p className="mt-1.5 text-[15px] text-[#e8f1fb]">
                    {T.t("feelsLikeInline")}
                    {toDisplayTemp(cur.main.feels_like)}
                    {tempSuffix}
                  </p>
                </section>

                <Dashboard
                  cur={cur}
                  hourly={hourly}
                  allHours={om.data?.hourly ?? hourly}
                  daily={daily}
                  tz={tz}
                  lang={lang}
                  T={T}
                  units={units}
                  unitSettings={unitSettings}
                  air={airNow}
                  pressureTrend={pressureTrend}
                  normalHigh={normals.data?.dayMax}
                  highlight={highlight}
                  alerts={alerts}
                  onOpenAlerts={() => setAlertsOpen(true)}
                  lat={active.lat}
                  lon={active.lon}
                  place={active.name}
                  onOpen={setDetail}
                />

                <footer className="space-y-0.5 pb-12 pt-2 text-center text-xs leading-relaxed text-white/55 lg:pb-2">
                  <div className="flex flex-col items-center gap-1 pb-2">
                    <img
                      src={logoMark}
                      alt="Lumina Sky Glance"
                      className="h-11 w-11 select-none object-contain opacity-90 drop-shadow-[0_2px_10px_rgba(0,0,0,0.22)]"
                      draggable={false}
                    />
                    <p className="text-[13px] font-medium tracking-wide text-white/75">
                      Lumina Sky Glance
                    </p>
                  </div>
                  <p>
                    {T.t("dataFrom")} · {T.t("updated")} {formatTimeL(cur.dt, tz)}
                  </p>
                  <p className="text-white/40">{T.t("radarCredit")}</p>
                </footer>
              </>
            )}
          </main>
        </div>

        {/* Page dots — the city switcher, parked where the thumb is. The list
         button moved to the top bar (see the sheet: both buttons live there at
         every breakpoint), so this bar is only the dots. */}
        {cur &&
          locations.length > 1 &&
          createPortal(
            <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
              <div className="mx-auto flex w-full max-w-2xl justify-center px-4 md:px-6">
                <div className="sky-bar pointer-events-auto flex items-center gap-1.5 px-3.5 py-2.5">
                  {locations.map((l) => (
                    <button
                      key={l.id}
                      onClick={() => setActiveId(l.id)}
                      aria-label={l.name}
                      aria-current={l.id === active.id}
                      className={`rounded-full transition-all duration-200 ease-out ${
                        l.id === active.id ? "h-2 w-2 bg-white" : "h-1.5 w-1.5 bg-white/40"
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>,
            document.body,
          )}

        {detail && cur && (
          <MetricDetail
            metric={detail}
            onClose={() => setDetail(null)}
            hours={om.data?.hourly ?? hourly}
            days={daily}
            tz={tz}
            lang={lang}
            T={T}
            units={units}
            unitSettings={unitSettings}
            cur={cur}
            pressureTrend={pressureTrend}
            normals={normals.data ?? undefined}
            hourNormals={hourNormals.data ?? undefined}
            air={airNow}
          />
        )}

        {alertsOpen && alerts.length > 0 && (
          <AlertSheet alerts={alerts} lang={lang} tz={tz} onClose={() => setAlertsOpen(false)} />
        )}

        {unitsOpen && <UnitSettingsSheet onClose={() => setUnitsOpen(false)} />}
      </div>
    </>
  );
}

/**
 * The page backdrop: a weather gradient with an optional sky picture over it.
 *
 * Switching city (or day/night) used to rewrite the gradient and the `<img src>`
 * in place, which the browser paints as a hard cut. Here the new sky is painted
 * under the outgoing one and the outgoing layer fades away on top of it. A new
 * picture is decoded before its fade starts, otherwise the transition would run
 * against the bare gradient and the photo would pop in afterwards.
 */
function SkyBackdrop({ gradient, image }: { gradient: string; image?: string }) {
  const [frame, setFrame] = useState<{ gradient: string; image?: string }>({ gradient, image });
  const [outgoing, setOutgoing] = useState<{
    gradient: string;
    image?: string;
    key: number;
  } | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (frame.gradient === gradient && frame.image === image) return;
    let cancelled = false;
    const commit = () => {
      if (cancelled) return;
      setOutgoing({ ...frame, key: ++seq.current });
      setFrame({ gradient, image });
    };
    if (!image || image === frame.image) {
      commit();
      return;
    }
    const probe = new Image();
    probe.onload = commit;
    probe.onerror = commit;
    probe.src = image;
    return () => {
      cancelled = true;
    };
  }, [gradient, image, frame]);

  /* The faded-out layer is dropped once its animation has finished — it sits at
     opacity 0, so removing it can never show as a flash. */
  useEffect(() => {
    if (!outgoing) return;
    const t = setTimeout(() => setOutgoing(null), 1000);
    return () => clearTimeout(t);
  }, [outgoing]);

  return (
    <div
      aria-hidden
      data-lsg-backdrop
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{ background: frame.gradient }}
    >
      {frame.image && (
        <img
          key={frame.image}
          alt=""
          src={frame.image}
          draggable={false}
          className="absolute inset-0 h-full w-full select-none object-cover"
          style={{ objectPosition: "50% 0%" }}
        />
      )}
      {outgoing && (
        <div
          key={outgoing.key}
          className="sky-fade-out absolute inset-0"
          style={{ background: outgoing.gradient }}
        >
          {outgoing.image && (
            <img
              alt=""
              src={outgoing.image}
              draggable={false}
              className="absolute inset-0 h-full w-full select-none object-cover"
              style={{ objectPosition: "50% 0%" }}
            />
          )}
        </div>
      )}
      {/* Sky depth: a soft scrim at the zenith lifts the hero's contrast on
         every weather; without a picture a base vignette also grounds the
         footer. */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: frame.image
            ? "linear-gradient(to bottom, rgba(4,8,16,0.22), rgba(4,8,16,0) 340px)"
            : "linear-gradient(to bottom, rgba(4,8,16,0.22), rgba(4,8,16,0) 340px), linear-gradient(to top, rgba(4,8,16,0.34), rgba(4,8,16,0) 460px)",
        }}
      />
    </div>
  );
}

/**
 * The one line of status the top bar can show. It slides down when it appears
 * and back up when it goes — the animation is on the text itself, so the bar
 * keeps its height and the buttons never move.
 */
function StatusMessage({ text, tone }: { text: string; tone: "info" | "warn" }) {
  if (!text) return <span className="min-w-0 flex-1" aria-hidden />;
  return (
    <span
      key={text}
      role="status"
      className={`status-line min-w-0 flex-1 truncate text-[13px] ${
        tone === "warn" ? "text-amber-200" : "text-white/70"
      }`}
    >
      {text}
    </span>
  );
}

function MenuItem({
  icon,
  label,
  checked,
  onClick,
  to,
}: {
  icon: React.ReactNode;
  label: string;
  checked?: boolean;
  onClick?: () => void;
  to?: string;
}) {
  const inner = (
    <>
      <span className="flex w-4 justify-center">
        {checked ? <Check className="h-4 w-4" /> : null}
      </span>
      <span className="flex w-5 justify-center text-white">{icon}</span>
      <span className="flex-1 text-white">{label}</span>
    </>
  );
  const cls = "flex w-full items-center gap-3 px-4 py-3 text-left text-white hover:bg-white/10";
  if (to)
    return (
      <Link to={to} onClick={onClick} data-glass-ignore className={cls}>
        {inner}
      </Link>
    );
  return (
    <button onClick={onClick} data-glass-ignore className={cls}>
      {inner}
    </button>
  );
}
