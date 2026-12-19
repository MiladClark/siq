import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { cosmeticItems } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import type { CosmeticSlot } from "@/lib/cosmetic-media";

export const dynamic = "force-dynamic";

const ALLOWED_SLOTS = new Set<CosmeticSlot>(["nameplate", "avatarDecoration", "profileEffect"]);

/** Read-only global cosmetics bank shared across all servers. Managed exclusively in /siqadmin. */
export async function GET(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ items: [] }, { headers: { "Cache-Control": "no-store" } });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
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
            .limit(120)
        : await db
            .select()
            .from(cosmeticItems)
            .orderBy(desc(cosmeticItems.createdAt))
            .limit(200);

    return NextResponse.json(
      {
        items: rows.map((row) => ({
          id: row.id,
          slot: row.slot,
          label: row.label,
          url: row.url,
          staticUrl: row.staticUrl ?? null,
          palette: row.palette ?? null,
          sizeBytes: row.sizeBytes,
          createdAt: row.createdAt.toISOString(),
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[cosmetics/bank GET]", error);
    return NextResponse.json({ error: "Failed to load cosmetic bank." }, { status: 500 });
  }
}
