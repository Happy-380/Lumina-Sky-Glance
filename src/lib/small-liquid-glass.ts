/* Small-control refraction engine (port of the reference "SmallLiquidGlass").
 *
 * Independent of the always-on engine in liquid-glass.ts: it manages its own
 * SVG defs, one reusable filter per active control, local CSS-pixel
 * coordinates and a page-level lens for slider-like surfaces. It is used by
 * the segmented controls (Dashboard mode switcher, MetricDetail
 * actual/feels): the indicator is white at rest and becomes transparent
 * refracting glass while the spring motion / drag is running, then settles
 * back to white.
 */

const NS = "http://www.w3.org/2000/svg";
const XLINK = "http://www.w3.org/1999/xlink";

type SurfaceKind = "slider" | "button";

interface Entry {
  filter: SVGFilterElement;
  image: SVGFEImageElement;
  displacement: SVGFEDisplacementMapElement;
  signature: string;
  surface: HTMLDivElement | null;
  kind: SurfaceKind;
}

const active = new Map<HTMLElement, Entry>();
let defs: SVGDefsElement | null = null;
let sequence = 0;
let strength = 3;
let trackingFrame = 0;
let observer: ResizeObserver | null = null;

const smoothed = (t: number) => {
  const v = Math.max(0, Math.min(1, t));
  return v * v * (3 - 2 * v);
};

/** Controls the page-level lens may be created for (indicator shapes). */
const isSliderLike = (el: HTMLElement) => el.matches(".seg-indicator");

function node<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

function createFilter(): Pick<Entry, "filter" | "image" | "displacement" | "signature"> {
  if (!defs || !defs.isConnected) {
    const svg = node("svg", { width: 0, height: 0, "aria-hidden": "true" });
    svg.style.cssText =
      "position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;overflow:hidden;";
    defs = node("defs", {});
    svg.append(defs);
    document.body.append(svg);
  }
  const filter = node("filter", {
    id: `small-glass-${++sequence}`,
    filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse",
    x: 0,
    y: 0,
    "color-interpolation-filters": "sRGB",
  });
  const image = node("feImage", { result: "map", preserveAspectRatio: "none" });
  const displacement = node("feDisplacementMap", {
    in: "SourceGraphic",
    in2: "map",
    xChannelSelector: "R",
    yChannelSelector: "G",
  });
  filter.append(image, displacement);
  defs.append(filter);
  return { filter, image, displacement, signature: "" };
}

/**
 * Displacement map for the segmented indicator (reference "slider" profile):
 *  - symmetric horizontal refraction from both caps (left half pushed left,
 *    right half pushed right, centre neutral);
 *  - a complementary top/bottom edge component fading to nothing at the
 *    middle row, so the pill refracts up and down as well;
 *  - R encodes X, G encodes Y, 0.5 is neutral, scale pairs with amplitude —
 *    strength 0 really switches the displacement off.
 */
function buildMap(width: number, height: number, amount: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const image = context.createImageData(width, height);
  // Smooth curve so the whole 0–6 range stays useful instead of saturating.
  const maxDisplacement = Math.min(width * 0.4, height * 1.2);
  const amplitude = maxDisplacement * (1 - Math.exp(-amount * 0.4));
  const scale = Math.max(1, amplitude * 2);
  const limit = scale / 2;
  const halfW = width / 2;
  const halfH = height / 2;
  const start = Math.max(0, halfW - halfH * 1.3);
  const span = Math.max(1, halfW - start);
  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      // Horizontal: symmetric cap refraction — left half pushed out to the
      // left, right half to the right, the centre band stays neutral.
      const weight = smoothed((Math.abs(px) - start) / span);
      const dx = -Math.sign(px) * weight * amplitude;
      // Vertical: top/bottom edge refraction complements the caps; it fades
      // to zero on the centre line.
      const verticalWeight = smoothed((Math.abs(py) / halfH - 0.45) / 0.55);
      const verticalGain = Math.max(weight * 0.35, verticalWeight * 0.55);
      const dy = (-py / halfH) * verticalGain * amplitude;
      const i = (y * width + x) * 4;
      image.data[i] = (Math.max(-limit, Math.min(limit, dx)) / scale + 0.5) * 255;
      image.data[i + 1] = (Math.max(-limit, Math.min(limit, dy)) / scale + 0.5) * 255;
      image.data[i + 2] = 0;
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return { url: canvas.toDataURL(), scale: amount === 0 ? 0 : scale };
}

function write(entry: Entry, width: number, height: number, map: { url: string; scale: number }) {
  for (const target of [entry.filter, entry.image, entry.displacement]) {
    target.setAttribute("x", "0");
    target.setAttribute("y", "0");
    target.setAttribute("width", String(width));
    target.setAttribute("height", String(height));
  }
  entry.image.setAttribute("href", map.url);
  entry.image.setAttributeNS(XLINK, "xlink:href", map.url);
  entry.displacement.setAttribute("scale", String(map.scale));
}

