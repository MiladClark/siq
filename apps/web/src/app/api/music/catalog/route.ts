import { getCurrentUser } from "@/lib/auth";
import { catalog, loadSong, musicConfigured } from "@/lib/siqotify";

export async function GET(req: Request) {
  if (!(await getCurrentUser())) return Response.json({ error: "Sign in to search." }, { status: 401 });
  if (!musicConfigured()) return Response.json({ error: "Siqotify is not connected." }, { status: 503 });
  const params = new URL(req.url).searchParams;
  const q = params.get("q")?.trim().slice(0, 120);
  const artist = Number(params.get("artist"));
  const lyrics = Number(params.get("lyrics"));
  const stream = Number(params.get("stream"));
  try {
    const headers = { "Cache-Control": "private, max-age=30" };
    if (Number.isSafeInteger(stream) && stream > 0) {
      const { song, sources } = await loadSong(stream);
      return Response.json({ song, sources }, { headers: { "Cache-Control": "no-store" } });
    }
    if (Number.isSafeInteger(lyrics) && lyrics > 0)
      return Response.json({ lyrics: (await loadSong(lyrics)).lyrics }, { headers });
    if (Number.isSafeInteger(artist) && artist > 0)
      return Response.json(await catalog("", artist), { headers });
    if (q) return Response.json(await catalog(q), { headers });
    return Response.json({ tracks: [], artists: [] });
  } catch {
    return Response.json({ error: "Could not reach the Siqotify catalog." }, { status: 502 });
  }
}
