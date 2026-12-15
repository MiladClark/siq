import { NextResponse } from "next/server";
import { loadSuperAdminSnapshot, requireSuperAdminApi } from "@/lib/super-admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;

  try {
    const snapshot = await loadSuperAdminSnapshot(gate.user);
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[siqadmin/overview GET]", error);
    return NextResponse.json(
      { error: "Failed to load super admin overview." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
