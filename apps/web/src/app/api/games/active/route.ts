import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { ensurePokerSchema } from "@/db/poker";
import { channelGames, servers, serverMembers } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { games } from "@/lib/games/registry";
import { liveTable } from "@/lib/games/table-lifetime";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ activities: [] }, { headers: { "Cache-Control": "no-store" } });
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  try {
    await ensureAppSchema();
    const db = getDb();
    // Poll only tables in joined servers, without loading the entire workspace.
    const rows = await db
      .select({ game: channelGames, serverName: servers.name })
      .from(channelGames)
      .innerJoin(servers, eq(channelGames.serverId, servers.id))
      .innerJoin(serverMembers, and(eq(serverMembers.serverId, servers.id), eq(serverMembers.userId, user.id)))
      .orderBy(desc(channelGames.updatedAt));

    const activities = [];
    if (rows.length) await ensurePokerSchema(db);
    for (const { game: row, serverName } of rows) {
      const game = games.get(row.gameId);
      if (!game) continue;
      const live = await liveTable(row, game);
      if (live) activities.push({ gameId: "siqgames", activityId: live.gameId, serverId: live.serverId, serverName, turnUserId: game.summarize(live.state).turnUserId });
    }
    return NextResponse.json({ activities }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[games/active GET]", error);
    return NextResponse.json({ error: "Cannot load activities." }, { status: 503 });
  }
}
