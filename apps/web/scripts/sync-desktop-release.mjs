import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { syncAndroidRelease } from "./sync-android-release.mjs";

/*
 * Mirrors the latest Windows build into public/downloads/ so the web app can
 * serve it when GitHub is slow or unreachable. The copy is saved under its
 * versioned name (siqord-v<version>-windows-portable.exe) next to a small
 * latest.json that the download route reads for the fallback.
 */
const repo = "MiladClark/siq";
const LEGACY_FILE_NAME = "SIQ-Windows-Portable.exe";
const fallbackRelease = {
  version: "0.1.0",
  sha256: "3ff85f96754807b2fecfe69dd33f52426b89c9f680967aeb3f6dde80b2bed951",
  assetName: LEGACY_FILE_NAME,
};

const downloadDirectory = new URL("../public/downloads/", import.meta.url);

const versionedFileName = (version) => `siqord-v${version}-windows-portable.exe`;
const assetUrl = (version, name) => `https://github.com/${repo}/releases/download/v${version}/${name}`;

function matchesHash(file, expectedHash) {
  return createHash("sha256").update(file).digest("hex") === expectedHash.toLowerCase();
}

async function resolveLatestRelease() {
  try {
    const manifestUrl = `https://github.com/${repo}/releases/latest/download/latest.json`;
    const res = await fetch(manifestUrl, { signal: AbortSignal.timeout(15_000) });
    if (res.ok) {
      const json = await res.json();
      if (
        typeof json.version === "string" &&
        typeof json.sha256 === "string" &&
        /^[a-f0-9]{64}$/i.test(json.sha256)
      ) {
        const cleanVersion = json.version.replace(/^v/i, "");
        return {
          version: cleanVersion,
          sha256: json.sha256.toLowerCase(),
          assetName:
            typeof json.fileName === "string" && json.fileName.endsWith(".exe")
              ? json.fileName
              : LEGACY_FILE_NAME,
        };
      }
    }
  } catch {
    // Fall back to known-good release if GitHub manifest is temporarily unreachable
  }
  return fallbackRelease;
}

const [target] = await Promise.all([resolveLatestRelease(), syncAndroidRelease()]);
const fileName = versionedFileName(target.version);
const destination = new URL(fileName, downloadDirectory);

const existing = await readFile(destination).catch((error) => {
  if (error.code === "ENOENT") return null;
  throw error;
});

async function writeLatestPointer() {
  await mkdir(downloadDirectory, { recursive: true });
  await writeFile(
    new URL("latest.json", downloadDirectory),
    `${JSON.stringify({ version: target.version, fileName, sha256: target.sha256 }, null, 2)}\n`
  );
}

async function pruneOtherBuilds() {
  const names = await readdir(downloadDirectory).catch(() => []);
  await Promise.all(
    names
      .filter((n) => n.endsWith(".exe") && n !== fileName)
      .map((n) => rm(new URL(n, downloadDirectory), { force: true }))
  );
}

// The static copy is only a fallback for /api/desktop/download (which streams from GitHub),
// so a slow or unreachable GitHub must never fail a dev start or a production build.
if (existing && matchesHash(existing, target.sha256)) {
  await writeLatestPointer();
  await pruneOtherBuilds();
} else {
  try {
    const candidates = [...new Set([target.assetName, fileName, LEGACY_FILE_NAME])];
    let file = null;
    let lastError = "not found";
    for (const name of candidates) {
      const response = await fetch(assetUrl(target.version, name), { signal: AbortSignal.timeout(90_000) });
      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        continue;
      }
      file = Buffer.from(await response.arrayBuffer());
      break;
    }
    if (!file) throw new Error(lastError);
    if (!matchesHash(file, target.sha256)) {
      throw new Error("checksum mismatch");
    }

    await mkdir(downloadDirectory, { recursive: true });
    const temporary = new URL(`${fileName}.${randomUUID()}.tmp`, downloadDirectory);
    try {
      await writeFile(temporary, file);
      await rename(temporary, destination);
    } finally {
      await rm(temporary, { force: true });
    }
    await writeLatestPointer();
    await pruneOtherBuilds();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(
      `[sync-desktop-release] Could not mirror siqord v${target.version} (${reason}); ` +
        (existing ? "keeping the previous static copy." : "the download route will stream from GitHub.")
    );
  }
}
