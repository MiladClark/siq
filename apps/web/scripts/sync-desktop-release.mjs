import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { syncAndroidRelease } from "./sync-android-release.mjs";
import { stable, newestInstaller } from "../src/lib/installers.mjs";

const directory = new URL("../public/downloads/", import.meta.url);

async function mirror(target) {
  const { fileName, version, sha256 } = target;
  if (!/^[a-f0-9]{64}$/i.test(sha256)) return false;
  const destination = new URL(fileName, directory);
  const temporary = new URL(fileName + "." + randomUUID() + ".tmp", directory);
  const verified = bytes => createHash("sha256").update(bytes).digest("hex") === sha256;
  try {
    const existing = await readFile(destination).catch(() => null);
    if (existing && verified(existing)) return true;
    const response = await fetch(`https://github.com/MiladClark/siq/releases/download/v${version}/${fileName}`,
      { signal: AbortSignal.timeout(90000) });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!verified(bytes)) throw new Error("checksum mismatch");
    await writeFile(temporary, bytes);
    await rename(temporary, destination);
    return true;
  } catch (error) {
    console.warn("[sync-desktop-release]", fileName, error.message);
    return false;
  } finally {
    await rm(temporary, { force: true });
  }
}

await mkdir(directory, { recursive: true });
const [latest, hasStable] = await Promise.all([newestInstaller(), mirror(stable), syncAndroidRelease()]);
const hasLatest = latest.version !== stable.version && await mirror(latest);
if (hasLatest || hasStable) {
  await writeFile(new URL("latest.json", directory), JSON.stringify(hasLatest ? latest : stable, null, 2) + "\n");
}
