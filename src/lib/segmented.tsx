/* Segmented control with interruptible spring motion and a refracting pill.
 *
 * Port of the reference `segmented-control.js` + `liquid-glass-slider.css`
 * combination: a spring-driven indicator (x / width / scale / mix) that can
 * be dragged with pointer capture, snaps to the nearest item on release,
 * supports arrow / Home / End keys, and turns from solid white into
 * transparent refracting glass while it moves (via SmallLiquidGlass, the
 * page-level lens), settling back to white when the motion stops.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import { SmallLiquidGlass } from "./small-liquid-glass";

export interface SegmentedItem<T extends string> {
  value: T;
  label: ReactNode;
  ariaLabel?: string;
  icon?: ReactNode;
}

interface Values {
  x: number;
  width: number;
  scale: number;
  y: number;
  mix: number;
}

/* The effect can be re-run for the same DOM root (value changes, HMR, React
   StrictMode). Each run gets a token; only the newest one keeps listeners and
   the rAF loop, older runs exit on their next callback. */
const live = new WeakMap<Element, number>();
let tokenSeq = 0;

interface PointerState {
  id: number;
  x: number;
  y: number;
  startX: number;
  original: HTMLElement;
  dragging: boolean;
}

const SPRING: Record<keyof Values, { k: number; c: number }> = {
  x: { k: 400, c: 38 },
  width: { k: 400, c: 38 },
  y: { k: 400, c: 38 },
  mix: { k: 400, c: 38 },
  scale: { k: 320, c: 27 },
};

