/* Liquid-glass refraction for standalone buttons and links — always on.
 *
 * Self-contained port of the displacement-map technique: a rounded-rectangle
 * boundary field is encoded into an RG displacement map on a small canvas
 * (one pixel per 2 CSS px), referenced from an SVG `feDisplacementMap` filter
 * and applied through `backdrop-filter`. Every eligible control (native
 * buttons, elements with role="button", `a.lsg-button` menu rows)
 * carries its
 * own filter from the moment it is in the document, and the glass highlight
 * comes from the CSS in styles.css, so refraction and highlight are visible
 * at rest — pressing only adds the scale / shadow feedback. Shape
 * (border-radius) is never changed: cards, pills and chips keep their form.
 *
 * Anti-aliasing: the map is sampled bilinearly at half resolution and the
 * displacement ramps use smoothstep (zero value and slope at both ends).
 * Frame rate: the map is baked into the image, so the browser rasterises a
 * filter only when the element's size or radius changes (tracked by one
 * ResizeObserver); nothing else runs per frame — no timers or rAF work while
 * everything is settled.
 * Full-screen scrims, unit-setting rows and the radar play chip carry
 * `data-glass-ignore`.
 *
 * Dashboard cards / tiles are deliberately NOT refracted any more: they are
 * painted with the static `.sky-card` CSS material instead. Applying an SVG
 * displacement `backdrop-filter` to every scrolling card made Chromium tear
 * them into vertical bands during scroll, and because the class was attached
 * asynchronously, freshly loaded cards briefly had no glass at all. Static
 * CSS is frame-identical at all scroll positions and from the very first paint.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

// Inline custom property holding the SVG filter reference:
//   --lsg-ref: url(#lsg-glass-12)   (the blur chain lives in styles.css)
const FILTER_KEY = "--lsg-ref";
// Standalone buttons and clickable controls. Everything that is a card
// (`.sky-card` / `data-glass-card`) is excluded in `isEligible` below and uses
// the static CSS material from styles.css instead.
const SELECTOR = 'button, [role="button"], a.lsg-button';
const MAP_PIXEL = 2; // one map pixel per 2 CSS px → half resolution + bilinear smoothing

export interface LiquidGlassOptions {
  /** Refraction strength, 0–6 (same scale as the reference implementation). */
  strength?: number;
}

interface Entry {
  el: HTMLElement;
  filter: SVGFilterElement;
  image: SVGFEImageElement;
  displacement: SVGFEDisplacementMapElement;
  signature: string;
  strength: number;
}

const entries = new Map<HTMLElement, Entry>();
const pending = new Set<HTMLElement>();
let defs: SVGDefsElement | null = null;
let sequence = 0;
let observer: ResizeObserver | null = null;
let mutationObserver: MutationObserver | null = null;
let idleHandle = 0;
let settleTimer = 0;
let installed = false;

function numberOr(value: string | undefined, fallback: number) {
  const n = value === undefined ? NaN : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function isEligible(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement) || !el.matches(SELECTOR)) return false;
  if (el.hasAttribute("data-glass-ignore") || el.closest("[data-glass-ignore]")) return false;
  // Cards (including <button class="sky-card"> city rows and every
  // role="button" tile) never get the displacement filter — see header.
  if (el.closest(".sky-card, [data-glass-card]")) return false;
  return true;
}

/** Radius of each corner in px (1–2 values per corner, like CSS). */
function cssCorners(el: HTMLElement): Array<[number, number]> {
  const cs = getComputedStyle(el);
  const read = (name: string) => {
    const raw = cs.getPropertyValue(name) || "0px";
    return raw.split(/\s+/).map((part) => parseFloat(part) || 0);
  };
  const pair = (v: number[]) => [v[0], v[1] ?? v[0]] as [number, number];
  return [
    pair(read("border-top-left-radius")),
    pair(read("border-top-right-radius")),
    pair(read("border-bottom-right-radius")),
    pair(read("border-bottom-left-radius")),
  ];
}

function smooth(t: number) {
  const v = Math.max(0, Math.min(1, t));
  return v * v * (3 - 2 * v);
}

function svgNode<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

