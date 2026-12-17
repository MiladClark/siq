import { and, desc, eq, gt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { serverMembers, servers, userPokes, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { sendPokeSchema } from "@/lib/validators";

export async function POST(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = sendPokeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid poke request." },
        { status: 400 }
      );
    }

    const { targetUserId, serverId, channelId, channelName } = parsed.data;
    if (targetUserId === user.id) {
      return NextResponse.json({ error: "You cannot poke yourself." }, { status: 400 });
    }

    await ensureAppSchema();
    const db = getDb();

    const [target] = await db
      .select({ id: users.id, displayName: users.displayName, username: users.username })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!target) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    let cooldownSec = 5;
    let burstLimit = 5;

    if (serverId) {
      const [srv] = await db
        .select({
          id: servers.id,
          pokeCooldownSec: servers.pokeCooldownSec,
          pokeBurstLimit: servers.pokeBurstLimit,
        })
        .from(servers)
        .where(eq(servers.id, serverId))
        .limit(1);

      if (!srv) {
        return NextResponse.json({ error: "Server not found." }, { status: 404 });
      }

      const [senderMem, targetMem] = await Promise.all([
        db
          .select({ id: serverMembers.id })
          .from(serverMembers)
          .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, user.id)))
          .limit(1),
        db
          .select({ id: serverMembers.id })
          .from(serverMembers)
          .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, targetUserId)))
          .limit(1),
      ]);

      if (senderMem.length === 0 || targetMem.length === 0) {
        return NextResponse.json(
          { error: "Both users must belong to this server." },
          { status: 403 }
        );
      }

      cooldownSec = Math.max(0, Math.min(300, srv.pokeCooldownSec ?? 5));
      burstLimit = Math.max(1, Math.min(60, srv.pokeBurstLimit ?? 5));
    }

    const now = new Date();
    const oneMinAgo = new Date(now.getTime() - 60_000);

    const recentPokes = await db
      .select({ id: userPokes.id, createdAt: userPokes.createdAt })
      .from(userPokes)
      .where(
        and(
          eq(userPokes.fromUserId, user.id),
          eq(userPokes.toUserId, targetUserId),
          gt(userPokes.createdAt, oneMinAgo)
        )
      )
      .orderBy(desc(userPokes.createdAt));

    if (recentPokes.length >= burstLimit) {
      return NextResponse.json(
        {
          error: `Poke limit reached (${burstLimit} per minute). Please wait a moment.`,
          retryAfterSec: 15,
        },
        { status: 429 }
      );
    }

    if (cooldownSec > 0 && recentPokes.length > 0) {
      const elapsedSec = (now.getTime() - recentPokes[0].createdAt.getTime()) / 1000;
      if (elapsedSec < cooldownSec) {
        const waitSec = Math.max(1, Math.ceil(cooldownSec - elapsedSec));
        return NextResponse.json(
          {
            error: `Wait ${waitSec}s before poking ${target.displayName} again.`,
            retryAfterSec: waitSec,
          },
          { status: 429 }
        );
      }
    }

    const [inserted] = await db
      .insert(userPokes)
      .values({
        serverId: serverId ?? null,
        fromUserId: user.id,
        toUserId: targetUserId,
        channelId: channelId ?? null,
        channelName: channelName ?? null,
      })
      .returning();

    return NextResponse.json(
      {
        ok: true,
        poke: {
          id: inserted.id,
          createdAt: inserted.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[poke POST]", error);
    return NextResponse.json({ error: "Could not send poke." }, { status: 500 });
  }
}
