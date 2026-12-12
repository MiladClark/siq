import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Chrome ignores manifest links streamed into the body on dynamic routes.
  // Resolve this app's static metadata in <head> on the first response.
  htmlLimitedBots: /.*/,
  ...(process.env.BUILD_STANDALONE === "true" ? { output: "standalone" } : {}),
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  transpilePackages: ["@siq/shared"],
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
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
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
