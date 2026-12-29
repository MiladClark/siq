import test from "node:test";
import assert from "node:assert/strict";
import {
  apply, newTable, tick, humans, legalCards, winner, view, chooseCard, HokmError,
} from "../apps/web/src/lib/games/siqhokm-engine.ts";

const people = ["Alice","Ben","Colin","Dana","Ed"].map(name=>({id:name,name}));
const [a,b,c,d,e]=people;
const first=()=>0;
const cmd=(s,action,actor=a,extra={})=>apply(s,{action,...extra},actor,100,first);
const lobby=()=>[b,c,d].reduce((s,p)=>cmd(s,"join",p),newTable(a));
const start=()=>cmd(lobby(),"start");
const called=()=>cmd(start(),"trump",a,{suit:2});

test("siqhokm has four seats, selectable partners and host-only bots",()=>{
  const table=cmd(cmd(newTable(a),"join",b),"sit",b,{seat:2});
  assert.equal(table.seats[2].id,b.id);
  assert.throws(()=>cmd(table,"start"),HokmError);
  assert.throws(()=>cmd(table,"fill_bots",b),HokmError);
  assert.throws(()=>cmd(table,"sit",b,{seat:0}),HokmError);
  const full=cmd(table,"fill_bots");
  assert.equal(humans(full).length,2);
  assert.throws(()=>cmd(full,"remove_bot",a,{seat:2}),HokmError);
  const open=cmd(full,"remove_bot",a,{seat:1});
  assert.equal(cmd(open,"add_bot",a,{seat:1}).seats[1].isBot,true);
  assert.throws(()=>cmd(full,"join",e),HokmError);
  assert.throws(()=>cmd(full,"start",b),HokmError);
  assert.equal(cmd(full,"leave").hostId,b.id);
});

test("only the Hakem sees five cards, then each seat sees exactly its own hand",()=>{
  const s=start();
  assert.equal(s.hakim,0);
  assert.equal(new Set(s.hands.flat()).size,52);
  for (const p of people){
    const visible=view(s,p.id);
    assert.equal(visible.hand.length,p===a?5:0);
    assert.deepEqual(visible.counts,[5,0,0,0]);
    assert.deepEqual(visible.legal,[]);
    assert(!("hands" in visible));
  }
  assert.throws(()=>cmd(s,"trump",b,{suit:2}),HokmError);
  const t=cmd(s,"trump",a,{suit:2});
  for(const [seat,p] of people.entries()){
    const visible=view(t,p.id);
    assert(!("hands" in visible));
    assert.deepEqual(new Set(visible.hand),new Set(t.hands[seat]??[]));
    assert.equal(visible.legal.length,seat===0?13:0);
  }
  assert.throws(()=>cmd(t,"play",a,{card:t.hands[1][0]}),HokmError);
  assert.throws(()=>cmd(t,"play",b,{card:t.hands[1][0]}),HokmError);
  assert.throws(()=>cmd(t,"trump",a,{suit:1}),HokmError);
});

test("follow suit, trump, aces and the winning lead are enforced on the server",()=>{
  let s={...called(),hands:[[12],[4,38],[26],[27]]};
  s=cmd(s,"play",a,{card:12});
  assert.deepEqual(legalCards(s.hands[1],s.trick),[4]);
  assert.throws(()=>cmd(s,"play",b,{card:38}),/Follow suit/);
  s=cmd(s,"play",b,{card:4});
  s=cmd(s,"play",c,{card:26});
  s=cmd(s,"play",d,{card:27});
  assert.equal(winner(s.trick,1).seat,0);
  assert.equal(s.phase,"collect");
  assert.equal(s.turn,3);
  assert.deepEqual(s.tricks,[0,1]);
  assert.equal(tick(s,s.deadline-1),s);
  const next=tick(s,s.deadline);
  assert.deepEqual(next.trick,[]);
  assert.equal(next.turn,3);
  assert.equal(next.phase,"playing");
});

test("single, Kot and Hakem Koti score once, rotate Hakem and end at seven",()=>{
  for(const [turn,tricks,score,nextHakim] of [[0,[7,1],1,0],[2,[7,0],2,0],[1,[0,7],3,1],[3,[1,7],1,1]]){
    const table={...called(),phase:"collect",tricks,turn};
    const scored=tick(table,table.deadline);
    assert.equal(scored.phase,"round");
    assert.equal(scored.scores[turn%2],score);
    assert.equal(tick(scored,table.deadline),scored);
    const next=tick(scored,scored.deadline);
    assert.equal(next.hakim,nextHakim);
    assert.equal(next.round,2);
    assert.deepEqual(next.tricks,[0,0]);
    const end=tick({...table,scores:[6,6]},table.deadline);
    assert.equal(end.phase,"finished");
    const rematch=[a,b,c,d].reduce((s,p)=>cmd(s,"rematch",p),end);
    assert.equal(rematch.phase,"trump");
    assert.deepEqual(rematch.scores,[0,0]);
  }
});

test("bot protects a winning partner, follows suit and spends the lowest winning trump",()=>{
  assert.equal(chooseCard([3,8,12],[{seat:0,card:9},{seat:1,card:7}],1,2),3);
  assert.equal(chooseCard([9,14],[{seat:0,card:12}],1,1),9);
  assert.equal(chooseCard([16,14,50],[{seat:0,card:12}],1,1),14);
});

test("departure leaves a bot in the same seat but the last human ends all activity",()=>{
  let s=start();
  s=cmd(s,"leave",a);
  assert.equal(s.hostId,b.id);
  assert.equal(s.seats[0].isBot,true);
  assert.equal(view(s,a.id).hand.length,0);
  assert.equal(view(s,s.seats[0].id).hand.length,0);
  assert.throws(()=>cmd(s,"join",a),HokmError);
  assert.equal(tick(s,s.deadline).phase,"playing");
  for(const p of [b,c,d])s=cmd(s,"leave",p);
  assert.equal(humans(s).length,0);
  assert.equal(tick(s,s.deadline+90000),s);
});

test("seeded matches with three bots finish without duplicate plays or stale turn timers",()=>{
  let seed=219;
  const rand=n=>Math.floor(((seed=seed*16807%2147483647)/2147483647)*n);
  for(let i=0;i<8;i++){
    let s=apply(cmd(newTable(a),"fill_bots"),{action:"start"},a,100,rand);
    const used=new Set();
    for(let j=0;j<1100&&s.phase!=="finished";j++){
      const prev=s;
      assert.equal(tick(prev,prev.deadline-1,rand),prev);
      s=tick(prev,prev.deadline,rand);
      if(prev.phase==="round")used.clear();
      if(prev.phase==="playing"){
        const card=s.trick.at(-1).card;
        assert(!used.has(card));
        assert(legalCards(prev.hands[prev.turn],prev.trick).includes(card));
        used.add(card);
      }
      assert.equal(s.hands.flat().length+used.size,52);
    }
    assert.equal(s.phase,"finished");
    assert(s.scores[s.turn%2]>=7);
    assert.equal(cmd(s,"rematch").phase,"trump");
  }
});
