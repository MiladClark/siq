import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { channels, serverBans } from "@/db/schema";
import { getRoomServiceClient, isLiveKitConfigured } from "@/lib/livekit";
import { getServerMemberPermissions } from "@/lib/server-auth";

// Both invite entry points must enforce bans and count only successful joins.
export async function joinWithInvite(serverId: string, userId: string, inviteId: string) {
  const db = getDb();
  const result = await db.execute(sql`
    WITH joined AS (
      INSERT INTO server_members (server_id, user_id)
      SELECT ${serverId}::uuid, ${userId}::uuid
      WHERE NOT EXISTS (
        SELECT 1 FROM server_bans WHERE server_id = ${serverId} AND user_id = ${userId}
      )
      ON CONFLICT (server_id, user_id) DO NOTHING
      RETURNING id
    )
    UPDATE invite_codes SET uses_count = uses_count + 1
    WHERE id = ${inviteId} AND EXISTS (SELECT 1 FROM joined)
    RETURNING id
  `);
  if (result.rows.length) return "joined";
  const [ban] = await db.select({ id: serverBans.id }).from(serverBans)
    .where(and(eq(serverBans.serverId, serverId), eq(serverBans.userId, userId)));
  return ban ? "banned" : "member";
}

export async function removeServerMember(serverId: string, actor: string, target: string, action: "kick" | "ban") {
  const { isMember, permissions } = await getServerMemberPermissions(serverId, actor);
  if (!isMember || !(action === "ban" ? permissions.banMembers : permissions.kickMembers)) {
    return Response.json({ error: "Missing moderation permission." }, { status: 403 });
  }
  if (actor === target) return Response.json({ error: "You cannot remove yourself." }, { status: 400 });
  const db = getDb();
  // A single statement also works on Neon HTTP. Never remove an owner or leave stale role assignments.
  const removed = await db.execute(sql`
    WITH removed AS (
      DELETE FROM server_members m USING servers s
      WHERE m.server_id = s.id AND s.id = ${serverId} AND m.user_id = ${target}
        AND s.owner_id IS DISTINCT FROM m.user_id
      RETURNING m.server_id, m.user_id
    ), cleared AS (
      DELETE FROM member_roles r USING removed m
      WHERE r.server_id = m.server_id AND r.user_id = m.user_id
    ), blocked AS (
      INSERT INTO server_bans (server_id, user_id)
      SELECT server_id, user_id FROM removed WHERE ${action === "ban"}::boolean
      ON CONFLICT DO NOTHING
    )
    SELECT user_id FROM removed
  `);
  if (!removed.rows.length) return Response.json({ error: "Member not found or protected owner." }, { status: 403 });

  let voicePending = false;
  if (isLiveKitConfigured()) {
    try {
      const rooms = await db.select({ slug: channels.slug }).from(channels)
        .where(and(eq(channels.serverId, serverId), eq(channels.type, "voice")));
      if (rooms.length) {
        const service = getRoomServiceClient();
        const live = await service.listRooms(rooms.map(r => r.slug));
        await Promise.all(live.map(async room => {
          if ((await service.listParticipants(room.name)).some(p => p.identity === target)) {
            await service.removeParticipant(room.name, target);
          }
        }));
      }
    } catch {
      voicePending = true;
    }
  }
  return Response.json({ ok: true, userId: target, voicePending });
}
