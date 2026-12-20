import { and, eq, inArray, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { cosmeticItems, users } from "@/db/schema";
import { getCurrentUser, serializePrivateUser } from "@/lib/auth";
import { updateProfileSchema } from "@/lib/validators";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user });
}

export async function PATCH(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid profile update." },
        { status: 400 }
      );
    }

    const db = getDb();
    const updates: Partial<typeof users.$inferInsert> = {
      lastSeenAt: new Date(),
    };

    if (parsed.data.displayName !== undefined) {
      updates.displayName = parsed.data.displayName;
    }
    if (parsed.data.avatarColor !== undefined) {
      updates.avatarColor = parsed.data.avatarColor;
    }
    if (parsed.data.avatarUrl !== undefined) {
      updates.avatarUrl = parsed.data.avatarUrl;
    }
    if (parsed.data.bannerUrl !== undefined) {
      updates.bannerUrl = parsed.data.bannerUrl;
    }
    if (parsed.data.bio !== undefined) {
      updates.bio = parsed.data.bio ? parsed.data.bio : null;
    }
    if (parsed.data.profileStyle !== undefined) {
      const incoming = parsed.data.profileStyle;
      if (incoming) {
        // Strictly reject any non-preset / non-bundled cosmetic URL that is not in the Super Admin global bank
        const BUNDLED_COSMETIC_PATH =
          /^\/cosmetics\/[a-z0-9-]+\/[a-z0-9-]+\.(?:svg|png|webp|apng|gif)$/i;
        const refsToCheck: Array<{ slot: "nameplate" | "avatarDecoration" | "profileEffect"; url: string }> = [];
        for (const slot of ["nameplate", "avatarDecoration", "profileEffect"] as const) {
          const ref = incoming[slot];
          if (
            ref &&
            !ref.url.startsWith("preset:") &&
            !BUNDLED_COSMETIC_PATH.test(ref.url)
          ) {
            refsToCheck.push({ slot, url: ref.url });
          }
        }
        if (refsToCheck.length > 0) {
          const urls = refsToCheck.map((r) => r.url);
          const bankRows = await db
            .select({ slot: cosmeticItems.slot, url: cosmeticItems.url })
            .from(cosmeticItems)
            .where(inArray(cosmeticItems.url, urls));
          const allowed = new Set(bankRows.map((r) => `${r.slot}:${r.url}`));
          for (const check of refsToCheck) {
            if (!allowed.has(`${check.slot}:${check.url}`)) {
              return NextResponse.json(
                { error: "Only items from the official SIQ cosmetic bank are allowed." },
                { status: 400 }
              );
            }
          }
        }
      }
      updates.profileStyle = incoming
        ? (incoming as Record<string, unknown>)
        : null;
    }
    if (parsed.data.presenceStatus !== undefined) {
      updates.presenceStatus = parsed.data.presenceStatus;
    }
    if (parsed.data.customActivity !== undefined) {
      updates.customActivity = parsed.data.customActivity ? parsed.data.customActivity : null;
    }
    if (parsed.data.email !== undefined) {
      const [conflict] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, parsed.data.email), ne(users.id, user.id)))
        .limit(1);

      if (conflict) {
        return NextResponse.json(
          { error: "That email is already registered to another account." },
          { status: 409 }
        );
      }
      updates.email = parsed.data.email;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, user.id))
      .returning();

    return NextResponse.json({ user: serializePrivateUser(updated) });
  } catch (error) {
    console.error("[auth/me PATCH]", error);
    return NextResponse.json({ error: "Failed to update profile." }, { status: 500 });
  }
}
