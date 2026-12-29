import type { z } from "zod";
import { siqopoly } from "./siqopoly";
import { siqammon } from "./siqammon";
import { siqhokm } from "./siqhokm";
import { siqpoker } from "./siqpoker";

interface Actor {
  id: string;
  name: string;
  avatarUrl?: string | null;
  avatarColor?: string;
}

export interface Game {
  command: z.ZodType<{ action: string }>;
  create(actor: Actor, command: { action: string }): object;
  apply(state: object, command: { action: string }, actor: Actor, isAdmin: boolean): object;
  summarize(state: object): {
    status: string;
    playerCount: number;
    capacity: number;
    seats: { id: string; name: string; avatarUrl?: string | null; color: string; isBot?: boolean }[];
    hostUserId: string | null;
    turnUserId: string | null;
    turnName: string | null;
  };
  publicState(state: object, userId: string): object;
  details?(state: object): object;
  preview?(state: object, actorId: string, input: unknown, now: number): object | undefined;
  participants?(state: object): { id: string; name: string }[];
  tick?(state: object, now: number): object;
  error(err: unknown): string | null;
  closeAfter(state: object, action: string): boolean;
}

// Keys match the SiqGames selector and existing channel_games rows.
export const games = new Map<string, Game>([["monopoly", siqopoly], ["siqammon", siqammon], ["siqhokm", siqhokm], ["siqpoker", siqpoker]]);
