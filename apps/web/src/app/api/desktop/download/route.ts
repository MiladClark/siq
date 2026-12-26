import { NextResponse, type NextRequest } from "next/server";
import { githubAssetUrl, isValidSemver, normalizeVersion, versionedInstallerFileName } from "@/lib/desktop-release";
import { newestInstaller } from "@/lib/installers.mjs";
import { getPublicOrigin } from "@/lib/public-origin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Only fall back to the exact same setup, never a portable or different release. */
async function staticFallback(request: NextRequest, version: string) {
  const url = new URL("/downloads/" + versionedInstallerFileName(version), getPublicOrigin(request));
  try {
    const response = await fetch(url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(3000) });
    return response.ok ? NextResponse.redirect(url, 302) : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const requested = request.nextUrl.searchParams.get("version");
  if (requested !== null && !isValidSemver(requested)) {
    return NextResponse.json({ error: "Invalid release version." }, { status: 400 });
  }
  const targetVersion = requested ? normalizeVersion(requested) : (await newestInstaller()).version;
  const downloadFileName = versionedInstallerFileName(targetVersion);
  const range = request.headers.get("range");

  try {
    const upstreamHeaders: Record<string, string> = {
      "User-Agent": "siq-desktop-downloader",
    };
    if (range) {
      upstreamHeaders["Range"] = range;
    }

    const upstream = await fetch(githubAssetUrl(targetVersion, downloadFileName), {
      redirect: "follow", cache: "no-store", headers: upstreamHeaders,
      signal: request.signal,
    });

    if (!upstream.ok && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => {});
      const mirrored = await staticFallback(request, targetVersion);
      if (mirrored) return mirrored;
      return NextResponse.json(
        { error: `Release v${targetVersion} binary unavailable (${upstream.status}).` },
        { status: upstream.status === 404 ? 404 : 502 }
      );
    }

    const headers = new Headers();
    headers.set("Content-Type", "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename="${downloadFileName}"`);
    headers.set("X-Siqord-Version", targetVersion);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", requested ? "public, max-age=300" : "no-store");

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
    const mirrored = await staticFallback(request, targetVersion);
    if (mirrored) return mirrored;
    const message = error instanceof Error ? error.message : "Download proxy failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
