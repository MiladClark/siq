import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { servers } from "@/db/schema";
import { requireSuperAdminApi } from "@/lib/super-admin";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ serverId: string }> }
) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;

  const { serverId } = await context.params;
  if (!UUID_RE.test(serverId)) {
    return NextResponse.json({ error: "Invalid server ID." }, { status: 400 });
  }

  try {
    const db = getDb();
    const [existing] = await db
      .select({ id: servers.id, name: servers.name })
      .from(servers)
      .where(eq(servers.id, serverId))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Server not found." }, { status: 404 });
    }

    await db.delete(servers).where(eq(servers.id, serverId));
    return NextResponse.json(
      { ok: true, id: serverId, name: existing.name },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[siqadmin/servers DELETE]", error);
    return NextResponse.json(
      { error: "Failed to delete server." },
      { status: 500 }
    );
  }
}
