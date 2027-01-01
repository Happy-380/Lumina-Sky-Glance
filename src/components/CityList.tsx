import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, Link } from "@tanstack/react-router";
import {
  Search,
  Loader2,
  Trash2,
  MoreHorizontal,
  Check,
  Pencil,
  ChevronLeft,
  X,
  Info,
} from "lucide-react";
import { geocode, type GeoCity } from "@/lib/weather";
import { getOpenMeteo, weatherImageForWmo } from "@/lib/openmeteo";
import { nearestHour } from "@/lib/now";
import {
  useLocations,
  useUnits,
  useUnitSettings,
  useFontPref,
  setFontPref,
  resolveTemperatureUnit,
  type UnitSettings,
  addLocation,
  removeLocation,
  setActiveId,
  makeId,
  type SavedLocation,
} from "@/lib/locations-store";
import { makeT, formatTimeL } from "@/lib/i18n";
import { useBrowserLang } from "@/lib/use-browser-lang";
import { UnitSettingsSheet } from "@/components/UnitSettings";
import { AboutSheet } from "@/components/AboutSheet";

/** Shared list UI. `embedded` renders it inside a panel (wide-screen drawer). */
export function CityListPanel({
  embedded = false,
  onClose,
}: {
  embedded?: boolean;
  onClose?: () => void;
}) {
  const lang = useBrowserLang();
  const T = useMemo(() => makeT(lang), [lang]);
  const owmLang = lang === "zh" ? "zh_cn" : "en";
  const navigate = useNavigate();

  const locations = useLocations();
  const units = useUnits();
  const unitSettings = useUnitSettings();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const fontPref = useFontPref();

  /* Typing used to fire one request per keystroke; a slow answer from the
     geocoder then queued up and the panel sat on "searching…". Now the input is
     debounced, the request has a deadline (see lib/weather.ts), and a failure
     is reported instead of spinning. */
  const [debounced, setDebounced] = useState(query);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  const search = useQuery({
    queryKey: ["geocode", debounced],
    queryFn: ({ signal }) => geocode(debounced, signal),
    enabled: debounced.trim().length >= 2,
    // An aborted request is our own deadline firing; retrying it just extends
    // the wait. Only genuine failures get a second attempt.
    retry: (count, error) => count < 1 && (error as Error)?.name !== "AbortError",
    retryDelay: 600,
    staleTime: 5 * 60 * 1000,
    placeholderData: (previous) => previous,
  });

  function goHome() {
    if (embedded) onClose?.();
    else navigate({ to: "/" });
  }

  function pick(c: GeoCity) {
    const loc: SavedLocation = {
      id: makeId(c.lat, c.lon),
      name: c.name,
      country: c.country,
      state: c.state,
      lat: c.lat,
      lon: c.lon,
    };
    addLocation(loc);
    setActiveId(loc.id);
    setQuery("");
    goHome();
  }

  return (
    <div
      className={
        embedded
          ? /* Fills the overlay panel: the header and the search field keep
               their height, the city list takes the rest and scrolls. */
            "flex min-h-0 min-w-0 flex-1 flex-col"
          : "mx-auto flex min-h-screen w-full max-w-2xl min-w-0 flex-col px-4 pb-10 pt-4 md:px-6"
      }
    >
      <header className="mb-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        {embedded ? (
          <button
            onClick={onClose}
            data-glass-ignore
            className="sky-chip inline-flex h-11 w-11 shrink-0 items-center justify-center text-white"
            aria-label={T.t("back")}
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <Link
            to="/"
            data-glass-ignore
            className="sky-chip inline-flex h-11 w-11 shrink-0 items-center justify-center text-white"
            aria-label={T.t("back")}
          >
            <ChevronLeft className="h-4 w-4" />
          </Link>
        )}
        <h1 className={`truncate font-bold tracking-tight ${embedded ? "text-2xl" : "text-3xl"}`}>
          {T.t("weatherTitle")}
        </h1>
        <div className="relative">
          <button
            ref={menuButtonRef}
            onClick={() => setMenuOpen((v) => !v)}
            data-glass-ignore
            className="sky-chip inline-flex h-11 w-11 items-center justify-center text-white"
            aria-label={T.t("menu")}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {menuOpen && (
            <div
              data-glass-ignore
              className="menu-pop absolute right-0 top-full z-40 mt-2 w-52 overflow-hidden rounded-2xl border border-white/15 bg-[rgba(12,18,28,0.92)] text-sm text-white backdrop-blur-2xl shadow-2xl"
            >
              <button
                data-glass-ignore
                onClick={() => {
                  setEditing((v) => !v);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <Pencil className="h-4 w-4" />
                {editing ? T.t("done") : T.t("editList")}
              </button>
              <div className="h-px bg-white/10" />
              <button
                onClick={() => {
                  setMenuOpen(false);
                  setUnitsOpen(true);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <span className="flex w-4 justify-center text-xs text-white/80">U</span>
                <span>{T.t("units")}</span>
              </button>
              {/* Typeface: same two choices as the dashboard menu, same stored
                  preference — this page reads it through the same hook. */}
              <div className="h-px bg-white/10" />
              <MenuRow
                label={T.t("fontDefault")}
                mark="Aa"
                checked={fontPref === "default"}
                onClick={() => {
                  setFontPref("default");
                  setMenuOpen(false);
                }}
              />
              <MenuRow
                label={T.t("fontHandwriting")}
                mark="Aa"
                checked={fontPref === "handwriting"}
                onClick={() => {
                  setFontPref("handwriting");
                  setMenuOpen(false);
                }}
              />
              <div className="h-px bg-white/10" />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setAboutOpen(true);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <Info className="h-4 w-4" />
                {T.t("about")}
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Search */}
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={T.t("searchPlaceholder")}
          className="w-full rounded-full border border-white/15 bg-white/10 py-3 pl-11 pr-4 text-sm text-white placeholder:text-white/60 backdrop-blur-xl outline-none focus:border-white/30"
        />
        {/* Solid panel, not a 10 %-white card: this floats over the city cards,
            and transparency there makes both texts collide. */}
        {query.trim().length >= 2 && (
          <div
            data-glass-ignore
            className="absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-2xl border border-white/15 bg-[rgba(12,18,28,0.92)] text-white shadow-2xl backdrop-blur-2xl"
          >
            {search.isFetching && !search.data?.length && (
              <div className="flex items-center gap-2 px-4 py-3 text-sm text-white/70">
                <Loader2 className="h-4 w-4 animate-spin" /> {T.t("searching")}
              </div>
            )}
            {search.isError && !search.isFetching && (
              <div className="px-4 py-3 text-sm text-white/70">{T.t("searchFailed")}</div>
            )}
            {!search.isFetching && !search.isError && search.data && !search.data.length && (
              <div className="px-4 py-3 text-sm text-white/60">{T.t("noResults")}</div>
            )}
            {search.data?.map((c, i) => (
              <button
                key={`${c.lat}_${c.lon}_${i}`}
                data-glass-ignore
                onClick={() => pick(c)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-white/10"
              >
                <span>
                  <span className="font-medium">{c.name}</span>
                  <span className="ml-2 text-white/60">
                    {c.state ? `${c.state}, ` : ""}
                    {c.country}
                  </span>
                </span>
                <span className="text-xs text-white/60">{T.t("add")}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* While the result list is open it owns the space under the field; the
          saved cities come back the moment the query is cleared. */}
      <div
        className={`flex flex-col gap-3 ${embedded ? "scrollbar-none min-h-0 flex-1 overflow-y-auto pr-0.5" : ""} ${
          query.trim().length >= 2 ? "hidden" : ""
        }`}
      >
        {locations.length === 0 && (
          <p className="sky-card p-4 text-sm text-white/70">{T.t("noSaved")}</p>
        )}
        {locations.map((loc, i) => (
          <CityCard
            key={loc.id}
            loc={loc}
            units={units}
            unitSettings={unitSettings}
            lang={lang}
            editing={editing}
            compact={embedded}
            isMyLocation={!!loc.isCurrent}
            T={T}
            onOpen={() => {
              setActiveId(loc.id);
              goHome();
            }}
            onRemove={() => removeLocation(loc.id)}
          />
        ))}
      </div>

      {unitsOpen && <UnitSettingsSheet onClose={() => setUnitsOpen(false)} />}
      {aboutOpen && (
        <AboutSheet lang={lang} onClose={() => setAboutOpen(false)} returnFocus={menuButtonRef} />
      )}
    </div>
  );
}

export function CityList() {
  /* Mounting this hook is what re-applies the stored font on this page — the
     choice is global, the sync is per-page. */
  useFontPref();
  return (
    <div
      className="page-enter min-h-screen w-full overflow-x-hidden text-white"
      style={{ background: "#000000" }}
    >
      <CityListPanel />
    </div>
  );
}

/* The overlay stays mounted for the length of its exit transition, so closing
   is the entrance played backwards instead of the panel disappearing. */
const EXIT_MS = 440;

/** True on the widest layout (the one that gets the side panel). */
function useWideLayout() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return wide;
}

/**
 * The city list as an overlay, opened by the top-left button on every layout.
 * Wide screens get a floating rounded glass panel that slides in from the left;
 * phones and portrait tablets get a sheet that rises from the bottom. Both read
 * from the same `CityListPanel`, so the two never drift apart.
 */
export function CityOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lang = useBrowserLang();
  const T = useMemo(() => makeT(lang), [lang]);
  const wide = useWideLayout();
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      /* Two frames with the panel still closed. Mounting it already open paints
         the final position first and the transition never runs; one frame is
         not enough either, because React commits inside the first frame, before
         the browser has painted the closed state. */
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(outer);
        cancelAnimationFrame(inner);
      };
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), EXIT_MS);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <button
        data-glass-ignore
        data-open={shown}
        onClick={onClose}
        aria-label={T.t("close")}
        className="city-scrim absolute inset-0 h-full w-full bg-black/40 backdrop-blur-sm"
      />
      {wide ? (
        /* Floating card: inset from every edge so all four corners are round,
           over the live sky rather than a flat black sheet. The tint is opaque
           enough that white copy stays readable on a bright daytime sky and
           still lets the sky's colour through as glass. */
        <aside
          data-open={shown}
          className="city-panel city-panel-left absolute bottom-3 left-3 top-3 flex w-[380px] flex-col overflow-hidden rounded-[28px] border border-white/15 bg-[rgba(10,16,26,0.66)] p-3 text-white shadow-[0_28px_80px_rgba(0,0,0,0.5)] backdrop-blur-2xl"
        >
          <CityListPanel embedded onClose={onClose} />
        </aside>
      ) : (
        <aside
          data-open={shown}
          className="city-panel city-panel-up absolute inset-x-0 bottom-0 flex h-[88dvh] flex-col overflow-hidden rounded-t-[28px] border border-b-0 border-white/15 bg-[rgba(12,18,28,0.62)] px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-white shadow-[0_-18px_60px_rgba(0,0,0,0.5)] backdrop-blur-2xl"
        >
          <CityListPanel embedded onClose={onClose} />
        </aside>
      )}
    </div>,
    document.body,
  );
}

function MenuRow({
  label,
  mark,
  checked,
  onClick,
}: {
  label: string;
  mark: string;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      data-glass-ignore
      className="flex w-full items-center gap-3 px-4 py-3 text-left text-white hover:bg-white/10"
    >
      <span className="w-4 text-white">{checked && <Check className="h-4 w-4" />}</span>
      <span className="w-6 text-white">{mark}</span>
      <span className="text-white">{label}</span>
    </button>
  );
}

function CityCard({
  loc,
  units,
  unitSettings,
  lang,
  editing,
  compact,
  isMyLocation,
  T,
  onOpen,
  onRemove,
}: {
  loc: SavedLocation;
  units: "metric" | "imperial";
  unitSettings: UnitSettings;
  lang: "zh" | "en";
  editing: boolean;
  compact?: boolean;
  isMyLocation?: boolean;
  T: ReturnType<typeof makeT>;
  onOpen: () => void;
  onRemove: () => void;
}) {
  /* OpenWeather's "current" endpoint reports `temp_min`/`temp_max` as, very
     often, the current reading itself — which is why rows used to read
     "最高 -2° 最低 -2°". Open-Meteo's daily range is a real series, and it is the
     same source the dashboard's 10-day list draws from, so the two now agree. */
  const q = useQuery({
    queryKey: ["city-summary", loc.lat, loc.lon, lang],
    // Always metric: the row below converts to the user's unit exactly once.
    queryFn: () => getOpenMeteo(loc.lat, loc.lon, "metric", lang),
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
  });
  const now = Math.floor(Date.now() / 1000);
  const om = q.data;
  const hour = om ? nearestHour(om.hourly, now) : null;
  const today = om?.daily[0];

  const tempUnit = resolveTemperatureUnit(unitSettings, units);
  const showTemp = (celsius: number) =>
    tempUnit === "f" ? Math.round((celsius * 9) / 5 + 32) : Math.round(celsius);
  return (
    <div className="flex items-center gap-2">
      {editing && (
        <button
          onClick={onRemove}
          className="rounded-full bg-red-500/80 p-2 text-white"
          aria-label={T.t("removeCity")}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
      <button
        onClick={onOpen}
        className={`sky-card relative min-w-0 flex-1 overflow-hidden text-left transition duration-200 ease-out ${
          compact ? "p-3" : "p-4"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className={`truncate font-semibold ${compact ? "text-lg" : "text-xl"}`}>
              {loc.name}
            </div>
            <div className="truncate text-xs text-white/70">
              {isMyLocation ? T.t("myLocation") : om ? formatTimeL(now, om.utcOffset) : "—"}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {hour && (
              <img
                src={weatherImageForWmo(hour.code, !hour.isDay)}
                alt=""
                className={`${compact ? "h-7 w-7" : "h-8 w-8"} object-contain drop-shadow-[0_1px_1px_rgba(0,0,0,0.15)]`}
              />
            )}
            <span className={`font-light ${compact ? "text-3xl" : "text-4xl"}`}>
              {hour ? showTemp(hour.temp) : "—"}°
            </span>
          </div>
        </div>
        <div className="mt-3 flex items-end justify-between gap-3 text-sm">
          <span className="truncate capitalize text-white/85">{hour?.description ?? ""}</span>
          {today && (
            <span className="shrink-0 whitespace-nowrap text-white/85">
              {T.t("high")} {showTemp(today.max)}° {T.t("low")} {showTemp(today.min)}°
            </span>
          )}
        </div>
      </button>
    </div>
  );
}
