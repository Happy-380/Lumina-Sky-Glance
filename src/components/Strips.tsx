import { Snowflake } from "lucide-react";
import type { OMHour } from "@/lib/openmeteo";
import { precipColor, type PrecipKind } from "@/lib/precip";

/**
 * The two chart idioms the hourly and 10-day cards need.
 *
 * Both are drawn from the same series the detail panels use, and both take
 * their colour from the same tokens (`--weather-rain`, `--weather-wind`), so a
 * bar in the strip and the curve in the sheet are literally the same hue.
 */

/* ── paths ─────────────────────────────────────────────────────────────── */

/** Catmull-Rom → cubic Bézier. Smooth curve through every sample. */
function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  const d: string[] = [`M ${pts[0].x} ${pts[0].y}`];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d.push(`C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`);
  }
  return d.join(" ");
}

const lin = (v: number, min: number, max: number, h: number) =>
  h - ((v - min) / (max - min || 1)) * h;

/* ── 24 h wind ─────────────────────────────────────────────────────────── */

/**
 * Wind for the next 24 hours, as the band the reference draws: sustained speed
 * along the bottom edge, gusts along the top, the area between filled. Hours
 * that already happened (only the "now" column, in practice) are dashed; the
 * dot marks the present.
 */
export function WindBand({
  hours,
  unitLabel,
  lang,
}: {
  hours: OMHour[];
  unitLabel: string;
  lang: "zh" | "en";
}) {
  const W = Math.max(hours.length, 1) * 100;
  const H = 56;
  const top = 4;
  const bottom = H - 4;
  const max = Math.max(...hours.map((h) => Math.max(h.gust, h.wind)), 1) * 1.15;
  const x = (i: number) => (i + 0.5) * 100;

  const windPts = hours.map((h, i) => ({ x: x(i), y: lin(h.wind, 0, max, bottom - top) + top }));
  const gustPts = hours.map((h, i) => ({ x: x(i), y: lin(h.gust, 0, max, bottom - top) + top }));

  const gustLine = smoothPath(gustPts);
  const windLine = smoothPath(windPts);
  /* Filled from the gust curve down to the floor and faded out, the way the
     reference draws it: a band of sky, not a ribbon between two lines. */
  const fill = `${gustLine} L ${x(hours.length - 1)} ${H} L ${x(0)} ${H} Z`;

  return (
    <div className="relative h-full w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
        aria-hidden
      >
        <defs>
          <linearGradient id="wind-band" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--weather-wind)" stopOpacity="0.62" />
            <stop offset="55%" stopColor="var(--weather-wind)" stopOpacity="0.26" />
            <stop offset="100%" stopColor="var(--weather-wind)" stopOpacity="0.04" />
          </linearGradient>
        </defs>

        <path d={fill} fill="url(#wind-band)" />
        {/* Gusts read as the boundary of the band, not a second series. */}
        <path
          d={gustLine}
          fill="none"
          stroke="var(--weather-wind)"
          strokeWidth="1.5"
          strokeOpacity="0.55"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={windLine}
          fill="none"
          stroke="var(--weather-wind)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {/* Present */}
        <circle cx={x(0)} cy={windPts[0]?.y ?? bottom} r="3.5" fill="#fff" />
      </svg>
      <span className="sr-only">
        {lang === "zh" ? `风速与阵风，单位 ${unitLabel}` : `Wind and gusts in ${unitLabel}`}
      </span>
    </div>
  );
}

/**
 * One day of wind as a small band, for a 10-day row.
 *
 * `max` is passed in rather than derived per day: every row has to share one
 * vertical scale, otherwise a calm day and a gale day look identical and the
 * rows stop being comparable.
 */
