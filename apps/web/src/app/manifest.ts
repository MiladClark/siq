import type { MetadataRoute } from "next";
import { headers } from "next/headers";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const request = await headers();
  const host = request.get("host");
  const scheme = request.get("x-forwarded-proto") === "http" ? "http" : "https";
  return {
    id: "/",
    name: "siqord — Private Voice & Chat",
    short_name: "siqord",
    description: "Lightweight voice channels, 60fps screen share, and chat for friends.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#09090b",
    theme_color: "#09090b",
    categories: ["social", "communication"],
    lang: "en",
    dir: "auto",
    prefer_related_applications: false,
    related_applications: host
      ? [{ platform: "webapp", url: "/manifest.webmanifest", id: `${scheme}://${host}/` }]
      : [],
    launch_handler: { client_mode: "focus-existing" },
    icons: [
      {
        src: "/icons/icon-monochrome-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "monochrome",
      },
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