export function Segmented<T extends string>({
  items,
  value,
  onChange,
  className = "",
  ariaLabel,
  iconMode = false,
}: {
  items: SegmentedItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  ariaLabel?: string;
  /** Icon-only buttons (square hit areas); otherwise the labels size the cells. */
  iconMode?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const valueRef = useRef(value);
  valueRef.current = value;
  const syncExternalRef = useRef<(() => void) | null>(null);
  const lastEmitted = useRef<T | null>(null);
  // Parent-driven value changes are picked up by re-running the effect below
  // (it depends on `value`) and springing the pill to the new item.

  /* Engine state survives re-renders; React only renders the buttons. */
  useEffect(() => {
    const rootEl = rootRef.current;
    const pillEl = pillRef.current;
    if (!rootEl || !pillEl) return;
    // Non-null aliases for the closures below.
    const root: HTMLDivElement = rootEl;
    const pill: HTMLDivElement = pillEl;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const s = {
      values: { x: 0, width: 0, scale: 1, y: 0, mix: 0 } as Values,
      target: { x: 0, width: 0, scale: 1, y: 0, mix: 0 } as Values,
      velocity: { x: 0, width: 0, scale: 0, y: 0, mix: 0 } as Values,
      selected: null as HTMLElement | null,
      pointer: null as PointerState | null,
      frame: 0,
      previousTime: 0,
      glass: false,
      reduced,
      items: [] as HTMLElement[],
    };
    let booted = false;
    const token = ++tokenSeq;
    live.set(root, token);
    const isLive = () => live.get(root) === token;
    // Lets the `value` effect below tell this instance about parent-driven
    // changes without tearing the instance down (a re-run would reset the
    // springs and drop the glass mid-press).
    syncExternalRef.current = syncSelected;

    const domItems = () =>
      [...root.querySelectorAll<HTMLElement>(".seg-item")].filter((i) => !i.hidden);
    // Layout position inside the track: absolute coordinates unaffected by
    // the pill's own scale / translate, and correct for the padded track.
    const layoutOf = (item: HTMLElement) => {
      // Position in the segmented root's padding box. offset* would be right
      // with the root as offsetParent, but measuring the boxes directly is
      // independent of transforms on the items and matches the pill's
      // absolute coordinates (the root is position:relative).
      const r = item.getBoundingClientRect();
      const rr = root.getBoundingClientRect();
      return { x: r.left - rr.left, width: r.width };
    };

    function render() {
      pill.style.left = s.values.x + "px";
      pill.style.width = s.values.width + "px";
      pill.style.transform = `translateY(${s.values.y}px) scale(${s.values.scale})`;
      pill.dataset.elevated = String(s.values.scale > 1.02 ? "true" : "false");
      // While the glass lens stands in for the pill, the lens follows the
      // spring's scale through the elevated halo of its own outline width; the
      // source gets the same halo so the swap back is invisible.
      if (s.glass) {
        SmallLiquidGlass.update(pill);
        SmallLiquidGlass.setMix(pill, Math.max(0, Math.min(1, s.values.mix)));
      }
    }

    function stopGlass() {
      if (s.pointer) return;
      if (s.glass) SmallLiquidGlass.apply(pill, false);
      s.glass = false;
    }

    function tick(time: number) {
      if (!isLive()) return;
      s.frame = 0;
      if (!root.isConnected) {
        stopGlass();
        return;
      }
      const dt = Math.min(0.032, s.previousTime ? (time - s.previousTime) / 1000 : 1 / 60);
      s.previousTime = time;
      const steps = Math.max(1, Math.ceil(dt / 0.008));
      const h = dt / steps;
      let moving = false;
      for (let n = 0; n < steps; n++) {
        for (const key of Object.keys(s.values) as Array<keyof Values>) {
          if (s.pointer?.dragging && key === "x") continue;
          const spring = SPRING[key];
          s.velocity[key] +=
            ((s.target[key] - s.values[key]) * spring.k - s.velocity[key] * spring.c) * h;
          s.values[key] += s.velocity[key] * h;
        }
      }
      for (const key of Object.keys(s.values) as Array<keyof Values>) {
        const spatial = key === "x" || key === "width" || key === "y";
        if (
          Math.abs(s.target[key] - s.values[key]) > (spatial ? 0.08 : 0.002) ||
          Math.abs(s.velocity[key]) > (spatial ? 0.4 : 0.02)
        ) {
          moving = true;
        }
      }
      // A nearly-settled spring still drifts a fraction of a pixel for many
      // frames (position error of x is ~0.4px when the velocity is ~15px/s,
      // then it slows exponentially). Snap when the motion is invisible
      // rather than waiting for the exact epsilon.
      if (
        Math.abs(s.target.x - s.values.x) < 0.5 &&
        Math.abs(s.target.width - s.values.width) < 0.5 &&
        Math.abs(s.target.y - s.values.y) < 0.25 &&
        Math.abs(s.target.scale - s.values.scale) < 0.002 &&
        Math.abs(s.velocity.x) < 6 &&
        Math.abs(s.velocity.width) < 6 &&
        Math.abs(s.velocity.y) < 4 &&
        Math.abs(s.velocity.scale) < 0.15
      ) {
        moving = false;
      }
      render();
      if (moving || s.pointer) {
        // While the pointer is down the loop keeps running even when the
        // springs have settled: the glass (and the jelly scale) belong to the
        // whole press, not only to the moving part of it.
        s.frame = requestAnimationFrame(tick);
      } else {
        Object.assign(s.values, s.target);
        Object.assign(s.velocity, { x: 0, width: 0, scale: 0, y: 0, mix: 0 });
        render();
        stopGlass();
        s.previousTime = 0;
      }
    }

    function animate() {
      if (!isLive()) return;
      if (reduced.matches) {
        // No spring motion, but the glass still follows the press: active
        // while the pointer is down, removed when it is released.
        Object.assign(s.values, s.target);
        render();
        if (s.pointer) {
          if (!s.glass) {
            s.glass = true;
            SmallLiquidGlass.apply(pill, true);
          }
          SmallLiquidGlass.setMix(pill, s.target.mix);
        } else {
          stopGlass();
        }
        return;
      }
      if (!s.glass) {
        s.glass = true;
        SmallLiquidGlass.apply(pill, true);
        SmallLiquidGlass.setMix(pill, s.values.mix);
      }
      if (!s.frame) {
        s.previousTime = 0;
        s.frame = requestAnimationFrame(tick);
      }
    }

    function commit(item: HTMLElement, notify = true) {
      const changed = s.selected !== item;
      s.selected = item;
      s.items.forEach((i) => {
        i.classList.toggle("active", i === item);
        i.setAttribute("aria-pressed", String(i === item));
        i.tabIndex = i === item ? 0 : -1;
      });
      Object.assign(s.target, layoutOf(item));
      if (changed && notify) {
        const v = item.dataset.seg as T | undefined;
        if (v !== undefined) {
          lastEmitted.current = v;
          setOwn(v);
          onChangeRef.current(v);
        }
        root.dispatchEvent(
          new CustomEvent("segmentchange", { bubbles: true, detail: { value: v } }),
        );
      }
    }

    function release(cancelled = false) {
      const pointer = s.pointer;
      if (!pointer) return;
      s.pointer = null;
      root.classList.remove("dragging");
      const dragged = pointer.dragging ? nearest() : s.selected!;
      commit(cancelled ? pointer.original : dragged);
      s.target.scale = 1;
      s.target.y = 0;
      s.target.mix = 0;
      animate();
    }

    function nearest() {
      const centre = s.values.x + s.values.width / 2;
      return s.items.reduce((best, item) => {
        const a = layoutOf(item);
        const b = layoutOf(best);
        return Math.abs(a.x + a.width / 2 - centre) < Math.abs(b.x + b.width / 2 - centre)
          ? item
          : best;
      }, s.items[0]);
    }

    function syncSelected() {
      s.items = domItems();
      const wanted = valueRef.current;
      const item = s.items.find((i) => i.dataset.seg === wanted) ?? s.items[0];
      if (!item) return;
      if (!booted || !s.selected) {
        // First layout: place the pill without a spring.
        booted = true;
        pill.style.transition = "none";
        commit(item, false);
        Object.assign(s.values, s.target);
        Object.assign(s.velocity, { x: 0, width: 0, scale: 0, y: 0, mix: 0 });
        render();
      } else if (s.selected !== item) {
        // Parent-driven value change: spring to the new item from here.
        commit(item, false);
        s.target.scale = 1;
        s.target.mix = 0;
        animate();
      }
    }

    function onPointerDown(e: PointerEvent) {
      // If a previous press never got its release (pointer left the window,
      // focus moved, an iframe swallowed the event), the session is stale:
      // settle it first instead of ignoring the new press.
      if (s.pointer) release(true);
      if (!e.isPrimary || e.button !== 0) return;
      const item = (e.target as Element | null)?.closest<HTMLElement>(".seg-item");
      if (!item || !s.items.includes(item)) return;
      const original = s.selected ?? item;
      s.pointer = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        startX: s.values.x,
        original,
        dragging: false,
      };
      commit(item);
      // Jelly enlargement while pressed (capped at 1.35 like the reference).
      const scale = parseFloat(getComputedStyle(root).getPropertyValue("--thumb-scale")) || 1.18;
      s.target.scale = Math.min(1.35, Math.max(1, scale));
      s.target.mix = 1;
      // A press is a spring motion: the pill turns to transparent glass while
      // held, even with reduced motion (where the motion itself is skipped).
      animate();
    }

    function onPointerMove(e: PointerEvent) {
      const pointer = s.pointer;
      if (!pointer || pointer.id !== e.pointerId) return;
      const dx = e.clientX - pointer.x;
      if (!pointer.dragging && Math.abs(dx) < 4) return;
      if (!pointer.dragging) {
        pointer.dragging = true;
        // Preserve the grab offset rather than jumping to the pointer centre.
        pointer.startX = s.values.x - Math.sign(dx) * 4;
        root.classList.add("dragging");
      }
      const first = layoutOf(s.items[0]);
      const last = layoutOf(s.items[s.items.length - 1]);
      const min = first.x;
      const max = last.x + last.width - s.values.width;
      const desired = pointer.startX + dx;
      const clamped = Math.max(min, Math.min(max, desired));
      s.values.x = s.target.x = clamped + Math.tanh((desired - clamped) / 30) * 4;
      s.velocity.x = 0;
      s.target.y = Math.tanh((e.clientY - pointer.y) / 30) * 3;
      s.target.width = layoutOf(nearest()).width;
      render();
      animate();
    }

    // Release on any pointerup (window-level too: pointer capture may be
    // refused or dropped, and the pointer may leave the control before the
    // button is let go). A real cancel / lost capture still snaps back.
    function onPointerUp(e: PointerEvent) {
      // End the session for the pointer that started it. Real browsers always
      // report buttons === 0 on pointerup; the guard only matters for
      // synthetic events that forget to clear it.
      if (s.pointer?.id !== e.pointerId) return;
      release();
    }
    const onPointerCancel = () => release(true);
    const onWindowBlur = () => release(true);

    function onClick(e: MouseEvent) {
      // Keyboard activation (detail === 0) goes straight through the spring.
      const item = (e.target as Element | null)?.closest<HTMLElement>(".seg-item");
      if (e.detail !== 0 || !item || !s.items.includes(item) || s.pointer) return;
      commit(item);
      s.target.scale = 1;
      s.target.mix = 0;
      animate();
    }

    function onKeyDown(e: KeyboardEvent) {
      const index = s.items.indexOf(s.selected!);
      if (index < 0) return;
      const next: Record<string, number> = {
        ArrowRight: (index + 1) % s.items.length,
        ArrowLeft: (index + s.items.length - 1) % s.items.length,
        Home: 0,
        End: s.items.length - 1,
      };
      const target = next[e.key];
      if (target === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      commit(s.items[target]);
      s.items[target].focus();
      s.target.scale = 1;
      s.target.mix = 0;
      animate();
    }

    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerCancel);
    root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onWindowBlur);
    const resizeObserver = new ResizeObserver(() => {
      if (!isLive()) return;
      if (!s.pointer && s.selected) {
        Object.assign(s.target, layoutOf(s.selected));
        animate();
      }
    });
    resizeObserver.observe(root);

    syncSelected();
    if (reduced.matches) stopGlass();

    return () => {
      // If a newer effect run took over this root, leave the glass to it:
      // only the last run releases the shared engine.
      const superseded = live.get(root) !== token;
      if (s.frame) cancelAnimationFrame(s.frame);
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointerup", onPointerUp);
      root.removeEventListener("pointercancel", onPointerCancel);
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onWindowBlur);
      resizeObserver.disconnect();
      if (superseded) return;
      live.delete(root);
      stopGlass();
    };
  }, []);

  // Parent-driven value changes (not the ones this control just emitted):
  // spring to the new item on the running instance.
  useEffect(() => {
    if (valueRef.current === lastEmitted.current) return;
    syncExternalRef.current?.();
  }, [value]);

  // Local copy of the selection so the pill / aria state stay consistent
  // even while the parent re-renders or remounts around it.
  const [own, setOwn] = useState<T>(value);
  useEffect(() => {
    setOwn(value);
  }, [value]);

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={ariaLabel}
      className={`segmented ${iconMode ? "segmented--icons" : ""} ${className}`.trim()}
    >
      <div ref={pillRef} className="seg-indicator" aria-hidden="true" />
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          className={`seg-item ${item.value === own ? "active" : ""}`}
          data-seg={item.value}
          aria-label={item.ariaLabel}
          aria-pressed={item.value === own}
          data-glass-ignore
          tabIndex={item.value === own ? 0 : -1}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>
  );
}
