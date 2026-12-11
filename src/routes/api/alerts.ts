import { createFileRoute } from "@tanstack/react-router";

import { fetchOfficialAlerts } from "@/lib/alerts-server";

/**
 * Official warnings proxy.
 *
 * The providers (中央气象台 and api.weather.gov) either forbid cross-origin
 * calls or ship a payload far too large to hand to every browser, so the fetch
 * happens here and the browser only ever sees the few warnings that apply to
 * the city it is showing.
 */
export const Route = createFileRoute("/api/alerts")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const lat = Number(url.searchParams.get("lat"));
        const lon = Number(url.searchParams.get("lon"));
        const place = url.searchParams.get("place") ?? "";
        const lang = url.searchParams.get("lang") === "en" ? "en" : "zh";

        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          return Response.json({ alerts: [] }, { status: 400 });
        }

        const alerts = await fetchOfficialAlerts({ lat, lon, place, lang });
        return Response.json(
          { alerts },
          { headers: { "cache-control": "public, max-age=300, s-maxage=300" } },
        );
      },
    },
  },
});
