/**
 * Climate normals — the baseline behind 「平均」.
 *
 * One request per year (ten years of daily min/max), cached for a day. From that
 * single payload we get both things the sheet needs: the normal range for a
 * given calendar date (the band in the chart, the "平均最高温") and the monthly
 * normals (the 月均 bars).
 *
 * Requests run sequentially: ten parallel calls to the archive API tripped its
 * rate limit, which made one city show normals and the next fall back.
 */

const ARCHIVE = "https://archive-api.open-meteo.com/v1/archive";
const YEARS = 10;

export interface MonthlyNormal {
  /** Mean daily minimum, °C. */
  min: number;
  /** Mean daily maximum, °C. */
  max: number;
}

export interface Normals {
  /** Mean daily minimum/maximum for the requested calendar date, °C. */
  dayMin: number;
  dayMax: number;
  /** Twelve entries, January first. */
  monthly: MonthlyNormal[];
  /** Years that contributed. */
  years: number;
}

interface YearPayload {
  daily?: {
    time?: string[];
    temperature_2m_min?: (number | null)[];
    temperature_2m_max?: (number | null)[];
  };
}

async function fetchYear(lat: number, lon: number, year: number): Promise<YearPayload> {
  const url =
    `${ARCHIVE}?latitude=${lat}&longitude=${lon}` +
    `&start_date=${year}-01-01&end_date=${year}-12-31` +
    `&daily=temperature_2m_min,temperature_2m_max&timezone=auto`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return {};
    return (await r.json()) as YearPayload;
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

export async function climateNormals(lat: number, lon: number, at: Date): Promise<Normals | null> {
  const year = at.getFullYear();
  const month = at.getMonth();
  const day = at.getDate();
  const stamp = `-${pad(month + 1)}-${pad(day)}`;

  const minByMonth: number[][] = Array.from({ length: 12 }, () => []);
  const maxByMonth: number[][] = Array.from({ length: 12 }, () => []);
  const dateMin: number[] = [];
  const dateMax: number[] = [];

  for (let i = 1; i <= YEARS; i++) {
    const payload = await fetchYear(lat, lon, year - i);
    const d = payload.daily;
    if (!d?.time) continue;

    for (let k = 0; k < d.time.length; k++) {
      const iso = d.time[k];
      const lo = d.temperature_2m_min?.[k];
      const hi = d.temperature_2m_max?.[k];
      if (typeof lo !== "number" || typeof hi !== "number") continue;
      const m = Number(iso.slice(5, 7)) - 1;
      if (m < 0 || m > 11) continue;
      minByMonth[m].push(lo);
      maxByMonth[m].push(hi);
      if (iso.endsWith(stamp)) {
        dateMin.push(lo);
        dateMax.push(hi);
      }
    }
  }

  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  if (!dateMin.length) return null;

  return {
    dayMin: mean(dateMin),
    dayMax: mean(dateMax),
    monthly: minByMonth.map((mins, i) => ({
      min: mins.length ? mean(mins) : 0,
      max: maxByMonth[i].length ? mean(maxByMonth[i]) : 0,
    })),
    years: dateMin.length,
  };
}

/**
 * Per-hour climatological mean for one calendar date: for each of the last ten
 * years, pull that day's 24 hourly temperatures, then average them at each
 * hour. The panel turns this smooth diurnal shape into the normal band by
 * anchoring it to the mean daily min/max from `climateNormals`, so the band
 * always agrees with the numbers in the legend/headline instead of showing the
 * decade's extremes (which used to be far wider than the stated range).
 */
export interface HourNormals {
  mean: number[];
}

export async function hourlyNormals(
  lat: number,
  lon: number,
  at: Date,
): Promise<HourNormals | null> {
  const year = at.getFullYear();
  const stamp = `${year}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const perYear: number[][] = [];

  for (let i = 1; i <= YEARS; i++) {
    const iso = `${year - i}${stamp.slice(4)}`;
    const url =
      `${ARCHIVE}?latitude=${lat}&longitude=${lon}` +
      `&start_date=${iso}&end_date=${iso}&hourly=temperature_2m&timezone=auto`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) continue;
      const j = (await r.json()) as { hourly?: { temperature_2m?: (number | null)[] } };
      const arr = j.hourly?.temperature_2m;
      if (Array.isArray(arr) && arr.length >= 24) {
        perYear.push(arr.slice(0, 24).map((v) => (typeof v === "number" ? v : NaN)));
      }
    } catch {
      /* skip this year */
    } finally {
      clearTimeout(timer);
    }
  }
  if (!perYear.length) return null;

  const mean: number[] = [];
  for (let h = 0; h < 24; h++) {
    const col = perYear.map((y) => y[h]).filter((v) => Number.isFinite(v));
    mean.push(col.length ? col.reduce((a, b) => a + b, 0) / col.length : NaN);
  }
  /* Fill any gaps from neighbouring hours so the curve stays continuous. */
  const firstGood = mean.findIndex((v) => Number.isFinite(v));
  if (firstGood === -1) return null;
  const fallback = mean[firstGood];
  for (let h = 0; h < 24; h++) {
    if (!Number.isFinite(mean[h])) {
      const prev = mean.slice(0, h).reverse().find((v) => Number.isFinite(v));
      mean[h] = prev ?? fallback;
    }
  }
  return { mean };
}
