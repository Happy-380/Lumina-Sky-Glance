/**
 * Temperature → colour ramp, shared by the 10-day bars, the monthly normals and
 * the average chart. Cold is blue, hot is red; the stops were sampled to match
 * the reference screenshots month by month.
 */
const TEMP_RAMP: { t: number; c: string }[] = [
  { t: -20, c: "#172554" },
  { t: -10, c: "#1E3A8A" },
  { t: -5, c: "#1D4ED8" },
  { t: 0, c: "#2563EB" },
  { t: 5, c: "#38BDF8" },
  { t: 10, c: "#2DD4BF" },
  { t: 15, c: "#6EE7B7" },
  { t: 20, c: "#BEF264" },
  { t: 25, c: "#FACC15" },
  { t: 30, c: "#F97316" },
  { t: 35, c: "#EF4444" },
  { t: 40, c: "#B91C1C" },
  { t: 50, c: "#7F1D1D" },
];

export function temperatureStrokeColor(celsius: number): string {
  const ramp = TEMP_RAMP;
  if (celsius <= ramp[0].t) return ramp[0].c;
  if (celsius >= ramp[ramp.length - 1].t) return ramp[ramp.length - 1].c;
  for (let i = 0; i < ramp.length - 1; i++) {
    const a = ramp[i];
    const b = ramp[i + 1];
    if (celsius >= a.t && celsius <= b.t) {
      const f = (celsius - a.t) / (b.t - a.t);
      const ah = parseInt(a.c.slice(1), 16);
      const bh = parseInt(b.c.slice(1), 16);
      const ar = (ah >> 16) & 255;
      const ag = (ah >> 8) & 255;
      const ab = ah & 255;
      const br = (bh >> 16) & 255;
      const bg = (bh >> 8) & 255;
      const bb = bh & 255;
      return `rgb(${Math.round(ar + (br - ar) * f)}, ${Math.round(ag + (bg - ag) * f)}, ${Math.round(ab + (bb - ab) * f)})`;
    }
  }
  return ramp[ramp.length - 1].c;
}
