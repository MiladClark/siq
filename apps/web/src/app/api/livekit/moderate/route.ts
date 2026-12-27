import { and, eq } from "drizzle-orm";
import { DataPacket_Kind } from "livekit-server-sdk";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { channels } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getRoomServiceClient, isLiveKitConfigured } from "@/lib/livekit";
import { getServerMemberPermissions } from "@/lib/server-auth";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!isLiveKitConfigured()) {
    return NextResponse.json({ error: "LiveKit is not configured." }, { status: 503 });
  }

  try {
    const body = (await request.json()) as {
      action?: "kick" | "mute" | "move";
      roomName?: string;
      targetIdentity?: string;
      /** "move": the voice channel to send them to */
      targetChannelId?: string;
    };

    if (!body.action || !body.roomName || !body.targetIdentity) {
      return NextResponse.json(
        { error: "action, roomName, and targetIdentity are required." },
        { status: 400 }
      );
    }

    // Check server-level permissions if this room belongs to a server voice channel
    const db = getDb();
    const [ch] = await db
      .select({ serverId: channels.serverId })
      .from(channels)
      .where(eq(channels.slug, body.roomName))
      .limit(1);

    let allowed = false;
    if (ch?.serverId) {
      const { isMember, permissions } = await getServerMemberPermissions(
        ch.serverId,
        user.id
      );
      const target = await getServerMemberPermissions(ch.serverId, body.targetIdentity);
      if (isMember && target.isMember && !target.isOwner && user.id !== body.targetIdentity) {
        allowed =
          (body.action === "kick"
            ? permissions.kickMembers
            : body.action === "move"
              ? permissions.moveMembers
              : permissions.muteMembers);
      }
    }

    if (!allowed) {
      return NextResponse.json(
        { error: "You do not have permission to moderate voice participants." },
        { status: 403 }
      );
    }

    const client = getRoomServiceClient();

    if (body.action === "move") {
      if (!body.targetChannelId || !ch?.serverId) {
        return NextResponse.json({ error: "Pick a voice channel in this server." }, { status: 400 });
      }
      const [target] = await db
        .select({ id: channels.id, name: channels.name, slug: channels.slug, type: channels.type })
        .from(channels)
        .where(and(eq(channels.id, body.targetChannelId), eq(channels.serverId, ch.serverId)))
        .limit(1);
      if (!target || target.type !== "voice") {
        return NextResponse.json({ error: "That voice channel isn't in this server." }, { status: 400 });
      }
      if (target.slug === body.roomName) {
        return NextResponse.json({ ok: true, action: "move", unchanged: true });
      }
      // Make sure they are still in the room, then tell their client to switch channels.
      await client.getParticipant(body.roomName, body.targetIdentity);
      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "siq-move",
          channelId: target.id,
          serverId: ch.serverId,
          channelName: target.name,
          byDisplayName: user.displayName,
        })
      );
      await client.sendData(body.roomName, payload, DataPacket_Kind.RELIABLE, {
        destinationIdentities: [body.targetIdentity],
      });
      return NextResponse.json({ ok: true, action: "move" });
    }

    if (body.action === "kick") {
      await client.removeParticipant(body.roomName, body.targetIdentity);
      return NextResponse.json({ ok: true, action: "kick" });
    }

    if (body.action === "mute") {
      const participant = await client.getParticipant(body.roomName, body.targetIdentity);
      const audioTracks = participant.tracks.filter((t) => t.type === 0); // TrackType.AUDIO = 0
      await Promise.all(
        audioTracks.map((t) =>
          client.mutePublishedTrack(body.roomName!, body.targetIdentity!, t.sid, true)
        )
      );
      return NextResponse.json({ ok: true, action: "mute", mutedCount: audioTracks.length });
    }

    return NextResponse.json({ error: "Unsupported moderation action." }, { status: 400 });
  } catch (error) {
    console.error("[livekit/moderate POST]", error);
    return NextResponse.json(
      { error: "Moderation action failed. Participant may have already left." },
      { status: 500 }
    );
  }
}
