import { loadUserPlaylists } from "@/lib/music-playlists";
import { NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { getCurrentUser } from "@/lib/auth";
import { ensureSiqotifyProfile } from "@/lib/siqotify";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    await ensureAppSchema();
    const profile = await ensureSiqotifyProfile({
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      email: user.email,
      avatarUrl: user.avatarUrl,
    });
    const playlists = await loadUserPlaylists(user.id);

    return NextResponse.json(
      {
        profile: profile
          ? {
              userId: profile.userId,
              externalId: profile.externalId,
              remoteUserId: profile.remoteUserId,
              username: user.username,
              displayName: profile.displayName,
              avatarUrl: profile.avatarUrl,
              syncedAt: profile.syncedAt ? profile.syncedAt.toISOString() : null,
            }
          : null,
        playlists,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[music/profile GET]", error);
    return NextResponse.json({ error: "Failed to load Siqotify profile." }, { status: 500 });
  }
}
