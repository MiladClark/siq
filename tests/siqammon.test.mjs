import test from "node:test";
import assert from "node:assert/strict";
import { newTable, apply, destinations, legalMoves, tick, TURN_MS, TableError } from "../apps/web/src/lib/games/siqammon-engine.ts";

const a = {id:"a",name:"A"}, b = {id:"b",name:"B"};
const cmd = (s,action,p=a,rng=()=>0.95) => apply(s,{action},p,100,rng);
const start = () => cmd(cmd(newTable(a),"join",b),"start");
function setup(points,dice,bar=[0,0],off=[0,0]){
  const s=start();
  s.board={points:Array(24).fill(0),bar,off};
  for (const [pip,count] of Object.entries(points)) s.board.points[Number(pip)-1]=count;
  s.remaining=s.dice=dice;
  return s;
}
const play=(s,m,p=a)=>apply(s,{...m,action:"move"},p,101);

test("siqammon seats two, starts with distinct dice and enforces the turn",()=>{
  const lobby=cmd(newTable(a),"join",b);
  assert.throws(()=>cmd(lobby,"join",{id:"c"}),TableError);
  assert.throws(()=>cmd(lobby,"start",b),TableError);
  const s=start();
  assert.deepEqual(s.dice,[6,5]);
  assert.equal(s.turn,0);
  assert.equal(cmd(lobby,"start",a,()=>0).turn,1);
  assert.throws(()=>cmd(s,"roll"),TableError);
  assert.throws(()=>cmd(s,"end_turn"),TableError);
  assert.throws(()=>play(s,legalMoves(s)[0],b),TableError);
  assert.throws(()=>play(s,{from:23,to:0,die:6}),TableError);
  assert.deepEqual(cmd(s,"leave").players,[b]);
});

test("a checker on the bar must enter, can hit a blot and undo exactly",()=>{
  const s=setup({24:-2,23:-1,6:4},[1,2],[1,0]);
  assert.deepEqual(legalMoves(s),[{from:"bar",to:22,die:2}]);
  const hit=play(s,legalMoves(s)[0]);
  assert.deepEqual(hit.board.bar,[0,1]);
  assert.equal(hit.board.points[22],1);
  assert.deepEqual(cmd(hit,"undo"),s);
  const blocked=setup({24:-2,23:-2},[1,2],[2,0]);
  assert.deepEqual(legalMoves(blocked),[]);
  assert.equal(cmd(blocked,"end_turn").turn,1);
});

test("choose moves that use both dice, and the higher die when only one can play",()=>{
  const s=setup({2:1},[1,2],[0,0],[14,0]);
  assert.deepEqual(legalMoves(s),[{from:1,to:0,die:1}]);
  const single=setup({1:1},[5,6],[0,0],[14,0]);
  assert.deepEqual(legalMoves(single),[{from:0,to:"off",die:6}]);
  assert.deepEqual(legalMoves(setup({24:-2},[1,2],[1,0])),[{from:"bar",to:22,die:2}]);
  assert.deepEqual(legalMoves(setup({1:2,5:1},[6])),[{from:4,to:"off",die:6}]);
  assert(!legalMoves(setup({6:2,7:1},[6])).some(m=>m.to==="off"));
});

test("a destination spends the matching die or a legal sequence without selecting numbers",()=>{
  const s=setup({13:1,10:-1},[3,5]);
  assert.deepEqual(new Set(destinations(s,12).keys()),new Set([9,7,4]));
  assert.deepEqual(play(s,{from:12,to:9}).remaining,[5]);
  assert.deepEqual(play(s,{from:12,to:7}).remaining,[3]);
  const combined=play(s,{from:12,to:4});
  assert.deepEqual(combined.remaining,[]);
  assert.equal(combined.board.points[4],1);
  assert.deepEqual(combined.board.bar,[0,1]);
  assert.deepEqual(cmd(combined,"undo"),s);
  const reversed=setup({13:1,10:-2},[3,5]);
  assert.deepEqual(destinations(reversed,12).get(4).map(m=>m.die),[5,3]);
  const closed=setup({13:1,10:-2,8:-2},[3,5]);
  assert.throws(()=>play(closed,{from:12,to:4}),TableError);
  assert.throws(()=>play(s,{from:12,to:11}),TableError);
});

