import test from "node:test";
import assert from "node:assert/strict";
import {apply, newTable, tick, view, strength, settle, PokerError, humans} from "../apps/web/src/lib/games/siqpoker-engine.ts";
const [a,b,c,d,e,f,g]="ABCDEFG".split("").map(id=>({id,name:id}));
const first=()=>0;
const step=(s,player,action,options={})=>apply(s,{action,...options},player,100,first);
const go=(s,action,to)=>step(s,s.seats[s.turn],action,{to});
function table(mode="holdem",players=[b]){
  let s=newTable(a,mode,500);
  for(const p of players)s=step(step(s,p,"join",{buyIn:500}),p,"ready");
  return s;
}
const start=(mode,players)=>step(table(mode,players),a,"start");
const chips=s=>s.seats.reduce((n,p)=>n+p.stack+(s.phase==="playing"?p.paid:0),0);

test("gifts are separate from betting, limited to other seated humans and rate limited",()=>{
  const s=start("master");
  const gift=(state,recipient,amount=50)=>step(state,b,"gift",{to:recipient.id,amount});
  const result=gift(s,a);
  assert.deepEqual(result.gifts,[{from:b.id,to:a.id,amount:50,at:100,seq:1}]);
  assert.deepEqual({...result,gifts:undefined},{...s,gifts:undefined});
  for(const invalid of [()=>gift(result,a),()=>gift(s,b),()=>gift(s,c),()=>gift(s,a,1),
    ()=>gift(step(s,a,"leave"),a),()=>gift(step(s,b,"leave"),a)])assert.throws(invalid,PokerError);
  const bots=step(table(),a,"add_bot");
  assert.throws(()=>gift(bots,bots.seats[2]),PokerError);
});

test("seat limit, master buy-in, host authority and explicit ready",()=>{
  const s=table("master",[b,c,d,e,f]);
  assert.throws(()=>step(s,g,"join",{buyIn:500}),PokerError);
  assert.throws(()=>step(table("master"),a,"add_bot"),PokerError);
  assert.throws(()=>step(s,b,"start"),PokerError);
  assert.throws(()=>step(step(s,b,"ready"),a,"start"),PokerError);
  assert.throws(()=>step(table(),c,"join",{buyIn:2000}),PokerError);
  assert.equal(step(s,a,"leave").hostId,b.id);
});

test("heads-up button posts small blind, big blind option, reverse order postflop and rotate",()=>{
  let s=start();
  assert.equal(s.turn,0);
  assert.deepEqual(s.seats.map(p=>p.bet),[5,10]);
  assert.throws(()=>step(s,b,"call"),PokerError);
  assert.throws(()=>go(s,"check"),PokerError);
  assert.throws(()=>go(s,"raise",19),PokerError);
  assert.throws(()=>go(s,"raise",501),PokerError);
  s=go(s,"call");
  assert.equal(s.turn,1);
  s=go(s,"check");
  assert.equal(s.turn,1);
  assert.equal(s.board.length,3);
  for(let i=0;i<6;i++)s=go(s,"check");
  assert.equal(s.phase,"result");assert.equal(chips(s),1000);
  assert.equal(view(s,a.id).seats[1].cards.length,2);
  s=step(step(s,b,"ready"),a,"start");
  assert.equal(s.dealer,1);
});

test("private hands stay hidden from spectators and opponents, even after a fold",()=>{
  let s=start("master");
  assert.ok(!("deck" in view(s,a.id)));
  assert.deepEqual(view(s,a.id).seats[1].cards,[]);
  assert.deepEqual(view(s,c.id).seats.map(p=>p.cards),[[],[]]);
  assert.equal(view(s,b.id).limits,null);
  s=go(s,"fold");
  assert.deepEqual(view(s,a.id).seats[1].cards,[]);
  assert.deepEqual(s.seats.map(p=>p.stack),[495,505]);
  assert.equal(s.seats[1].refund,5);
});

test("Omaha uses exactly two private cards, pot-sized raise includes the call",()=>{
  const board=[8,9,10,11,12];
  assert.equal(strength([13,15],board),1);
  assert.ok(strength([13,15,27,30],board)>1);
  assert.equal(strength([8,9,18,48],[10,11,12,13,14]),1);
  const s=start("omaha");
  assert.equal(s.seats[0].cards.length,4);
  assert.equal(view(s,a.id).limits.max,30);
  assert.throws(()=>go(s,"raise",31),PokerError);
  assert.equal(view(go(s,"raise",30),b.id).limits.max,90);
});

