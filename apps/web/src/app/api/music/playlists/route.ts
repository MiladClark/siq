import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { siqotifyPlaylists, siqotifyPlaylistTracks } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { loadUserPlaylists } from "@/lib/music-playlists";

export const dynamic = "force-dynamic";

const trackSchema = z.object({
  id: z.coerce.number().int().positive(),
  title: z.string().trim().min(1).max(200),
  artist: z.string().trim().min(1).max(200),
  artistId: z.coerce.number().int().nonnegative().optional().default(0),
  cover: z.string().max(1024).optional().default(""),
  duration: z.coerce.number().min(0).max(86400).optional().default(0),
});

const createPlaylistSchema = z.object({
  title: z.string().trim().min(1, "Playlist title is required.").max(80),
  track: trackSchema.optional(),
});

const patchPlaylistSchema = z.discriminatedUnion("action", [
  z.object({
    playlistId: z.string().uuid(),
    action: z.literal("add"),
    track: trackSchema,
  }),
  z.object({
    playlistId: z.string().uuid(),
    action: z.literal("remove"),
    trackId: z.coerce.number().int().positive(),
  }),
  z.object({
    playlistId: z.string().uuid(),
    action: z.literal("rename"),
    title: z.string().trim().min(1).max(80),
  }),
]);

export async function GET() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ playlists: [] }, { headers: { "Cache-Control": "no-store" } });
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  try {
    await ensureAppSchema();
    const playlists = await loadUserPlaylists(user.id);
    return NextResponse.json({ playlists }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[music/playlists GET]", error);
    return NextResponse.json({ error: "Failed to load playlists." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  try {
    const body = await request.json().catch(() => null);
    const parsed = createPlaylistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid playlist." },
        { status: 400 }
      );
    }

    await ensureAppSchema();
    const db = getDb();

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(siqotifyPlaylists)
      .where(eq(siqotifyPlaylists.userId, user.id));

    if (total >= 50) {
      return NextResponse.json({ error: "Playlist limit reached (50)." }, { status: 422 });
    }

    const [created] = await db
      .insert(siqotifyPlaylists)
      .values({ userId: user.id, title: parsed.data.title })
      .returning();

    if (created && parsed.data.track) {
      await db
        .insert(siqotifyPlaylistTracks)
        .values({
          playlistId: created.id,
          trackId: parsed.data.track.id,
          title: parsed.data.track.title,
          artist: parsed.data.track.artist,
          artistId: parsed.data.track.artistId || null,
          cover: parsed.data.track.cover || null,
          duration: Math.round(parsed.data.track.duration || 0),
          position: 0,
        })
        .onConflictDoNothing();
    }

    const playlists = await loadUserPlaylists(user.id);
    return NextResponse.json(
      { id: created?.id ?? null, playlists },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[music/playlists POST]", error);
    return NextResponse.json({ error: "Failed to create playlist." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  try {
    const body = await request.json().catch(() => null);
    const parsed = patchPlaylistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid playlist update." }, { status: 400 });
    }

    await ensureAppSchema();
    const db = getDb();

    const [owned] = await db
      .select({ id: siqotifyPlaylists.id })
      .from(siqotifyPlaylists)
      .where(and(eq(siqotifyPlaylists.id, parsed.data.playlistId), eq(siqotifyPlaylists.userId, user.id)))
      .limit(1);

    if (!owned) {
      return NextResponse.json({ error: "Playlist not found." }, { status: 404 });
    }

    if (parsed.data.action === "add") {
      const [{ maxPos }] = await db
        .select({ maxPos: sql<number>`coalesce(max(${siqotifyPlaylistTracks.position}), -1)::int` })
        .from(siqotifyPlaylistTracks)
        .where(eq(siqotifyPlaylistTracks.playlistId, owned.id));

      await db
        .insert(siqotifyPlaylistTracks)
        .values({
          playlistId: owned.id,
          trackId: parsed.data.track.id,
          title: parsed.data.track.title,
          artist: parsed.data.track.artist,
          artistId: parsed.data.track.artistId || null,
          cover: parsed.data.track.cover || null,
          duration: Math.round(parsed.data.track.duration || 0),
          position: maxPos + 1,
        })
        .onConflictDoNothing();
    } else if (parsed.data.action === "remove") {
      await db
        .delete(siqotifyPlaylistTracks)
        .where(
          and(
            eq(siqotifyPlaylistTracks.playlistId, owned.id),
            eq(siqotifyPlaylistTracks.trackId, parsed.data.trackId)
          )
        );
    } else if (parsed.data.action === "rename") {
      await db
        .update(siqotifyPlaylists)
        .set({ title: parsed.data.title, updatedAt: new Date() })
        .where(eq(siqotifyPlaylists.id, owned.id));
    }

    await db
      .update(siqotifyPlaylists)
      .set({ updatedAt: new Date() })
      .where(eq(siqotifyPlaylists.id, owned.id));

    const playlists = await loadUserPlaylists(user.id);
    return NextResponse.json({ playlists }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[music/playlists PATCH]", error);
    return NextResponse.json({ error: "Failed to update playlist." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid playlist id." }, { status: 400 });
  }

  try {
    await ensureAppSchema();
    const db = getDb();
    await db
      .delete(siqotifyPlaylists)
      .where(and(eq(siqotifyPlaylists.id, id), eq(siqotifyPlaylists.userId, user.id)));

    const playlists = await loadUserPlaylists(user.id);
    return NextResponse.json({ playlists }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[music/playlists DELETE]", error);
    return NextResponse.json({ error: "Failed to delete playlist." }, { status: 500 });
  }
}
