import { z } from "zod";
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
