#!/usr/bin/env node
/*
 * Stages a finished Windows NSIS installer build (installer-only; portable builds
 * are retired) and writes release/latest.json for the web download button and
 * in-app auto-updater.
 *
 *   pnpm desktop:build           # tauri build (NSIS setup .exe)
 *   pnpm desktop:release:stage   # this script
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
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
const nsisDir = resolve(releaseDir, "bundle", "nsis");
const nsisEntries = await readdir(nsisDir).catch(() => []);
const nsisSourceName =
  nsisEntries.find((n) => n.endsWith("-setup.exe") && n.includes(`_${version}_`));

const explicitExe = flag("--exe") ? resolve(flag("--exe")) : null;
const source = explicitExe ?? (nsisSourceName ? resolve(nsisDir, nsisSourceName) : null);
if (!source || !(await stat(source).catch(() => null))) {
  throw new Error(
    `No NSIS installer found at ${nsisDir}. Run "pnpm desktop:build" first (portable builds are discontinued).`
  );
}

const bytes = (await stat(source)).size;
if (bytes > 70_000_000) {
  throw new Error(`Installer exceeds the 70 MB budget (${bytes} bytes). Check desktop assets before publishing.`);
}

// Refuse a stale binary: the exe's own version resource must match tauri.conf.json
if (process.platform === "win32") {
  const embedded = execFileSync(
    "powershell",
    ["-NoProfile", "-Command", `(Get-Item -LiteralPath '${source.replace(/'/g, "''")}').VersionInfo.ProductVersion`],
    { encoding: "utf8" }
  ).trim();
  if (embedded && embedded.replace(/^v/i, "") !== version) {
    throw new Error(`${source} is version "${embedded}", not ${version}. Rebuild before staging.`);
  }
}

const outDir = resolve(repoRoot, "release");
await mkdir(outDir, { recursive: true });

// Installer-only release artifact
const fileName = `siqord-v${version}-windows-setup.exe`;
const destination = resolve(outDir, fileName);
await copyFile(source, destination);
const installerBytes = await readFile(destination);
const installerSha256 = createHash("sha256").update(installerBytes).digest("hex");

// Prune any leftover portable or stale .exe files in release/
const existing = await readdir(outDir).catch(() => []);
await Promise.all(
  existing
    .filter((n) => n.endsWith(".exe") && n !== fileName)
    .map((n) => rm(resolve(outDir, n), { force: true }))
);

const manifest = {
  version,
  fileName,
  sha256: installerSha256,
  sizeBytes: installerBytes.length,
  required: args.includes("--required"),
  releaseNotes: flag("--notes") || null,
  releasedAt: new Date().toISOString(),
  installerFileName: fileName,
  installerSha256,
  installerSizeBytes: installerBytes.length,
};
await writeFile(resolve(outDir, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Staged siqord v${version} (installer-only)`);
console.log(`  Installer: ${destination} (${(installerBytes.length / 1_048_576).toFixed(1)} MB)`);
console.log(`  Manifest : ${resolve(outDir, "latest.json")}`);
console.log(`  sha256   : ${installerSha256}`);
