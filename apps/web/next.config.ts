import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Chrome ignores manifest links streamed into the body on dynamic routes.
  // Resolve this app's static metadata in <head> on the first response.
  htmlLimitedBots: /.*/,
  experimental: {
    middlewareClientMaxBodySize: "130mb",
  },
  devIndicators: { position: "bottom-right" },
  ...(process.env.BUILD_STANDALONE === "true" ? { output: "standalone" } : {}),
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  transpilePackages: ["@siq/shared"],
  async rewrites() {
    // Only contact the release host server-side if the static copy is missing.
    return { afterFiles: [{ source: "/downloads/siqord.apk", destination: "/api/android/download" }] };
  },
  async headers() {
    return [
      {
        source: "/desktop/sign-in/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
      {
        // mirrored builds keep their versioned file name (siqord-v<version>-windows-portable.exe)
        source: "/downloads/:file(.*\\.exe)",
        headers: [
          { key: "Content-Type", value: "application/octet-stream" },
          { key: "Content-Disposition", value: "attachment" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        source: "/downloads/siqord.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="siqord.apk"' },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/activities/fonts/:file*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
      {
        source: "/audio-worklets/:file(.*\\.wasm)",
        headers: [
          { key: "Content-Type", value: "application/wasm" },
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.public.blob.vercel-storage.com",
      },
    ],
  },
};

export default nextConfig;