function ensureDefs() {
  if (defs && defs.isConnected) return defs;
  const svg = svgNode("svg", { width: 0, height: 0, "aria-hidden": "true" });
  svg.style.cssText =
    "position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;overflow:hidden;";
  defs = svgNode("defs", {});
  svg.append(defs);
  document.body.append(svg);
  return defs;
}

function createFilter(): Pick<Entry, "filter" | "image" | "displacement" | "signature"> {
  const filter = svgNode("filter", {
    id: `lsg-glass-${++sequence}`,
    filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse",
    x: 0,
    y: 0,
    "color-interpolation-filters": "sRGB",
  });
  const image = svgNode("feImage", { result: "map", preserveAspectRatio: "none" });
  const displacement = svgNode("feDisplacementMap", {
    in: "SourceGraphic",
    in2: "map",
    xChannelSelector: "R",
    yChannelSelector: "G",
  });
  filter.append(image, displacement);
  ensureDefs().append(filter);
  return { filter, image, displacement, signature: "" };
}

/**
 * Displacement map for a rounded rectangle `width` × `height` with corners
 * (TL, TR, BR, BL, each [rx, ry]).
 *
 * A band of uniform width along the rounded outline refracts; the centre
 * stays neutral so content behind it is not distorted. Inside the band the
 * displacement points along the outline's inward normal (radially from a
 * corner centre, perpendicular to the edge on flat parts; elements that are
 * as tall as they are wide, e.g. round icon buttons, get the radial pill
 * profile of the reference). The falloff in depth is a smoothstep in G/R
 * magnitude, so the refraction fades smoothly into the neutral centre.
 */
