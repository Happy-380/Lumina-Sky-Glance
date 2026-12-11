import { createFileRoute } from "@tanstack/react-router";

import { fetchCnObservation } from "@/lib/cn-weather";

/**
 * 中国气象局 实况 proxy — see lib/cn-weather.ts for why this cannot run in the
 * browser (Referer-gated, no CORS).
 */
export const Route = createFileRoute("/api/cn-weather")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const name = url.searchParams.get("name") ?? "";
        if (!name) return Response.json({ observation: null }, { status: 400 });
        try {
          const observation = await fetchCnObservation(name);
          return Response.json(
            { observation },
            { headers: { "cache-control": "public, max-age=300, s-maxage=300" } },
          );
        } catch {
          return Response.json({ observation: null });
        }
      },
    },
  },
});
