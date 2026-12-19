/**
 * Solar geometry.
 *
 * The sun chart's y-axis is the solar altitude angle, so the curve has to be the
 * real thing: one smooth altitude series for the local day, zero-crossing at
 * sunrise/sunset and peaking at solar noon. Formula is the standard low-precision
 * solar position (NOAA/Meeus, good to a few arc-minutes — far below one pixel).
 */

const DEG = Math.PI / 180;
const J2000 = 2451545.0;
const jdFromUnix = (t: number) => t / 86400 + 2440587.5;

/** Greenwich mean sidereal time, degrees. */
function gmst(jd: number) {
  const d = jd - J2000;
  return (((280.46061837 + 360.98564736629 * d) % 360) + 360) % 360;
}

/** Sun's declination (deg) and right ascension (deg). */
function sunEquatorial(jd: number) {
  const n = jd - J2000;
  const L = 280.46 + 0.9856474 * n;
  const g = (357.528 + 0.9856003 * n) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  return { dec: dec / DEG, ra: ra / DEG };
}

/** Solar altitude above the horizon, degrees (negative at night). */
export function solarAltitude(unix: number, lat: number, lon: number): number {
  const jd = jdFromUnix(unix);
  const { dec, ra } = sunEquatorial(jd);
  const hourAngle = (gmst(jd) + lon - ra) * DEG;
  const phi = lat * DEG;
  const delta = dec * DEG;
  const sinAlt =
    Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(hourAngle);
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) / DEG;
}

export interface SunSample {
  /** Minutes after local midnight. */
  minute: number;
  /** Altitude, degrees. */
  altitude: number;
}

/** Local midnight (unix) for the day containing `unix`. */
export function localMidnight(unix: number, tz: number): number {
  return Math.floor((unix + tz) / 86400) * 86400 - tz;
}

/**
 * Altitude every `stepMinutes` across the local day, plus the range, so a chart
 * can scale itself without guessing.
 */
export function sunDay(
  unix: number,
  tz: number,
  lat: number,
  lon: number,
  stepMinutes = 10,
): { samples: SunSample[]; min: number; max: number; midnight: number } {
  const midnight = localMidnight(unix, tz);
  const count = Math.round((24 * 60) / stepMinutes);
  const samples: SunSample[] = [];
  let min = 90;
  let max = -90;
  for (let i = 0; i <= count; i++) {
    const minute = i * stepMinutes;
    const a = solarAltitude(midnight + minute * 60, lat, lon);
    samples.push({ minute, altitude: a });
    if (a < min) min = a;
    if (a > max) max = a;
  }
  return { samples, min, max, midnight };
}
