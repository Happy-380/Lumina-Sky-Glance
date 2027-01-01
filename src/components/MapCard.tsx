import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pause, Play, Plus, Minus, Crosshair } from "lucide-react";
import { makeT } from "@/lib/i18n";

/**
 * Weather map.
 *
 * RainViewer publishes global precipitation radar as plain slippy tiles with no
 * key and CORS open, plus a `nowcast` extension — so the map can show not just
 * where the rain is but where it is going. That is the "气象信息" the layout
 * asks for.
 *
 * For the basemap we use 高德 (Amap) raster tiles, which are keyless and reach
 * every city this app supports, then invert them in CSS. CARTO's dark style is
 * the obvious choice on paper but now stamps "API KEY REQUIRED" across keyless
 * requests, and OSM/Esri are unreachable from mainland networks — an inverted
 * light basemap is the reliable way to keep the radar the loudest thing on the
 * tile. Amap ships GCJ-02 coordinates rather than WGS-84, but the offset is a
 * few hundred metres: invisible at radar zoom levels.
 *
 * If tiles fail we fall back to a plain gradient rather than a card full of
 * broken images.
 */

const TILE = 256;

/* Inverting a light basemap is the only keyless route to a dark map here. */
const BASEMAP_FILTER = "invert(1) hue-rotate(180deg) brightness(0.95) contrast(0.85) saturate(0.7)";

interface Frame {
  time: number;
  path: string;
}

interface RadarFeed {
  host: string;
  past: Frame[];
  nowcast: Frame[];
}

async function getRadar(): Promise<RadarFeed> {
  const r = await fetch("https://api.rainviewer.com/public/weather-maps.json");
  if (!r.ok) throw new Error(`RainViewer ${r.status}`);
  const j = (await r.json()) as {
    host: string;
    radar: { past: Frame[]; nowcast?: Frame[] };
  };
  return {
    host: j.host,
    past: j.radar.past ?? [],
    nowcast: j.radar.nowcast ?? [],
  };
}

