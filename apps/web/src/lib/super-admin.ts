import { isCustomServerRole } from "@siq/shared/lib/permissions";
import { asc, count, desc, gte, isNotNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import {
  channels,
  dmConversations,
  inviteCodes,
  memberRoles,
  messages,
  roles,
  serverMembers,
  servers,
  users,
} from "@/db/schema";
import { getCurrentUser, NO_PASSWORD } from "@/lib/auth";
import { fetchVoiceOccupancySnapshot, isLiveKitConfigured } from "@/lib/livekit";
import type {
  AdminActivityEvent,
  AdminActorSummary,
  AdminDashboardSnapshot,
  AdminInviteRow,
  AdminInviteStatus,
  AdminRoleTag,
  AdminServerChannelRow,
  AdminServerMemberRow,
  AdminServerRow,
  AdminUserMembership,
  AdminUserRow,
} from "@siq/shared/lib/admin-types";
import type { PrivateUser } from "@siq/shared/lib/types";

const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export function isSuperAdmin(user: Pick<PrivateUser, "role"> | null | undefined): boolean {
  return Boolean(user && user.role === "admin");
}

export type SuperAdminApiGate =
  | { ok: true; user: PrivateUser }
  | { ok: false; response: NextResponse };

export async function requireSuperAdminApi(): Promise<SuperAdminApiGate> {
  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Database is not configured." },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  if (!isSuperAdmin(user)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  return { ok: true, user };
}

function computeInviteStatus(
  invite: { revoked: boolean; expiresAt: Date | null; usesCount: number; maxUses: number },
  nowMs: number
): AdminInviteStatus {
  if (invite.revoked) return "revoked";
  if (invite.expiresAt && invite.expiresAt.getTime() <= nowMs) return "expired";
  if (invite.usesCount >= invite.maxUses) return "exhausted";
  return "active";
}

export async function loadSuperAdminSnapshot(
  currentAdmin: PrivateUser
): Promise<AdminDashboardSnapshot> {
  await ensureAppSchema();
  const db = getDb();
  const nowMs = Date.now();
  const cutoff24h = new Date(nowMs - DAY_MS);
  const cutoff7dMs = nowMs - WEEK_MS;

  const [
    userRows,
    serverRows,
    membershipRows,
    roleRows,
    memberRoleRows,
    channelRows,
    inviteRows,
    channelMsgStats,
    authorMsgStats,
    totalMsgRes,
    msg24hRes,
    totalDmRes,
    voiceSnapshot,
  ] = await Promise.all([
    db.select().from(users).orderBy(desc(users.createdAt)),
    db.select().from(servers).orderBy(desc(servers.createdAt)),
    db.select().from(serverMembers).orderBy(desc(serverMembers.joinedAt)),
    db.select().from(roles).orderBy(desc(roles.position), asc(roles.createdAt)),
    db.select().from(memberRoles),
    db.select().from(channels).orderBy(asc(channels.type), asc(channels.position), asc(channels.createdAt)),
    db.select().from(inviteCodes).orderBy(desc(inviteCodes.createdAt)),
    db
      .select({
        channelId: messages.channelId,
        total: count(),
        lastMessageAt: sql<Date | null>`max(${messages.createdAt})`,
      })
      .from(messages)
      .where(isNotNull(messages.channelId))
      .groupBy(messages.channelId),
    db
      .select({
        authorId: messages.authorId,
        total: count(),
      })
      .from(messages)
      .groupBy(messages.authorId),
    db.select({ total: count() }).from(messages),
    db
      .select({ total: count() })
      .from(messages)
      .where(gte(messages.createdAt, cutoff24h)),
    db.select({ total: count() }).from(dmConversations),
    isLiveKitConfigured()
      ? fetchVoiceOccupancySnapshot().catch(() => ({ occupancy: {}, roomCreatedAt: {} }))
      : Promise.resolve({ occupancy: {} as Record<string, unknown[]>, roomCreatedAt: {} }),
  ]);

  const userById = new Map(userRows.map((u) => [u.id, u]));
  const serverById = new Map(serverRows.map((s) => [s.id, s]));
  const roleById = new Map(roleRows.map((r) => [r.id, r]));

  const isUserOnline = (u: typeof users.$inferSelect): boolean => {
    if (u.presenceStatus === "invisible") return false;
    return nowMs - u.lastSeenAt.getTime() <= ONLINE_WINDOW_MS;
  };

  const toActor = (u: typeof users.$inferSelect): AdminActorSummary => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
    avatarUrl: u.avatarUrl,
  });

  // Channel message stats
  const channelMsgCountMap = new Map<string, number>();
  const channelLastMsgMap = new Map<string, number>();
  for (const row of channelMsgStats) {
    if (!row.channelId) continue;
    channelMsgCountMap.set(row.channelId, Number(row.total) || 0);
    if (row.lastMessageAt) {
      const ts =
        row.lastMessageAt instanceof Date
          ? row.lastMessageAt.getTime()
          : new Date(row.lastMessageAt).getTime();
      if (!Number.isNaN(ts)) {
        channelLastMsgMap.set(row.channelId, ts);
      }
    }
  }

  // Author message counts
  const authorMsgCountMap = new Map<string, number>();
  for (const row of authorMsgStats) {
    authorMsgCountMap.set(row.authorId, Number(row.total) || 0);
  }

  // Member roles keyed by `${serverId}:${userId}`
  const assignedRolesMap = new Map<string, AdminRoleTag[]>();
  for (const mr of memberRoleRows) {
    const role = roleById.get(mr.roleId);
    if (!role || !isCustomServerRole(role)) continue;
    const key = `${mr.serverId}:${mr.userId}`;
    const list = assignedRolesMap.get(key) ?? [];
    list.push({
      id: role.id,
      name: role.name,
      color: role.color,
    });
    assignedRolesMap.set(key, list);
  }

  // LiveKit occupancy by channel slug
  const voiceCountBySlug = new Map<string, number>();
  let liveVoiceUsers = 0;
  for (const [slug, participants] of Object.entries(voiceSnapshot?.occupancy ?? {})) {
    const n = Array.isArray(participants) ? participants.length : 0;
    voiceCountBySlug.set(slug, n);
    liveVoiceUsers += n;
  }

  // Invites list + grouped by server
  const invitesByServer = new Map<string, AdminInviteRow[]>();
  const allInvites: AdminInviteRow[] = inviteRows.map((inv) => {
    const srv = inv.serverId ? serverById.get(inv.serverId) : undefined;
    const creator = inv.createdById ? userById.get(inv.createdById) : undefined;
    const row: AdminInviteRow = {
      id: inv.id,
      code: inv.code,
      serverId: inv.serverId,
      serverName: srv?.name ?? null,
      serverTag: srv?.tag ?? null,
      createdBy: creator ? toActor(creator) : null,
      maxUses: inv.maxUses,
      usesCount: inv.usesCount,
      expiresAt: inv.expiresAt ? inv.expiresAt.toISOString() : null,
      revoked: inv.revoked,
      createdAt: inv.createdAt.toISOString(),
      status: computeInviteStatus(inv, nowMs),
    };
    if (inv.serverId) {
      const arr = invitesByServer.get(inv.serverId) ?? [];
      arr.push(row);
      invitesByServer.set(inv.serverId, arr);
    }
    return row;
  });

  // Channels grouped by server
  const channelsByServer = new Map<string, AdminServerChannelRow[]>();
  const serverLastActivityMap = new Map<string, number>();
  const serverMsgTotalMap = new Map<string, number>();
  const serverVoiceTotalMap = new Map<string, number>();

  for (const ch of channelRows) {
    const msgCount = channelMsgCountMap.get(ch.id) ?? 0;
    const liveCount = ch.type === "voice" ? voiceCountBySlug.get(ch.slug) ?? 0 : 0;
    const row: AdminServerChannelRow = {
      id: ch.id,
      name: ch.name,
      slug: ch.slug,
      type: ch.type,
      isPrivate: Boolean(ch.isPrivate),
      messageCount: msgCount,
      liveVoiceCount: liveCount,
      createdAt: ch.createdAt.toISOString(),
    };
    if (ch.serverId) {
      const list = channelsByServer.get(ch.serverId) ?? [];
      list.push(row);
      channelsByServer.set(ch.serverId, list);
      serverMsgTotalMap.set(ch.serverId, (serverMsgTotalMap.get(ch.serverId) ?? 0) + msgCount);
      serverVoiceTotalMap.set(ch.serverId, (serverVoiceTotalMap.get(ch.serverId) ?? 0) + liveCount);

      const chLast = channelLastMsgMap.get(ch.id);
      if (chLast) {
        const prev = serverLastActivityMap.get(ch.serverId) ?? 0;
        if (chLast > prev) serverLastActivityMap.set(ch.serverId, chLast);
      }
    }
  }

  // Memberships grouped by server and by user
  const membersByServer = new Map<string, AdminServerMemberRow[]>();
  const membershipsByUser = new Map<string, AdminUserMembership[]>();

  for (const mem of membershipRows) {
    const u = userById.get(mem.userId);
    const srv = serverById.get(mem.serverId);
    if (!u || !srv) continue;

    const isOwner = srv.ownerId === u.id;
    const roleTags = assignedRolesMap.get(`${srv.id}:${u.id}`) ?? [];
    const online = isUserOnline(u);

    const serverMemberRow: AdminServerMemberRow = {
      userId: u.id,
      username: u.username,
      displayName: u.displayName,
      email: u.email ?? null,
      avatarColor: u.avatarColor,
      avatarUrl: u.avatarUrl,
      globalRole: u.role,
      presenceStatus: u.presenceStatus ?? "online",
      lastSeenAt: u.lastSeenAt.toISOString(),
      isOnline: online,
      nickname: mem.nickname ?? null,
      joinedAt: mem.joinedAt.toISOString(),
      isOwner,
      roles: roleTags,
    };
    const srvMembers = membersByServer.get(srv.id) ?? [];
    srvMembers.push(serverMemberRow);
    membersByServer.set(srv.id, srvMembers);

    const userMem: AdminUserMembership = {
      serverId: srv.id,
      serverName: srv.name,
      serverTag: srv.tag ?? null,
      serverAccentColor: srv.accentColor,
      serverIconUrl: srv.iconUrl,
      joinedAt: mem.joinedAt.toISOString(),
      nickname: mem.nickname ?? null,
      isOwner,
      roles: roleTags,
    };
    const uMems = membershipsByUser.get(u.id) ?? [];
    uMems.push(userMem);
    membershipsByUser.set(u.id, uMems);
  }

  // Owned server count per user
  const ownedServerCountByUser = new Map<string, number>();
  for (const srv of serverRows) {
    if (srv.ownerId) {
      ownedServerCountByUser.set(
        srv.ownerId,
        (ownedServerCountByUser.get(srv.ownerId) ?? 0) + 1
      );
    }
  }

  // Assemble Server rows
  const adminServers: AdminServerRow[] = serverRows.map((srv) => {
    const srvMembers = membersByServer.get(srv.id) ?? [];
    const srvChannels = channelsByServer.get(srv.id) ?? [];
    const srvInvites = invitesByServer.get(srv.id) ?? [];
    const ownerRow = srv.ownerId ? userById.get(srv.ownerId) : undefined;
    const lastTs = serverLastActivityMap.get(srv.id);

    // Sort members: owner first, then online, then newest joined
    srvMembers.sort((a, b) => {
      if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime();
    });

    return {
      id: srv.id,
      name: srv.name,
      tag: srv.tag ?? null,
      iconUrl: srv.iconUrl,
      bannerUrl: srv.bannerUrl,
      accentColor: srv.accentColor,
      isDefault: srv.isDefault,
      createdAt: srv.createdAt.toISOString(),
      owner: ownerRow ? toActor(ownerRow) : null,
      memberCount: srvMembers.length,
      onlineMemberCount: srvMembers.filter((m) => m.isOnline).length,
      textChannelCount: srvChannels.filter((c) => c.type === "text").length,
      voiceChannelCount: srvChannels.filter((c) => c.type === "voice").length,
      messageCount: serverMsgTotalMap.get(srv.id) ?? 0,
      liveVoiceCount: serverVoiceTotalMap.get(srv.id) ?? 0,
      activeInviteCount: srvInvites.filter((i) => i.status === "active").length,
      lastActivityAt: lastTs ? new Date(lastTs).toISOString() : null,
      members: srvMembers,
      channels: srvChannels,
      invites: srvInvites,
    };
  });

  // Assemble User rows
  const adminUsers: AdminUserRow[] = userRows.map((u) => {
    const mems = membershipsByUser.get(u.id) ?? [];
    return {
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      email: u.email ?? null,
      avatarColor: u.avatarColor,
      avatarUrl: u.avatarUrl,
      role: u.role,
      presenceStatus: u.presenceStatus ?? "online",
      customActivity: u.customActivity ?? null,
      googleLinked: Boolean(u.googleSub),
      hasPassword: u.passwordHash !== NO_PASSWORD,
      lastSeenAt: u.lastSeenAt.toISOString(),
      createdAt: u.createdAt.toISOString(),
      isOnline: isUserOnline(u),
      ownedServerCount: ownedServerCountByUser.get(u.id) ?? 0,
      joinedServerCount: mems.length,
      messageCount: authorMsgCountMap.get(u.id) ?? 0,
      memberships: mems,
    };
  });

  // Build unified activity timeline (signups + server creations + server joins)
  const activity: AdminActivityEvent[] = [];

  for (const u of userRows) {
    activity.push({
      id: `reg:${u.id}`,
      type: "user_registered",
      timestamp: u.createdAt.toISOString(),
      actor: toActor(u),
    });
  }

  for (const srv of serverRows) {
    const owner = srv.ownerId ? userById.get(srv.ownerId) : undefined;
    if (!owner) continue;
    activity.push({
      id: `srv:${srv.id}`,
      type: "server_created",
      timestamp: srv.createdAt.toISOString(),
      actor: toActor(owner),
      server: {
        id: srv.id,
        name: srv.name,
        tag: srv.tag ?? null,
        accentColor: srv.accentColor,
        iconUrl: srv.iconUrl,
      },
    });
  }

  for (const mem of membershipRows) {
    const u = userById.get(mem.userId);
    const srv = serverById.get(mem.serverId);
    if (!u || !srv) continue;
    // Skip redundant join event for the owner at server creation time
    if (
      srv.ownerId === u.id &&
      Math.abs(mem.joinedAt.getTime() - srv.createdAt.getTime()) < 10_000
    ) {
      continue;
    }
    activity.push({
      id: `join:${mem.id}`,
      type: "member_joined",
      timestamp: mem.joinedAt.toISOString(),
      actor: toActor(u),
      server: {
        id: srv.id,
        name: srv.name,
        tag: srv.tag ?? null,
        accentColor: srv.accentColor,
        iconUrl: srv.iconUrl,
      },
    });
  }

  activity.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const stats = {
    totalUsers: userRows.length,
    onlineUsers: adminUsers.filter((u) => u.isOnline).length,
    googleUsers: userRows.filter((u) => Boolean(u.googleSub)).length,
    usersLast7d: userRows.filter((u) => u.createdAt.getTime() >= cutoff7dMs).length,
    totalServers: serverRows.length,
    serversLast7d: serverRows.filter((s) => s.createdAt.getTime() >= cutoff7dMs).length,
    totalMemberships: membershipRows.length,
    totalChannels: channelRows.length,
    textChannels: channelRows.filter((c) => c.type === "text").length,
    voiceChannels: channelRows.filter((c) => c.type === "voice").length,
    totalMessages: Number(totalMsgRes[0]?.total ?? 0),
    messagesLast24h: Number(msg24hRes[0]?.total ?? 0),
    totalDms: Number(totalDmRes[0]?.total ?? 0),
    activeInvites: allInvites.filter((i) => i.status === "active").length,
    liveVoiceUsers,
  };

  return {
    generatedAt: new Date(nowMs).toISOString(),
    currentAdmin: {
      id: currentAdmin.id,
      username: currentAdmin.username,
      displayName: currentAdmin.displayName,
      email: currentAdmin.email,
      avatarColor: currentAdmin.avatarColor,
      avatarUrl: currentAdmin.avatarUrl,
    },
    stats,
    servers: adminServers,
    users: adminUsers,
    invites: allInvites,
    recentActivity: activity.slice(0, 80),
  };
}
