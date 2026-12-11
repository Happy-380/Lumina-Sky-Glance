import { useMemo } from "react";
import { getMoonInfo, moonLitPath, nextMoonrise, type MoonPhaseKey } from "@/lib/moon";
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
 * Moon tile, following the supplied reference: the phase *is* the title, three
 * readings sit under it on hairlines, and the disc fills the right half.
 *
 * The disc is drawn, not photographed — phase from the same elongation that
 * drives the numbers, maria as soft blobs, and earthshine on the dark limb so
 * the sphere reads as a body rather than a pie slice.
 */
export function MoonCard({
  now,
  tz,
  lat,
  lon,
  lang,
  area,
  onClick,
}: {
  now: number;
  tz: number;
  lat: number;
  lon: number;
  lang: Lang;
  area?: string;
  onClick?: () => void;
}) {
  const zh = lang === "zh";
  const m = useMemo(() => getMoonInfo(now), [now]);
  const rise = useMemo(() => nextMoonrise(now, lat, lon), [now, lat, lon]);
  const daysToFull = Math.max(0, Math.round((m.nextFullMoon - now) / 86400));
  const phase = zh ? PHASE_ZH[m.phaseKey] : PHASE_EN[m.phaseKey];

  return (
    <div
      className={`sky-card min-w-0 overflow-hidden ${
        onClick
          ? "cursor-pointer transition duration-200 ease-out hover:bg-white/15 active:scale-[0.99]"
          : ""
      }`}
      style={{ gridArea: area }}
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
    >
      <div className="flex h-full min-h-0 items-center gap-4 p-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="mb-2 flex items-center gap-2">
            <PhaseGlyph elongation={m.elongation} />
            <span className="truncate text-[17px] font-medium text-white/85">{phase}</span>
          </div>

          <dl className="min-w-0">
            <MoonRow
              k={zh ? "照射范围" : "Illumination"}
              v={`${Math.round(m.illumination * 100)}%`}
            />
            <MoonRow k={zh ? "下次月出" : "Next moonrise"} v={rise ? formatTimeL(rise, tz) : "—"} />
            <MoonRow
              k={zh ? "下次满月" : "Next full moon"}
              v={zh ? `${daysToFull}天` : `${daysToFull} days`}
              last
            />
          </dl>
        </div>

        <MoonDisc
          elongation={m.elongation}
          className="h-[6.5rem] w-[6.5rem] shrink-0 md:h-32 md:w-32"
        />
      </div>
    </div>
  );
}

function MoonRow({ k, v, last }: { k: string; v: string; last?: boolean }) {
  return (
    <div
      className={`flex items-baseline justify-between gap-3 py-1.5 ${
        last ? "" : "border-b border-white/12"
      }`}
    >
      <dt className="shrink-0 text-[15px] text-white/80">{k}</dt>
      <dd className="truncate text-[15px] font-medium tabular-nums">{v}</dd>
    </div>
  );
}

/** The little phase mark that sits beside the title. */
function PhaseGlyph({ elongation }: { elongation: number }) {
  return (
    <svg viewBox="-50 -50 100 100" className="h-5 w-5 shrink-0" aria-hidden>
      <circle r="44" fill="rgba(255,255,255,0.18)" />
      <path d={moonLitPath(44, elongation)} fill="rgba(255,255,255,0.9)" />
    </svg>
  );
}

/**
 * The disc itself: a shaded sphere, maria, then the lit crescent drawn over it.
 * Maria are repeated clipped to the lit path so the lit side keeps its texture
 * instead of turning into a flat white shape.
 */
export function MoonDisc({ elongation, className }: { elongation: number; className?: string }) {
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
    <svg viewBox="-50 -50 100 100" className={className} aria-hidden>
      <defs>
        <radialGradient id="moon-body" cx="36%" cy="30%" r="82%">
          <stop offset="0%" stopColor="#39435a" />
          <stop offset="100%" stopColor="#161c2b" />
        </radialGradient>
        <radialGradient id="moon-lit" cx="36%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="64%" stopColor="#e7ecf6" />
          <stop offset="100%" stopColor="#b9c3d6" />
        </radialGradient>
        <clipPath id="moon-clip">
          <circle r={R} />
        </clipPath>
        <clipPath id="moon-lit-clip">
          <path d={lit} />
        </clipPath>
      </defs>

      {/* Earthshine: the whole sphere is faintly visible, as in the reference. */}
      <circle r={R} fill="url(#moon-body)" />
      <g clipPath="url(#moon-clip)">
        {maria.map((b, i) => (
          <ellipse
            key={i}
            cx={b.cx}
            cy={b.cy}
            rx={b.rx}
            ry={b.ry}
            fill="#0d121d"
            opacity={b.o * 0.5}
          />
        ))}
      </g>

      {/* The lit fraction */}
      <path d={lit} fill="url(#moon-lit)" />
      <g clipPath="url(#moon-lit-clip)">
        {maria.map((b, i) => (
          <ellipse
            key={i}
            cx={b.cx}
            cy={b.cy}
            rx={b.rx}
            ry={b.ry}
            fill="#8e97ab"
            opacity={b.o * 0.35}
          />
        ))}
      </g>

      <circle r={R} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="0.8" />
    </svg>
  );
}
