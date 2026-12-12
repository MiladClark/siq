import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, isDatabaseConfigured } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser, hashPassword, hasRecentGoogleSession, NO_PASSWORD, verifyPassword } from "@/lib/auth";
import { passwordSchema } from "@/lib/validators";

const changePasswordSchema = z.object({
  currentPassword: z.string().default(""),
  newPassword: passwordSchema,
});

export async function POST(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid password input." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [record] = await db
      .select()
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);

    if (!record) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    if (record.passwordHash === NO_PASSWORD) {
      if (!record.googleSub || !(await hasRecentGoogleSession(record.id)) ||
          !request.headers.get("content-type")?.startsWith("application/json")) {
        return NextResponse.json(
          { error: "Sign out and sign in with Google again before setting your first password." },
          { status: 403 }
        );
      }
    } else if (!await verifyPassword(parsed.data.currentPassword, record.passwordHash)) {
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 401 }
      );
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    const [changed] = await db
      .update(users)
      .set({ passwordHash: newHash })
      .where(and(eq(users.id, user.id), eq(users.passwordHash, record.passwordHash)))
      .returning();
    if (!changed) return NextResponse.json({ error: "Password changed. Try again." }, { status: 409 });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[auth/password POST]", error);
    return NextResponse.json({ error: "Failed to update password." }, { status: 500 });
  }
}
