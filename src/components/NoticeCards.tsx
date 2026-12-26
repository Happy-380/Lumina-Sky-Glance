import {
  CloudRain,
  CloudLightning,
  Snowflake,
  ThermometerSun,
  ThermometerSnowflake,
  Wind,
  TrendingDown,
  TrendingUp,
  Sun,
  TriangleAlert,
  Sparkles,
  CloudFog,
  X,
  ExternalLink,
} from "lucide-react";
import { createPortal } from "react-dom";
import type { Highlight } from "@/lib/highlights";
import { alertAccent, type WeatherAlert } from "@/lib/alerts";
import { formatTimeL, type Lang } from "@/lib/i18n";

const KIND_ICON: Record<Highlight["kind"], React.ReactNode> = {
  tempDrop: <TrendingDown className="h-4 w-4" />,
  tempRise: <TrendingUp className="h-4 w-4" />,
  rain: <CloudRain className="h-4 w-4" />,
  precip: <CloudRain className="h-4 w-4" />,
  storm: <CloudLightning className="h-4 w-4" />,
  snow: <Snowflake className="h-4 w-4" />,
  heat: <ThermometerSun className="h-4 w-4" />,
  cold: <ThermometerSnowflake className="h-4 w-4" />,
  wind: <Wind className="h-4 w-4" />,
  fog: <CloudFog className="h-4 w-4" />,
};

/**
 * Row-a tiles. Both are conditional — the dashboard's grid switches variant on
 * whether each one exists — so they share a shell and a contract: render
 * nothing when there is nothing to say, never a card that says "no news".
 */
function NoticeShell({
  area,
  accent,
  icon,
  title,
  sub,
  value,
  valueLabel,
  body,
  foot,
  onClick,
}: {
  area?: string;
  accent: string;
  icon: React.ReactNode;
  title: string;
  sub: string;
  /** Headline number, when the notice has one worth shouting. */
  value?: string;
  valueLabel?: string;
  body: string;
  /** Second, quieter line: who issued it and when. */
  foot?: string;
  onClick?: () => void;
}) {
  return (
    <div
      data-glass-card
      className={`sky-card relative min-w-0 overflow-hidden ${
        onClick ? "cursor-pointer transition duration-200 ease-out" : ""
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
      {/* Severity reads as a coloured edge rather than a badge, so the tile
          keeps the same silhouette as its neighbours. */}
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{ background: accent }}
      />
      <div className="flex h-full min-h-[7.5rem] flex-col justify-center gap-2 p-4 pl-[1.15rem]">
        <div className="flex items-center gap-2 text-[13px] font-medium" style={{ color: accent }}>
          <span className="shrink-0">{icon}</span>
          <span className="truncate">{title}</span>
          <span className="ml-auto shrink-0 truncate text-white/55">{sub}</span>
        </div>
        <div className="flex min-w-0 items-end gap-3">
          {value && (
            <div className="shrink-0">
              <div
                className="font-light leading-none"
                style={{ fontSize: "clamp(26px, 4.2vw, 40px)" }}
              >
                {value}
              </div>
              {valueLabel && (
                <div className="mt-1 text-[12px] leading-none text-white/60">{valueLabel}</div>
              )}
            </div>
          )}
          <p className="line-clamp-3 min-w-0 text-[14px] leading-snug text-white/90 md:text-[15px]">
            {body}
          </p>
        </div>
        {foot && <p className="truncate text-[12px] leading-snug text-white/55">{foot}</p>}
      </div>
    </div>
  );
}

export function HighlightCard({ hl, lang, area }: { hl: Highlight; lang: Lang; area?: string }) {
  const zh = lang === "zh";
  const day = hl.day === "today" ? (zh ? "今天" : "Today") : zh ? "明天" : "Tomorrow";
  return (
    <NoticeShell
      area={area}
      accent="#7dd3fc"
      icon={KIND_ICON[hl.kind] ?? <Sparkles className="h-4 w-4" />}
      title={zh ? "天气重点" : "Highlight"}
      sub={day}
      value={hl.value}
      valueLabel={hl.label}
      body={hl.text}
    />
  );
}

export function AlertCard({
  alerts,
  lang,
  tz,
  area,
  onOpen,
}: {
  alerts: WeatherAlert[];
  lang: Lang;
  tz: number;
  area?: string;
  onOpen?: () => void;
}) {
  if (!alerts.length) return null;
  const top = alerts[0];
  const zh = lang === "zh";
  const extra = alerts.length - 1;
  const issued = top.issuedAt ? formatTimeL(top.issuedAt, tz) : "";
  const places =
    top.count && top.count > 1 ? (zh ? `${top.count} 地发布` : `${top.count} areas`) : "";
  const foot = [top.issuer, issued, places].filter(Boolean).join(" · ");

  return (
    <NoticeShell
      area={area}
      accent={alertAccent(top)}
      icon={<TriangleAlert className="h-4 w-4" />}
      title={zh ? "预警" : "Official Alert"}
      sub={extra > 0 ? `+${extra}` : ""}
      body={top.title}
      foot={foot}
      onClick={onOpen}
    />
  );
}

/** Full list, for when a city has more than one warning in force. */
export function AlertSheet({
  alerts,
  lang,
  tz,
  onClose,
}: {
  alerts: WeatherAlert[];
  lang: Lang;
  tz: number;
  onClose: () => void;
}) {
  const zh = lang === "zh";
  /* Portaled: the page keeps `will-change: transform` for its entrance, which
     would otherwise become the containing block for this fixed overlay and
     park the sheet at the bottom of the *page* instead of the viewport. */
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        className="detail-fade-enter absolute inset-0 bg-black/45 backdrop-blur-sm"
        data-glass-ignore
        onClick={onClose}
        aria-label={zh ? "关闭" : "Close"}
      />
      <div className="detail-sheet-enter relative mb-0 w-full max-w-lg overflow-hidden rounded-t-3xl border border-white/15 bg-black/70 text-white backdrop-blur-2xl sm:mb-0 sm:rounded-3xl">
        <div className="flex items-center gap-2 border-b border-white/12 px-5 py-4">
          <TriangleAlert className="h-4 w-4 shrink-0 text-amber-300" />
          <h2 className="text-[17px] font-medium">{zh ? "生效中的预警" : "Active Alerts"}</h2>
          <button
            onClick={onClose}
            className="sky-chip ml-auto flex h-8 w-8 items-center justify-center"
            aria-label={zh ? "关闭" : "Close"}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <ul className="detail-rise max-h-[60vh] divide-y divide-white/10 overflow-y-auto px-5">
          {alerts.map((a) => (
            <li key={a.id} className="flex gap-3 py-3.5">
              <span
                aria-hidden
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: alertAccent(a) }}
              />
              <div className="min-w-0">
                <p className="text-[15px] font-medium leading-snug">{a.title}</p>
                <p className="mt-0.5 text-[13px] leading-snug text-white/65">
                  {[a.issuer, a.issuedAt ? formatTimeL(a.issuedAt, tz) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                  {a.count && a.count > 1
                    ? zh
                      ? ` · ${a.count} 地发布`
                      : ` · ${a.count} areas`
                    : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <p className="flex items-center gap-1.5 border-t border-white/12 px-5 py-3 text-[12px] text-white/55">
          <ExternalLink className="h-3 w-3" />
          {alerts[0]?.source === "NWS"
            ? zh
              ? "来源：美国国家气象局"
              : "Source: National Weather Service"
            : zh
              ? "来源：中央气象台 预警信号"
              : "Source: China Meteorological Administration"}
        </p>
      </div>
    </div>,
    document.body,
  );
}
