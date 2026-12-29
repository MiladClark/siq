import { randomInt } from "node:crypto";

export type Player = { id:string; name:string; avatarUrl?:string|null; avatarColor?:string; isBot?:boolean };
export type Play = { seat:number; card:number };
export type Command =
  | { action:"create"|"join"|"leave"|"start"|"fill_bots"|"rematch" }
  | { action:"sit"|"add_bot"|"remove_bot"; seat:number }
  | { action:"trump"; suit:number }
  | { action:"play"; card:number };

export type Match = {
  seats:(Player|null)[];
  hostId:string;
  phase:"lobby"|"trump"|"playing"|"collect"|"round"|"finished";
  round:number;
  hakim:number;
  turn:number;
  trump:number|null;
  hands:number[][];
  trick:Play[];
  tricks:number[];
  scores:number[];
  points:number;
  deadline:number;
  rematch:string[];
};
export class HokmError extends Error {}
type Random = (max:number)=>number;
const HUMAN_MS = 30_000;
const BOT_MS = 850;
export const humans = (s:Match) => s.seats.filter((p):p is Player => !!p && !p.isBot);
const bot = (seat:number):Player => ({id:"hokm-bot-"+seat,name:["Dara","Laleh","Kian","Shirin"][seat],isBot:true});
const suit = (card:number)=>Math.floor(card/13);
const rank = (card:number)=>card%13;
const next = (seat:number)=>(seat+1)%4;

export function newTable(host:Player):Match {
  return {
    seats:[host,null,null,null],hostId:host.id,phase:"lobby",round:0,hakim:0,turn:0,trump:null,
    hands:[[],[],[],[]],trick:[],tricks:[0,0],scores:[0,0],points:0,deadline:0,rematch:[],
  };
}

function timed(s:Match,now:number):Match {
  return {...s,deadline:now+(s.seats[s.turn]?.isBot ? BOT_MS : HUMAN_MS)};
}

function deal(s:Match,hakim:number,now:number,random:Random):Match {
  const cards=Array.from({length:52},(_,i)=>i);
  for(let i=51;i>0;i--){
    const j=random(i+1);
    [cards[i],cards[j]]=[cards[j],cards[i]];
  }
  const hands:number[][]=[[],[],[],[]];
  for(const n of [5,4,4]){
    for(let i=0;i<4;i++) hands[(hakim+i)%4].push(...cards.splice(0,n));
  }
  return timed({...s,phase:"trump",round:s.round+1,hakim,turn:hakim,trump:null,hands,trick:[],
    tricks:[0,0],points:0,rematch:[]},now);
}

export function legalCards(hand:number[],trick:Play[]) {
  if(!trick.length)return hand;
  const follow=hand.filter(c=>suit(c)===suit(trick[0].card));
  return follow.length?follow:hand;
}

// This is the only projection sent to a client. Never expose the remaining
// deal, including the trump caller's eight covered cards.
export function view(s:Match,userId:string) {
  const {hands,...visible}=s;
  const seat=s.seats.findIndex(p=>p?.id===userId&&!p.isBot);
  const counts=hands.map((h,i)=>s.phase==="trump" ? (i===s.hakim?5:0) : h.length);
  const hand=seat<0?[]:hands[seat].slice(0,counts[seat]).sort((a,b)=>suit(a)-suit(b)||b-a);
  const legal=s.phase==="playing" && s.turn===seat ? legalCards(hand,s.trick) : [];
  return {...visible,counts,hand,legal};
}
export type PublicMatch=ReturnType<typeof view>;

export function winner(trick:Play[],trump:number){
  const lead=suit(trick[0].card);
  const value=(card:number)=>rank(card)+(suit(card)===trump?26:suit(card)===lead?13:0);
  return trick.reduce((best,p)=>value(p.card)>value(best.card)?p:best);
}

function chooseTrump(firstFive:number[]){
  const values=[0,0,0,0];
  for(const c of firstFive) values[suit(c)]+=10+Math.max(0,rank(c)-7)*2;
  return values.indexOf(Math.max(...values));
}

// No opponent hands or future cards are made available to this strategy.
export function chooseCard(hand:number[],trick:Play[],trump:number,seat:number) {
  const cost=(c:number)=>rank(c)+(suit(c)===trump?16:0);
  const legal=[...legalCards(hand,trick)].sort((a,b)=>cost(a)-cost(b));
  if(!trick.length){
    const ace=legal.find(c=>rank(c)===12 && suit(c)!==trump);
    if(ace!==undefined)return ace;
    const count=(c:number)=>hand.filter(x=>suit(x)===suit(c)).length;
    return legal.sort((a,b)=>count(b)-count(a))[0];
  }
  const leading=winner(trick,trump);
  if(leading.seat%2===seat%2) return legal[0];
  const winning=legal.filter(card=>winner([...trick,{card,seat}],trump).seat===seat);
  if(!winning.length)return legal[0];
  if(trick.length<3 && suit(winning[0])!==trump)return winning[winning.length-1];
  return winning[0];
}

