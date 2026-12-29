import { and, desc, eq, gt, gte, sql } from "drizzle-orm";
import { DataPacket_Kind } from "livekit-server-sdk";
import { after } from "next/server";
import { z } from "zod";
import { getDb, isDatabaseConfigured } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { ensurePokerSchema } from "@/db/poker";
import { channelGames, channels, pokerProfiles, serverMembers, users } from "@/db/schema";
import { exchangeCommand } from "@/lib/games/siqpoker";
import { getCurrentUser } from "@/lib/auth";
import { liveTable, renewSeat, seatLifetime, tableSummary, tableVersion, TABLE_LIMIT } from "@/lib/games/table-lifetime";
import { games } from "@/lib/games/registry";
import { getRoomServiceClient, isLiveKitConfigured } from "@/lib/livekit";

export const dynamic = "force-dynamic";

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

const fail = (error: string, status: number) => reply({ error }, status);
const conflict = () => fail("The table changed. Please try again.", 409);
type Table = typeof channelGames.$inferSelect;
function visiblePreview(preview: Table["preview"], userId: string) {
  return preview && preview.fromId !== userId && Date.now() - preview.at < 10_000 ? preview : null;
}

async function handle(req: Request) {
  const params = new URL(req.url).searchParams;
  const gameId = params.get("game") ?? "";
  const game = games.get(gameId);
  if (!game) return fail("Unsupported game.", 404);
  const uuid = z.string().uuid();
  const serverId = uuid.safeParse(params.get("server")).data;
  if (!serverId) return fail("Invalid server.", 400);

  try {
    if (!isDatabaseConfigured()) return fail("Database is not configured.", 503);
    const user = await getCurrentUser();
    if (!user) return fail("Sign in to play.", 401);
    await ensureAppSchema();
    const db = getDb();
    await ensurePokerSchema(db);
    const write = req.method === "POST";
    if (write && !req.headers.get("content-type")?.startsWith("application/json")) return fail("Expected JSON.", 415);
    // A disposable preview is independent of commands and their revision counter.
    // Watching does not renew a seat or run the game clock.
    if (params.has("preview")) {
      const instance = uuid.safeParse(params.get("instance")).data;
      if (!game.preview || !instance) return fail("Invalid preview.", 400);
      const [table] = await db.select({
        revision: channelGames.revision, preview: channelGames.preview,
        ...(write ? { state: channelGames.state } : {}),
      }).from(channelGames).innerJoin(serverMembers, eq(channelGames.serverId, serverMembers.serverId))
        .where(and(eq(serverMembers.userId, user.id), eq(channelGames.serverId, serverId),
          eq(channelGames.gameId, gameId), eq(channelGames.instanceId, instance),
          sql`(${channelGames.seatExpiry} ->> ${user.id}::text)::bigint > ${Date.now()}`));
      if (!table) return fail("No active seat.", 403);
      if (!write) return reply({ revision: table.revision, preview: visiblePreview(table.preview, user.id) });
      const body = await req.json().catch(() => null);
      if (!table.state || body?.revision !== table.revision) return conflict();
      const at = Date.now();
      const data = body.preview === null ? null : game.preview(table.state, user.id, body.preview, at);
      if (data === undefined || (!data && table.preview?.fromId !== user.id)) return fail("Invalid preview.", 422);
      await db.update(channelGames).set({ preview: data ? { at, fromId: user.id, data } : null })
        .where(and(eq(channelGames.instanceId, instance), eq(channelGames.revision, table.revision)));
      return reply({ ok: true });
    }
    const input = write ? z.object({
      revision: z.number().int().nonnegative(), instanceId: uuid.optional(), command: game.command,
    }).safeParse(await req.json().catch(() => null)).data : undefined;
    if (write && !input) return fail("Invalid game command.", 400);
    const command = input?.command;
    const create = command?.action === "create";
    const exchange = gameId === "siqpoker" ? exchangeCommand.safeParse(command).data : undefined;
    const standings = gameId === "siqpoker" && command?.action === "standings";
    const instanceId = write ? input?.instanceId : params.get("instance") ?? undefined;
    if ((instanceId && !uuid.safeParse(instanceId).success) || (write && (create || !!exchange || standings) === !!instanceId)) {
      return fail("Invalid table.", 400);
    }

    // A seat belongs to a server table. Channel selection grants no access.
    const freeChips = sql<number>`coalesce((select balance-reserved from poker_profiles where user_id=${user.id}),10000)`.mapWith(Number);
    // Betting moves chips within the reservation. Only buy-ins and gifts
    // need a fresh availability read after the table write.
    const changesFunds = command && ["create","join","rebuy","gift"].includes(command.action);
    const matches = await db.select({ row: channelGames,
      ...(gameId === "siqpoker" && instanceId && !changesFunds ? { available: freeChips } : {}),
      ...(gameId !== "siqpoker" && !instanceId && !write ? {
        coins:sql<number>`coalesce((select coins from poker_profiles where user_id=${user.id}),0)`.mapWith(Number)
      } : {}),
    }).from(serverMembers)
      .leftJoin(channelGames, and(eq(channelGames.serverId, serverMembers.serverId),
        eq(channelGames.gameId, gameId), instanceId ? eq(channelGames.instanceId, instanceId) : undefined))
      .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, user.id)));
    if (!matches.length) return fail("No server access.", 403);
    const tables = [];
    for (const match of matches) {
      if (!match.row) continue;
      const live = await liveTable(match.row, game);
      if (live) tables.push(live);
    }
    const actor = { id: user.id, name: user.displayName, avatarUrl: user.avatarUrl, avatarColor: user.avatarColor };
    const seated = (state: object) => !!game.participants?.(state).some(p => p.id === user.id);
    const background = params.get("background") === "1";
    const expiry = { [user.id]: Date.now() + seatLifetime(background) };
    const result = async (table: Table | null) => reply(table ? {
      available: gameId === "siqpoker" && seated(table.state)
        ? matches[0].available ?? (await db.select({
          amount:sql<number>`${pokerProfiles.balance}-${pokerProfiles.reserved}`.mapWith(Number)
        }).from(pokerProfiles).where(eq(pokerProfiles.userId,user.id)))[0]?.amount ?? 10000 : undefined,
      exists: true, gameId, serverId, instanceId: table.instanceId, slot: table.slot, revision: table.revision,
      seated: seated(table.state), state: game.publicState(table.state, user.id),
      preview: seated(table.state) ? visiblePreview(table.preview, user.id) : null,
      summary: game.summarize(table.state), serverTime: Date.now(),
    } : { exists: false, seated: false });

    const row = tables[0];
    if (!command || !input || exchange || standings) {
      if (!instanceId) {
        let wallet;
        if (exchange) {
          const { coins, sequence } = exchange;
          const [receipt] = await db.update(pokerProfiles).set({
            coins: sql`${pokerProfiles.coins} - ${coins}`,
            balance: sql`${pokerProfiles.balance} + ${coins * 10}`,
            exchangeNo: sequence + 1,
            transactions: sql`(jsonb_build_array(jsonb_build_object('kind','exchange','at',now(),
              'amount',${coins}::bigint)) || ${pokerProfiles.transactions}) - 20`,
          }).where(and(eq(pokerProfiles.userId,user.id),eq(pokerProfiles.exchangeNo,sequence),
            gte(pokerProfiles.coins,coins))).returning();
          if (!receipt) return fail("Check coin balance",422);
          wallet = receipt;
        } else if (gameId === "siqpoker") {
          [wallet] = await db.select().from(pokerProfiles).where(eq(pokerProfiles.userId,user.id));
        }
        const leaders = standings ? await db.select({ name:users.displayName, earned:pokerProfiles.earned })
          .from(serverMembers).innerJoin(users,eq(users.id,serverMembers.userId))
          .innerJoin(pokerProfiles,eq(users.id,pokerProfiles.userId))
          .where(and(eq(serverMembers.serverId,serverId),gt(pokerProfiles.earned,0)))
          .orderBy(desc(pokerProfiles.earned),users.id).limit(5) : undefined;
        return reply({
          menu: true, limit: TABLE_LIMIT, coins:wallet?.coins ?? matches[0].coins ?? 0, leaders,
          wallet: gameId === "siqpoker" ? wallet : undefined,
          tables: tables.map(t => tableSummary(t, game)).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0)),
        });
      }
      if (!row) return result(null);
      if (seated(row.state)) await renewSeat(row, user.id, background);
      return result(row);
    }

    let saved: Table | null = null;
    if (create) {
      const state = game.create(actor, command);
      const { status, hostUserId } = game.summarize(state);
      // Unique slots arbitrate simultaneous creates, including the last free slot.
      for (let slot = 1; slot <= TABLE_LIMIT && tables.length < TABLE_LIMIT; slot++) {
        if (tables.some(t => t.slot === slot)) continue;
        const [inserted] = await db.insert(channelGames).values({
          serverId, gameId, slot, revision: 1, status, hostUserId,
          state: state as Record<string, unknown>, seatExpiry: expiry,
        }).onConflictDoNothing().returning();
        if (inserted) {
          saved = inserted;
          break;
        }
      }
      if (!saved) return fail("All tables are full.", 422);
    } else {
      const leaving = command.action === "leave";
      const joining = command.action === "join";
      if (!row) return leaving ? result(null) : fail("Table unavailable.", 410);
      if (leaving && !seated(row.state)) return result(null);
      if (joining && seated(row.state)) {
        await renewSeat(row, user.id, background);
        return result(row);
      }
      if (!leaving && !joining && input.revision !== row.revision) return conflict();
      const state = game.apply(row.state, command, actor, false);
      if (game.closeAfter(state, command.action)) {
        const removed = await db.delete(channelGames).where(tableVersion(row)).returning();
        if (!removed.length) return conflict();
      } else {
        const { status, hostUserId } = game.summarize(state);
        const seatExpiry = seated(state)
          ? sql`${channelGames.seatExpiry} || ${JSON.stringify(expiry)}::jsonb`
          : sql`${channelGames.seatExpiry} - ${user.id}::text`;
        const [updated] = await db.update(channelGames).set({
          state: state as Record<string, unknown>, revision: row.revision + 1,
          status, hostUserId, seatExpiry, updatedAt: new Date(), preview: null,
        }).where(tableVersion(row)).returning();
        if (!updated) return conflict();
        saved = updated;
      }
    }

    // Voice rooms only accelerate refresh. Membership and storage are server-wide.
    const channelId = uuid.safeParse(params.get("channel")).data;
    if (channelId && isLiveKitConfigured()) {
      const hint = { type: "siq-activity", serverId, gameId, instanceId: saved?.instanceId ?? instanceId, revision: saved?.revision };
      after(async () => {
        try {
          const [voice] = await db.select({ slug: channels.slug }).from(channels)
            .where(and(eq(channels.serverId, serverId), eq(channels.id, channelId), eq(channels.type, "voice"), eq(channels.isPrivate, false)));
          if (voice) await getRoomServiceClient().sendData(voice.slug, new TextEncoder().encode(JSON.stringify(hint)), DataPacket_Kind.RELIABLE);
        } catch { /* Polling also covers empty rooms. */ }
      });
    }
    return result(saved);
  } catch (error) {
    const message = game.error(error);
    if (message) return fail(message, 422);
    console.error("[games/session]", error);
    return fail("Cannot sync game session.", 503);
  }
}

export { handle as GET, handle as POST };
