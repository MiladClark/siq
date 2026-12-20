import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { siqotifyPlaylists, siqotifyPlaylistTracks } from "@/db/schema";

export interface SerializedMusicPlaylist {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  tracks: Array<{
    id: number;
    title: string;
    artist: string;
    artistId: number;
    cover: string;
    duration: number;
  }>;
}

export async function loadUserPlaylists(userId: string): Promise<SerializedMusicPlaylist[]> {
  const db = getDb();
  const playlists = await db
    .select()
    .from(siqotifyPlaylists)
    .where(eq(siqotifyPlaylists.userId, userId))
    .orderBy(desc(siqotifyPlaylists.updatedAt));

  if (playlists.length === 0) return [];

  const tracks = await db
    .select()
    .from(siqotifyPlaylistTracks)
    .where(
      inArray(
        siqotifyPlaylistTracks.playlistId,
        playlists.map((p) => p.id)
      )
    )
    .orderBy(asc(siqotifyPlaylistTracks.position), asc(siqotifyPlaylistTracks.addedAt));

  const byPlaylist = new Map<string, SerializedMusicPlaylist["tracks"]>();
  for (const t of tracks) {
    const list = byPlaylist.get(t.playlistId) ?? [];
    list.push({
      id: t.trackId,
      title: t.title,
      artist: t.artist,
      artistId: t.artistId ?? 0,
      cover: t.cover ?? "",
      duration: t.duration,
    });
    byPlaylist.set(t.playlistId, list);
  }

  return playlists.map((p) => ({
    id: p.id,
    title: p.title,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    tracks: byPlaylist.get(p.id) ?? [],
  }));
}
