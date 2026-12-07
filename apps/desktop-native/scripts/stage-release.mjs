#!/usr/bin/env node
/*
 * Stages a finished Windows build (portable .exe + NSIS installer .exe if built)
 * and writes release/latest.json for the web download buttons and in-app auto-updater.
 *
 *   pnpm desktop:build           # tauri build (portable .exe + NSIS setup .exe)
 *   pnpm desktop:release:stage   # this script
 *
 * Keeps `latest.json` 100% backward-compatible with the in-app updater (which reads
 * version, fileName, sha256, sizeBytes, required, releaseNotes, releasedAt for the
 * portable executable), and adds installerFileName / installerSha256 / installerSizeBytes
 * when the NSIS installer is present.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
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

const targetDir = process.env.CARGO_TARGET_DIR
  ? resolve(process.env.CARGO_TARGET_DIR)
  : resolve(desktopDir, "src-tauri", "target");
const releaseDir = resolve(targetDir, "release");
const source = flag("--exe") ? resolve(flag("--exe")) : resolve(releaseDir, "siq-desktop-native.exe");
const built = await stat(source).catch(() => null);
if (!built) {
  throw new Error(`No release build at ${source}. Run "pnpm desktop:build" first.`);
}

// Refuse a stale binary: the exe's own version resource must match tauri.conf.json
if (process.platform === "win32") {
  const embedded = execFileSync(
    "powershell",
    ["-NoProfile", "-Command", `(Get-Item -LiteralPath '${source.replace(/'/g, "''")}').VersionInfo.ProductVersion`],
    { encoding: "utf8" }
  ).trim();
  if (embedded.replace(/^v/i, "") !== version) {
    throw new Error(`${source} is version "${embedded}", not ${version}. Rebuild before staging.`);
  }
}

const outDir = resolve(repoRoot, "release");
await mkdir(outDir, { recursive: true });

// 1. Portable executable (used by both manual portable download & in-app self-updater)
const fileName = `siqord-v${version}-windows-portable.exe`;
const destination = resolve(outDir, fileName);
await copyFile(source, destination);
const portableBytes = await readFile(destination);
const portableSha256 = createHash("sha256").update(portableBytes).digest("hex");

// 2. Optional NSIS Windows Installer (bundled with AI models + Start Menu/Desktop shortcuts)
let installerFileName = null;
let installerSha256 = null;
let installerSizeBytes = null;
let installerDestination = null;

const nsisDir = resolve(releaseDir, "bundle", "nsis");
const nsisEntries = await readdir(nsisDir).catch(() => []);
const nsisSourceName =
  nsisEntries.find((n) => n.endsWith("-setup.exe") && n.includes(version)) ??
  nsisEntries.find((n) => n.endsWith("-setup.exe"));

if (nsisSourceName) {
  installerFileName = `siqord-v${version}-windows-setup.exe`;
  installerDestination = resolve(outDir, installerFileName);
  await copyFile(resolve(nsisDir, nsisSourceName), installerDestination);
  const instBytes = await readFile(installerDestination);
  installerSha256 = createHash("sha256").update(instBytes).digest("hex");
  installerSizeBytes = instBytes.length;
}

const manifest = {
  version,
  fileName,
  sha256: portableSha256,
  sizeBytes: portableBytes.length,
  required: args.includes("--required"),
  releaseNotes: flag("--notes") || null,
  releasedAt: new Date().toISOString(),
  ...(installerFileName
    ? {
        installerFileName,
        installerSha256,
        installerSizeBytes,
      }
    : {}),
};
await writeFile(resolve(outDir, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Staged siqord v${version}`);
console.log(`  Portable : ${destination} (${(portableBytes.length / 1_048_576).toFixed(1)} MB)`);
if (installerDestination && installerSizeBytes != null) {
  console.log(`  Installer: ${installerDestination} (${(installerSizeBytes / 1_048_576).toFixed(1)} MB)`);
} else {
  console.log("  Installer: (not built in this run)");
}
console.log(`  Manifest : ${resolve(outDir, "latest.json")}`);
console.log(`  sha256   : ${portableSha256}`);
