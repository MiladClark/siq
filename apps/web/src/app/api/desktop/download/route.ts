import { NextResponse, type NextRequest } from "next/server";
import {
  getLatestDesktopRelease,
  githubAssetUrl,
  installerAssetCandidates,
  isValidSemver,
  normalizeVersion,
  PORTABLE_FILE_NAME,
  releaseAssetCandidates,
  versionedFileName,
  versionedInstallerFileName,
} from "@/lib/desktop-release";
import { getPublicOrigin } from "@/lib/public-origin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GitHub unreachable: send the mirrored copy in /downloads, which the build saved
 * under its versioned name (see scripts/sync-desktop-release.mjs).
 */
async function staticFallback(
  request: NextRequest,
  pinnedVersion: string | null
): Promise<NextResponse | null> {
  const origin = getPublicOrigin(request);
  try {
    const res = await fetch(new URL("/downloads/latest.json", origin), {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const pointer = (await res.json()) as { fileName?: string; version?: string };
      const versionMatches = !pinnedVersion || pointer.version === pinnedVersion;
      if (versionMatches && typeof pointer.fileName === "string" && /^[\w.-]+\.exe$/.test(pointer.fileName)) {
        return NextResponse.redirect(new URL(`/downloads/${pointer.fileName}`, origin), 302);
      }
    }
  } catch {
    // no mirror pointer
  }
  // a specific version must never be swapped for a different build
  return pinnedVersion
    ? null
    : NextResponse.redirect(new URL(`/downloads/${PORTABLE_FILE_NAME}`, origin), 302);
}

export async function GET(request: NextRequest) {
  const requestedVersion = request.nextUrl.searchParams.get("version");
  const isInstaller = request.nextUrl.searchParams.get("format") === "installer";

  let targetVersion: string;
  let manifestFileName: string | null = null;
  let manifestInstallerName: string | null = null;
  if (requestedVersion) {
    if (!isValidSemver(requestedVersion)) {
      return NextResponse.json({ error: "Invalid release version." }, { status: 400 });
    }
    targetVersion = normalizeVersion(requestedVersion);
    const latest = await getLatestDesktopRelease();
    if (latest.version === targetVersion) {
      manifestFileName = latest.fileName;
      manifestInstallerName = latest.installerFileName;
    }
  } else {
    const latest = await getLatestDesktopRelease();
    targetVersion = latest.version;
    manifestFileName = latest.fileName;
    manifestInstallerName = latest.installerFileName;
  }

  const range = request.headers.get("range");

  try {
    const upstreamHeaders: Record<string, string> = {
      "User-Agent": "siq-desktop-downloader",
    };
    if (range) {
      upstreamHeaders["Range"] = range;
    }

    const candidates = isInstaller
      ? installerAssetCandidates(targetVersion, manifestInstallerName)
      : releaseAssetCandidates(targetVersion, manifestFileName);
    let upstream: Response | null = null;
    for (const assetName of candidates) {
      upstream = await fetch(githubAssetUrl(targetVersion, assetName), {
        redirect: "follow",
        cache: "no-store",
        headers: upstreamHeaders,
        signal: request.signal,
      });
      if (upstream.ok || upstream.status === 206) break;
      await upstream.body?.cancel().catch(() => {});
    }
    if (!upstream) throw new Error("No release asset name to try.");

    if (!upstream.ok && upstream.status !== 206) {
      if (!isInstaller) {
        const mirrored = await staticFallback(request, requestedVersion ? targetVersion : null);
        if (mirrored) return mirrored;
      }
      return NextResponse.json(
        { error: `Release v${targetVersion} binary unavailable (${upstream.status}).` },
        { status: upstream.status === 404 ? 404 : 502 }
      );
    }

    const downloadFileName = isInstaller
      ? versionedInstallerFileName(targetVersion)
      : versionedFileName(targetVersion);
    const headers = new Headers();
    headers.set("Content-Type", "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename="${downloadFileName}"`);
    headers.set("X-Siqord-Version", targetVersion);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "public, max-age=300");

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);
    const contentRange = upstream.headers.get("content-range");
    if (contentRange) headers.set("Content-Range", contentRange);
    const etag = upstream.headers.get("etag");
    if (etag) headers.set("ETag", etag);

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    const mirrored = await staticFallback(request, requestedVersion ? targetVersion : null);
    if (mirrored) return mirrored;
    const message = error instanceof Error ? error.message : "Download proxy failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
