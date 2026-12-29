import { randomInt } from "node:crypto";
import phe from "phe";

export type Mode = "holdem"|"omaha"|"turbo"|"master";
export type Player = {id:string;name:string;avatarUrl?:string|null;avatarColor?:string;isBot?:boolean};
type Move = "fold"|"check"|"call"|"raise";
export type Command =
  | {action:"standings"}
  | {action:"exchange";coins:number;sequence:number}
  | {action:"gift";to:string;amount:number}
  | {action:"create";mode:Mode;buyIn:number}
  | {action:"join";buyIn:number}
  | {action:"leave"|"ready"|"start"|"add_bot"|"rebuy"|"fold"|"check"|"call"}
  | {action:"remove_bot";id:string}
  | {action:"raise";to:number};

type Seat = Player & {
  stack:number; paid:number; bet:number; cards:number[];
  folded:boolean; left:boolean; ready:boolean; actedAt:number|null;
  last:Move|"sb"|"bb"|"allin"|""; won:number; refund:number; rank:number|null;
};
export type Match = {
  gifts?:{from:string;to:string;amount:number;seq:number;at:number}[];
  prizes?:Record<string,number>;
  mode:Mode; buyIn:number; hostId:string; seats:Seat[];
  phase:"lobby"|"playing"|"result"; hand:number; board:number[]; deck:number[];
  dealer:number; turn:number; deadline:number; blind:number; price:number; increment:number;
  pots:{amount:number;winners:string[]}[];
};
export class PokerError extends Error {}
type Random = (max:number)=>number;
const seated = (s:Match)=>s.seats.filter(p=>!p.left);
export const humans = (s:Match)=>seated(s).filter(p=>!p.isBot);
const active = (s:Match)=>s.seats.filter(p=>!p.folded&&p.cards.length);
const total = (players:Seat[])=>players.reduce((n,p)=>n+p.paid,0);
const fresh = (p:Player,stack:number):Seat=>({
  ...p,stack,paid:0,bet:0,cards:[],folded:false,left:false,ready:false,actedAt:null,
  last:"",won:0,refund:0,rank:null,
});

export function newTable(host:Player,mode:Mode,buyIn:number):Match {
  return {mode,buyIn,hostId:host.id,seats:[fresh(host,buyIn)],phase:"lobby",hand:0,
    board:[],deck:[],dealer:-1,turn:-1,deadline:0,blind:buyIn/50,price:0,increment:0,pots:[]};
}

const encode=(card:number)=>"23456789TJQKA"[card%13]+"shcd"[Math.floor(card/13)];
// In Omaha exactly two private cards and three board cards must play.
export function strength(cards:number[],board:number[]) {
  const h=cards.map(encode),b=board.map(encode);
  if(h.length===2)return phe.evaluateCards([...h,...b]);
  let best=Infinity;
  for(let i=0;i<h.length;i++)for(let j=0;j<i;j++)
    for(let x=0;x<b.length;x++)for(let y=0;y<x;y++)for(let z=0;z<y;z++)
      best=Math.min(best,phe.evaluateCards([h[i],h[j],b[x],b[y],b[z]]));
  return best;
}

// Resolve each contribution level independently. A lone contribution is
// uncalled money, never a win. Odd chips go clockwise after the button.
export function settle(s:Match) {
  const live=active(s);
  const scores=new Map(live.map(p=>[p,live.length===1?0:strength(p.cards,s.board)]));
  if(live.length>1)for(const p of live)p.rank=phe.handRank(scores.get(p)!);
  const order=[...s.seats.slice(s.dealer+1),...s.seats.slice(0,s.dealer+1)];
  let base=0;
  for(const limit of [...new Set(order.map(p=>p.paid))].sort((a,b)=>a-b)){
    if(!limit)continue;
    const contributors=order.filter(p=>p.paid>=limit);
    const amount=(limit-base)*contributors.length;
    base=limit;
    const eligible=contributors.filter(p=>scores.has(p));
    if(contributors.length===1||!eligible.length){
      // Also covers outstanding bets abandoned by simultaneous departures.
      for(const p of contributors)p.refund+=amount/contributors.length;
      continue;
    }
    const best=Math.min(...eligible.map(p=>scores.get(p)!));
    const winners=eligible.filter(p=>scores.get(p)===best);
    winners.forEach((p,i)=>p.won+=Math.floor(amount/winners.length)+Number(i<amount%winners.length));
    s.pots.push({amount,winners:winners.map(p=>p.id)});
  }
  for(const p of s.seats){
    p.stack+=p.won+p.refund;
    p.ready=false;
  }
  s.phase="result";
  s.deadline=0;
  s.turn=-1;
}

function next(s:Match,after:number,test:(p:Seat)=>boolean){
  for(let n=1;n<=s.seats.length;n++){
    const i=(after+n)%s.seats.length;
    if(test(s.seats[i]))return i;
  }
  return -1;
}
const funded=(p:Seat)=>!p.left&&p.stack>0;
const duration=(s:Match)=>s.mode==="turbo"?12000:30000;
function pay(p:Seat,amount:number){
  const chips=Math.min(p.stack,amount);
  p.stack-=chips;p.paid+=chips;p.bet+=chips;
  if(!p.stack)p.last="allin";
}

