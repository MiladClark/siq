import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { users } from "@/db/schema";
import { getCurrentUser, signInWithGoogle, verifyPassword } from "@/lib/auth";
import { clearGoogleFlow, googleConfig, readGoogleFlow, returnPath } from "@/lib/google-auth";
import { loginSchema } from "@/lib/validators";

export async function POST(request: Request) {
  const config = googleConfig();
  const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });
  if (!config || request.headers.get("origin") !== config.origin || await getCurrentUser()) {
    return error("Start again from the sign-in page.", 403);
  }
  const flow = await readGoogleFlow(config);
  const body = loginSchema.safeParse(await request.json().catch(() => null));
  if (flow?.step !== "link" || !body.success || body.data.identifier !== flow.email) {
    return error("Google sign-in expired. Start again.", 400);
  }
  try {
    await ensureAppSchema();
    const db = getDb();
    const match = and(eq(users.id, flow.userId), eq(users.email, flow.email), isNull(users.googleSub));
    const [user] = await db.select().from(users).where(match).limit(1);
    if (!user || !await verifyPassword(body.data.password, user.passwordHash)) {
      return error("Enter the current password for this siqord account.", 401);
    }
    const [linked] = await db.update(users).set({ googleSub: flow.googleSub, lastSeenAt: new Date() })
      .where(and(match, eq(users.passwordHash, user.passwordHash))).returning();
    if (!linked) return error("Account changed. Start again.", 409);
    await clearGoogleFlow();
    await signInWithGoogle(linked, body.data.rememberMe ?? flow.remember);
    return NextResponse.json({ redirect: returnPath(flow, true) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error("Could not link Google. Start again.", 409);
  }
}
