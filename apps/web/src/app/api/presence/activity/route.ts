import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, isDatabaseConfigured } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { findDetectableGame } from "@/lib/game-catalog";

export const dynamic = "force-dynamic";

const activitySchema = z.object({
  activity: z
    .object({
      gameId: z
        .string()
        .trim()
        .min(1)
        .max(48)
        .regex(/^[a-z0-9-]+$/),
      gameName: z.string().trim().min(1).max(64).optional(),
      startedAt: z.string().datetime().optional(),
      iconVersion: z.number().int().positive().max(999).optional(),
    })
    .nullable(),
});

export async function POST(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = activitySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid activity payload." }, { status: 400 });
  }

  try {
    const db = getDb();
    const raw = parsed.data.activity;
    const known = raw ? findDetectableGame(raw.gameId) : undefined;
    const nextActivity = raw
      ? {
          gameId: raw.gameId,
          gameName: known?.name ?? raw.gameName ?? raw.gameId,
          startedAt: raw.startedAt ?? new Date().toISOString(),
          iconVersion: known?.iconVersion ?? raw.iconVersion ?? 1,
        }
      : null;

    await db
      .update(users)
      .set({ gameActivity: nextActivity, lastSeenAt: new Date() })
      .where(eq(users.id, user.id));

    return NextResponse.json(
      { ok: true, gameActivity: nextActivity },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[presence/activity POST]", error);
    return NextResponse.json({ error: "Failed to update game activity." }, { status: 500 });
  }
}
