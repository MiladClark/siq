import { z } from "zod";
import type { Game } from "./registry";
import { apply, newTable, humans, tick, view, PokerError, type Command, type Match } from "./siqpoker-engine";

const buyIn=z.union([z.literal(500),z.literal(2000),z.literal(5000)]);
export const exchangeCommand=z.object({action:z.literal("exchange"),coins:z.number().int().min(1).max(1000000),sequence:z.number().int().nonnegative().max(2147483646)});
export const siqpoker:Game = {
  command:z.union([
    exchangeCommand,
    z.object({action:z.literal("standings")}),
    z.object({action:z.literal("gift"),to:z.string().uuid(),amount:z.number().int().min(10).max(500)}),
    z.object({action:z.literal("create"),mode:z.enum(["holdem","omaha","turbo","master"]),buyIn}),
    z.object({action:z.literal("join"),buyIn}),
    z.object({action:z.enum(["leave","start","ready","add_bot","rebuy","check","fold","call"])}),
    z.object({action:z.literal("remove_bot"),id:z.string().max(32)}),
    z.object({action:z.literal("raise"),to:z.number().int().positive().safe()}),
  ]),
  create(actor,input){
    const cmd=input as Extract<Command,{action:"create"}>;
    return newTable(actor,cmd.mode,cmd.buyIn);
  },
  apply:(s,c,p)=>apply(s as Match,c as Command,p),
  tick:(s,now)=>tick(s as Match,now),
  participants:s=>humans(s as Match),
  closeAfter:s=>!humans(s as Match).length,
  publicState:(s,id)=>view(s as Match,id),
  error:e=>e instanceof PokerError?e.message:
    e instanceof Error&&[e.message,String(e.cause)].some(m=>m.includes("poker_insufficient_chips"))?"Insufficient chips":null,
  summarize(state){
    const s=state as Match;
    const turn=s.seats[s.turn];
    const seats=s.seats.filter(p=>!p.left).map(({id,name,avatarUrl,isBot})=>({id,name,avatarUrl,isBot,color:"#38d9ba"}));
    return {status:s.phase,capacity:6,playerCount:humans(s).length,seats,hostUserId:s.hostId||null,
      turnUserId:turn?.isBot?null:turn?.id??null,turnName:turn?.name??null};
  },
  details(state){
    const {mode,buyIn}=state as Match;
    return {mode,buyIn};
  },
};
