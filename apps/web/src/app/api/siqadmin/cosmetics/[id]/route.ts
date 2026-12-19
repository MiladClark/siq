import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { cosmeticItems } from "@/db/schema";
import { deleteStoredMedia } from "@/lib/storage";
import { requireSuperAdminApi } from "@/lib/super-admin";

const patchSchema = z.object({
  label: z.string().trim().min(1).max(48).optional(),
  palette: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const { id } = await context.params;
  await ensureAppSchema();
  const db = getDb();

  try {
    const body = await request.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid update." },
        { status: 400 }
      );
    }

    const patch: Partial<typeof cosmeticItems.$inferInsert> = {};
    if (parsed.data.label !== undefined) patch.label = parsed.data.label;
    if (parsed.data.palette !== undefined) patch.palette = parsed.data.palette;

    const [updated] = await db
      .update(cosmeticItems)
      .set(patch)
      .where(eq(cosmeticItems.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Item not found." }, { status: 404 });
    }

    return NextResponse.json({
      item: {
        id: updated.id,
        slot: updated.slot,
        label: updated.label,
        url: updated.url,
        staticUrl: updated.staticUrl ?? null,
        palette: updated.palette ?? null,
        sizeBytes: updated.sizeBytes,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error("[siqadmin/cosmetics PATCH]", error);
    return NextResponse.json({ error: "Failed to update item." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const { id } = await context.params;
  await ensureAppSchema();
  const db = getDb();

  const [existing] = await db
    .select()
    .from(cosmeticItems)
    .where(eq(cosmeticItems.id, id))
    .limit(1);
  if (!existing) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  await db.delete(cosmeticItems).where(eq(cosmeticItems.id, id));
  await deleteStoredMedia(existing.url);
  if (existing.staticUrl && existing.staticUrl !== existing.url) {
    await deleteStoredMedia(existing.staticUrl);
  }
  return NextResponse.json({ ok: true });
}
