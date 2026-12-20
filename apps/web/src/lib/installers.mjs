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
    if (!asset?.size) continue;
    latest = {
      version, fileName, sizeBytes: asset.size,
      sha256: asset.digest?.replace(/^sha256:/, "") ?? "",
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
  for (const tag of ["latest/download", "download/v1.0.0"]) {
    try {
      const response = await fetch("https://github.com/MiladClark/siq/releases/" + tag + "/latest.json", {
        cache: "no-store", signal: AbortSignal.timeout(3500),
      });
      if (!response.ok) continue;
      const data = await response.json();
      if (compare(data.version, stable.version) > 0 &&
          data.fileName === "siqord-v" + data.version + "-windows-setup.exe" &&
          /^[a-f0-9]{64}$/i.test(data.sha256)) return data;
    } catch { /* Try the next known manifest. */ }
  }
  return stable;
}

export async function newestInstaller(forceRefresh = false) {
  if (!forceRefresh && cached && Date.now() < expires) return cached;
  if (!pending) {
    pending = fetch("https://api.github.com/repos/MiladClark/siq/releases?per_page=30", {
      headers: { "User-Agent": "siqord-web" }, cache: "no-store", signal: AbortSignal.timeout(6000),
    }).then(async res => {
      if (!res.ok) throw new Error("Cannot read releases");
      cached = selectInstaller(await res.json());
      expires = Date.now() + 180000;
      return cached;
    }).catch(async () => {
      expires = Date.now() + 60000;
      if (!cached || cached === stable) cached = await manifestFallback();
      return cached;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
