import { NextResponse } from "next/server";
import { newestInstaller } from "@/lib/installers.mjs";

export const dynamic = "force-dynamic";

export async function GET() {
  const release = await newestInstaller();
  const { version, fileName, sizeBytes, releasedAt } = release;
  const installer = {
    fileName, sizeBytes,
    downloadPath: `/api/desktop/download?version=${encodeURIComponent(version)}&format=installer`,
  };
  return NextResponse.json({ version, releasedAt, prerelease: "prerelease" in release && release.prerelease, ...installer, installer },
    { headers: { "Cache-Control": "no-store" } });
}
