import { z } from "zod";
import type { Game } from "./registry";
import { apply, newTable, humans, tick, view, HokmError, type Command, type Match } from "./siqhokm-engine";

const index = z.number().int().min(0).max(3);
export const siqhokm:Game = {
  command:z.union([
    z.object({action:z.enum(["create","join","leave","start","rematch","fill_bots"])}),
    z.object({action:z.enum(["sit","add_bot","remove_bot"]),seat:index}),
    z.object({action:z.literal("trump"),suit:index}),
    z.object({action:z.literal("play"),card:z.number().int().min(0).max(51)}),
  ]),
  create:newTable,
  apply:(state,cmd,actor)=>apply(state as Match,cmd as Command,actor),
  tick:(state,now)=>tick(state as Match,now),
  participants:state=>humans(state as Match),
  closeAfter:state=>!humans(state as Match).length,
  publicState:(state,userId)=>view(state as Match,userId),
  error:e=>e instanceof HokmError?e.message:null,
  summarize(state){
    const s=state as Match;
    const turn=s.phase==="playing" || s.phase==="trump" ? s.seats[s.turn] : null;
    const seats=s.seats.flatMap((p,i)=>p?[{...p,color:i%2?"#ff9a91":"#78deca"}]:[]);
    return {status:s.phase,capacity:4,playerCount:humans(s).length,seats,hostUserId:s.hostId||null,
      turnUserId:turn?.isBot?null:turn?.id??null,turnName:turn?.name??null};
  },
};
