import { useMemo } from "react";
import {
  Thermometer,
  Wind,
  Droplets,
  Eye,
  Gauge,
  Sunset as SunsetIcon,
  Sunrise,
  TrendingUp,
  CloudRain,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Cloud,
} from "lucide-react";
import type { CurrentWeather, DailySummary } from "@/lib/weather";
import { degToCompass } from "@/lib/weather";
import { formatTimeL } from "@/lib/i18n";
import { TREND_EPS, type MetricKey } from "@/components/MetricDetail";
import { categoryLabel } from "@/lib/aqi";
import { sunDay, solarAltitude, localMidnight } from "@/lib/sun";
import arrowUp from "@/assets/icons/arrow-0.png";
import arrowDown from "@/assets/icons/arrow-180.png";
import {
  convertWind,
  convertPressure,
  convertDistance,
  formatWind,
  convertTempDelta,
  resolveTemperatureUnit,
  type UnitSettings,
} from "@/lib/locations-store";

type T = ReturnType<typeof import("@/lib/i18n").makeT>;

/* ---------------------------------------------------------------------------
   Tiles

   The dashboard is one CSS grid whose `grid-template-areas` change per
   breakpoint and per highlight/alert variant, so every tile is a free-floating
   piece that only knows its own `gridArea`.

   Type scales with `cqi` (inline size), not `cqh`. Tiles land in grid rows that
   are sometimes `auto`, and a `container-type: size` box inside an auto row has
   no definite block size to resolve against — the container collapses and every
   `cqh` length goes to zero. Width is always definite, and these tiles are
   roughly square anyway, so width is the honest driver.
   --------------------------------------------------------------------------- */
/* Every size is multiplied by `--font-scale`, which only the handwriting mode
   raises (see styles.css). In the default mode the factor is 1, so these
   resolve to exactly the clamp() they always were. */
const scale = (v: string) => `calc(${v} * var(--font-scale, 1))`;

const FS = {
  label: scale("clamp(11px, 8cqi, 17px)"),
  /* Capped lower than before: the big number scaled with the column width, so
     the same tile was 10 px taller on a wide screen than on a tablet. */
  big: scale("clamp(22px, 20cqi, 40px)"),
  body: scale("clamp(10px, 7cqi, 15px)"),
  tiny: scale("clamp(9px, 5.5cqi, 13px)"),
  /* Grows with the column but caps early: a fully fixed padding made the
     narrow bottom-row tiles taller, a fully cqi one made the wide tiles taller. */
  pad: "clamp(10px, 4cqi, 15px)",
  gap: "clamp(4px, 2.5cqi, 10px)",
};

export interface TileCtx {
  cur: CurrentWeather;
  daily: DailySummary[];
  T: T;
  lang: "zh" | "en";
  tz: number;
  units: "metric" | "imperial";
  unitSettings: UnitSettings;
  /** China AQI (0–500) plus the pollutants behind it. */
  air?: {
    aqi: number;
    pm2_5: number;
    pm10: number;
    o3: number;
    no2?: number;
    so2?: number;
    co?: number;
  };
  pop: number;
  todayHi: number;
  pressureTrend: number;
  /** Tomorrow's sunrise, for the "after sunset, show the next dawn" rule. */
  tomorrowSunrise?: number;
  /** Mean high for this calendar date over the last ten years, °C. */
  normalHigh?: number;
  onOpen: (m: MetricKey) => void;
}

export type TileKey = "wd" | "aq" | "fs" | "sr" | "av" | "pc" | "vs" | "hm" | "cl" | "pr";

function Card({
  area,
  onClick,
  children,
}: {
  area: TileKey;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{ containerType: "inline-size", gridArea: area }}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`sky-card min-h-[7.5rem] min-w-0 overflow-hidden ${
        onClick
          ? "cursor-pointer transition duration-200 ease-out"
          : ""
      }`}
    >
      <div className="flex h-full w-full min-h-0 min-w-0 flex-col" style={{ padding: FS.pad }}>
        {children}
      </div>
    </div>
  );
}

