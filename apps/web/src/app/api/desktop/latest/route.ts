import { NextResponse } from "next/server";
import { newestInstaller } from "@/lib/installers.mjs";

export const dynamic = "force-dynamic";

export async function GET() {
  const { version, fileName, sizeBytes, releasedAt } = await newestInstaller();
  const installer = {
    fileName, sizeBytes,
    downloadPath: `/api/desktop/download?version=${encodeURIComponent(version)}&format=installer`,
  };
  return NextResponse.json({ version, releasedAt, ...installer, installer },
    { headers: { "Cache-Control": "public, max-age=120" } });
}