function advance(s:Match,after:number,now:number){
  if(active(s).length<=1)return settle(s);
  const able=active(s).filter(funded);
  // No dry side pot. A last player with chips need only match a real wager.
  if(able.length===1)s.price=Math.max(...active(s).map(p=>p.bet));
  s.turn=next(s,after,p=>funded(p)&&!p.folded&&p.cards.length>0&&
    (p.bet<s.price||(able.length>1&&p.actedAt===null)));
  if(s.turn>=0){
    s.deadline=now+(s.seats[s.turn].isBot?900:duration(s));
    return;
  }
  if(able.length<2)s.board.push(...s.deck.splice(0,5-s.board.length));
  if(s.board.length===5)return settle(s);
  s.board.push(...s.deck.splice(0,s.board.length?1:3));
  for(const p of s.seats){
    p.bet=0;p.actedAt=null;
    if(!p.folded&&p.stack)p.last="";
  }
  s.price=0;s.increment=s.blind;
  advance(s,s.dealer,now);
}

function deal(s:Match,now:number,random:Random){
  // Practice bots top up between hands. Master tables have only human seats.
  for(const p of seated(s))if(p.isBot&&!p.stack)p.stack=s.buyIn;
  const players=s.seats.filter(funded);
  if(players.length<2||!players.some(p=>!p.isBot)||players.some(p=>!p.isBot&&p.id!==s.hostId&&!p.ready))
    throw new PokerError("Waiting for players");
  const button=s.hand?next(s,s.dealer,funded):s.seats.indexOf(players[random(players.length)]);
  const id=s.seats[button].id;
  s.seats=seated(s).map(p=>fresh({id:p.id,name:p.name,avatarUrl:p.avatarUrl,avatarColor:p.avatarColor,isBot:p.isBot},p.stack));
  s.dealer=s.seats.findIndex(p=>p.id===id);
  s.phase="playing";s.pots=[];s.board=[];
  s.blind=s.buyIn/50*(s.mode==="turbo"?2**Math.min(5,Math.floor(s.hand/4)):1);
  s.hand++;
  s.deck=Array.from({length:52},(_,i)=>i);
  for(let i=51;i>0;i--){
    const j=random(i+1);
    [s.deck[i],s.deck[j]]=[s.deck[j],s.deck[i]];
  }
  for(const p of s.seats)if(funded(p))p.cards=s.deck.splice(0,s.mode==="omaha"?4:2);
  const small=players.length===2?s.dealer:next(s,s.dealer,funded);
  const big=next(s,small,funded);
  s.seats[small].last="sb";pay(s.seats[small],s.blind/2);
  s.seats[big].last="bb";pay(s.seats[big],s.blind);
  s.increment=s.price=s.blind;
  advance(s,big,now);
}

function limits(s:Match,p:Seat){
  const due=s.price-p.bet;
  const all=p.bet+p.stack;
  const max=s.mode==="omaha"?Math.min(all,s.price+total(s.seats)+due):all;
  const min=Math.min(all,s.price+s.increment);
  const reopened=p.actedAt===null||s.price-p.actedAt>=s.increment;
  return {call:Math.min(due,p.stack),min,max,canRaise:reopened&&max>s.price&&max>=min&&
    active(s).some(other=>other!==p&&funded(other)&&other.bet+other.stack>s.price)};
}
function move(s:Match,cmd:Command,now:number){
  const p=s.seats[s.turn],l=limits(s,p);
  if(cmd.action==="fold")p.folded=true;
  else if(cmd.action==="raise"&&l.canRaise&&Number.isSafeInteger(cmd.to)&&cmd.to>=l.min&&cmd.to<=l.max){
    s.increment=Math.max(s.increment,cmd.to-s.price);
    s.price=cmd.to;
  }else if(cmd.action!==(l.call?"call":"check"))throw new PokerError("Illegal move");
  p.last=cmd.action as Move;
  if(!p.folded)pay(p,s.price-p.bet);
  p.actedAt=s.price;
  advance(s,s.turn,now);
}

