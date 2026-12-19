import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { soundboardSounds } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getServerMemberPermissions } from "@/lib/server-auth";
import { deleteStoredMedia } from "@/lib/storage";

const updateSchema = z.object({
  name: z.string().trim().min(1).max(48).optional(),
  emoji: z.string().trim().min(1).max(16).optional(),
  volume: z.number().int().min(0).max(150).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; soundId: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id: serverId, soundId } = await context.params;
  await ensureAppSchema();
  const db = getDb();

  const [existing] = await db
    .select()
    .from(soundboardSounds)
    .where(and(eq(soundboardSounds.id, soundId), eq(soundboardSounds.serverId, serverId)))
    .limit(1);
  if (!existing) {
    return NextResponse.json({ error: "Sound not found." }, { status: 404 });
  }

  const { isMember, permissions } = await getServerMemberPermissions(serverId, user.id);
  const canEdit =
    isMember &&
    (existing.uploadedById === user.id ||
      permissions.administrator ||
      permissions.manageServer ||
      user.role === "admin");
  if (!canEdit) {
    return NextResponse.json({ error: "You cannot edit this sound." }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid update payload." },
        { status: 400 }
      );
    }

    const patch: Partial<typeof soundboardSounds.$inferInsert> = {};
    if (parsed.data.name !== undefined) patch.name = parsed.data.name;
    if (parsed.data.emoji !== undefined) patch.emoji = parsed.data.emoji;
    if (parsed.data.volume !== undefined) patch.volume = parsed.data.volume;

    const [updated] = await db
      .update(soundboardSounds)
      .set(patch)
      .where(eq(soundboardSounds.id, soundId))
      .returning();

    return NextResponse.json({
      sound: {
        id: updated.id,
        serverId: updated.serverId,
        name: updated.name,
        emoji: updated.emoji,
        url: updated.url,
        durationMs: updated.durationMs,
        sizeBytes: updated.sizeBytes,
        volume: updated.volume,
        playCount: updated.playCount,
        uploadedById: updated.uploadedById ?? null,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch {
    return NextResponse.json({ error: "Could not update sound." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; soundId: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id: serverId, soundId } = await context.params;
  await ensureAppSchema();
  const db = getDb();

  const [existing] = await db
    .select()
    .from(soundboardSounds)
    .where(and(eq(soundboardSounds.id, soundId), eq(soundboardSounds.serverId, serverId)))
    .limit(1);
  if (!existing) {
    return NextResponse.json({ error: "Sound not found." }, { status: 404 });
  }

  const { isMember, permissions } = await getServerMemberPermissions(serverId, user.id);
  const canDelete =
    isMember &&
    (existing.uploadedById === user.id ||
      permissions.administrator ||
      permissions.manageServer ||
      user.role === "admin");
  if (!canDelete) {
    return NextResponse.json({ error: "You cannot delete this sound." }, { status: 403 });
  }

  await db.delete(soundboardSounds).where(eq(soundboardSounds.id, soundId));
  await deleteStoredMedia(existing.url);
  return NextResponse.json({ ok: true });
}
