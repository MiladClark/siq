import { z } from "zod";
import type { Game } from "./registry";
import { apply, newTable, tick, TableError, type Command, type Match } from "./siqammon-engine";

const point = z.number().int().min(0).max(23);
const command = z.union([
  z.object({action:z.literal("create"),showHints:z.boolean().optional()}),
  z.object({action:z.enum(["join","leave","start","roll","undo","end_turn","rematch","add_bot","remove_bot"])}),
  z.object({action:z.literal("move"), from:z.union([point,z.literal("bar")]),
    to:z.union([point,z.literal("off")]), die:z.number().int().min(1).max(6).optional()}),
]);

const humans = (state: object) => (state as Match).players.filter(p => !p.isBot);
export const siqammon: Game = {
  command,
  create: (actor, cmd) => newTable(actor, !("showHints" in cmd) || cmd.showHints !== false),
  apply: (state,command,actor) => apply(state as Match, command as Command, actor),
  tick: (state,now) => tick(state as Match,now),
  participants: humans,
  closeAfter: state => !humans(state).length,
  publicState: state => state,
  error: err => err instanceof TableError ? err.message : null,
  summarize(state) {
    const s = state as Match;
    const turn = s.phase === "playing" ? s.players[s.turn] : null;
    return {
      capacity: 2, status: s.phase, playerCount: humans(s).length,
      seats: s.players.map((p,i) => ({ ...p, color: i ? "#33353e" : "#fff4d8" })),
      hostUserId: s.players[0]?.id ?? null,
      turnUserId: turn?.isBot ? null : turn?.id ?? null, turnName: turn?.name ?? null,
    };
  },
};
