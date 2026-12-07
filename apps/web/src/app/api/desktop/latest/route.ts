import { NextResponse } from "next/server";
import {
  getLatestDesktopRelease,
  versionedFileName,
  versionedInstallerFileName,
} from "@/lib/desktop-release";

export const dynamic = "force-dynamic";

/** Latest Windows native desktop builds (portable + optional installer) for web download buttons. */
export async function GET() {
  const latest = await getLatestDesktopRelease();
  const installerName = latest.installerFileName ?? null;
  return NextResponse.json(
    {
      version: latest.version,
      fileName: versionedFileName(latest.version),
      sizeBytes: latest.sizeBytes,
      releasedAt: latest.releasedAt,
      downloadPath: `/api/desktop/download?version=${encodeURIComponent(latest.version)}`,
      installer: installerName
        ? {
            fileName: versionedInstallerFileName(latest.version),
            sizeBytes: latest.installerSizeBytes,
            downloadPath: `/api/desktop/download?version=${encodeURIComponent(latest.version)}&format=installer`,
          }
        : null,
    },
    { headers: { "Cache-Control": "public, max-age=120" } }
  );
}
