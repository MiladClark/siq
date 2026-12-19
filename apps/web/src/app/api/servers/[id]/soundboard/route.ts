import { and, asc, count, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { serverMembers, soundboardSounds } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  compressSoundboardAudio,
  MAX_SOUNDBOARD_RAW_BYTES,
  MAX_SOUNDS_PER_SERVER,
} from "@/lib/soundboard-media";
import { isBlobStorageConfigured, uploadSoundboardBuffer } from "@/lib/storage";
import type { SoundboardSoundItem } from "@siq/shared/lib/types";

export const dynamic = "force-dynamic";

function serialize(row: typeof soundboardSounds.$inferSelect): SoundboardSoundItem {
  return {
    id: row.id,
    serverId: row.serverId,
    name: row.name,
    emoji: row.emoji,
    url: row.url,
    durationMs: row.durationMs,
    sizeBytes: row.sizeBytes,
    volume: row.volume,
    playCount: row.playCount,
    uploadedById: row.uploadedById ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id: serverId } = await context.params;
  await ensureAppSchema();
  const db = getDb();

  const [mem] = await db
    .select({ id: serverMembers.id })
    .from(serverMembers)
    .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, user.id)))
    .limit(1);
  if (!mem) {
    return NextResponse.json({ error: "Server not found." }, { status: 404 });
  }

  const rows = await db
    .select()
    .from(soundboardSounds)
    .where(eq(soundboardSounds.serverId, serverId))
    .orderBy(desc(soundboardSounds.playCount), asc(soundboardSounds.createdAt));

  return NextResponse.json(
    { sounds: rows.map(serialize) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }
  if (!isBlobStorageConfigured()) {
    return NextResponse.json(
      { error: "File storage is not configured on this server." },
      { status: 503 }
    );
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id: serverId } = await context.params;
  await ensureAppSchema();
  const db = getDb();

  const [mem] = await db
    .select({ id: serverMembers.id })
    .from(serverMembers)
    .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, user.id)))
    .limit(1);
  if (!mem) {
    return NextResponse.json({ error: "You are not a member of this server." }, { status: 403 });
  }

  const [{ total }] = await db
    .select({ total: count() })
    .from(soundboardSounds)
    .where(eq(soundboardSounds.serverId, serverId));
  if (Number(total) >= MAX_SOUNDS_PER_SERVER) {
    return NextResponse.json(
      { error: `This server already has ${MAX_SOUNDS_PER_SERVER} sounds (maximum).` },
      { status: 400 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Audio file is required." }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_SOUNDBOARD_RAW_BYTES) {
      return NextResponse.json(
        { error: "Audio file must be smaller than 5 MB." },
        { status: 400 }
      );
    }

    const name = String(formData.get("name") ?? "").trim().slice(0, 48);
    if (!name) {
      return NextResponse.json({ error: "Sound name is required." }, { status: 400 });
    }

    const emoji = String(formData.get("emoji") ?? "🔊").trim().slice(0, 16) || "🔊";
    const volumeRaw = Number(formData.get("volume") ?? 100);
    const volume = Number.isFinite(volumeRaw)
      ? Math.max(0, Math.min(150, Math.round(volumeRaw)))
      : 100;
    const startSec = Number(formData.get("startSec") ?? 0);
    const durationSec = Number(formData.get("durationSec") ?? 5);

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const compressed = await compressSoundboardAudio({
      rawBuffer,
      originalName: file.name || "sound.mp3",
      contentType: file.type || "audio/mpeg",
      startSec,
      durationSec,
    });

    const baseName = name.replace(/[^\w\-\u0600-\u06FF]+/g, "-").slice(0, 40) || "sound";
    const stored = await uploadSoundboardBuffer(
      compressed.buffer,
      `${baseName}${compressed.ext}`,
      compressed.contentType,
      serverId
    );

    const [created] = await db
      .insert(soundboardSounds)
      .values({
        serverId,
        name,
        emoji,
        url: stored.url,
        durationMs: compressed.durationMs,
        sizeBytes: stored.size,
        volume,
        uploadedById: user.id,
      })
      .returning();

    return NextResponse.json(
      { sound: serialize(created), compressed: compressed.compressed },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not upload sound.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
