#!/usr/bin/env node
/**
 * Downloads the prebuilt native AI noise suppression assets for @siq/desktop-native:
 *  - Official Rikorose/DeepFilterNet v0.5.6 Windows x64 LADSPA DLL (48 kHz)
 *
 * For Xiph RNNoise v0.2 binary weights (rnnoise_weights.bin), export from upstream
 * https://github.com/xiph/rnnoise (model hash 0a8755f8e2d834eff6a54714ecc7d75f9932e845df35f8b59bc52a7cfe6e8b37)
 * using dump_weights_blob (opened with "wb" on Windows) and place in src-tauri/resources/rnnoise_weights.bin.
 */
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const resDir = resolve(here, "..", "src-tauri", "resources");
mkdirSync(resDir, { recursive: true });

const df3Dst = resolve(resDir, "deep_filter_ladspa.dll");
const df3Url =
  "https://github.com/Rikorose/DeepFilterNet/releases/download/v0.5.6/deep_filter_ladspa-0.5.6-x86_64-pc-windows-msvc.dll";

if (!existsSync(df3Dst)) {
  console.log("Downloading DeepFilterNet 3 native Windows x64 DLL...");
  const res = await fetch(df3Url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} downloading ${df3Url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(df3Dst));
  console.log(`Saved ${df3Dst}`);
} else {
  console.log(`Already present: ${df3Dst}`);
}
