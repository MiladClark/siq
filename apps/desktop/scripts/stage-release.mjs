#!/usr/bin/env node
/*
 * Stages a finished Windows build for publishing.
 *
 *   pnpm --filter @siq/desktop run build          # tauri build
 *   pnpm --filter @siq/desktop run release:stage  # this script
 *
 * Copies src-tauri/target/release/siq-desktop.exe to
 *   release/siqord-v<version>-windows-portable.exe
 * and writes release/latest.json (version, fileName, sha256, size, date) — the
 * manifest the web server and the in-app updater read. Upload both files to the
 * GitHub release tagged v<version>.
 *
 * Optional: --notes "what changed"   --required   (forces the update in the app)
 */
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(here, "..");
const repoRoot = resolve(desktopDir, "..", "..");

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? "" : null;
};

const tauriConf = JSON.parse(await readFile(resolve(desktopDir, "src-tauri", "tauri.conf.json"), "utf8"));
const version = String(tauriConf.version ?? "").replace(/^v/i, "");
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`tauri.conf.json has no valid version (got "${tauriConf.version}")`);
}

const source = resolve(desktopDir, "src-tauri", "target", "release", "siq-desktop.exe");
const built = await stat(source).catch(() => null);
if (!built) {
  throw new Error(`No release build at ${source}. Run "pnpm --filter @siq/desktop run build" first.`);
}

const fileName = `siqord-v${version}-windows-portable.exe`;
const outDir = resolve(repoRoot, "release");
await mkdir(outDir, { recursive: true });
const destination = resolve(outDir, fileName);
await copyFile(source, destination);

const bytes = await readFile(destination);
const manifest = {
  version,
  fileName,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  sizeBytes: bytes.length,
  required: args.includes("--required"),
  releaseNotes: flag("--notes") || null,
  releasedAt: new Date().toISOString(),
};
await writeFile(resolve(outDir, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Staged siqord v${version}`);
console.log(`  ${destination}`);
console.log(`  ${resolve(outDir, "latest.json")}`);
console.log(`  sha256 ${manifest.sha256}  ·  ${(manifest.sizeBytes / 1_048_576).toFixed(1)} MB`);
console.log(`Upload both to the GitHub release tagged v${version}.`);
