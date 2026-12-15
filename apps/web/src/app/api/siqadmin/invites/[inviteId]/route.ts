import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { inviteCodes } from "@/db/schema";
import { requireSuperAdminApi } from "@/lib/super-admin";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ inviteId: string }> }
) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;

  const { inviteId } = await context.params;
  if (!UUID_RE.test(inviteId)) {
    return NextResponse.json({ error: "Invalid invite ID." }, { status: 400 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as { revoked?: boolean };
    const nextRevoked = typeof body.revoked === "boolean" ? body.revoked : true;

    const db = getDb();
    const [updated] = await db
      .update(inviteCodes)
      .set({ revoked: nextRevoked })
      .where(eq(inviteCodes.id, inviteId))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Invite code not found." }, { status: 404 });
    }

    return NextResponse.json(
      {
        ok: true,
        invite: { id: updated.id, code: updated.code, revoked: updated.revoked },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[siqadmin/invites PATCH]", error);
    return NextResponse.json(
      { error: "Failed to update invite code." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ inviteId: string }> }
) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;

  const { inviteId } = await context.params;
  if (!UUID_RE.test(inviteId)) {
    return NextResponse.json({ error: "Invalid invite ID." }, { status: 400 });
  }

  try {
    const db = getDb();
    const [deleted] = await db
      .delete(inviteCodes)
      .where(eq(inviteCodes.id, inviteId))
      .returning();

    if (!deleted) {
      return NextResponse.json({ error: "Invite code not found." }, { status: 404 });
    }

    return NextResponse.json(
      { ok: true, id: deleted.id, code: deleted.code },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[siqadmin/invites DELETE]", error);
    return NextResponse.json(
      { error: "Failed to delete invite code." },
      { status: 500 }
    );
  }
}
