import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { fetchAndroidRelease, matchesAndroidRelease } from "../src/lib/android-release.mjs";

const directory = new URL("../public/downloads/", import.meta.url);
const destination = new URL("siqord.apk", directory);

export async function syncAndroidRelease() {
  await mkdir(directory, { recursive: true });
  const cached = await readFile(destination).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (cached && matchesAndroidRelease(cached)) return;
  // Never let a stale public file take priority over the verified server fallback.
  if (cached) await rm(destination);

  const bytes = await fetchAndroidRelease().catch((error) => {
    console.warn(`[sync-android-release] ${error.message}. Using the download route.`);
  });
  if (!bytes) return;
  const temporary = new URL(`siqord.apk.${randomUUID()}.tmp`, directory);
  try {
    await writeFile(temporary, new Uint8Array(bytes));
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}
