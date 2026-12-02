import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { dmConversations } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";

/**
 * Deletes a direct conversation for the current user only: it leaves their list
 * and its history stays hidden for them. The other person keeps their copy, and a
 * new message brings the conversation back (starting from that message).
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await params;
  const db = getDb();
  const [conv] = await db.select().from(dmConversations).where(eq(dmConversations.id, id)).limit(1);
  if (!conv || (conv.userAId !== user.id && conv.userBId !== user.id)) {
    return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  }

  const now = new Date();
  await db
    .update(dmConversations)
    .set(conv.userAId === user.id ? { userAClearedAt: now } : { userBClearedAt: now })
    .where(eq(dmConversations.id, id));

  return NextResponse.json({ ok: true });
}
