import { createHash } from "node:crypto";

// Android 0.1.1 replaced the original asset in place, retaining its 0.1.0 filename.
const source = "https://github.com/MiladClark/siq/releases/download/v0.8.9/siqord-v0.1.0-android-test.apk";
const sha256 = "92427af36b24a5f90658eee677bb0f36761d56c0cbb645913f14eb5ca7c7fa9e";

export function matchesAndroidRelease(bytes) {
  return createHash("sha256").update(bytes).digest("hex") === sha256;
}

export async function fetchAndroidRelease() {
  const response = await fetch(source, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`APK download failed (HTTP ${response.status})`);
  const bytes = await response.arrayBuffer();
  if (!matchesAndroidRelease(new Uint8Array(bytes))) throw new Error("APK checksum mismatch");
  return bytes;
}
