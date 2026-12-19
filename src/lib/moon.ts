/**
 * Lunar ephemeris, computed locally.
 *
 * No API offers the four things the layout asks for (phase name, illuminated
 * fraction, next full moon, Earth–Moon distance) in one call, and the two that
 * come close are key-gated. A truncated Meeus/ELP series is ~0.3° in longitude
 * and a few hundred km in distance — far better than the readout needs, and it
 * costs no request.
 */

const DEG = Math.PI / 180;
const J2000 = 2451545.0;

export type MoonPhaseKey =
  | "new"
  | "waxingCrescent"
  | "firstQuarter"
  | "waxingGibbous"
  | "full"
  | "waningGibbous"
  | "lastQuarter"
  | "waningCrescent";

export interface MoonInfo {
  /** 0..360, Sun→Moon elongation. 0 = new, 180 = full. */
  elongation: number;
  /** 0..1 illuminated disc fraction. */
  illumination: number;
  phaseKey: MoonPhaseKey;
  /** Mean distance from Earth's centre, km. */
  distanceKm: number;
  /** Unix seconds of the next full moon. */
  nextFullMoon: number;
  /** True while the disc is growing. */
  waxing: boolean;
}

const jdFromUnix = (t: number) => t / 86400 + 2440587.5;
const unixFromJd = (jd: number) => (jd - 2440587.5) * 86400;

const norm360 = (x: number) => ((x % 360) + 360) % 360;
/** Fold to -180..180 so a crossing is a sign change. */
const normSigned = (x: number) => {
  const v = norm360(x);
  return v > 180 ? v - 360 : v;
};

/** Apparent solar longitude, ~0.01° (Meeus ch.25, abridged). */
function sunLongitude(jd: number) {
  const n = jd - J2000;
  const g = (357.528 + 0.9856006 * n) * DEG;
  return 280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g);
}

/** Lunar ecliptic longitude (deg) and geocentric distance (km). */
function moonState(jd: number) {
  const T = (jd - J2000) / 36525;
  const L = 218.316 + 481267.881 * T;
  const D = (297.85 + 445267.111 * T) * DEG;
  const M = (357.529 + 35999.05 * T) * DEG;
  const Mp = (134.963 + 477198.868 * T) * DEG;
  const F = (93.272 + 483202.018 * T) * DEG;

  const lon =
    L +
    6.289 * Math.sin(Mp) +
    1.274 * Math.sin(2 * D - Mp) +
    0.658 * Math.sin(2 * D) +
    0.214 * Math.sin(2 * Mp) -
    0.186 * Math.sin(M) -
    0.114 * Math.sin(2 * F) +
    0.099 * Math.sin(2 * D + Mp) +
    0.043 * Math.sin(2 * D - M);

  const dist =
    385000.56 -
    129.59 * Math.cos(Mp) -
    34.05 * Math.cos(2 * F) -
    33.85 * Math.cos(2 * D) +
    24.34 * Math.cos(2 * Mp) -
    23.91 * Math.cos(M) +
    22.97 * Math.cos(2 * D - Mp) +
    7.04 * Math.cos(Mp + 2 * D) +
    6.61 * Math.cos(M - Mp) +
    6.23 * Math.cos(M + Mp) +
    6.12 * Math.cos(2 * D) -
    4.58 * Math.cos(2 * Mp - 2 * D);

  return { lon, dist: Math.min(Math.max(dist, 356400), 406700) };
}

const elongationAt = (jd: number) => norm360(moonState(jd).lon - sunLongitude(jd));

/**
 * Next instant the Sun→Moon elongation reaches `target`.
 * Marches forward in half-days, then bisects — lands within a minute.
 */
function nextElongation(fromUnix: number, target: number): number {
  const step = 0.5;
  let jd = jdFromUnix(fromUnix);
  let prev = normSigned(elongationAt(jd) - target);
  for (let i = 0; i < 80; i++) {
    jd += step;
    const cur = normSigned(elongationAt(jd) - target);
    if (prev < 0 && cur >= 0) {
      let a = jd - step;
      let b = jd;
      for (let j = 0; j < 40; j++) {
        const m = (a + b) / 2;
        if (normSigned(elongationAt(m) - target) < 0) a = m;
        else b = m;
      }
      return unixFromJd((a + b) / 2);
    }
    prev = cur;
  }
  return unixFromJd(jd);
}

const BANDS: { limit: number; key: MoonPhaseKey }[] = [
  { limit: 11.25, key: "new" },
  { limit: 78.75, key: "waxingCrescent" },
  { limit: 101.25, key: "firstQuarter" },
  { limit: 168.75, key: "waxingGibbous" },
  { limit: 191.25, key: "full" },
  { limit: 258.75, key: "waningGibbous" },
  { limit: 281.25, key: "lastQuarter" },
  { limit: 348.75, key: "waningCrescent" },
  { limit: 360.01, key: "new" },
];

export function getMoonInfo(unix: number): MoonInfo {
  const jd = jdFromUnix(unix);
  const elongation = elongationAt(jd);
  const { dist } = moonState(jd);
  return {
    elongation,
    illumination: (1 - Math.cos(elongation * DEG)) / 2,
    phaseKey: BANDS.find((b) => elongation < b.limit)!.key,
    distanceKm: dist,
    nextFullMoon: nextElongation(unix, 180),
    waxing: elongation < 180,
  };
}