function project(lat: number, lon: number, z: number) {
  const scale = TILE * 2 ** z;
  const s = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
  return {
    x: ((lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale,
  };
}

const fmtClock = (unix: number, tz: number) => {
  const d = new Date((unix + tz) * 1000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

export function MapCard({
  lat,
  lon,
  place,
  tz,
  zh,
  area,
  onClick,
}: {
  lat: number;
  lon: number;
  place: string;
  tz: number;
  zh: boolean;
  /** CSS grid area this tile occupies in the dashboard layout. */
  area?: string;
  onClick?: () => void;
}) {
  const { t } = makeT(zh ? "zh" : "en");
  const [feed, setFeed] = useState<RadarFeed | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(6);
  const [idx, setIdx] = useState(-1);
  const [playing, setPlaying] = useState(true);
  const [baseBroken, setBaseBroken] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    let alive = true;
    getRadar()
      .then((f) => {
        if (!alive) return;
        setFeed(f);
        setIdx(f.past.length - 1);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e.contentRect;
      setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* Loop the frames while playing. Nowcast frames are included so the map
     shows the short forecast, then wraps back to the observed past. */
  const frames = useMemo(() => (feed ? [...feed.past, ...feed.nowcast] : []), [feed]);
  useEffect(() => {
    if (!playing || frames.length < 2) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % frames.length), 650);
    return () => clearInterval(t);
  }, [playing, frames.length]);

  const tiles = useMemo(() => {
    if (!size.w || !size.h) return [];
    const c = project(lat, lon, zoom);
    const cols = Math.ceil(size.w / TILE) + 1;
    const rows = Math.ceil(size.h / TILE) + 1;
    const x0 = Math.floor(c.x / TILE) - Math.floor(cols / 2);
    const y0 = Math.floor(c.y / TILE) - Math.floor(rows / 2);
    const out: { x: number; y: number; left: number; top: number }[] = [];
    const max = 2 ** zoom;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const tx = x0 + i;
        const ty = y0 + j;
        if (ty < 0 || ty >= max) continue;
        // Tile top-left, placed so the projected city lands dead centre.
        out.push({
          x: ((tx % max) + max) % max,
          y: ty,
          left: tx * TILE - c.x + size.w / 2,
          top: ty * TILE - c.y + size.h / 2,
        });
      }
    }
    return out;
  }, [size.w, size.h, lat, lon, zoom]);

  const frame = frames[idx];
  const radarUrl = (t: { x: number; y: number }) =>
    feed && frame ? `${feed.host}${frame.path}/256/${zoom}/${t.x}/${t.y}/2/1_1.png` : "";
  const base = (t: { x: number; y: number }) =>
    `https://webrd0${(t.x % 4) + 1}.is.autonavi.com/appmaptile` +
    `?lang=${zh ? "zh_cn" : "en"}&size=1&scale=1&style=8&x=${t.x}&y=${t.y}&z=${zoom}`;

  const label = frame
    ? fmtClock(frame.time, tz) +
      (idx >= (feed?.past.length ?? 0) ? (zh ? " · 预报" : " · forecast") : "")
    : "";

  return (
    <div
      className="sky-card relative min-h-[15rem] min-w-0 overflow-hidden"
      style={{ gridArea: area }}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      data-glass-ignore
    >
      <div ref={box} className="absolute inset-0">
        {/* Basemap. Fades out entirely if the tile host stops answering. */}
        {!baseBroken &&
          tiles.map((t) => (
            <img
              key={`b${t.x}-${t.y}`}
              src={base(t)}
              alt=""
              draggable={false}
              onError={() => setBaseBroken(true)}
              className="absolute h-64 w-64 max-w-none select-none object-cover opacity-90"
              style={{ left: t.left, top: t.top, filter: BASEMAP_FILTER }}
            />
          ))}
        {baseBroken && (
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(120% 90% at 30% 20%, rgba(148,163,184,0.18), rgba(2,6,18,0.5))",
            }}
          />
        )}

        {/* Radar overlay. `mix-blend-screen` keeps the coloured cells legible
            over the dark basemap instead of muddying them. */}
        {tiles.map((t) =>
          radarUrl(t) ? (
            <img
              key={`r${t.x}-${t.y}`}
              src={radarUrl(t)}
              alt=""
              draggable={false}
              className="absolute h-64 w-64 max-w-none select-none object-cover mix-blend-screen"
              style={{ left: t.left, top: t.top }}
            />
          ) : null,
        )}

        {!feed && !failed && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-white/60" />
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-white/70">
            {zh ? "雷达数据暂不可用" : "Radar unavailable right now"}
          </div>
        )}

        {/* The city you are looking at, pinned where it actually is. */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <span className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full bg-white/25" />
          <Crosshair className="relative h-5 w-5 text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
        </div>
      </div>

      {/* Card chrome sits above the map, never inside it, so panning the tile
          grid can never drag the labels with it. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="min-w-0">
          <h3 className="truncate text-[13px] font-medium text-white/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
            {zh ? "降水雷达" : "Precipitation Radar"}
          </h3>
          <p className="truncate text-[11px] text-white/75 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
            {place}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          <MapButton label={t("zoomIn")} onClick={() => setZoom((z) => Math.min(z + 1, 9))}>
            <Plus className="h-3.5 w-3.5" />
          </MapButton>
          <MapButton label={t("zoomOut")} onClick={() => setZoom((z) => Math.max(z - 1, 3))}>
            <Minus className="h-3.5 w-3.5" />
          </MapButton>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2.5 pt-6">
        <button
          onClick={() => setPlaying((p) => !p)}
          aria-label={t(playing ? "radarPause" : "radarPlay")}
          data-glass-ignore
          className="sky-chip flex h-7 w-7 shrink-0 items-center justify-center"
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
        </button>
        <input
          type="range"
          min={0}
          max={Math.max(frames.length - 1, 0)}
          value={Math.max(idx, 0)}
          onChange={(e) => {
            setPlaying(false);
            setIdx(Number(e.target.value));
          }}
          aria-label={t("radarTime")}
          className="radar-range h-1 min-w-0 flex-1"
        />
        <span className="shrink-0 text-[11px] tabular-nums text-white/85">{label}</span>
      </div>
    </div>
  );
}

function MapButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="sky-chip pointer-events-auto flex h-7 w-7 items-center justify-center"
    >
      {children}
    </button>
  );
}
