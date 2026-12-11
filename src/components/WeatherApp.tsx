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
import { buildHighlight } from "@/lib/highlights";
import { mergeNow, pressureTrend as pressureTrendOf } from "@/lib/now";
import { climateNormals } from "@/lib/climate";
import { chinaAqi } from "@/lib/aqi";
import { getAirQuality } from "@/lib/openmeteo";
import { getAlerts } from "@/lib/alerts";
import { Dashboard } from "@/components/Dashboard";
import { AlertSheet } from "@/components/NoticeCards";
import { CityListPanel } from "@/components/CityList";
import { UnitSettingsSheet } from "@/components/UnitSettings";
import { MetricDetail, type MetricKey } from "@/components/MetricDetail";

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

  useEffect(() => {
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
    placeholderData: samePlace,
    refetchOnWindowFocus: false,
  });
  const forecast = useQuery({
    queryKey: ["forecast", active.lat, active.lon, "metric", owmLang],
    queryFn: () => getForecast(active.lat, active.lon, "metric", owmLang),
    placeholderData: samePlace,
    refetchOnWindowFocus: false,
  });
  const air = useQuery({
    queryKey: ["air", active.lat, active.lon],
    queryFn: async () => {
      try {
        const om = await getAirQuality(active.lat, active.lon);
        if (om.pm2_5 > 0 || om.pm10 > 0) {
          const aqi = chinaAqi(om);
          if (aqi) return { ...om, ...aqi };
        }
      } catch {
        /* fall through to OpenWeather */
      }
      const legacy = await getAir(active.lat, active.lon);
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
    placeholderData: samePlace,
    refetchOnWindowFocus: false,
  });
  // 1-hour steps + 10 days (OpenWeather's free plan tops out at 3h / 5 days)
  const om = useQuery({
    queryKey: ["om", active.lat, active.lon, "metric", lang],
    queryFn: () => getOpenMeteo(active.lat, active.lon, "metric", lang),
    placeholderData: samePlace,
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
    enabled: inChina,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  /* Ten-year normals for this calendar date — the baseline the 平均 tile
     compares today's high against. Cached for a day: it never moves. */
  const normals = useQuery({
    queryKey: ["normals", active.lat, active.lon, new Date().toDateString()],
    queryFn: () => climateNormals(active.lat, active.lon, new Date()),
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
    placeholderData: (previous) => previous,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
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
    <div
      className="page-enter relative min-h-screen w-full overflow-x-hidden text-white"
      style={{ background: bg }}
    >
      {/* Sky depth. A flat two-stop gradient reads as a rectangle of colour.
         A soft scrim at the zenith lifts the hero's contrast on every weather,
         and the base vignette keeps the footer from floating. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(to bottom, rgba(4,8,16,0.22), rgba(4,8,16,0) 340px), linear-gradient(to top, rgba(4,8,16,0.34), rgba(4,8,16,0) 460px)",
        }}
      />
      {/* Wide-screen city list drawer. Portaled to body so the .page-enter
         transform on this page can't become its containing block. */}
      {drawerOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 hidden lg:block">
            <button
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
              onClick={() => setDrawerOpen(false)}
              aria-label={T.t("back")}
            />
            <aside className="absolute inset-y-0 left-0 flex w-[380px] max-w-[85vw] flex-col overflow-hidden border-r border-white/15 bg-black/45 p-4 text-white backdrop-blur-2xl shadow-2xl">
              <CityListPanel embedded onClose={() => setDrawerOpen(false)} />
            </aside>
          </div>,
          document.body,
        )}
      {/* Corner controls. Portaled to <body>: `.page-enter` keeps
         `will-change: transform`, which would trap `position: fixed` inside the
         page box and drag the buttons along with the content column. */}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 top-0 z-40">
          <div className="flex items-start justify-between px-3 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <button
              onClick={() => setDrawerOpen(true)}
              className="sky-chip pointer-events-auto inline-flex h-10 w-10 items-center justify-center"
              aria-label={T.t("cityList")}
            >
              <List className="h-4 w-4" />
            </button>

            <div className="relative pointer-events-auto" ref={menuRef}>
              <button
                onClick={() => setMenuOpen((v) => !v)}
                className="sky-chip inline-flex h-10 w-10 items-center justify-center"
                aria-label="Menu"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {menuOpen && (
                <div className="menu-pop absolute right-0 top-full z-40 mt-2 w-52 overflow-hidden rounded-2xl border border-white/15 bg-[rgba(12,18,28,0.92)] text-sm backdrop-blur-2xl shadow-2xl">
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
      <div className="status-band" data-visible={status.text ? "true" : "false"} aria-live="polite">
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
        {/* Top bar. On phones the city list lives in the floating bar at the
           bottom (where the thumb is); on wide screens it opens the side
           panel, so only then does a top-left control appear. */}
        <main className="flex min-w-0 flex-1 flex-col gap-4">
          {!cur && current.isLoading && (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="h-8 w-8 animate-spin text-white/70" />
            </div>
          )}
          {!cur && current.isError && (
            <div className="rounded-2xl border border-red-300/30 bg-red-500/20 p-4 text-sm">
              {T.t("errorLoad")}
            </div>
          )}
          {cur && (
            <>
              {/* Hero — same vertical rhythm as the iOS app: place label, city,
                 reading, high/low, then feels-like. Nothing else competes. */}
              <section className="sky-hero-shadow px-2 pb-2 pt-1 text-center">
                {isMyLocation && <p className="text-sm text-white/85">{T.t("myLocation")}</p>}
                <h1 className="text-[28px] font-medium leading-tight tracking-tight md:text-[32px]">
                  {active.name}
                </h1>
                <div className="mt-0.5 flex items-start justify-center">
                  <span
                    className="font-thin leading-[0.94] tracking-[-0.03em]"
                    style={{ fontSize: "clamp(68px, 19vw, 104px)" }}
                  >
                    {toDisplayTemp(cur.main.temp)}
                  </span>
                  <span
                    className="font-thin leading-none text-white/90"
                    style={{ fontSize: "clamp(26px, 7vw, 38px)" }}
                  >
                    {tempSuffix}
                  </span>
                </div>
                {/* High/low inline: stacked single characters (最 over 高) read
                   as broken type at this size. */}
                <div className="mt-1.5 flex items-baseline justify-center gap-4 text-[15px] text-white/85">
                  <span className="flex items-baseline gap-1.5">
                    <span className="text-white/65">{T.t("high")}</span>
                    <span className="text-[17px] font-medium tabular-nums text-white">
                      {toDisplayTemp(todayHi)}
                      {tempSuffix}
                    </span>
                  </span>
                  <span className="h-3.5 w-px self-center bg-white/25" aria-hidden />
                  <span className="flex items-baseline gap-1.5">
                    <span className="text-white/65">{T.t("low")}</span>
                    <span className="text-[17px] font-medium tabular-nums text-white">
                      {toDisplayTemp(todayLo)}
                      {tempSuffix}
                    </span>
                  </span>
                </div>
                <p className="mt-1.5 text-[15px] text-white/85">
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
                normalHigh={normals.data?.high}
                highlight={highlight}
                alerts={alerts}
                onOpenAlerts={() => setAlertsOpen(true)}
                lat={active.lat}
                lon={active.lon}
                place={active.name}
                onOpen={setDetail}
              />

              <footer className="space-y-0.5 pb-12 pt-2 text-center text-xs leading-relaxed text-white/55 lg:pb-2">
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
          air={airNow}
        />
      )}

      {alertsOpen && alerts.length > 0 && (
        <AlertSheet alerts={alerts} lang={lang} tz={tz} onClose={() => setAlertsOpen(false)} />
      )}

      {unitsOpen && <UnitSettingsSheet onClose={() => setUnitsOpen(false)} />}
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
      <span className="flex w-5 justify-center text-white/80">{icon}</span>
      <span className="flex-1">{label}</span>
    </>
  );
  const cls = "flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/10";
  if (to)
    return (
      <Link to={to} onClick={onClick} className={cls}>
        {inner}
      </Link>
    );
  return (
    <button onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}
