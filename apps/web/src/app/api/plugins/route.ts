import { NextResponse } from "next/server";
import { listPluginCatalog } from "@/lib/plugins-catalog";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { plugins: listPluginCatalog() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