export function WindSpark({ hours, max: sharedMax }: { hours: OMHour[]; max: number }) {
  if (!hours.length) return <div className="h-6 flex-1" />;
  const W = 100;
  const H = 26;
  const max = sharedMax || 1;
  const x = (i: number) => (i / (hours.length - 1)) * W;
  const windPts = hours.map((h, i) => ({ x: x(i), y: lin(h.wind, 0, max, H - 3) + 1.5 }));
  const gustPts = hours.map((h, i) => ({ x: x(i), y: lin(h.gust, 0, max, H - 3) + 1.5 }));
  const gustLine = smoothPath(gustPts);
  const windLine = smoothPath(windPts);
  const fill = `${gustLine} L ${W} ${H} L 0 ${H} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-6 w-full" aria-hidden>
      <defs>
        <linearGradient id="wind-spark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--weather-wind)" stopOpacity="0.58" />
          <stop offset="100%" stopColor="var(--weather-wind)" stopOpacity="0.03" />
        </linearGradient>
      </defs>
      <path d={fill} fill="url(#wind-spark)" />
      <path
        d={gustLine}
        fill="none"
        stroke="var(--weather-wind)"
        strokeOpacity="0.5"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={windLine}
        fill="none"
        stroke="var(--weather-wind)"
        strokeWidth="1.5"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/* ── precipitation ─────────────────────────────────────────────────────── */

/**
 * One hour of the precipitation strip.
 *
 * The reference draws a ghost column — the scale — with the probability filled
 * in from the floor, and prints the number under it. Rounded, dashed, empty
 * when there is nothing to show: that emptiness is the information.
 */
export function PrecipColumn({
  pct,
  showDrop,
  kind,
}: {
  pct: number;
  showDrop: boolean;
  /** Phase of this hour: rain keeps blue, snow is white, sleet violet. */
  kind?: PrecipKind | null;
}) {
  return (
    <>
      <div className="precip-ghost relative h-9 w-4 overflow-hidden rounded-md border border-dashed border-white/25 bg-white/5">
        <div
          className="absolute inset-x-0 bottom-0 rounded-md transition-[height] duration-300"
          style={{
            height: `${Math.max(Math.min(pct, 100), 2)}%`,
            opacity: pct > 0 ? 1 : 0,
            background: precipColor(kind),
          }}
        />
      </div>
      {/* Dashed rule across the strip, separating the bars from the numbers. */}
      <span className="flex w-full items-center justify-center gap-0.5 border-t border-dashed border-white/20 pt-0.5 text-[12px] font-medium tabular-nums">
        {showDrop && <PrecipIcon kind={kind} />}
        {Math.round(pct)}%
      </span>
    </>
  );
}

/**
 * Probability icon: droplet for rain, snowflake for snow and sleet. The
 * snowflake inherits the phase colour (white for snow, violet for sleet).
 */
export function PrecipIcon({
  kind,
  className = "h-3 w-3",
}: {
  kind?: PrecipKind | null;
  className?: string;
}) {
  if (kind === "snow" || kind === "sleet") {
    return (
      <Snowflake
        className={className}
        style={{ color: precipColor(kind) }}
        strokeWidth={2.4}
        aria-hidden
      />
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={`${className} fill-[var(--weather-rain)]`} aria-hidden>
      <path d="M12 2.5c3.6 4.2 6 7.4 6 10.2A6 6 0 0 1 6 12.7C6 9.9 8.4 6.7 12 2.5Z" />
    </svg>
  );
}

export interface PrecipBucket {
  /** Millimetres in this 2-hour slice. */
  mm: number;
  /** Daylight, so the bar is drawn at full strength. */
  day: boolean;
  /** This slice is happening right now. */
  now: boolean;
  /** Combined phase of the hours in this two-hour slice. */
  kind?: PrecipKind | null;
}

/**
 * A day of precipitation as twelve two-hour columns — the reference's dense
 * row. Daylight hours are brighter because that is where precipitation is
 * actually visible (and because the sketch asks for sunrise→sunset to decide).
 */
export function PrecipDayBars({ buckets }: { buckets: PrecipBucket[] }) {
  const peak = Math.max(...buckets.map((b) => b.mm), 0.2);
  return (
    <div className="flex h-8 flex-1 items-stretch">
      {buckets.map((b, i) => {
        const fill = b.mm > 0.02 ? Math.max((b.mm / peak) * 100, 14) : 0;
        return (
          /* Thin columns spread evenly across the row, as in the reference —
             a full-width block per hour would read as a bar chart, not a day. */
          <span key={i} className="flex flex-1 justify-center">
            <span
              className="relative h-full w-[5px] overflow-hidden rounded-[2px] bg-white/18"
              style={{ opacity: b.day ? 1 : 0.72 }}
            >
              {fill > 0 && (
                <span
                  className="absolute inset-x-0 bottom-0 rounded-[2px]"
                  style={{
                    height: `${fill}%`,
                    opacity: b.day ? 1 : 0.45,
                    background: precipColor(b.kind),
                  }}
                />
              )}
              {b.now && <span className="absolute inset-0 rounded-[2px] border border-white/85" />}
            </span>
          </span>
        );
      })}
    </div>
  );
}
