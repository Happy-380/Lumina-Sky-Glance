import { createFileRoute } from "@tanstack/react-router";
import { WeatherApp } from "@/components/WeatherApp";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Lumina Sky Glance" },
      {
        name: "description",
        content:
          "Lumina Sky Glance — current conditions, 24-hour and 10-day forecasts, official weather warnings, radar, moon phase and air quality for any city.",
      },
      { property: "og:title", content: "Lumina Sky Glance" },
      {
        property: "og:description",
        content: "Beautiful real-time weather for any city in the world.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return <WeatherApp />;
}
