import { z } from "zod";
import { isCustomServerRole } from "@siq/shared/lib/permissions";
import { removeServerMember } from "@/lib/server-membership";
import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { memberRoles, roles, serverMembers } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getServerMemberPermissions } from "@/lib/server-auth";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string; userId: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id: serverId, userId: targetUserId } = await context.params;
  const { isMember, isOwner } = await getServerMemberPermissions(serverId, user.id);
  if (!isMember || !isOwner) {
    return NextResponse.json(
      { error: "You do not have permission to assign roles." },
      { status: 403 }
    );
  }

  try {
    const parsed = z.object({ roleIds: z.array(z.string().uuid()) }).safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid roles." }, { status: 400 });
    const requestedIds = [...new Set(parsed.data.roleIds)];

    const db = getDb();
    const [target] = await db.select({ id: serverMembers.id }).from(serverMembers)
      .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, targetUserId)));
    if (!target) return NextResponse.json({ error: "Not a member." }, { status: 404 });
    let validRoleIds: string[] = [];
    if (requestedIds.length > 0) {
      const validRows = await db
        .select()
        .from(roles)
        .where(
          and(
            eq(roles.serverId, serverId),
            eq(roles.isDefault, false),
            inArray(roles.id, requestedIds)
          )
        );
      validRoleIds = validRows.filter(isCustomServerRole).map(r => r.id);
      if (validRoleIds.length !== requestedIds.length) {
        return NextResponse.json({ error: "Invalid server role." }, { status: 400 });
      }
    }

    await db
      .delete(memberRoles)
      .where(
        and(eq(memberRoles.serverId, serverId), eq(memberRoles.userId, targetUserId))
      );

    if (validRoleIds.length > 0) {
      await db
        .insert(memberRoles)
        .values(
          validRoleIds.map((roleId) => ({
            serverId,
            userId: targetUserId,
            roleId,
          }))
        )
        .onConflictDoNothing();
    }

    return NextResponse.json({ ok: true, userId: targetUserId, roleIds: validRoleIds });
  } catch (error) {
    console.error("[member roles PUT]", error);
    return NextResponse.json({ error: "Failed to update member roles." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; userId: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id: serverId, userId: targetUserId } = await context.params;
  return removeServerMember(serverId, user.id, targetUserId, "kick");
}
