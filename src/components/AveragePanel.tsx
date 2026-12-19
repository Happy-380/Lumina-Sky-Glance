import type { OMHour } from "@/lib/openmeteo";
import type { Lang } from "@/lib/i18n";
import type { Normals, HourNormals } from "@/lib/climate";
import { temperatureStrokeColor } from "@/lib/temperature-color";

/**
 * 平均 — today against the ten-year normal for this date.
 *
 * Layout follows the reference: the deviation as the headline, the normal high
 * under it, a chart where the *band* is the normal range and the *line* is
 * today, a legend naming both, then the summary and the monthly normals.
 */
export function AveragePanel({
  normals,
  hourNormals,
  hours,
  dayMax,
  cur,
  tz,
  lang,
  dateLabel,
  monthIdx,
  toDisplayTemp,
  suffix,
  copy,
}: {
  normals?: Normals;
  hourNormals?: HourNormals;
  hours: OMHour[];
  dayMax: number;
  cur: number;
  tz: number;
  lang: Lang;
  dateLabel: string;
  monthIdx: number;
  toDisplayTemp: (c: number) => number;
  suffix: string;
  copy: (zh: string, en: string) => string;
}) {
  if (!normals) {
    return (
      <p className="py-12 text-center text-base text-[var(--detail-muted)]">
        {copy("正在获取历年同期数据…", "Fetching climate normals…")}
      </p>
    );
  }

  const dayHours = hours;
  const today = dayHours.map((h) => h.temp);
  const band = hourNormals;

  /* Scale the chart so the band and today's line sit comfortably inside it,
     with clean, evenly spaced tick values (e.g. -35, -30, -25, -20, -15). */
  const all = [
    ...today,
    ...(band?.mean ?? []),
    normals.dayMin,
    normals.dayMax,
  ];
  const rawLo = Math.min(...all);
  const rawHi = Math.max(...all);
  const pad = (rawHi - rawLo) * 0.1 + 1;
  const niceSteps = [1, 2, 2.5, 5, 10];
  const tickStep =
    niceSteps.find((s) => s >= (rawHi - rawLo + 2 * pad) / 6) ?? 10;
  const lo = Math.floor((rawLo - pad) / tickStep) * tickStep;
  const hi = Math.ceil((rawHi + pad) / tickStep) * tickStep;
  const tickCount = Math.round((hi - lo) / tickStep);
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => lo + i * tickStep);

  const W = 320;
  const H = 168;
  const px = (h: number) => (h / 24) * W;
  const py = (v: number) => H - ((v - lo) / (hi - lo || 1)) * H;

  type Pt = [number, number];
  /* Catmull-Rom -> cubic Bézier: a smooth curve that passes through every
     hourly point without the cornered look of a polyline. */
  const smoothSegs = (pts: Pt[]) => {
    let d = "";
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] ?? pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] ?? p2;
      const c1x = p1[0] + (p2[0] - p0[0]) / 6;
      const c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6;
      const c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
  };
  const pathFrom = (pts: Pt[]) =>
    pts.length
      ? `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}${smoothSegs(pts)}`
      : "";

  /* The normal band is a smooth ribbon shaped by the ten-year mean diurnal
     curve and anchored exactly to the normal daily min/max — so its top reaches
     the stated normal high and its bottom reaches the normal low, instead of
     the decade's extremes. It runs all the way to hour 24. */
  let bandArea = "";
  if (band?.mean?.length) {
    const shapeMean = band.mean;
    const mn = Math.min(...shapeMean);
    const mx = Math.max(...shapeMean);
    const span = normals.dayMax - normals.dayMin || 1;
    const ribbon = span * 0.28;
    const inner = span - ribbon;
    const shape = [...shapeMean, shapeMean[shapeMean.length - 1]].map((v) =>
      mx > mn ? (v - mn) / (mx - mn) : 0.5,
    );
    const topPts: Pt[] = shape.map((s, h) => [
      px(h),
      py(normals.dayMin + ribbon + s * inner),
    ]);
    const botPts: Pt[] = shape
      .map((s, h): Pt => [px(h), py(normals.dayMin + s * inner)])
      .reverse();
    bandArea =
      pathFrom(topPts) +
      ` L ${botPts[0][0].toFixed(1)} ${botPts[0][1].toFixed(1)}` +
      smoothSegs(botPts) +
      " Z";
  }

  const lineTemps = today.length ? [...today, today[today.length - 1]] : [];
  const line = pathFrom(
    lineTemps.map((v, h): Pt => [px(h), py(v)]),
  );

  const nowIdx = Math.max(
    0,
    Math.min(
      dayHours.findIndex((h) => h.dt >= cur),
      today.length - 1,
    ),
  );
  const nowTemp = today[nowIdx] ?? today[0] ?? 0;

  const delta = Math.round(dayMax - normals.dayMax);
  const deltaText =
    delta === 0
      ? copy("与平均值持平", "In line with normal")
      : copy(
          `${delta > 0 ? "高" : "低"}于平均值 ${delta > 0 ? "+" : ""}${toDisplayTemp(delta)}${suffix}`,
          `${Math.abs(toDisplayTemp(delta))}${suffix} ${delta > 0 ? "above" : "below"} normal`,
        );

  const monthly = normals.monthly;
  const mMin = Math.min(...monthly.map((m) => m.min));
  const mMax = Math.max(...monthly.map((m) => m.max));
  const monthNow = monthly[monthIdx] ?? monthly[0];

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[26px] font-light leading-tight">{deltaText}</p>
        <p className="mt-1 text-base text-[var(--detail-muted)]">
          {copy("平均最高温：", "Normal high: ")}
          {toDisplayTemp(normals.dayMax)}
          {suffix}
        </p>
      </div>

      <div>
        <div className="relative rounded-2xl border border-[var(--detail-line)] bg-[var(--detail-surface)] p-2">
          <p className="absolute left-4 top-3 z-10 text-sm text-white/90">
            {copy("今日最高温", "Today's high")}
          </p>
          <p className="absolute left-4 top-9 z-10 text-[26px] font-light leading-none">
            {toDisplayTemp(dayMax)}
            {suffix}
          </p>
          <div className="flex">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-48 min-w-0 flex-1"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="avg-band" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(56,189,248,0.5)" />
                  <stop offset="100%" stopColor="rgba(56,189,248,0.14)" />
                </linearGradient>
              </defs>
              {[0, 6, 12, 18, 24].map((h) => (
                <line
                  key={h}
                  x1={px(h)}
                  y1={0}
                  x2={px(h)}
                  y2={H}
                  stroke="rgba(255,255,255,0.10)"
                  strokeDasharray="2 4"
                />
              ))}
              {bandArea && <path d={bandArea} fill="url(#avg-band)" />}
              <path d={line} fill="none" stroke="#67e8f9" strokeWidth="2" strokeLinejoin="round" />
              <circle
                cx={px(nowIdx)}
                cy={py(nowTemp)}
                r="4"
                fill="#0b1220"
                stroke="#67e8f9"
                strokeWidth="2.5"
              />
            </svg>
            <div className="flex w-10 shrink-0 flex-col justify-between border-l border-[var(--detail-line)] pl-2 text-[11px] tabular-nums text-[var(--detail-muted)]">
              {ticks
                .slice()
                .reverse()
                .map((tick) => (
                  <span key={tick}>
                    {toDisplayTemp(tick)}
                    {suffix}
                  </span>
                ))}
            </div>
          </div>
          <div className="relative mt-1 h-4 pr-12 text-[11px] tabular-nums text-[var(--detail-muted)]">
            <div className="absolute inset-y-0 left-0 right-12">
              {[0, 6, 12, 18].map((h) => (
                <span
                  key={h}
                  className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
                  style={{ left: `${(h / 24) * 100}%`, transform: h === 0 ? "none" : undefined }}
                >
                  {lang === "zh" ? `${h}时` : `${h}:00`}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[var(--detail-muted)]">
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-[#67e8f9]" />
          {copy("今天", "Today")}
        </span>
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[rgba(56,189,248,0.5)]" />
          {copy(
            `正常范围（${toDisplayTemp(normals.dayMin)}${suffix} 至 ${toDisplayTemp(normals.dayMax)}${suffix}）`,
            `Normal (${toDisplayTemp(normals.dayMin)}–${toDisplayTemp(normals.dayMax)}${suffix})`,
          )}
        </span>
      </div>

      <div>
        <h3 className="mb-2 text-xl font-semibold">{copy("摘要", "Summary")}</h3>
        <p className="rounded-2xl bg-[var(--detail-surface)] p-4 text-base leading-relaxed text-[var(--detail-muted)]">
          {copy(
            `${dateLabel} 正常温度范围在 ${toDisplayTemp(normals.dayMin)}${suffix} 至 ${toDisplayTemp(normals.dayMax)}${suffix} 之间，平均最高温为 ${toDisplayTemp(normals.dayMax)}${suffix}。今天最高温为 ${toDisplayTemp(dayMax)}${suffix}。`,
            `Normally ${toDisplayTemp(normals.dayMin)}–${toDisplayTemp(normals.dayMax)}${suffix} on this date, average high ${toDisplayTemp(normals.dayMax)}${suffix}. Today peaks at ${toDisplayTemp(dayMax)}${suffix}.`,
          )}
        </p>
      </div>

      <div>
        <h3 className="mb-2 text-xl font-semibold">{copy("月均", "Monthly Average")}</h3>
        <div className="overflow-hidden rounded-2xl border border-[var(--detail-line)] bg-[var(--detail-surface)]">
          <p className="px-4 pt-4 text-base leading-relaxed text-[var(--detail-muted)]">
            {copy(
              `${monthIdx + 1} 月日均最低气温为 ${toDisplayTemp(monthNow.min)}${suffix}，日均最高气温为 ${toDisplayTemp(monthNow.max)}${suffix}。`,
              `This month averages ${toDisplayTemp(monthNow.min)}${suffix} at night and ${toDisplayTemp(monthNow.max)}${suffix} by day.`,
            )}
          </p>
          <div className="mt-3 divide-y divide-white/8">
            {monthly.map((m, i) => {
              const left = ((m.min - mMin) / (mMax - mMin || 1)) * 100;
              const width = ((m.max - m.min) / (mMax - mMin || 1)) * 100;
              const on = i === monthIdx;
              return (
                <div key={i} className="flex items-center gap-3 px-4 py-3 text-[15px] tabular-nums">
                  <span
                    className={`w-11 shrink-0 whitespace-nowrap ${
                      on ? "font-medium text-white" : "text-white/90"
                    }`}
                  >
                    {i + 1}月
                  </span>
                  <span className="w-9 shrink-0 text-right text-[var(--detail-muted)]">
                    {toDisplayTemp(m.min)}
                    {suffix}
                  </span>
                  {/* Track: a hairline with a short coloured segment for the range */}
                  <span className="relative h-[3px] min-w-0 flex-1 rounded-full bg-white/18">
                    <span
                      className="absolute top-1/2 h-[5px] -translate-y-1/2 rounded-full"
                      style={{
                        left: `${left}%`,
                        width: `${Math.max(width, 1.5)}%`,
                        background: temperatureStrokeColor((m.min + m.max) / 2),
                        opacity: on ? 1 : 0.9,
                      }}
                    />
                  </span>
                  <span className="w-9 shrink-0 text-right text-white">
                    {toDisplayTemp(m.max)}
                    {suffix}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
