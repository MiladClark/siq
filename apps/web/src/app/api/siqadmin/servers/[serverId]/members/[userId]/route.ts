import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { memberRoles, serverMembers, servers } from "@/db/schema";
import { requireSuperAdminApi } from "@/lib/super-admin";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ serverId: string; userId: string }> }
) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;

  const { serverId, userId } = await context.params;
  if (!UUID_RE.test(serverId) || !UUID_RE.test(userId)) {
    return NextResponse.json({ error: "Invalid server or user ID." }, { status: 400 });
  }

  try {
    const db = getDb();
    const [srv] = await db
      .select({ id: servers.id, ownerId: servers.ownerId })
      .from(servers)
      .where(eq(servers.id, serverId))
      .limit(1);

    if (!srv) {
      return NextResponse.json({ error: "Server not found." }, { status: 404 });
    }

    if (srv.ownerId === userId) {
      return NextResponse.json(
        { error: "Cannot remove the server owner. Delete the server instead." },
        { status: 400 }
      );
    }

    await Promise.all([
      db
        .delete(serverMembers)
        .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, userId))),
      db
        .delete(memberRoles)
        .where(and(eq(memberRoles.serverId, serverId), eq(memberRoles.userId, userId))),
    ]);

    return NextResponse.json(
      { ok: true, serverId, userId },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[siqadmin/servers/members DELETE]", error);
    return NextResponse.json(
      { error: "Failed to remove member from server." },
      { status: 500 }
    );
  }
}