function update(el: HTMLElement) {
  const entry = active.get(el);
  if (!entry) return;
  if (!el.isConnected) {
    apply(el, false);
    return;
  }
  // Portaled lenses are untransformed and use the source's final screen
  // dimensions (the source's own scale is not baked into the map).
  const rect = entry.surface ? el.getBoundingClientRect() : null;
  const width = rect ? Math.round(rect.width) : el.offsetWidth;
  const height = rect ? Math.round(rect.height) : el.offsetHeight;
  if (entry.surface && rect) {
    const surface = entry.surface;
    surface.style.left = rect.left + "px";
    surface.style.top = rect.top + "px";
    surface.style.width = rect.width + "px";
    surface.style.height = rect.height + "px";
    surface.style.display = width && height ? "block" : "none";
  }
  if (width < 2 || height < 2) return;
  const zoom = rect ? rect.width / (el.offsetWidth || rect.width) : 1;
  if (entry.surface) {
    const cs = getComputedStyle(el);
    const radius = Math.min(
      (parseFloat(cs.borderTopLeftRadius) || 0) * zoom,
      width / 2,
      height / 2,
    );
    entry.surface.style.borderRadius = radius + "px";
    const signature = [width, height, radius, strength].join(":");
    if (signature === entry.signature) return;
    const map = buildMap(width, height, strength);
    if (!map) return;
    write(entry, width, height, map);
    entry.signature = signature;
  } else {
    const signature = [width, height, strength].join(":");
    if (signature === entry.signature) return;
    const map = buildMap(width, height, strength);
    if (!map) return;
    write(entry, width, height, map);
    entry.signature = signature;
  }
}

function trackSurfaces() {
  trackingFrame = 0;
  // Drop entries whose source left the document (e.g. the framework
  // remounted the control) so their lens and filter are not leaked.
  for (const el of [...active.keys()]) if (!el.isConnected) apply(el, false);
  refresh();
  if ([...active.values()].some((entry) => entry.surface)) {
    trackingFrame = requestAnimationFrame(trackSurfaces);
  }
}

/** Called by controllers after a settle-cancelled animation: the lens must
 *  go away and the source pill must come back in the same frame. */

/** Re-checks every active lens: an element whose lens was removed from the
 *  document (or whose source left) is dropped so a fresh call starts clean. */

function apply(el: HTMLElement, enabled: boolean) {
  if (enabled) {
    // A lens that was removed behind our back (e.g. a panel unmounting its
    // children) leaves a stale entry: start fresh instead of reusing it.
    const stale = active.get(el);
    if (stale && stale.surface && !stale.surface.isConnected) {
      active.delete(el);
      stale.filter.remove();
      el.classList.remove("glass-active", "small-glass-active", "small-glass-source");
      el.style.removeProperty("--lg-filter");
    }
    if (!active.has(el)) {
      const slider = isSliderLike(el);
      const entry: Entry = {
        ...createFilter(),
        surface: null,
        kind: slider ? "slider" : "button",
      };
      if (slider) {
        // A body-level transparent lens samples the composited page, so the
        // pill refracts panels and text beneath it instead of only the
        // ancestor's backdrop root. The source keeps its geometry and is
        // hidden while the lens stands in for it.
        entry.surface = document.createElement("div");
        entry.surface.className = "small-glass-lens";
        entry.surface.setAttribute("aria-hidden", "true");
        document.body.append(entry.surface);
        el.classList.add("small-glass-source");
      }
      active.set(el, entry);
    }
    el.classList.add("glass-active", "small-glass-active");
    const entry = active.get(el);
    if (!entry) return;
    update(el);
    (entry.surface || el).style.setProperty("--lg-filter", `url(#${entry.filter.id})`);
    if (!observer && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((records) => {
        for (const { target } of records) update(target as HTMLElement);
      });
    }
    observer?.observe(el);
    if (entry.surface && !trackingFrame) trackingFrame = requestAnimationFrame(trackSurfaces);
  } else {
    const entry = active.get(el);
    if (!entry) return;
    observer?.unobserve(el);
    entry.surface?.remove();
    entry.filter.remove();
    active.delete(el);
    el.classList.remove("glass-active", "small-glass-active", "small-glass-source");
    el.style.removeProperty("--lg-filter");
    if (active.size === 0) {
      if (trackingFrame) cancelAnimationFrame(trackingFrame);
      trackingFrame = 0;
      defs?.parentElement?.remove();
      defs = null;
      observer?.disconnect();
      observer = null;
    }
  }
}

function refresh() {
  for (const el of active.keys()) update(el);
}

function setParameters({ refractionStrength }: { refractionStrength?: number } = {}) {
  if (Number.isFinite(refractionStrength)) {
    strength = Math.max(0, Math.min(6, Number(refractionStrength)));
  }
  refresh();
}

/** 1 = transparent glass, 0 = white surface. Only the page-level lens has a
 *  mixable surface; inline buttons have none. */
function setMix(el: HTMLElement, amount: number) {
  const surface = active.get(el)?.surface;
  if (surface) {
    const v = Math.max(0, Math.min(1, amount));
    surface.style.backgroundColor = `rgba(255,255,255,${1 - 0.96 * v})`;
  }
}

export const SmallLiquidGlass = {
  apply,
  update,
  refresh,
  isControl: (el: Element | null): el is HTMLElement => !!el && isSliderLike(el as HTMLElement),
  setParameters,
  setMix,
};
