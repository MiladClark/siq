import { and, eq, desc } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { serverBans, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getServerMemberPermissions } from "@/lib/server-auth";
import { removeServerMember } from "@/lib/server-membership";

async function bans(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized." }, { status: 401 });
  const { id } = await context.params;
  const target = new URL(request.url).searchParams.get("userId");
  if (!z.string().uuid().safeParse(id).success ||
      (request.method !== "GET" && !z.string().uuid().safeParse(target).success)) {
    return Response.json({ error: "Invalid ID." }, { status: 400 });
  }
  if (request.method === "POST") return removeServerMember(id, user.id, target!, "ban");

  const { isMember, permissions } = await getServerMemberPermissions(id, user.id);
  if (!isMember || !permissions.banMembers) {
    return Response.json({ error: "Missing Ban Members permission." }, { status: 403 });
  }
  const db = getDb();
  if (request.method === "DELETE") {
    await db.delete(serverBans).where(and(eq(serverBans.serverId, id), eq(serverBans.userId, target!)));
    return Response.json({ ok: true });
  }
  const items = await db.select({ id: users.id, displayName: users.displayName, username: users.username })
    .from(serverBans).innerJoin(users, eq(serverBans.userId, users.id))
    .where(eq(serverBans.serverId, id)).orderBy(desc(serverBans.createdAt));
  return Response.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
}

export { bans as GET, bans as POST, bans as DELETE };
