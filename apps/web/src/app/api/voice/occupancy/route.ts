import { and, eq, inArray, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { musicSummaries } from "@/lib/music-summaries";
import { getDb, isDatabaseConfigured } from "@/db";
import { dmConversations, users } from "@/db/schema";
import { getCurrentUser, serializeUser } from "@/lib/auth";
import { fetchVoiceOccupancySnapshot } from "@/lib/livekit";
import { filterVoiceSnapshotForRooms, loadUserServers } from "@/lib/workspace-data";
import type { IncomingCallItem } from "@siq/shared/lib/types";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const snap = await fetchVoiceOccupancySnapshot();
  const incomingCalls: IncomingCallItem[] = [];
  const allowedRooms = new Set<string>();

  if (snap && isDatabaseConfigured()) {
    const allRoomNames = new Set([
      ...Object.keys(snap.occupancy),
      ...Object.keys(snap.roomCreatedAt),
    ]);
    const activeDmIds: string[] = [];
    let hasServerVoiceRooms = false;

    for (const roomName of allRoomNames) {
      if (roomName.startsWith("dm-")) {
        const convId = roomName.slice(3);
        if (UUID_RE.test(convId)) {
          activeDmIds.push(convId);
        }
      } else {
        hasServerVoiceRooms = true;
      }
    }

    try {
      const db = getDb();
      const [convRows, userServers] = await Promise.all([
        activeDmIds.length > 0
          ? db
              .select()
              .from(dmConversations)
              .where(
                and(
                  inArray(dmConversations.id, activeDmIds),
                  or(
                    eq(dmConversations.userAId, user.id),
                    eq(dmConversations.userBId, user.id)
                  )
                )
              )
          : Promise.resolve([]),
        hasServerVoiceRooms ? loadUserServers(user.id) : Promise.resolve([]),
      ]);

      for (const srv of userServers) {
        for (const ch of srv.channels) {
          if (ch.type === "voice") {
            allowedRooms.add(ch.slug);
          }
        }
      }

      for (const conv of convRows) {
        allowedRooms.add(`dm-${conv.id}`);
      }

      const incomingConvs = convRows.filter((conv) => {
        const occupants = snap.occupancy[`dm-${conv.id}`] ?? [];
        return occupants.length > 0 && !occupants.some((o) => o.identity === user.id);
      });

      if (incomingConvs.length > 0) {
        const peerIds = incomingConvs.map((c) =>
          c.userAId === user.id ? c.userBId : c.userAId
        );
        const peerRows = await db
          .select()
          .from(users)
          .where(inArray(users.id, peerIds));
        const peerMap = new Map(peerRows.map((u) => [u.id, serializeUser(u)]));

        for (const conv of incomingConvs) {
          const peerId = conv.userAId === user.id ? conv.userBId : conv.userAId;
          const caller = peerMap.get(peerId);
          const roomName = `dm-${conv.id}`;
          const callerOcc = (snap.occupancy[roomName] ?? []).find(
            (o) => o.identity === peerId
          );
          if (!caller || !callerOcc) continue;

          incomingCalls.push({
            dmConversationId: conv.id,
            roomName,
            caller,
            withVideo: Boolean(callerOcc.isCameraOn),
            startedAtMs:
              snap.roomCreatedAt[roomName] ?? callerOcc.joinedAt ?? Date.now(),
          });
        }
      }
    } catch (err) {
      console.warn("[voice/occupancy] room access lookup skipped:", err);
    }
  }

  const filtered = filterVoiceSnapshotForRooms(snap, allowedRooms);
  const rooms = Object.fromEntries(Object.entries(snap?.roomSids ?? {})
    .filter(([slug]) => filtered?.occupancy[slug]?.length && !slug.startsWith("dm-")));
  const music = await musicSummaries(rooms).catch(() => null);

  return NextResponse.json(
    {
      music,
      voiceOccupancy: filtered ? filtered.occupancy : null,
      voiceRoomCreatedAt: filtered ? filtered.roomCreatedAt : null,
      incomingCalls,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
