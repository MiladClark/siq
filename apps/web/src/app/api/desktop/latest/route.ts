import { NextResponse } from "next/server";
import { getLatestDesktopRelease, versionedFileName } from "@/lib/desktop-release";

export const dynamic = "force-dynamic";

/** Latest Windows build, for the "Get the app" button: its version, file name and size. */
export async function GET() {
  const latest = await getLatestDesktopRelease();
  return NextResponse.json(
    {
      version: latest.version,
      fileName: versionedFileName(latest.version),
      sizeBytes: latest.sizeBytes,
      releasedAt: latest.releasedAt,
      downloadPath: `/api/desktop/download?version=${encodeURIComponent(latest.version)}`,
    },
    { headers: { "Cache-Control": "public, max-age=120" } }
  );
}