function Head({
  title,
  icon,
  right,
}: {
  title: string;
  icon: React.ReactNode;
  /** Optional trailing detail — a trend, a unit, a range. */
  right?: React.ReactNode;
}) {
  return (
    <div
      className="mb-[1.5cqi] flex items-center gap-1.5 font-medium text-white/70"
      style={{ fontSize: FS.label }}
    >
      <span className="flex shrink-0 items-center [&>span>svg]:h-[1.15em] [&>span>svg]:w-[1.15em]">
        {icon}
      </span>
      <span className="truncate">{title}</span>
      {right && <span className="ml-auto flex shrink-0 items-center">{right}</span>}
    </div>
  );
}

function Body({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>;
}

function Big({ children }: { children: React.ReactNode }) {
  return (
    <div className="truncate font-light leading-none" style={{ fontSize: FS.big }}>
      {children}
    </div>
  );
}

function Note({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p
      className={`mt-auto truncate pt-[3cqi] text-white/85 ${className}`}
      style={{ fontSize: FS.body }}
    >
      {children}
    </p>
  );
}

function Icon({ children }: { children: React.ReactNode }) {
  return <span className="flex items-center">{children}</span>;
}

function Bar({ pct, color = "bg-sky-300" }: { pct: number; color?: string }) {
  return (
    <div
      className="mt-[3cqi] h-[2.5cqi] min-h-[5px] rounded-full bg-white/20"
      style={{ fontSize: FS.body }}
    >
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.round(pct)}%` }} />
    </div>
  );
}

function WindDial({ deg, value }: { deg: number; value: string }) {
  return (
    <div className="relative aspect-square w-[34cqi] max-h-[6rem] max-w-[6rem] shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full">
        {Array.from({ length: 60 }).map((_, i) => (
          <line
            key={i}
            x1="50"
            y1="6"
            x2="50"
            y2={i % 15 === 0 ? "13" : "10"}
            stroke="rgba(255,255,255,0.35)"
            strokeWidth="1"
            transform={`rotate(${i * 6} 50 50)`}
          />
        ))}
        <circle cx="50" cy="50" r="26" fill="rgba(255,255,255,0.10)" />
        <g transform={`rotate(${deg} 50 50)`}>
          <path d="M50 16 L45 27 L50 24 L55 27 Z" fill="white" />
          <circle cx="50" cy="84" r="3.5" fill="white" />
        </g>
      </svg>
      <div
        className="absolute inset-0 flex items-center justify-center font-medium"
        style={{ fontSize: "clamp(13px, 13cqi, 26px)" }}
      >
        {value}
      </div>
    </div>
  );
}

/**
 * The day's sun path, as in the reference tile: a horizon line, the arc of the
 * sun above it between sunrise and sunset, the dip below it at night, and the
 * sun itself sitting on the curve at the current moment — filled while it is
 * up, a hollow ring while it is down.
 */
function SunArc({ now, lat, lon, tz }: { now: number; lat: number; lon: number; tz: number }) {
  /* The y axis is the sun's altitude: a real, smooth curve that is low at both
     ends and high at solar noon, whatever the season. The horizon is 0°; the
     sun sits on the curve at the current minute — a true circle, so it is an
     HTML element rather than a <circle> inside the stretched SVG. */
  const { samples, min, max } = useMemo(() => sunDay(now, tz, lat, lon, 10), [now, tz, lat, lon]);
  const midnight = localMidnight(now, tz);

  /* No clamping: the whole curve is scaled to its real range, so it stays smooth
     through sunrise and sunset. Clamping flattened it into a straight run near
     the horizon, which read as a kink. */
  const LO = min - 3;
  const HI = max + 5;
  const H = 52;
  const yOf = (alt: number) => ((HI - alt) / (HI - LO)) * H;
  const yHorizon = yOf(0);

  const pts = samples.map(
    (s, i) =>
      `${i === 0 ? "M" : "L"} ${((s.minute / (24 * 60)) * 100).toFixed(2)} ${yOf(s.altitude).toFixed(2)}`,
  );
  const nowX = Math.min(Math.max(((now - midnight) / 86400) * 100, 0), 100);
  const nowAlt = solarAltitude(now, lat, lon);
  const up = nowAlt > 0;

  return (
    <div className="relative my-[1cqi] h-[19cqi] max-h-[4.25rem] w-full">
      <svg viewBox="0 0 100 52" preserveAspectRatio="none" className="h-full w-full" aria-hidden>
        <line
          x1="0"
          y1={yHorizon}
          x2="100"
          y2={yHorizon}
          stroke="rgba(255,255,255,0.42)"
          strokeWidth="0.7"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={pts.join(" ")}
          fill="none"
          stroke="rgba(255,255,255,0.62)"
          strokeWidth="1.4"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        aria-hidden
        className={`absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${
          up ? "bg-white" : "border-[1.5px] border-white"
        }`}
        style={{ left: `${nowX}%`, top: `${(yOf(nowAlt) / H) * 100}%` }}
      />
    </div>
  );
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <div
      className={`flex items-center justify-between gap-2 py-1 ${
        last ? "" : "border-b border-white/15"
      }`}
    >
      <span className="text-white/75">{label}</span>
      <span className="truncate font-medium">{value}</span>
    </div>
  );
}

/* ─── Individual tiles ─── */

function useTemp(ctx: TileCtx) {
  const tempUnit = resolveTemperatureUnit(ctx.unitSettings, ctx.units);
  const toDisplayTemp = (celsius: number) =>
    tempUnit === "f" ? Math.round((celsius * 9) / 5 + 32) : Math.round(celsius);
  return { tempUnit, toDisplayTemp, suffix: tempUnit === "f" ? "°F" : "°" };
}

export function WindTile({ ctx, area = "wd" }: { ctx: TileCtx; area?: TileKey }) {
  return (
    <Card area={area} onClick={() => ctx.onOpen("wind")}>
      <Head
        title={ctx.T.t("wind")}
        icon={
          <Icon>
            <Wind />
          </Icon>
        }
      />
      <Body>
        <div className="flex min-h-0 flex-1 items-center gap-[4cqi]">
          <div className="min-w-0 flex-1" style={{ fontSize: FS.body }}>
            <Row
              label={ctx.T.t("windSpeed")}
              value={formatWind(ctx.cur.wind.speed, ctx.unitSettings.wind, ctx.lang)}
            />
            <Row
              label={ctx.T.t("gusts")}
              value={formatWind(ctx.cur.wind.speed * 1.4, ctx.unitSettings.wind, ctx.lang)}
            />
            <Row
              label={ctx.T.t("direction")}
              value={`${ctx.T.compass(degToCompass(ctx.cur.wind.deg))} ${Math.round(ctx.cur.wind.deg)}°`}
              last
            />
          </div>
          <WindDial
            deg={ctx.cur.wind.deg}
            value={`${convertWind(ctx.cur.wind.speed, ctx.unitSettings.wind).value.toFixed(0)}`}
          />
        </div>
      </Body>
    </Card>
  );
}

export function AqiTile({ ctx, area = "aq" }: { ctx: TileCtx; area?: TileKey }) {
  if (!ctx.air) return null;
  /* China's scale: 0–500. The bar is drawn against 300 (the top of 重度污染);
     anything above that pins to the right end. */
  const aqiPct = Math.min((ctx.air.aqi / 300) * 100, 100);
  return (
    <Card area={area} onClick={() => ctx.onOpen("aqi")}>
      <Head
        title={ctx.T.t("airQuality")}
        icon={
          <Icon>
            <span className="font-bold" style={{ fontSize: "0.75em" }}>
              AQI
            </span>
          </Icon>
        }
      />
      <Body>
        <div className="flex min-w-0 items-baseline gap-[3cqi]">
          <Big>{ctx.air.aqi}</Big>
          <span className="truncate text-white/85" style={{ fontSize: FS.body }}>
            {categoryLabel(ctx.air.aqi, ctx.lang)}
          </span>
        </div>
        <div
          className="relative mt-auto mb-[2.5cqi] h-[1.2cqi] min-h-[3px] rounded-full"
          style={{
            background: "linear-gradient(to right,#22c55e,#eab308,#f97316,#ef4444,#a855f7)",
          }}
        >
          <div
            className="absolute top-1/2 h-2 w-2 rounded-full bg-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.25)]"
            style={{ left: `${aqiPct}%`, transform: "translate(-50%,-50%)" }}
          />
        </div>
        <p className="truncate text-white/70" style={{ fontSize: FS.tiny }}>
          PM2.5 {Math.round(ctx.air.pm2_5)} · PM10 {Math.round(ctx.air.pm10)} · O₃{" "}
          {Math.round(ctx.air.o3)}
        </p>
      </Body>
    </Card>
  );
}

export function FeelsTile({ ctx, area = "fs" }: { ctx: TileCtx; area?: TileKey }) {
  const { toDisplayTemp, suffix } = useTemp(ctx);
  const diff = ctx.cur.main.feels_like - ctx.cur.main.temp;
  return (
    <Card area={area} onClick={() => ctx.onOpen("conditions")}>
      <Head
        title={ctx.T.t("feelsLike")}
        icon={
          <Icon>
            <Thermometer />
          </Icon>
        }
      />
      <Body>
        <Big>
          {toDisplayTemp(ctx.cur.main.feels_like)}
          {suffix}
        </Big>
        <Note>
          {Math.abs(diff) < 1
            ? ctx.T.t("feelsSame")
            : diff > 0
              ? ctx.T.t("feelsWarmer")
              : ctx.T.t("feelsCooler")}
        </Note>
      </Body>
    </Card>
  );
}

export function SunTile({ ctx, area = "sr" }: { ctx: TileCtx; area?: TileKey }) {
  const { cur, tz, T } = ctx;

  /* The tile answers "what happens next on the sun's clock": before dawn it is
     today's sunrise, during the day today's sunset, after sunset tomorrow's
     dawn. */
  const tomorrowSunrise = ctx.tomorrowSunrise ?? cur.sys.sunrise + 86400;
  const nextIsSunrise = cur.dt < cur.sys.sunrise || cur.dt >= cur.sys.sunset;
  const eventAt = nextIsSunrise
    ? cur.dt < cur.sys.sunrise
      ? cur.sys.sunrise
      : tomorrowSunrise
    : cur.sys.sunset;
  const other = nextIsSunrise ? cur.sys.sunset : cur.sys.sunrise;

  return (
    <Card area={area} onClick={() => ctx.onOpen("sun")}>
      <Head
        title={T.t(nextIsSunrise ? "sunrise" : "sunset")}
        icon={<Icon>{nextIsSunrise ? <Sunrise /> : <SunsetIcon />}</Icon>}
      />
      <Body>
        <span className="block font-light leading-none tabular-nums" style={{ fontSize: FS.big }}>
          {formatTimeL(eventAt, tz)}
        </span>
        <SunArc now={cur.dt} lat={cur.coord.lat} lon={cur.coord.lon} tz={tz} />
        <div className="mt-auto min-w-0 truncate text-white/70" style={{ fontSize: FS.body }}>
          {T.t(nextIsSunrise ? "sunset" : "sunrise")}：{formatTimeL(other, tz)}
        </div>
      </Body>
    </Card>
  );
}

export function AvgTile({ ctx, area = "av" }: { ctx: TileCtx; area?: TileKey }) {
  const { toDisplayTemp, tempUnit, suffix } = useTemp(ctx);

  /* "平均" = today's high minus what this date normally brings, taken from ten
     years of archive data (lib/climate.ts). Without it we fall back to the
     10-day mean high, which at least keeps the tile meaningful offline. */
  const fallbackHigh = ctx.daily.length
    ? ctx.daily.reduce((s, d) => s + d.max, 0) / ctx.daily.length
    : ctx.cur.main.temp_max;
  const normalHigh = ctx.normalHigh ?? fallbackHigh;

  // A difference is not an absolute temperature: convert the delta, not the value.
  const deltaC = ctx.todayHi - normalHigh;
  const diff = Math.round(convertTempDelta(deltaC, tempUnit));
  return (
    <Card area={area} onClick={() => ctx.onOpen("average")}>
      <Head
        title={ctx.T.t("average")}
        icon={
          <Icon>
            <TrendingUp />
          </Icon>
        }
      />
      <Body>
        <Big>
          {diff > 0 ? "+" : ""}
          {diff}
          {suffix}
        </Big>
        <p className="mt-[2cqi] text-white/85" style={{ fontSize: FS.body }}>
          {diff >= 0 ? ctx.T.t("aboveAvgHigh") : ctx.T.t("belowAvgHigh")}
        </p>
        <div
          className="mt-auto space-y-[1.5cqi] pt-[3cqi] text-white/70"
          style={{ fontSize: FS.body }}
        >
          <div className="flex justify-between gap-2">
            <span>{ctx.T.t("todayLabel")}</span>
            <span className="font-medium text-white">
              {ctx.T.t("maxShort")} {toDisplayTemp(ctx.todayHi)}
              {suffix}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>{ctx.T.t("avgLabel")}</span>
            <span className="font-medium text-white">
              {ctx.T.t("maxShort")} {toDisplayTemp(normalHigh)}
              {suffix}
            </span>
          </div>
        </div>
      </Body>
    </Card>
  );
}

export function PrecipTile({ ctx, area = "pc" }: { ctx: TileCtx; area?: TileKey }) {
  const pct = Math.round(ctx.pop * 100);
  return (
    <Card area={area} onClick={() => ctx.onOpen("precip")}>
      <Head
        title={ctx.T.t("precip")}
        icon={
          <Icon>
            <CloudRain />
          </Icon>
        }
      />
      <Body>
        <Big>{pct}%</Big>
        <Bar pct={pct} />
        <Note>
          {ctx.T.t("humidity")} {ctx.cur.main.humidity}%
        </Note>
      </Body>
    </Card>
  );
}

export function VisibilityTile({ ctx, area = "vs" }: { ctx: TileCtx; area?: TileKey }) {
  const visMeters = Number.isFinite(ctx.cur.visibility) ? ctx.cur.visibility : 10000;
  const km = convertDistance(visMeters / 1000, ctx.unitSettings.distance);
  return (
    <Card area={area} onClick={() => ctx.onOpen("visibility")}>
      <Head
        title={ctx.T.t("visibility")}
        icon={
          <Icon>
            <Eye />
          </Icon>
        }
      />
      <Body>
        <Big>{Math.round(km.value)}</Big>
        <div className="mt-[1cqi] text-white/70" style={{ fontSize: FS.tiny }}>
          {km.label}
        </div>
        <Note>
          {ctx.T.t("cloudiness")} {ctx.cur.clouds.all}%
        </Note>
      </Body>
    </Card>
  );
}

export function HumidityTile({ ctx, area = "hm" }: { ctx: TileCtx; area?: TileKey }) {
  const { toDisplayTemp, suffix } = useTemp(ctx);
  return (
    <Card area={area} onClick={() => ctx.onOpen("humidity")}>
      <Head
        title={ctx.T.t("humidity")}
        icon={
          <Icon>
            <Droplets />
          </Icon>
        }
      />
      <Body>
        <Big>{Number.isFinite(ctx.cur.main?.humidity) ? ctx.cur.main.humidity : 0}%</Big>
        <Bar pct={ctx.cur.main.humidity} color="bg-teal-200" />
        <Note>
          {ctx.T.t("feelsLike")} {toDisplayTemp(ctx.cur.main.feels_like)}
          {suffix}
        </Note>
      </Body>
    </Card>
  );
}

export function CloudTile({ ctx, area = "cl" }: { ctx: TileCtx; area?: TileKey }) {
  return (
    <Card area={area} onClick={() => ctx.onOpen("conditions")}>
      <Head
        title={ctx.T.t("cloudiness")}
        icon={
          <Icon>
            <Cloud />
          </Icon>
        }
      />
      <Body>
        <Big>{ctx.cur.clouds.all}%</Big>
        <Bar pct={ctx.cur.clouds.all} color="bg-white/70" />
        <Note className="capitalize">{ctx.cur.weather[0].description}</Note>
      </Body>
    </Card>
  );
}

export function PressureTile({ ctx, area = "pr" }: { ctx: TileCtx; area?: TileKey }) {
  const rawPressure =
    Number.isFinite(ctx.cur.main?.pressure) && ctx.cur.main.pressure > 0
      ? ctx.cur.main.pressure
      : 1013;
  const p = convertPressure(rawPressure, ctx.unitSettings.pressure);
  const unitLabel = ctx.lang === "zh" ? ctx.T.t("hpa") : p.label;

  /* Reference: a ring of ticks around a bottom gap, the current reading lit
     white and thick, the trend arrow above the number, the unit under it, and
     低/高 sitting in the gap at the bottom of the ring. */
  const trend = ctx.pressureTrend;
  const dir = trend > TREND_EPS ? "up" : trend < -TREND_EPS ? "down" : "flat";

  /* 960–1060 hPa: the same span the old gauge used, so a normal reading lands in
     the upper-right of the ring instead of pinned at the scale's end. */
  const MIN = 960;
  const MAX = 1060;
  const pct = Math.min(Math.max((rawPressure - MIN) / (MAX - MIN), 0), 1);

  const TICKS = 48;
  const GAP = 104; // degrees left open at the bottom
  const SWEEP = 360 - GAP;
  // Ticks start just past the gap and run clockwise; the gap is centred on
  // 180° (6 o'clock), so it opens straight down.
  const START = 180 + GAP / 2;
  const active = Math.round(pct * (TICKS - 1));

  return (
    <Card area={area} onClick={() => ctx.onOpen("pressure")}>
      <Head
        title={ctx.T.t("pressure")}
        icon={
          <Icon>
            <Gauge />
          </Icon>
        }
      />
      <Body>
        <div className="relative -mt-[2cqi] flex min-h-0 w-full flex-1 items-center justify-center">
          <div
            className="relative aspect-square max-h-[9rem] w-auto min-h-0"
            style={{ height: "100%" }}
          >
            <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden>
              {Array.from({ length: TICKS }).map((_, i) => {
                const on = i === active;
                const near = Math.abs(i - active) <= 1;
                const dist = Math.abs(i - active);
                // Ticks fade with distance from the reading, like the reference.
                const op = on ? 1 : near ? 0.5 : dist <= 4 ? 0.32 : 0.22;
                return (
                  <line
                    key={i}
                    x1="50"
                    y1="7"
                    x2="50"
                    y2={on ? "20" : "15"}
                    stroke="#fff"
                    strokeOpacity={op}
                    strokeWidth={on ? 4 : 2.6}
                    strokeLinecap="round"
                    transform={`rotate(${START + (i / (TICKS - 1)) * SWEEP} 50 50)`}
                  />
                );
              })}
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center">
              {dir === "flat" ? (
                <ArrowRight
                  className="h-[4.5cqi] w-[4.5cqi] max-h-4 max-w-4 text-white/85"
                  aria-hidden
                />
              ) : (
                <img
                  src={dir === "up" ? arrowUp : arrowDown}
                  alt=""
                  aria-hidden
                  className="h-[8cqi] max-h-[1.4rem] w-auto"
                />
              )}
              <span
                className="mt-[0.4cqi] whitespace-nowrap font-light leading-none tracking-tight tabular-nums"
                style={{ fontSize: "clamp(18px, 12cqi, 26px)" }}
              >
                {Math.round(p.value).toLocaleString()}
              </span>
              <span
                className="mt-[0.3cqi] text-white/70"
                style={{ fontSize: "clamp(11px, 6cqi, 15px)" }}
              >
                {unitLabel}
              </span>
            </div>

            {/* 低/高 sit inside the ring's bottom opening. */}
            <div
              className="absolute inset-x-0 bottom-[7%] flex justify-between px-[15%] text-white/70"
              style={{ fontSize: FS.label }}
            >
              <span>{ctx.T.t("pressLow")}</span>
              <span>{ctx.T.t("pressHigh")}</span>
            </div>
          </div>
        </div>
      </Body>
    </Card>
  );
}

/** Every tile keyed by its grid area name, for the dashboard to place. */
export const TILE_COMPONENTS = {
  wd: WindTile,
  aq: AqiTile,
  fs: FeelsTile,
  sr: SunTile,
  av: AvgTile,
  pc: PrecipTile,
  vs: VisibilityTile,
  hm: HumidityTile,
  cl: CloudTile,
  pr: PressureTile,
} as const;

export function Tile({ name, ctx }: { name: TileKey; ctx: TileCtx }) {
  const C = TILE_COMPONENTS[name];
  return <C ctx={ctx} />;
}
