import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { serverMembers, soundboardSounds } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string; soundId: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false }, { status: 200 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id: serverId, soundId } = await context.params;
  await ensureAppSchema();
  const db = getDb();

  const [mem] = await db
    .select({ id: serverMembers.id })
    .from(serverMembers)
    .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, user.id)))
    .limit(1);
  if (!mem) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  await db
    .update(soundboardSounds)
    .set({ playCount: sql`${soundboardSounds.playCount} + 1` })
    .where(and(eq(soundboardSounds.id, soundId), eq(soundboardSounds.serverId, serverId)));

  return NextResponse.json({ ok: true });
}
