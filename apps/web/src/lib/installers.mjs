// Website channels. Keep the last pre-plugin setup pinned even after a new release.
export const stable = {
  version: "0.9.1",
  fileName: "siqord-v0.9.1-windows-setup.exe",
  sha256: "88ad49526eecf41bec3f6e7015583a307bef49c23c860a1a51bfbb5d7c136de5",
  sizeBytes: 80317395,
  releasedAt: null,
  releaseNotes: null,
  required: false,
};

const versionPattern = /^(\d+)\.(\d+)\.(\d+)(?:-[a-zA-Z0-9.-]+)?$/;
function compare(a, b) {
  const x = versionPattern.exec(a), y = versionPattern.exec(b);
  if (!x || !y) return 0;
  for (let i = 1; i <= 3; i++) {
    if (+x[i] !== +y[i]) return +x[i] - +y[i];
  }
  if (a.includes("-") !== b.includes("-")) return a.includes("-") ? -1 : 1;
  return a.localeCompare(b, "en", { numeric: true });
}

export function selectInstaller(releases) {
  let latest = stable;
  for (const release of releases) {
    if (release.draft || !release.tag_name?.startsWith("v")) continue;
    const version = release.tag_name.slice(1);
    if (compare(version, latest.version) <= 0) continue;
    const fileName = `siqord-v${version}-windows-setup.exe`;
    const asset = release.assets?.find(a => a.name === fileName && a.state === "uploaded");
    if (!asset?.size || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest ?? "")) continue;
    latest = {
      version, fileName, sizeBytes: asset.size, prerelease: Boolean(release.prerelease),
      sha256: asset.digest.slice(7).toLowerCase(),
      releasedAt: release.published_at ?? null,
      releaseNotes: release.body || null,
      required: false,
    };
  }
  return latest;
}

let cached;
let expires = 0;
let pending;

// Use a tagged manifest if the GitHub API is rate-limited. /latest excludes betas.
async function manifestFallback() {
  // Keep the API attempt and all fallbacks inside the desktop client's 15s timeout.
  const tags = new Set(["latest/download", "download/v1.0.8", "download/v1.0.7", "download/v1.0.6", "download/v1.0.5", "download/v1.0.4"]);
  // Keep room for a second beta if the newest feed entry has no valid manifest.
  const maxTags = tags.size + 2;
  try {
    // The public feed also lists prereleases, which GitHub /latest omits.
    const feed = await fetch("https://github.com/MiladClark/siq/releases.atom", {
      cache: "no-store", signal: AbortSignal.timeout(2500),
    });
    if (feed.ok) {
      for (const [, version] of (await feed.text()).matchAll(/\/releases\/tag\/v([a-zA-Z0-9.-]+)"/g)) {
        if (versionPattern.test(version)) tags.add("download/v" + version);
        if (tags.size >= maxTags) break;
      }
    }
  } catch { /* Keep the known working installer as an offline fallback. */ }
  const manifests = await Promise.all([...tags].map(async tag => {
    try {
      const response = await fetch("https://github.com/MiladClark/siq/releases/" + tag + "/latest.json", {
        cache: "no-store", signal: AbortSignal.timeout(3500),
      });
      if (!response.ok) return;
      const data = await response.json();
      if (tag.startsWith("download/v") && tag !== "download/v" + data.version) return;
      if (typeof data.version === "string" && compare(data.version, stable.version) > 0 &&
          Number.isSafeInteger(data.sizeBytes) && data.sizeBytes > 0 &&
          data.fileName === "siqord-v" + data.version + "-windows-setup.exe" &&
          /^[a-f0-9]{64}$/i.test(data.sha256)) return data;
    } catch { /* Other mirrors may still be available. */ }
  }));
  return manifests.reduce((best, item) =>
    item && compare(item.version, best.version) > 0 ? item : best, stable);
}

export async function newestInstaller(forceRefresh = false) {
  if (!forceRefresh && cached && Date.now() < expires) return cached;
  if (!pending) {
    pending = fetch("https://api.github.com/repos/MiladClark/siq/releases?per_page=30", {
      headers: { "User-Agent": "siqord-web" }, cache: "no-store", signal: AbortSignal.timeout(6000),
    }).then(async res => {
      if (!res.ok) throw new Error("Cannot read releases");
      const selected = selectInstaller(await res.json());
      if (selected === stable) throw new Error("No verified update asset");
      cached = selected;
      expires = Date.now() + 60000;
      return cached;
    }).catch(async () => {
      expires = Date.now() + 60000;
      const fallback = await manifestFallback();
      if (!cached || compare(fallback.version, cached.version) > 0) cached = fallback;
      return cached;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