/**
 * SVG path for the lit part of a disc of radius `R` centred on (0,0).
 *
 * The lit region is always bounded by the limb on one side and the terminator
 * (an ellipse whose semi-minor axis is R·cos elongation) on the other, so one
 * half-circle arc plus one elliptical arc describes every phase.
 */
export function moonLitPath(R: number, elongDeg: number): string {
  const k = Math.cos(elongDeg * DEG); // 1 new … -1 full
  const rx = Math.abs(k) * R;
  const waxing = elongDeg < 180;
  // Limb: the right half while waxing, the left half while waning.
  const limbSweep = waxing ? 1 : 0;
  // The terminator bulges into the lit side when the disc is a crescent and
  // into the dark side when it is gibbous, which flips its sweep flag.
  const termSweep = k > 0 !== waxing ? 1 : 0;
  if (rx < 0.01) return `M 0 ${-R} A ${R} ${R} 0 0 ${limbSweep} 0 ${R} Z`;
  return `M 0 ${-R} A ${R} ${R} 0 0 ${limbSweep} 0 ${R} A ${rx} ${R} 0 0 ${termSweep} 0 ${-R} Z`;
}

/* ── rise / set ────────────────────────────────────────────────────────────
   "下次月出" needs the actual horizon crossing, which the elongation alone
   cannot give: that needs the Moon's right ascension and declination and the
   observer's sidereal time. The series above already yields longitude and
   distance, so latitude is added here and the rest is plain spherical
   trigonometry — good to a couple of minutes, which is more than a clock line
   deserves.                                                              */

const OBLIQUITY = 23.4393;

/** Ecliptic latitude of the Moon, degrees (largest terms of the ELP series). */
function moonLatitude(jd: number) {
  const T = (jd - J2000) / 36525;
  const D = (297.85 + 445267.111 * T) * DEG;
  const M = (357.529 + 35999.05 * T) * DEG;
  const Mp = (134.963 + 477198.868 * T) * DEG;
  const F = (93.272 + 483202.018 * T) * DEG;
  return (
    5.128 * Math.sin(F) +
    0.281 * Math.sin(Mp + F) +
    0.278 * Math.sin(Mp - F) +
    0.173 * Math.sin(2 * D - F) +
    0.055 * Math.sin(2 * D - Mp + F) +
    0.046 * Math.sin(2 * D - Mp - F) +
    0.033 * Math.sin(2 * D + F) +
    0.017 * Math.sin(2 * Mp + F)
  );
}

function moonEquatorial(jd: number) {
  const { lon } = moonState(jd);
  const lat = moonLatitude(jd) * DEG;
  const lam = lon * DEG;
  const eps = OBLIQUITY * DEG;
  const dec = Math.asin(
    Math.sin(lat) * Math.cos(eps) + Math.cos(lat) * Math.sin(eps) * Math.sin(lam),
  );
  const ra = Math.atan2(
    Math.sin(lam) * Math.cos(eps) - Math.tan(lat) * Math.sin(eps),
    Math.cos(lam),
  );
  return { ra: ra / DEG, dec: dec / DEG };
}

/** Greenwich mean sidereal time, degrees. */
function gmst(jd: number) {
  return norm360(280.46061837 + 360.98564736629 * (jd - J2000));
}

/** Moon altitude above the horizon, degrees, for an observer at lat/lon. */
function moonAltitude(unix: number, lat: number, lon: number) {
  const jd = jdFromUnix(unix);
  const { ra, dec } = moonEquatorial(jd);
  const lst = gmst(jd) + lon;
  const hourAngle = (lst - ra) * DEG;
  const phi = lat * DEG;
  const delta = dec * DEG;
  const sinAlt =
    Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(hourAngle);
  return Math.asin(Math.sin(Math.max(-1, Math.min(1, sinAlt)))) / DEG;
}

/* The Moon's disc plus refraction: it counts as risen slightly below 0°. */
const HORIZON = -0.3;

/** Next time the Moon rises above the horizon, as unix seconds. */
export function nextMoonrise(unix: number, lat: number, lon: number): number | null {
  const step = 600;
  let prev = moonAltitude(unix, lat, lon);
  for (let t = unix + step; t <= unix + 27 * 3600; t += step) {
    const cur = moonAltitude(t, lat, lon);
    if (prev < HORIZON && cur >= HORIZON) {
      let a = t - step;
      let b = t;
      for (let i = 0; i < 24; i++) {
        const m = (a + b) / 2;
        if (moonAltitude(m, lat, lon) < HORIZON) a = m;
        else b = m;
      }
      return Math.round((a + b) / 2);
    }
    prev = cur;
  }
  return null;
}

/** Next time the Moon drops below the horizon, as unix seconds. */
export function nextMoonset(unix: number, lat: number, lon: number): number | null {
  const step = 600;
  let prev = moonAltitude(unix, lat, lon);
  for (let t = unix + step; t <= unix + 27 * 3600; t += step) {
    const cur = moonAltitude(t, lat, lon);
    if (prev >= HORIZON && cur < HORIZON) {
      let a = t - step;
      let b = t;
      for (let i = 0; i < 24; i++) {
        const m = (a + b) / 2;
        if (moonAltitude(m, lat, lon) >= HORIZON) a = m;
        else b = m;
      }
      return Math.round((a + b) / 2);
    }
    prev = cur;
  }
  return null;
}
