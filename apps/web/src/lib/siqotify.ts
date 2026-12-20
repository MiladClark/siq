import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { siqotifyProfiles } from "@/db/schema";
import type { Catalog, Song } from "@siq/shared/lib/channel-music";

export function musicConfigured() {
  return Boolean(process.env.SIQOTIFY_URL?.trim() && process.env.SIQOTIFY_API_KEY?.trim());
}

const id = z.coerce.number().int().positive().safe();
const artist = z.object({ id, name: z.string(), image_url: z.string().nullish() });
const track = z.object({
  id,
  title: z.string(),
  artist,
  cover_url: z.string().nullish(),
  duration_sec: z.coerce.number().nullish(),
  lyrics: z.string().nullish(),
  stream_url: z.string().nullish(),
  streams: z.array(z.object({ url: z.string() })).nullish(),
});

function link(value?: string | null) {
  if (!value) return "";
  try {
    const url = new URL(value, process.env.SIQOTIFY_URL);
    return (url.protocol === "https:" ||
      (url.protocol === "http:" && process.env.NODE_ENV !== "production")) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

async function request(path: string) {
  const result = await fetch(new URL("/api/v1/" + path, process.env.SIQOTIFY_URL), {
    headers: { Authorization: "Bearer " + process.env.SIQOTIFY_API_KEY!.trim() },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!result.ok) throw new Error("Catalog unavailable");
  return result.json();
}

function song(row: z.infer<typeof track>): Song {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist.name,
    artistId: row.artist.id,
    cover: link(row.cover_url),
    duration: Math.max(0, row.duration_sec || 0),
  };
}

export async function catalog(q: string, artistId?: number): Promise<Catalog> {
  const result = await request(
    artistId ? "artists/" + artistId : "search?limit=25&q=" + encodeURIComponent(q),
  );
  const data = z.object({ tracks: z.array(track), artists: z.array(artist).optional() }).parse(result);
  return {
    tracks: data.tracks.map(song),
    artists: (data.artists ?? []).map((a) => ({ id: a.id, name: a.name, image: link(a.image_url) })),
  };
}

export async function loadSong(trackId: number) {
  const data = track.parse(await request("tracks/" + trackId));
  const sources = [
    ...new Set([data.stream_url, ...(data.streams ?? []).map((x) => x.url)].map(link).filter(Boolean)),
  ];
  return { song: song(data), sources, lyrics: data.lyrics || "" };
}

export interface SiqordProvisionUser {
  id: string;
  username: string;
  displayName: string;
  email?: string | null;
  avatarUrl?: string | null;
}

const SYNC_STALE_MS = 24 * 60 * 60 * 1000;

/**
 * Ensures a Siqotify profile exists for the given Siqord user and best-effort
 * provisions/syncs it on the configured Siqotify server (`/api/v1/siqord/provision`).
 * Never throws user-facing errors when Siqotify is unconfigured or offline.
 */
export async function ensureSiqotifyProfile(user: SiqordProvisionUser) {
  if (!isDatabaseConfigured()) return null;
  await ensureAppSchema();
  const db = getDb();
  const externalId = `siqord:${user.id}`;
  const displayName = user.displayName || user.username;
  const avatarUrl = user.avatarUrl ?? null;

  await db
    .insert(siqotifyProfiles)
    .values({
      userId: user.id,
      externalId,
      displayName,
      avatarUrl,
    })
    .onConflictDoUpdate({
      target: siqotifyProfiles.userId,
      set: {
        displayName,
        avatarUrl,
      },
    });

  const [profile] = await db
    .select()
    .from(siqotifyProfiles)
    .where(eq(siqotifyProfiles.userId, user.id))
    .limit(1);

  if (!profile) return null;

  const isStale =
    !profile.remoteUserId ||
    !profile.syncedAt ||
    Date.now() - profile.syncedAt.getTime() > SYNC_STALE_MS;

  if (musicConfigured() && isStale) {
    try {
      const res = await fetch(new URL("/api/v1/siqord/provision", process.env.SIQOTIFY_URL), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + process.env.SIQOTIFY_API_KEY!.trim(),
        },
        body: JSON.stringify({
          externalId,
          username: user.username,
          displayName,
          email: user.email ?? null,
          avatarUrl,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as { userId?: string | number } | null;
        if (json?.userId !== undefined && json?.userId !== null && String(json.userId).trim()) {
          const now = new Date();
          const remoteUserId = String(json.userId).trim();
          const [updated] = await db
            .update(siqotifyProfiles)
            .set({ remoteUserId, syncedAt: now })
            .where(eq(siqotifyProfiles.userId, user.id))
            .returning();
          return updated ?? profile;
        }
      }
    } catch {
      // Best-effort remote sync; keep local profile working cleanly
    }
  }

  return profile;
}
