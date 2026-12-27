import { and, eq } from "drizzle-orm";
import { DataPacket_Kind } from "livekit-server-sdk";
import { z } from "zod";
import { getDb } from "@/db";
import { channels, channelMusic } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getServerMemberPermissions } from "@/lib/server-auth";
import { getRoomServiceClient, isLiveKitConfigured } from "@/lib/livekit";
import { loadSong, musicConfigured } from "@/lib/siqotify";
import { canUserAccessChannel } from "@siq/shared/lib/permissions";
import {
  expireMusic,
  initialMusic,
  MusicError,
  remember,
  transition,
  type Entry,
} from "@siq/shared/lib/channel-music";

const commandSchema = z.union([
  z.object({ action: z.literal("port"), track: z.number().int().positive().safe(), seconds: z.number().finite().min(0).max(86400) }),
  z.object({ action: z.enum(["enqueue", "play"]), track: z.number().int().positive().safe() }),
  z.object({ action: z.enum(["remove", "up", "down", "select"]), key: z.string().uuid() }),
  z.object({ action: z.literal("seek"), seconds: z.number().finite().min(0).max(86400) }),
  z.object({ action: z.literal("repeat"), mode: z.enum(["off", "one", "all"]) }),
  z.object({ action: z.enum(["pause", "resume", "shuffle", "next", "previous", "ended", "stop"]) }),
]);
const mutation = z.object({ revision: z.number().int().nonnegative(), command: commandSchema });

function fail(error: string, status: number) {
  return Response.json({ error }, { status });
}

async function session(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return fail("Sign in to listen.", 401);
    if (!musicConfigured() || !isLiveKitConfigured()) return fail("Siqotify is not connected.", 503);
    const params = new URL(req.url).searchParams;
    const id = z.string().uuid().safeParse(params.get("channel"));
    if (!id.success) return fail("Choose a voice channel.", 400);
    const db = getDb();
    const [channel] = await db.select().from(channels).where(eq(channels.id, id.data));
    if (!channel?.serverId || channel.type !== "voice") return fail("Voice channel not found.", 404);
    const { permissions, isMember, assignedRoleIds } = await getServerMemberPermissions(
      channel.serverId,
      user.id,
    );
    if (
      !isMember ||
      !permissions.connectVoice ||
      !canUserAccessChannel({ channel, permissions, assignedRoleIds })
    )
      return fail("No channel access.", 403);

    const service = getRoomServiceClient();
    const [[room], participants, [row]] = await Promise.all([
      service.listRooms([channel.slug]),
      service.listParticipants(channel.slug),
      db.select().from(channelMusic).where(eq(channelMusic.channelId, channel.id)),
    ]);
    if (!room || !participants.some((p) => p.identity === user.id))
      return fail("Join the voice channel first.", 403);

    const sameRoom = row?.roomSid === room.sid;
    let state = sameRoom ? row.state : initialMusic(row ? remember(row.state) : []);
    const fresh = expireMusic(state, Date.now());
    const expired = fresh !== state;
    state = fresh;
    let revision = row?.revision ?? 0;
    const hostLeft = Boolean(state.current && !participants.some((p) => p.identity === state.owner));
    if (hostLeft) {
      participants.sort(
        (a, b) => Number(a.joinedAt) - Number(b.joinedAt) || a.identity.localeCompare(b.identity),
      );
      state = { ...state, owner: participants[0].identity };
    }
    const canManage = () => user.id === state.owner;
    const canDisconnect = () => canManage() || permissions.kickMembers;
    let startedSources: string[] | undefined;
    if (req.method === "POST" && !expired) {
      if (!req.headers.get("content-type")?.startsWith("application/json"))
        return fail("Expected JSON.", 415);
      const parsed = mutation.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return fail("Invalid playback command.", 400);
      if (parsed.data.revision !== revision) return fail("The queue changed. Try again.", 409);
      const { command } = parsed.data;
      let entry: Entry | undefined;
      if ("track" in command) {
        if (command.action === "play" && state.current && !state.finished && !canManage())
          return fail("Only a host can replace this track.", 403);
        if (command.action === "port" && state.current && !state.finished)
          return fail("This channel is already playing music.", 422);
        const result = await loadSong(command.track);
        if (!state.current || state.finished || command.action === "play") startedSources = result.sources;
        if (!result.sources.length) return fail("This song has no playable stream.", 422);
        entry = { ...result.song, by: user.displayName, key: crypto.randomUUID() };
      }
      state = transition(state, command, { now: Date.now(), user: user.id, manage: canManage() || (command.action === "stop" && canDisconnect()), entry });
    }

    // Compare-and-swap works on Neon HTTP and PostgreSQL. Stale end events cannot skip a second song.
    if (req.method === "POST" || expired) {
      const values = { roomSid: room.sid, revision: revision + 1, state };
      const saved = row
        ? await db
            .update(channelMusic)
            .set(values)
            .where(and(eq(channelMusic.channelId, channel.id), eq(channelMusic.revision, revision)))
            .returning()
        : await db
            .insert(channelMusic)
            .values({ channelId: channel.id, ...values })
            .onConflictDoNothing()
            .returning();
      if (!saved.length) return fail("The queue changed. Try again.", 409);
      revision++;
      const bytes = new TextEncoder().encode(
        JSON.stringify({ type: "siq-music", channelId: channel.id }),
      );
      await service.sendData(channel.slug, bytes, DataPacket_Kind.RELIABLE).catch(() => undefined);
    }
    if (expired && req.method === "POST") return fail("Playback expired. Try again.", 409);
    // Clients reuse their current stream during pause, seek, and queue edits.
    const sources =
      state.current && state.current.key !== params.get("loaded")
        ? (startedSources ??
          (await loadSong(state.current.id)
            .then((t) => t.sources)
            .catch(() => [])))
        : [];
    return Response.json(
      { ...state, revision, sources, manage: canManage(), canDisconnect: canDisconnect(), room: channel.id, serverTime: Date.now() },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    if (e instanceof MusicError) return fail(e.message, 422);
    return fail("Cannot sync channel music. Try again.", 503);
  }
}

export { session as GET, session as POST };