test("short all-in cannot reopen action before a full raise",()=>{
  const t=table("holdem",[b,c]);
  t.seats[2].stack=45;
  let s=step(t,a,"start");
  s=go(s,"raise",40);
  s=go(s,"call");s=go(s,"raise",45);
  assert.equal(view(s,a.id).limits.canRaise,false);
  assert.throws(()=>go(s,"raise",100),PokerError);
  s=go(go(s,"call"),"call");
  assert.equal(s.board.length,3);
  assert.equal(chips(s),1045);
});

test("multiple all-ins pay main and side pots and return unmatched chips",()=>{
  const s=start("holdem",[b,c]);
  s.board=[0,2,5,19,34];
  s.seats.forEach((p,i)=>{p.stack=0;p.paid=[50,100,140][i];p.cards=[[12,11],[25,38],[23,36]][i]});
  settle(s);
  assert.deepEqual(s.seats.map(p=>p.stack),[150,100,40]);
  assert.deepEqual(s.pots.map(p=>p.amount),[150,100]);
  assert.equal(s.seats[2].refund,40);
});

test("ties split with odd chip clockwise from dealer",()=>{
  const s=start("holdem",[b,c]);
  s.board=[8,9,10,11,12];
  s.seats.forEach((p,i)=>{p.stack=0;p.paid=5;p.cards=[13+2*i,14+2*i]});
  s.seats[2].folded=true;
  settle(s);
  assert.deepEqual(s.seats.map(p=>p.stack),[7,8,0]);
});

test("timeouts check or fold, turbo escalates, departures free seats without resetting the turn",()=>{
  const t=table("turbo",[b,c]);t.hand=4;
  const s=step(t,a,"start");
  assert.equal(s.deadline,12100);assert.equal(s.blind,20);
  assert.equal(tick(s,200),s);
  const waiting=s.seats.find((p,i)=>i!==s.turn&&!p.bet)||s.seats[(s.turn+1)%3];
  const after=apply(s,{action:"leave"},waiting,600);
  assert.equal(humans(after).length,2);
  assert.equal(after.deadline,s.deadline);
  assert.equal(tick(s,s.deadline).seats[s.turn].folded,true);
  const bb=go(start(),"call");
  assert.equal(tick(bb,bb.deadline).board.length,3);
});

test("a player leaving all in remains eligible, and the remaining caller cannot bet into an empty side pot",()=>{
  let s=go(start("master"),"raise",500);
  s=step(s,a,"leave");
  assert.equal(view(s,b.id).limits.canRaise,false);
  s=go(s,"call");
  assert.equal(s.board.length,5);assert.equal(chips(s),1000);
  assert.equal(s.phase,"result");
});

test("busted practice bots reload, but a table cannot run bot-only hands",()=>{
  const s=step(step(newTable(a,"holdem",500),a,"add_bot"),a,"add_bot");
  s.seats[1].stack=0;
  assert.equal(chips(step(s,a,"start")),1500);
  s.seats[0].stack=0;
  assert.throws(()=>step(s,a,"start"),PokerError);
});

test("six-player bot hands terminate, conserve chips and never duplicate cards",()=>{
  let seed=11;
  const random=max=>((seed=Math.imul(seed,1664525)+1013904223>>>0)%max);
  for(const mode of ["holdem","omaha","turbo"]){
    let s=newTable(a,mode,500);
    for(let i=0;i<5;i++)s=step(s,a,"add_bot");
    s=apply(s,{action:"start"},a,100,random);
    for(let i=0;i<120&&s.phase==="playing";i++){
      const l=view(s,a.id).limits;
      s=l?go(s,l.call?"call":"check"):tick(s,s.deadline,random);
      assert.equal(chips(s),3000);
      assert.equal(new Set([...s.deck,...s.board,...s.seats.flatMap(p=>p.cards)]).size,52);
    }
    assert.equal(s.phase,"result");
    assert.equal(humans(step(s,a,"leave")).length,0);
  }
});