function put(s:Match,card:number,now:number):Match {
  const trick=[...s.trick,{seat:s.turn,card}];
  const hands=s.hands.map((hand,i)=>i===s.turn?hand.filter(c=>c!==card):hand);
  if(trick.length<4)return timed({...s,hands,trick,turn:next(s.turn)},now);
  const turn=winner(trick,s.trump!).seat;
  const tricks=[...s.tricks];
  tricks[turn%2]++;
  return {...s,hands,trick,tricks,turn,phase:"collect",deadline:now+1750};
}

function collect(s:Match,now:number):Match {
  const team=s.turn%2;
  if(s.tricks[team]<7)return timed({...s,trick:[],phase:"playing"},now);
  const scores=[...s.scores];
  const points=s.tricks[1-team]!==0?1:team===s.hakim%2?2:3;
  scores[team]+=points;
  const done=scores[team]>=7;
  return {...s,points,scores,phase:done?"finished":"round",deadline:done?0:now+3600};
}

export function tick(s:Match,now:number,random:Random=randomInt):Match {
  if(!humans(s).length || !s.deadline || now<s.deadline)return s;
  switch(s.phase){
    case "collect": return collect(s,now);
    case "round": return deal(s,s.turn%2===s.hakim%2?s.hakim:next(s.hakim),now,random);
    case "trump": return timed({...s,phase:"playing",trump:chooseTrump(s.hands[s.turn].slice(0,5))},now);
    case "playing": return put(s,chooseCard(s.hands[s.turn],s.trick,s.trump!,s.turn),now);
    default: return s;
  }
}

export function apply(s:Match,cmd:Command,actor:Player,now=Date.now(),random:Random=randomInt):Match {
  const seat=s.seats.findIndex(p=>p?.id===actor.id && !p.isBot);
  const seats=[...s.seats];
  if(cmd.action==="join"){
    if(seat!==-1)return s;
    const empty=seats.indexOf(null);
    if(empty<0||s.phase!=="lobby")throw new HokmError("Table full");
    seats[empty]=actor;
    return {...s,seats};
  }
  if(seat<0)throw new HokmError("No seat");
  if(cmd.action==="leave"){
    seats[seat]=s.phase==="lobby"?null:bot(seat);
    const remaining=seats.find(p=>p&&!p.isBot);
    const hostId=s.hostId===actor.id?remaining?.id??"":s.hostId;
    const departingTurn=seat===s.turn && (s.phase==="trump" || s.phase==="playing");
    const deadline=departingTurn?Math.min(s.deadline,now+BOT_MS):s.deadline;
    return {...s,seats,hostId,deadline,rematch:s.rematch.filter(id=>id!==actor.id)};
  }
  if(s.phase==="lobby"){
    if(cmd.action==="sit" && !seats[cmd.seat]){
      seats[cmd.seat]=seats[seat];seats[seat]=null;
      return {...s,seats};
    }
    if(s.hostId!==actor.id)throw new HokmError("Host only");
    if(cmd.action==="add_bot"&&!seats[cmd.seat])seats[cmd.seat]=bot(cmd.seat);
    else if(cmd.action==="remove_bot"&&seats[cmd.seat]?.isBot)seats[cmd.seat]=null;
    else if(cmd.action==="fill_bots")return {...s,seats:seats.map((p,i)=>p??bot(i))};
    else if(cmd.action==="start"&&seats.every(Boolean))return deal(s,random(4),now,random);
    else throw new HokmError("Check seats");
    return {...s,seats};
  }
  if(s.phase==="finished" && cmd.action==="rematch"){
    const rematch=[...new Set([...s.rematch,actor.id])];
    return humans(s).every(p=>rematch.includes(p.id))
      ? deal({...s,round:0,scores:[0,0]},random(4),now,random) : {...s,rematch};
  }
  if(s.turn!==seat || now>=s.deadline)throw new HokmError("Not your turn");
  if(s.phase==="trump"&&cmd.action==="trump")return timed({...s,trump:cmd.suit,phase:"playing"},now);
  if(s.phase==="playing"&&cmd.action==="play"){
    if(!legalCards(s.hands[seat],s.trick).includes(cmd.card))throw new HokmError("Follow suit");
    return put(s,cmd.card,now);
  }
  throw new HokmError("Invalid action");
}
