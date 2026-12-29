import { z } from "zod";
import type { Game } from "./registry";
import {
  applyMonopolyCommand,
  canPreviewTrade,
  getHumanPlayers,
  initialMonopoly,
  MonopolyError,
  MAX_PLAYERS,
  PAWN_IDS,
  tickMonopoly,
  TURN_MS,
  type MonopolyCommand,
  type MonopolyState,
} from "@siq/shared/lib/monopoly-engine";

const tradeTerms = {
  toId: z.string().min(1).max(64),
  offerCash: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  offerProps: z.array(z.number().int().min(0).max(39)).max(28),
  offerJailCards: z.number().int().min(0).max(4),
  requestCash: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  requestProps: z.array(z.number().int().min(0).max(39)).max(28),
  requestJailCards: z.number().int().min(0).max(4),
};

const draftSchema = z.object({
  ...tradeTerms,
  drag: z.object({
    id: z.number().int().min(0).max(39),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }).optional(),
});

const monopolyCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create") }),
  z.object({ action: z.literal("join"), pawn: z.enum(PAWN_IDS).optional() }),
  z.object({ action: z.literal("select_pawn"), pawn: z.enum(PAWN_IDS) }),
  z.object({ action: z.literal("add_bot") }),
  z.object({ action: z.literal("remove_bot"), botId: z.string().min(1).max(32) }),
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("roll") }),
  z.object({ action: z.literal("buy") }),
  z.object({ action: z.literal("decline") }),
  z.object({ action: z.literal("bid"), amount: z.number().int().positive().max(1_000_000) }),
  z.object({ action: z.literal("auction_pass") }),
  z.object({ action: z.literal("build"), tileId: z.number().int().min(0).max(39) }),
  z.object({ action: z.literal("sell_building"), tileId: z.number().int().min(0).max(39) }),
  z.object({ action: z.literal("mortgage"), tileId: z.number().int().min(0).max(39) }),
  z.object({ action: z.literal("unmortgage"), tileId: z.number().int().min(0).max(39) }),
  z.object({ action: z.literal("pay_jail") }),
  z.object({ action: z.literal("use_jail_card") }),
  z.object({ action: z.literal("propose_trade"), ...tradeTerms }),
  z.object({ action: z.literal("counter_trade"), tradeId: z.string().min(1).max(64), ...tradeTerms }),
  z.object({ action: z.literal("accept_trade"), tradeId: z.string().min(1).max(64) }),
  z.object({ action: z.literal("decline_trade"), tradeId: z.string().min(1).max(64) }),
  z.object({ action: z.literal("bankrupt") }),
  z.object({ action: z.literal("end_turn") }),
  z.object({ action: z.literal("bot_step") }),
  z.object({ action: z.literal("leave") }),
  z.object({ action: z.literal("reset") }),
]);

function summarize(state: MonopolyState) {
  const turn = state.players[state.turnIndex];
  return {
    status: state.phase,
    capacity: MAX_PLAYERS,
    seats: state.players.filter(p => !p.bankrupt).map(({ id, name, avatarUrl, color, isBot }) => ({ id, name, avatarUrl, color, isBot })),
    playerCount: getHumanPlayers(state).length,
    hostUserId: state.hostId,
    turnUserId: state.phase === "playing" ? turn?.id ?? null : null,
    turnName: state.phase === "playing" ? turn?.name ?? null : null,
  };
}

export const siqopoly: Game = {
  command: monopolyCommandSchema,
  preview(state, actorId, input, now) {
    const data = draftSchema.safeParse(input).data;
    if (data && canPreviewTrade(state as MonopolyState, actorId, data, now, data.drag?.id)) return data;
  },
  create: (actor) => initialMonopoly(actor),
  apply(state, command, actor, isAdmin) {
    return applyMonopolyCommand(state as MonopolyState, command as MonopolyCommand, actor, { isAdmin });
  },
  summarize: (state) => summarize(state as MonopolyState),
  participants: (state) => getHumanPlayers(state as MonopolyState),
  tick: (state, now) => tickMonopoly(state as MonopolyState, now),
  publicState(state) {
    // Deck order belongs to the server.
    const s = state as MonopolyState;
    return { ...s, turnEndsAt: s.turnStartedAt + TURN_MS, chanceDeck: undefined, treasureDeck: undefined };
  },
  error: (err) => err instanceof MonopolyError ? err.message : null,
  closeAfter(state) {
    return getHumanPlayers(state as MonopolyState).length === 0;
  },
};
