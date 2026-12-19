import { useMemo } from "react";
import { getMoonInfo, nextMoonrise, nextMoonset, moonLitPath, type MoonPhaseKey } from "@/lib/moon";
import { formatTimeL, type Lang } from "@/lib/i18n";

const PHASE_ZH: Record<MoonPhaseKey, string> = {
  new: "新月",
  waxingCrescent: "娥眉月",
  firstQuarter: "上弦月",
  waxingGibbous: "盈凸月",
  full: "满月",
  waningGibbous: "亏凸月",
  lastQuarter: "下弦月",
  waningCrescent: "残月",
};

const PHASE_EN: Record<MoonPhaseKey, string> = {
  new: "New Moon",
  waxingCrescent: "Waxing Crescent",
  firstQuarter: "First Quarter",
  waxingGibbous: "Waxing Gibbous",
  full: "Full Moon",
  waningGibbous: "Waning Gibbous",
  lastQuarter: "Last Quarter",
  waningCrescent: "Waning Crescent",
};

/**
 * 月相 detail — the reference lays it out as: a large disc, the phase name, the
 * date, then a list of facts (illumination, moonrise, moonset, next full moon,
 * distance). Everything here is computed locally (lib/moon.ts), so no source can
 * disagree with the drawing.
 */
export function MoonPanel({
  now,
  tz,
  lat,
  lon,
  lang,
  copy,
  dateLabel,
}: {
  now: number;
  tz: number;
  lat: number;
  lon: number;
  lang: Lang;
  copy: (zh: string, en: string) => string;
  dateLabel: string;
}) {
  const zh = lang === "zh";
  const m = useMemo(() => getMoonInfo(now), [now]);
  const rise = useMemo(() => nextMoonrise(now, lat, lon), [now, lat, lon]);
  const set = useMemo(() => nextMoonset(now, lat, lon), [now, lat, lon]);
  const daysToFull = Math.max(0, Math.round((m.nextFullMoon - now) / 86400));

  const rows: { label: string; value: string }[] = [
    {
      label: copy("照射范围", "Illumination"),
      value: `${Math.round(m.illumination * 100)}%`,
    },
    { label: copy("月出", "Moonrise"), value: rise ? formatTimeL(rise, tz) : "—" },
    { label: copy("月落", "Moonset"), value: set ? formatTimeL(set, tz) : "—" },
    {
      label: copy("下次满月", "Next full moon"),
      value: zh ? `${daysToFull}天` : `${daysToFull} days`,
    },
    {
      label: copy("距离", "Distance"),
      value: `${Math.round(m.distanceKm).toLocaleString("en-US")} ${copy("公里", "km")}`,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-center pt-2">
        <MoonDiscLarge elongation={m.elongation} />
        <p className="mt-5 text-2xl font-medium">
          {zh ? PHASE_ZH[m.phaseKey] : PHASE_EN[m.phaseKey]}
        </p>
        <p className="mt-1 text-base text-[var(--detail-muted)]">{dateLabel}</p>
      </div>

      <div className="divide-y divide-[var(--detail-line)] border-y border-[var(--detail-line)]">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 py-4">
            <span className="text-lg">{row.label}</span>
            <span className="text-lg tabular-nums text-[var(--detail-muted)]">{row.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The big disc: shaded sphere, maria, then the lit crescent drawn over it. */
function MoonDiscLarge({ elongation }: { elongation: number }) {
  const R = 46;
  const lit = moonLitPath(R, elongation);
  const maria = [
    { cx: -12, cy: -14, rx: 16, ry: 12, o: 0.5 },
    { cx: 10, cy: -20, rx: 11, ry: 9, o: 0.4 },
    { cx: 4, cy: 6, rx: 14, ry: 11, o: 0.35 },
    { cx: -18, cy: 12, rx: 10, ry: 8, o: 0.3 },
    { cx: 18, cy: 16, rx: 8, ry: 7, o: 0.28 },
  ];
  return (
    <svg viewBox="-50 -50 100 100" className="h-56 w-56" aria-hidden>
      <defs>
        <radialGradient id="moon-detail-body" cx="38%" cy="32%" r="82%">
          <stop offset="0%" stopColor="#2b3346" />
          <stop offset="100%" stopColor="#0d1119" />
        </radialGradient>
        <radialGradient id="moon-detail-lit" cx="36%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#e6ebf5" />
          <stop offset="100%" stopColor="#b5bfd2" />
        </radialGradient>
        <clipPath id="moon-detail-clip">
          <circle r={R} />
        </clipPath>
        <clipPath id="moon-detail-lit-clip">
          <path d={lit} />
        </clipPath>
      </defs>

      <circle r={R} fill="url(#moon-detail-body)" />
      <g clipPath="url(#moon-detail-clip)">
        {maria.map((b, i) => (
          <ellipse
            key={i}
            cx={b.cx}
            cy={b.cy}
            rx={b.rx}
            ry={b.ry}
            fill="#070a10"
            opacity={b.o * 0.22}
          />
        ))}
      </g>

      <path d={lit} fill="url(#moon-detail-lit)" />
      <g clipPath="url(#moon-detail-lit-clip)">
        {maria.map((b, i) => (
          <ellipse
            key={i}
            cx={b.cx}
            cy={b.cy}
            rx={b.rx}
            ry={b.ry}
            fill="#8b94a8"
            opacity={b.o * 0.16}
          />
        ))}
      </g>
    </svg>
  );
}
