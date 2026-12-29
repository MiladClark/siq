#!/usr/bin/env node
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const destination = process.argv[2];
if (!destination) {
  throw new Error("Usage: siq-sync-assets <destination> [--sounds-only]");
}

const soundsOnly = process.argv.includes("--sounds-only");
const desktopClean = process.argv.includes("--desktop-clean");

if (desktopClean) {
  // Windows desktop embeds UI sounds natively in Rust, runs audio DSP in Rust,
  // and fetches cosmetics and activity bundles from the server on demand.
  for (const dir of ["audio-worklets", "sounds", "cosmetics", "activities"]) {
    const stale = resolve(destination, dir);
    if (existsSync(stale)) rmSync(stale, { recursive: true, force: true });
  }
  process.exit(0);
}

if (soundsOnly) {
  // Desktop native runs audio DSP in Rust and never needs browser audio worklets or df3.wasm.
  cpSync(new URL("../assets/sounds/", import.meta.url), resolve(destination, "sounds"), {
    recursive: true,
  });
  const staleWorklets = resolve(destination, "audio-worklets");
  if (existsSync(staleWorklets)) rmSync(staleWorklets, { recursive: true, force: true });
  process.exit(0);
}

// Sandboxed activities cannot inherit the host document's font faces.
const fonts = resolve(destination, "activities/fonts");
mkdirSync(fonts, { recursive: true });
for (const file of ["Manrope-Variable", "Milad-Regular", "Milad-Bold"]) {
  copyFileSync(new URL(`../src/fonts/${file}.woff2`, import.meta.url), resolve(fonts, file + ".woff2"));
}

for (const directory of ["audio-worklets", "sounds"]) {
  cpSync(new URL(`../assets/${directory}/`, import.meta.url), resolve(destination, directory), {
    recursive: true,
  });
}

// DeepFilterNet3 (WASM SIMD, weights baked in). SIQ Voice Engine v3 runs it inside its own
// Web Worker (see src/lib/siq-neural-worker.ts), so only the binary is shipped.
const workletsDest = resolve(destination, "audio-worklets");
mkdirSync(workletsDest, { recursive: true });

let dfDistDir = null;
try {
  dfDistDir = dirname(fileURLToPath(import.meta.resolve("@lofcz/deepfilternet-web")));
} catch {
  dfDistDir = null;
}

const target = resolve(workletsDest, "df3.wasm");
if (dfDistDir && existsSync(resolve(dfDistDir, "df_bg.wasm"))) {
  const source = resolve(dfDistDir, "df_bg.wasm");
  const fresh =
    !existsSync(target) ||
    statSync(target).size !== statSync(source).size ||
    statSync(target).mtimeMs < statSync(source).mtimeMs;
  if (fresh) copyFileSync(source, target);
} else {
  console.warn(
    "[siq-sync-assets] @lofcz/deepfilternet-web is not installed — SIQ Ultra AI will fall back to SIQ Spectral. Run `pnpm install`."
  );
}

// Remove the legacy render-thread DeepFilterNet worklet if a previous build left it behind.
const legacy = resolve(workletsDest, "df3-worklet.js");
if (existsSync(legacy)) rmSync(legacy);
