import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { cosmeticItems } from "@/db/schema";
import {
  compressCosmeticMedia,
  MAX_COSMETIC_RAW_BYTES,
  type CosmeticSlot,
} from "@/lib/cosmetic-media";
import { isBlobStorageConfigured, uploadCosmeticBuffer } from "@/lib/storage";
import { requireSuperAdminApi } from "@/lib/super-admin";

export const dynamic = "force-dynamic";

const ALLOWED_SLOTS = new Set<CosmeticSlot>(["nameplate", "avatarDecoration", "profileEffect"]);

function serialize(row: typeof cosmeticItems.$inferSelect) {
  return {
    id: row.id,
    slot: row.slot,
    label: row.label,
    url: row.url,
    staticUrl: row.staticUrl ?? null,
    palette: row.palette ?? null,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function GET(request: Request) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ items: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    await ensureAppSchema();
    const db = getDb();
    const { searchParams } = new URL(request.url);
    const slotParam = searchParams.get("slot") as CosmeticSlot | null;

    const rows =
      slotParam && ALLOWED_SLOTS.has(slotParam)
        ? await db
            .select()
            .from(cosmeticItems)
            .where(eq(cosmeticItems.slot, slotParam))
            .orderBy(desc(cosmeticItems.createdAt))
            .limit(200)
        : await db
            .select()
            .from(cosmeticItems)
            .orderBy(desc(cosmeticItems.createdAt))
            .limit(300);

    return NextResponse.json(
      { items: rows.map(serialize) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[siqadmin/cosmetics GET]", error);
    return NextResponse.json({ error: "Failed to load cosmetic bank." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const gate = await requireSuperAdminApi();
  if (!gate.ok) return gate.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }
  if (!isBlobStorageConfigured()) {
    return NextResponse.json(
      { error: "File storage is not configured on this server." },
      { status: 503 }
    );
  }

  try {
    await ensureAppSchema();
    const formData = await request.formData();
    const slot = String(formData.get("slot") ?? "") as CosmeticSlot;
    if (!ALLOWED_SLOTS.has(slot)) {
      return NextResponse.json({ error: "Invalid cosmetic slot." }, { status: 400 });
    }

    const label = String(formData.get("label") ?? "").trim().slice(0, 48);
    if (!label) {
      return NextResponse.json({ error: "Item name is required." }, { status: 400 });
    }

    const rawPalette = String(formData.get("palette") ?? "").trim();
    const palette = /^#[0-9A-Fa-f]{6}$/.test(rawPalette) ? rawPalette : null;

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Media file is required." }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_COSMETIC_RAW_BYTES) {
      return NextResponse.json({ error: "File must be smaller than 6 MB." }, { status: 400 });
    }

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const processed = await compressCosmeticMedia({
      slot,
      rawBuffer,
      originalName: file.name || "cosmetic.webp",
      contentType: file.type || "image/webp",
    });

    const animStored = await uploadCosmeticBuffer(
      processed.animatedBuffer,
      `bank-${slot}${processed.animatedExt}`,
      processed.animatedContentType,
      "bank"
    );
    const staticStored = processed.compressed
      ? await uploadCosmeticBuffer(
          processed.staticBuffer,
          `bank-${slot}-static${processed.staticExt}`,
          processed.staticContentType,
          "bank"
        )
      : animStored;

    const db = getDb();
    const [created] = await db
      .insert(cosmeticItems)
      .values({
        slot,
        label,
        url: animStored.url,
        staticUrl: staticStored.url,
        palette,
        sizeBytes: animStored.size,
        createdById: gate.user.id,
      })
      .returning();

    return NextResponse.json(
      { item: serialize(created), compressed: processed.compressed },
      { status: 201 }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Could not add item to bank.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