// Sample unknown cards only. The bot has no access to the draw pile or other hands.
function decide(mode:Mode,cards:number[],board:number[],players:number,pot:number,blind:number,
  l:ReturnType<typeof limits>,random:Random):Command {
  const pool=Array.from({length:52},(_,i)=>i).filter(c=>!cards.includes(c)&&!board.includes(c));
  const trials=mode==="omaha"?32:100;
  let wins=0;
  for(let n=0;n<trials;n++){
    const draw=[...pool];
    const take=(count:number)=>Array.from({length:count},()=>draw.splice(random(draw.length),1)[0]);
    const river=[...board,...take(5-board.length)];
    const score=strength(cards,river);
    let tied=1;
    for(let i=1;i<players;i++){
      const rival=strength(take(cards.length),river);
      if(rival<score){tied=0;break;}
      if(rival===score)tied++;
    }
    if(tied)wins+=1/tied;
  }
  const equity=wins/trials;
  if(l.canRaise&&((equity>1.5/players&&random(100)<55)||random(100)<5))
    return {action:"raise",to:Math.min(l.max,l.min+Math.floor(pot/2/blind)*blind)};
  return {action:!l.call?"check":equity+.04>=l.call/(pot+l.call)?"call":"fold"};
}
export function tick(state:Match,now:number,random:Random=randomInt){
  if(state.phase!=="playing"||now<state.deadline||!humans(state).length)return state;
  const s=structuredClone(state),p=s.seats[s.turn],l=limits(s,p);
  const cmd:Command=p.isBot?decide(s.mode,p.cards,s.board,active(s).length,total(s.seats),s.blind,l,random)
    :{action:l.call?"fold":"check"};
  move(s,cmd,now);
  return s;
}

const bots=["Rio","Mina","Max","Zoe","Neo","Nika"];
function add(s:Match,p:Player){
  if(seated(s).length>=6)throw new PokerError("Table full");
  const index=s.seats.findIndex(old=>old.left&&old.id===p.id);
  const vacant=index===-1?s.seats.findIndex(old=>old.left):index;
  if(vacant<0)s.seats.push(fresh(p,s.buyIn));
  else s.seats[vacant]=fresh(p,s.buyIn);
}

export function apply(state:Match,cmd:Command,actor:Player,now=Date.now(),random:Random=randomInt){
  const s=structuredClone(state);
  const p=seated(s).find(x=>x.id===actor.id&&!x.isBot);
  const host=actor.id===s.hostId;
  if(cmd.action==="join"){
    if(p)return state;
    if(s.phase==="playing"||cmd.buyIn!==s.buyIn)throw new PokerError("Check table");
    add(s,actor);
    return s;
  }
  if(!p)throw new PokerError("No seat");
  if(cmd.action==="gift"){
    if(cmd.to===actor.id||!humans(s).some(q=>q.id===cmd.to)||![10,50,100,500].includes(cmd.amount))
      throw new PokerError("Invalid gift");
    const gifts=s.gifts??[];
    if(gifts.some(g=>g.from===actor.id&&now-g.at<1200))throw new PokerError("Please wait");
    const seq=(gifts.at(-1)?.seq??0)+1;
    s.gifts=[...gifts.slice(-5),{from:p.id,to:cmd.to,amount:cmd.amount,at:now,seq}];
    return s;
  }
  if(cmd.action==="leave"){
    p.left=true;
    if(host)s.hostId=humans(s)[0]?.id??"";
    if(s.phase==="playing"&&!p.folded&&p.cards.length&&p.stack){
      p.folded=true;p.last="fold";
      const priorTurn=s.turn,deadline=s.deadline;
      advance(s,(priorTurn+s.seats.length-1)%s.seats.length,now);
      if(s.turn===priorTurn&&s.board.length===state.board.length)s.deadline=deadline;
    }
    return s;
  }
  if(s.phase==="playing"){
    if(p!==s.seats[s.turn]||now>=s.deadline)throw new PokerError("Not your turn");
    move(s,cmd,now);
    return s;
  }
  if(cmd.action==="ready"&&!host&&p.stack)p.ready=!p.ready;
  else if(cmd.action==="start"&&host)deal(s,now,random);
  else if(cmd.action==="rebuy"&&!p.stack){p.stack=s.buyIn;p.ready=false;}
  else if(cmd.action==="add_bot"&&host&&s.mode!=="master"){
    const name=bots.find(n=>!seated(s).some(x=>x.id==="bot-"+n));
    if(!name)throw new PokerError("Table full");
    add(s,{id:"bot-"+name,name,isBot:true});
  }else if(cmd.action==="remove_bot"&&host){
    const bot=seated(s).find(x=>x.isBot&&x.id===cmd.id);
    if(!bot)throw new PokerError("Invalid bot");
    bot.left=true;
  }else throw new PokerError("Invalid action");
  return s;
}

export function view(s:Match,userId:string){
  const me=humans(s).find(p=>p.id===userId);
  const reveal=s.phase==="result"&&active(s).length>1;
  const {mode,buyIn,hostId,phase,hand,board,dealer,turn,deadline,blind,price,pots}=s;
  return {mode,buyIn,hostId,phase,hand,board,dealer,turn,deadline,blind,price,pots,
    gifts:s.gifts??[],prizes:s.prizes??{},
    pot:s.phase==="result"?s.pots.reduce((n,p)=>n+p.amount,0):total(s.seats),
    limits:me&&s.seats[s.turn]===me?limits(s,me):null,duration:duration(s),
    seats:s.seats.map(p=>{
      const show=p===me||(reveal&&!p.folded);
      const rank=p===me&&p.cards.length&&s.board.length>=3?phe.handRank(strength(p.cards,s.board)):p.rank;
      return {...p,cards:show?p.cards:[],rank};
    })};
}
export type PublicMatch=ReturnType<typeof view>;
