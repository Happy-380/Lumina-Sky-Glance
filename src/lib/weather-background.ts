/* Weather backgrounds: one image per condition (1-10) and day/night (a/b).
 * 1 clear, 2 few clouds, 3 cloudy, 4 overcast, 5 rain, 6 snow, 7 thunder,
 * 8 fog, 9 haze/dust/sandstorm, 10 hail. `a` = day, `b` = night.
 * The images live in /assets/backgrounds and are imported so Vite bundles
 * them. OpenWeather condition ids map onto the same ten buckets. */

import bg1a from "@/assets/backgrounds/1a.png";
import bg1b from "@/assets/backgrounds/1b.png";
import bg2a from "@/assets/backgrounds/2a.png";
import bg2b from "@/assets/backgrounds/2b.png";
import bg3a from "@/assets/backgrounds/3a.png";
import bg3b from "@/assets/backgrounds/3b.png";
import bg4a from "@/assets/backgrounds/4a.png";
import bg4b from "@/assets/backgrounds/4b.png";
import bg5a from "@/assets/backgrounds/5a.png";
import bg5b from "@/assets/backgrounds/5b.png";
import bg6a from "@/assets/backgrounds/6a.png";
import bg6b from "@/assets/backgrounds/6b.png";
import bg7a from "@/assets/backgrounds/7a.png";
import bg7b from "@/assets/backgrounds/7b.png";
import bg8a from "@/assets/backgrounds/8a.png";
import bg8b from "@/assets/backgrounds/8b.png";
import bg9a from "@/assets/backgrounds/9a.png";
import bg9b from "@/assets/backgrounds/9b.png";
import bg10a from "@/assets/backgrounds/10a.png";
import bg10b from "@/assets/backgrounds/10b.png";

const BACKGROUNDS: Record<string, string> = {
  "1a": bg1a,
  "1b": bg1b,
  "2a": bg2a,
  "2b": bg2b,
  "3a": bg3a,
  "3b": bg3b,
  "4a": bg4a,
  "4b": bg4b,
  "5a": bg5a,
  "5b": bg5b,
  "6a": bg6a,
  "6b": bg6b,
  "7a": bg7a,
  "7b": bg7b,
  "8a": bg8a,
  "8b": bg8b,
  "9a": bg9a,
  "9b": bg9b,
  "10a": bg10a,
  "10b": bg10b,
};

/** OpenWeather condition id → 1-10 bucket (see the file header). */
export function weatherBucket(id: number | undefined): number {
  if (id === undefined || !Number.isFinite(id)) return 1;
  if (id >= 200 && id < 300) return 7; // thunderstorm
  if (id >= 300 && id < 500) return 5; // drizzle counts as rain
  if (id === 500 || id === 501) return 5; // light / moderate rain
  if (id === 502 || id === 503 || id === 504) return 5; // heavy rain
  if (id === 511) return 10; // freezing rain
  if (id >= 520 && id < 600) return 5; // shower rain
  if (id >= 600 && id < 700) return 6; // snow
  if (id === 701 || id === 741) return 8; // mist / fog
  if (id === 711 || id === 721 || id === 731 || id === 751 || id === 761 || id === 762) return 9; // haze / dust / sand
  if (id === 771) return 5; // squall
  if (id === 781) return 9; // tornado
  if (id === 800) return 1; // clear
  if (id === 801) return 2; // few clouds
  if (id === 802) return 3; // scattered clouds
  if (id === 803 || id === 804) return 4; // broken / overcast
  return 1;
}

/** Image url for a condition id and day/night flag. */
export function weatherBackgroundUrl(id: number | undefined, night: boolean): string {
  const bucket = weatherBucket(id);
  return BACKGROUNDS[`${bucket}${night ? "b" : "a"}`];
}
