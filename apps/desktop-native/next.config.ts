import type { NextConfig } from "next";
import path from "node:path";

const server = new URL(process.env.SIQ_API_ORIGIN ?? "https://involved.ir");
if (server.protocol !== "https:" || server.href !== `${server.origin}/`) {
  throw new Error("SIQ_API_ORIGIN must be an HTTPS origin without a path or credentials.");
}

const isAndroid = process.env.SIQ_ANDROID === "1";

const config: NextConfig = {
  output: "export",
  ...(isAndroid && { distDir: "build/android-ui" }),
  env: { NEXT_PUBLIC_SIQ_API_ORIGIN: server.origin },
  transpilePackages: ["@siq/shared"],
  experimental: { cpus: 2 },
  webpack(webpackConfig) {
    if (!isAndroid) {
      // Windows desktop uses the native Rust LiveKit + audio engine; stub out
      // web-only WebRTC/Krisp/WASM noise packages to keep WebView2 RAM & bundle tiny.
      const stubs = path.resolve(__dirname, "src/lib/stubs");
      webpackConfig.resolve.alias = {
        ...webpackConfig.resolve.alias,
        "livekit-client": path.join(stubs, "livekit-client.ts"),
        "@siq/shared/lib/noise-processor": path.join(stubs, "noise-processor.ts"),
        "@livekit/krisp-noise-filter": path.join(stubs, "empty-pkg.ts"),
        "@sapphi-red/web-noise-suppressor": path.join(stubs, "empty-pkg.ts"),
        "@lofcz/deepfilternet-web": path.join(stubs, "empty-pkg.ts"),
      };
    }
    return webpackConfig;
  },
};

export default config;
