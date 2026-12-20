import { newestInstaller, stable } from "./installers.mjs";

export const GITHUB_REPO = "MiladClark/siq";

export function versionedInstallerFileName(version: string): string {
  return `siqord-v${normalizeVersion(version)}-windows-setup.exe`;
}

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;


export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

export function isValidSemver(raw: string): boolean {
  return SEMVER_RE.test(normalizeVersion(raw));
}

export function compareSemver(aRaw: string, bRaw: string): number {
  const parse = (v: string) => {
    const clean = normalizeVersion(v);
    const [core, pre = ""] = clean.split("-", 2);
    const nums = core.split(".").map((n) => parseInt(n, 10) || 0);
    return { major: nums[0] ?? 0, minor: nums[1] ?? 0, patch: nums[2] ?? 0, pre };
  };
  const a = parse(aRaw);
  const b = parse(bRaw);
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  if (!a.pre && b.pre) return 1;
  if (a.pre && !b.pre) return -1;
  return a.pre.localeCompare(b.pre);
}

export function githubAssetUrl(version: string, fileName: string): string {
  const clean = normalizeVersion(version);
  return `https://github.com/${GITHUB_REPO}/releases/download/v${clean}/${fileName}`;
}

// Pre-1.0 clients replace their own executable and cannot apply NSIS updates.
export async function getLatestDesktopRelease(currentVersion: string, forceRefresh = false) {
  const installer = compareSemver(currentVersion, "1.0.0") < 0
    ? stable : await newestInstaller(forceRefresh);
  return { ...installer, downloadUrl: githubAssetUrl(installer.version, installer.fileName) };
}
