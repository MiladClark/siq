import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { requireSuperAdminApi } from "@/lib/super-admin";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;

  const { userId } = await context.params;
  if (!UUID_RE.test(userId)) {
    return NextResponse.json({ error: "Invalid user ID." }, { status: 400 });
  }

  if (userId === gate.user.id) {
    return NextResponse.json(
      { error: "You cannot delete your own super admin account." },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const [target] = await db
      .select({ id: users.id, username: users.username, role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!target) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    if (target.role === "admin") {
      return NextResponse.json(
        { error: "Super admin accounts cannot be deleted from this panel." },
        { status: 400 }
      );
    }

    await db.delete(users).where(eq(users.id, userId));
    return NextResponse.json(
      { ok: true, id: target.id, username: target.username },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[siqadmin/users DELETE]", error);
    return NextResponse.json(
      { error: "Failed to delete user account." },
      { status: 500 }
    );
  }
}
