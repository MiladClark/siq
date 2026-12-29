import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { channelGames } from "@/db/schema";
import type { Game } from "./registry";

type Table = typeof channelGames.$inferSelect;
type Seat = { id: string; name: string };

// No per-table timer or worker. Only mounted game views renew a seat.
// Background browsers can throttle timers to one tick per minute.
export const seatLifetime = (background: boolean) => background ? 90_000 : 30_000;

export function tableVersion(row: Table) {
  return and(
    eq(channelGames.instanceId, row.instanceId), eq(channelGames.revision, row.revision),
  );
}

export function renewSeat(row: Table, userId: string, background: boolean) {
  const expiry = Date.now() + seatLifetime(background);
  const prior = row.seatExpiry[userId] ?? 0;
  if (prior <= expiry && expiry - prior < 10_000) return;
  // Merge in SQL so another player's heartbeat cannot be overwritten.
  const patch = JSON.stringify({ [userId]: expiry });
  return getDb().update(channelGames)
    .set({ seatExpiry: sql`${channelGames.seatExpiry} || ${patch}::jsonb` })
    .where(tableVersion(row));
}

// Also used by the small activity list, which must never renew seats.
export async function liveTable(row: Table, game: Game): Promise<Table | null> {
  if (!game.participants) return row;
  const people = game.participants(row.state);
  const now = Date.now();
  const expired = people.filter(p => (row.seatExpiry[p.id] ?? row.updatedAt.getTime() + 30_000) <= now);
  const remaining = expired.length !== people.length;
  const afterExits = remaining && expired.length
    ? expired.reduce<object>((s, p: Seat) => game.apply(s, { action: "leave" }, p, false), row.state)
    : row.state;
  const state = remaining && game.tick ? game.tick(afterExits, now) : afterExits;
  if (remaining && state === row.state) return row;

  const db = getDb();
  // A reconnect racing the sweep has priority, even without a revision bump.
  const unchanged = and(tableVersion(row), eq(channelGames.seatExpiry, row.seatExpiry));
  if (!remaining || !game.participants(state).length) {
    const deleted = await db.delete(channelGames).where(unchanged).returning();
    if (deleted.length) return null;
  } else {
    const { status, hostUserId } = game.summarize(state);
    const seatExpiry = { ...row.seatExpiry };
    const active = new Set(game.participants(state).map(p => p.id));
    for (const id of Object.keys(seatExpiry)) if (!active.has(id)) delete seatExpiry[id];
    const [saved] = await db.update(channelGames).set({
      state: state as Record<string, unknown>, seatExpiry, status, hostUserId, preview: null,
      updatedAt: new Date(now), revision: row.revision + 1,
    }).where(unchanged).returning();
    if (saved) return saved;
  }
  const [fresh] = await db.select().from(channelGames).where(eq(channelGames.instanceId, row.instanceId));
  return fresh ?? null;
}

export const TABLE_LIMIT = 4;

export function tableSummary(row: Table, game: Game) {
  const { status, capacity, seats } = game.summarize(row.state);
  return { slot: row.slot, instanceId: row.instanceId, status, capacity, seats, ...game.details?.(row.state) };
}