function buildMap(width: number, height: number, corners: Array<[number, number]>, amount: number) {
  const mw = Math.max(1, Math.ceil(width / MAP_PIXEL));
  const mh = Math.max(1, Math.ceil(height / MAP_PIXEL));
  const canvas = document.createElement("canvas");
  canvas.width = mw;
  canvas.height = mh;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const image = context.createImageData(mw, mh);
  if (amount <= 0) {
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = 128;
      image.data[i + 1] = 128;
      image.data[i + 2] = 0;
      image.data[i + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return { url: canvas.toDataURL(), scale: 0 };
  }
  const minSide = Math.min(width, height);
  const amplitude = minSide * 0.46 * (1 - Math.exp(-amount * 0.4));
  const scale = Math.max(1, amplitude * 2);
  const encode = (d: number) => (d / scale + 0.5) * 255;
  const limit = scale / 2;
  const sx = width / mw;
  const sy = height / mh;
  const outer = Math.max(...corners.map(([rx, ry]) => Math.sqrt(rx * rx + ry * ry)));
  // Rim width: the rounded outline itself plus a short falloff, capped so the
  // centre of small controls never refracted edge-to-edge.
  const band = Math.max(1, Math.min(14, minSide * 0.32, Math.max(5, outer)));
  // Pill / round profile for near-square controls: symmetric horizontal
  // falloff from the centre plus a complementary vertical edge component.
  const pill = Math.abs(width - height) <= Math.max(width, height) * 0.2;
  const halfW = width / 2;
  const halfH = height / 2;
  const start = Math.max(0, halfW - halfH * 1.3);
  const span = Math.max(1, halfW - start);

  for (let y = 0; y < mh; y++) {
    const py = (y + 0.5) * sy;
    const fromTop = py;
    const fromBottom = height - py;
    for (let x = 0; x < mw; x++) {
      const px = (x + 0.5) * sx;
      const fromLeft = px;
      const fromRight = width - px;
      let dx = 0;
      let dy = 0;
      if (pill) {
        // Reference slider/thumb profile: symmetric in x and y, neutral centre.
        const cx = px - halfW;
        const cy = py - halfH;
        const wx = smooth((Math.abs(cx) - start) / span);
        const vy = smooth((Math.abs(cy) / halfH - 0.45) / 0.55);
        const gain = Math.max(wx * 0.35, vy * 0.55);
        dx = -Math.sign(cx) * wx * amplitude;
        dy = (-cy / halfH) * gain * amplitude;
      } else {
        const left = fromLeft <= fromRight;
        const top = fromTop <= fromBottom;
        const dxc = left ? fromLeft : fromRight;
        const dyc = top ? fromTop : fromBottom;
        const corner = left ? (top ? corners[0] : corners[3]) : top ? corners[1] : corners[2];
        const cx = Math.min(corner[0], halfW);
        const cy = Math.min(corner[1], halfH);
        // Signed distance from the rounded outline (negative inside).
        const ex = dxc - cx;
        const ey = dyc - cy;
        const ox = Math.max(ex, 0);
        const oy = Math.max(ey, 0);
        const depth = -(Math.hypot(ox, oy) - Math.max(cx, cy));
        if (depth > 0 && depth < band) {
          const k = smooth(1 - depth / band) * amplitude;
          if (ex > 0 && ey > 0) {
            // Corner quadrant: radial towards the corner centre.
            const len = Math.hypot(ox, oy) || 1;
            dx = -(left ? 1 : -1) * (ox / len) * k;
            dy = -(top ? 1 : -1) * (oy / len) * k;
          } else {
            // Straight part of the outline: along the nearest edge normal.
            dx = -(left ? 1 : -1) * k;
            dy = -(top ? 1 : -1) * k;
          }
        }
      }
      dx = Math.max(-limit, Math.min(limit, dx));
      dy = Math.max(-limit, Math.min(limit, dy));
      const i = (y * mw + x) * 4;
      image.data[i] = encode(dx);
      image.data[i + 1] = encode(dy);
      image.data[i + 2] = 0;
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return { url: canvas.toDataURL(), scale };
}

function update(el: HTMLElement) {
  const entry = entries.get(el);
  if (!entry) return;
  // Local CSS pixels: the filter is applied before CSS transforms, so
  // offsetWidth/offsetHeight are the right coordinates.
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  if (width < 2 || height < 2) return;
  const corners = cssCorners(el);
  const signature = [width, height, JSON.stringify(corners), entry.strength].join(":");
  if (signature === entry.signature) return;
  const map = buildMap(width, height, corners, entry.strength);
  if (!map) return;
  for (const target of [entry.filter, entry.image, entry.displacement]) {
    target.setAttribute("x", "0");
    target.setAttribute("y", "0");
    target.setAttribute("width", String(width));
    target.setAttribute("height", String(height));
  }
  entry.image.setAttribute("href", map.url);
  entry.image.setAttributeNS(XLINK_NS, "xlink:href", map.url);
  entry.image.setAttribute("preserveAspectRatio", "none");
  entry.displacement.setAttribute("scale", String(map.scale));
  entry.signature = signature;
}

function observe(el: HTMLElement) {
  if (!observer && typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver((records) => {
      for (const { target } of records) update(target as HTMLElement);
    });
  }
  observer?.observe(el);
}

function attach(el: HTMLElement, strength?: number) {
  if (entries.has(el) || !el.isConnected) return;
  const entry: Entry = {
    el,
    ...createFilter(),
    strength: Math.max(0, Math.min(6, strength ?? numberOr(el.dataset.glassStrength, 3))),
  };
  entries.set(el, entry);
  el.classList.add("liquid-glass");
  el.style.setProperty(FILTER_KEY, `url(#${entry.filter.id})`);
  update(el);
  observe(el);
}

function detach(el: HTMLElement) {
  const entry = entries.get(el);
  if (!entry) return;
  observer?.unobserve(el);
  entry.filter.remove();
  entries.delete(el);
  el.classList.remove("liquid-glass");
  el.style.removeProperty(FILTER_KEY);
  if (entries.size === 0) {
    defs?.parentElement?.remove();
    defs = null;
    observer?.disconnect();
    observer = null;
  }
}

function scan(root: ParentNode) {
  if (root instanceof Element && isEligible(root)) attach(root);
  for (const el of root.querySelectorAll(SELECTOR)) {
    if (isEligible(el)) attach(el);
  }
}

/** Collects changed nodes; attaching happens once per idle slot so a page
 *  with many controls / re-renders does not force one layout per element. */
function schedule(nodes: Iterable<Node>) {
  let queued = false;
  for (const node of nodes) {
    const el = node instanceof Element ? node : node.parentElement;
    if (!el) continue;
    for (const hit of el.querySelectorAll(SELECTOR)) {
      if (!entries.has(hit as HTMLElement)) {
        pending.add(hit as HTMLElement);
        queued = true;
      }
    }
  }
  if (!queued || idleHandle) return;
  const flush = () => {
    idleHandle = 0;
    const list = [...pending];
    pending.clear();
    for (const el of list) if (el.isConnected && isEligible(el)) attach(el);
  };
  if (typeof requestIdleCallback === "function") {
    idleHandle = requestIdleCallback(flush, { timeout: 200 });
  } else {
    idleHandle = window.setTimeout(flush, 16);
  }
}

function handleMutations(records: MutationRecord[]) {
  const changed: Node[] = [];
  const removed: HTMLElement[] = [];
  const lost: HTMLElement[] = [];
  for (const record of records) {
    if (record.type === "attributes") {
      const el = record.target;
      if (el instanceof HTMLElement && entries.has(el)) {
        // React re-rendered the element's className / style and may have
        // wiped the class or the inline --lsg-ref: put them back.
        if (!el.classList.contains("liquid-glass") || !el.style.getPropertyValue(FILTER_KEY)) {
          lost.push(el);
        }
      }
      continue;
    }
    for (const node of record.addedNodes) {
      if (node instanceof Element) changed.push(node);
    }
    for (const node of record.removedNodes) {
      if (!(node instanceof Element)) continue;
      if (entries.has(node as HTMLElement)) removed.push(node as HTMLElement);
      for (const el of node.querySelectorAll(SELECTOR)) {
        if (entries.has(el as HTMLElement)) removed.push(el as HTMLElement);
      }
    }
  }
  for (const el of removed) if (!el.isConnected) detach(el);
  for (const el of lost) restore(el);
  if (changed.length) schedule(changed);
}

/**
 * Re-applies the class and the inline filter reference after the host
 * framework re-rendered the element's className / style (React replaces
 * `className` wholesale, which drops `liquid-glass`) or after a DOM op that
 * touched them. Runs synchronously inside the observer callback so the
 * element never paints a frame without its glass variables.
 */
function restore(el: HTMLElement) {
  const entry = entries.get(el);
  if (!entry || !el.isConnected) return;
  if (!el.classList.contains("liquid-glass")) el.classList.add("liquid-glass");
  const ref = `url(#${entry.filter.id})`;
  if (el.style.getPropertyValue(FILTER_KEY) !== ref) el.style.setProperty(FILTER_KEY, ref);
  // The map lives in the SVG filter (not touched by React); re-measure only
  // if the re-render could have changed size / radius.
  update(el);
}

export function installLiquidGlass() {
  if (installed || typeof document === "undefined") return () => {};
  installed = true;
  scan(document.body);
  mutationObserver = new MutationObserver(handleMutations);
  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style"],
    attributeOldValue: false,
  });
  // Controls created by React after the first scan are attached in the next
  // idle slot; this tick only re-queues stragglers and costs nothing once
  // everything is settled.
  const settle = () => {
    // Self-heal anything that lost its class / reference outside the
    // observer's attribute filter (e.g. imperative DOM writes).
    for (const [el, entry] of entries) {
      if (!el.isConnected) {
        detach(el);
        continue;
      }
      if (
        !el.classList.contains("liquid-glass") ||
        el.style.getPropertyValue(FILTER_KEY) !== `url(#${entry.filter.id})`
      ) {
        restore(el);
      }
    }
    if (!pending.size) return;
    for (const el of [...pending]) {
      if (!el.isConnected) pending.delete(el);
      else if (isEligible(el) && entries.has(el)) pending.delete(el);
    }
    if (pending.size) schedule(pending);
  };
  settleTimer = window.setInterval(settle, 250);
  return () => {
    installed = false;
    mutationObserver?.disconnect();
    mutationObserver = null;
    window.clearInterval(settleTimer);
    if (idleHandle) {
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(idleHandle);
      else window.clearTimeout(idleHandle);
      idleHandle = 0;
    }
    pending.clear();
    for (const el of [...entries.keys()]) detach(el);
  };
}
