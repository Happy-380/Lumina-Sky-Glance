/**
 * Climate normals for "平均".
 *
 * The tile answers one question: how does today's high compare with what this
 * date *normally* brings? That needs history, not the 10-day forecast average
 * it used to compare against.
 *
 * Open-Meteo's archive API has ERA5 back to 1940 and needs no key, so we pull
 * the same calendar day for the last ten years — one tiny daily series per
 * year — and average the highs. Results are cached for a day, and a failure
 * resolves to null so the tile can fall back instead of showing a wrong number.
 */

const ARCHIVE = "https://archive-api.open-meteo.com/v1/archive";
const YEARS = 10;

export interface Normals {
  /** Mean daily maximum for this calendar date, °C. */
  high: number;
  /** How many years contributed. */
  years: number;
}

async function dayHigh(lat: number, lon: number, iso: string): Promise<number | null> {
  const url =
    `${ARCHIVE}?latitude=${lat}&longitude=${lon}` +
    `&start_date=${iso}&end_date=${iso}&daily=temperature_2m_max&timezone=auto`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  let r: Response;
  try {
    r = await fetch(url, { signal: ctl.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
  if (!r.ok) return null;
  const j = (await r.json()) as { daily?: { temperature_2m_max?: (number | null)[] } };
  const v = j.daily?.temperature_2m_max?.[0];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Mean high for the given calendar date over the last {@link YEARS} years. */
export async function climateNormals(lat: number, lon: number, at: Date): Promise<Normals | null> {
  const year = at.getFullYear();
  const month = at.getMonth();
  const day = at.getDate();

  const dates: string[] = [];
  for (let i = 1; i <= YEARS; i++) {
    // `let` for the year so 2/29 falls back to 2/28 in non-leap years.
    const y = year - i;
    const lastDay = new Date(y, month + 1, 0).getDate();
    const d = Math.min(day, lastDay);
    dates.push(`${y}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }

  const values: number[] = [];
  for (const iso of dates) {
    const v = await dayHigh(lat, lon, iso);
    if (v !== null) values.push(v);
  }
  if (!values.length) return null;
  return { high: values.reduce((a, b) => a + b, 0) / values.length, years: values.length };
}