test("combined moves handle doubles, bar entry and either player's home",()=>{
  const s=setup({13:1},[2,2,2,2]);
  assert.deepEqual([...destinations(s,12).keys()],[10,8,6,4]);
  assert.equal(play(s,{from:12,to:4}).history.length,1);
  const bar=setup({},[3,5],[1,0]);
  assert.equal(play(bar,{from:"bar",to:16}).board.points[16],1);
  const two=setup({},[3,5],[2,0]);
  assert.throws(()=>play(two,{from:"bar",to:16}),TableError);
  const black=setup({17:-1},[3,5],[0,0],[0,14]);
  black.turn=1;
  assert.equal(play(black,{from:16,to:"off"},b).phase,"finished");
});

test("table hints persist across opponents, bot replacement and rematches",()=>{
  assert.equal(newTable(a).showHints,true);
  const solo=cmd(newTable(a,false),"add_bot");
  const started=cmd(cmd(cmd(solo,"remove_bot"),"join",b),"start");
  assert.equal(started.showHints,false);
  assert.equal(cmd(started,"leave",b).showHints,false);
  const rematch=cmd(cmd({...started,phase:"finished"},"rematch"),"rematch",b);
  assert.equal(rematch.showHints,false);
});

test("doubles allow four moves, timeout consumes legal steps and changes turns once",()=>{
  const s=setup({12:4},[]);
  const rolled=cmd(s,"roll",a,()=>0);
  assert.deepEqual(rolled.remaining,[1,1,1,1]);
  assert.equal(tick(rolled,rolled.deadline-1),rolled);
  const after=tick(rolled,rolled.deadline);
  assert.equal(after.turn,1);
  assert.equal(after.deadline,rolled.deadline+TURN_MS);
  assert.equal(after.board.points.reduce((sum,n,i)=>sum+n*(i+1),0),44);
  assert.equal(tick(after,rolled.deadline),after);
});

test("bearing off scores a single, gammon or backgammon and both humans agree to replay",()=>{
  for(const [pos,off,win] of [[12,1,1],[12,0,2],[5,0,3]]){
    const s=setup({1:1,[pos]:off-15},[1],[0,0],[14,off]);
    const end=play(s,legalMoves(s)[0]);
    assert.equal(end.phase,"finished");
    assert.equal(end.win,win);
    const waiting=cmd(end,"rematch");
    assert.equal(cmd(waiting,"rematch").phase,"finished");
    const match=cmd(waiting,"rematch",b);
    assert.equal(match.phase,"playing");
    assert.deepEqual(match.score,[win,0]);
    assert.deepEqual(match.board.off,[0,0]);
  }
});

test("bot joins only through its host, plays on demand and cannot hold an empty table",()=>{
  const table=cmd(newTable(a),"add_bot");
  assert(table.players[1].isBot);
  assert.throws(()=>cmd(table,"add_bot"));
  assert.throws(()=>cmd(table,"remove_bot",b));
  assert.equal(cmd(table,"remove_bot").players.length,1);
  let s=cmd(table,"start",a,()=>0);
  assert.equal(s.turn,1);
  assert.equal(tick(s,s.botAt-1),s);
  assert.throws(()=>cmd(s,"remove_bot"));
  assert.throws(()=>play(s,legalMoves(s)[0],s.players[1]));
  for(let i=0;i<4 && s.turn===1;i++) s=tick(s,s.botAt);
  assert.equal(s.turn,0);
  assert.equal(cmd(s,"leave").players.length,0);
  const end=setup({1:1,20:-15},[1],[0,0],[14,0]);
  end.players=table.players;
  assert.equal(cmd(play(end,legalMoves(end)[0]),"rematch").phase,"playing");
});

test("a complete seeded bot game conserves all thirty checkers",()=>{
  let seed=13;
  const random=()=>((seed=(seed*16807)%2147483647)/2147483647);
  let s=cmd(cmd(newTable(a),"add_bot"),"start");
  for(let i=0; i<1000 && s.phase==="playing";i++){
    if(s.turn===1) s=tick(s,s.botAt,random);
    else s=tick(s,s.deadline,random);
    for(const seat of [0,1]){
      const count=s.board.points.reduce((n,p)=>n+Math.max(0,p*(seat?-1:1)),0);
      assert.equal(count+s.board.bar[seat]+s.board.off[seat],15);
    }
  }
  assert.equal(s.phase,"finished");
  assert.equal(s.board.off[s.turn],15);
});
