import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { ensurePokerSchema } from "../apps/web/src/db/poker.ts";
import { newTable, apply } from "../apps/web/src/lib/games/siqpoker-engine.ts";

const require=createRequire(new URL("../apps/web/package.json",import.meta.url));
const url=process.env.SIQ_TEST_DATABASE_URL;

test("Master Poker reserves chips atomically, settles once and keeps a private rolling history",{skip:!url},async()=>{
  const client=new (require("pg").Client)({connectionString:url});
  await client.connect();
  const q=(query,values)=>client.query(query,values);
  const [a,b]=["A","B"].map(name=>({name,id:randomUUID()}));
  try{
    await q("BEGIN");
    const schema="test_poker_"+randomUUID().replaceAll("-","");
    await q("CREATE SCHEMA "+schema);
    await q("SET LOCAL search_path TO "+schema);
    await q("CREATE TABLE users(id uuid primary key)");
    await q("INSERT INTO users VALUES ($1),($2)",[a.id,b.id]);
    await q("CREATE TABLE channel_games(id integer primary key,game_id text,state jsonb)");
    await ensurePokerSchema(require("drizzle-orm/node-postgres").drizzle(client));

    const insert=(id,state)=>q("INSERT INTO channel_games VALUES ($1,'siqpoker',$2)",[id,state]);
    const save=state=>q("UPDATE channel_games SET state=$1 WHERE id=1",[state]);
    const wallet=async p=>(await q("SELECT balance::int,reserved::int,wins,hands,history FROM poker_profiles WHERE user_id=$1",[p.id])).rows[0];
    const denied=async action=>{
      await q("SAVEPOINT denied");
      await assert.rejects(action,/poker_insufficient_chips/);
      await q("ROLLBACK TO SAVEPOINT denied");
    };
    let s=newTable(a,"master",5000);
    await insert(1,s);
    await insert(2,s);
    await denied(()=>insert(3,s));
    await q("DELETE FROM channel_games WHERE id=2");
    assert.equal((await wallet(a)).reserved,5000);
    const step=async (actor,action,extra={})=>{
      s=apply(s,{action,...extra},actor,10,()=>0);
      await save(s);
    };
    await step(b,"join",{buyIn:5000});
    for(let hand=0;hand<12;hand++){
      await step(b,"ready");
      await step(a,"start");
      await step(s.seats[s.turn],"fold");
      await save(s);
    }
    assert.equal((await wallet(a)).hands,12);
    assert.equal((await wallet(b)).wins,6);
    assert.equal((await wallet(b)).history.length,10);
    assert.equal((await wallet(b)).history[0].amount,-50);
    await step(b,"ready");
    await step(a,"start");
    await step(a,"leave");
    assert.equal((await wallet(a)).reserved,0);
    assert.equal((await wallet(a)).balance,9950);
    await q("DELETE FROM channel_games");
    assert.equal((await wallet(b)).balance,10050);
    assert.equal((await wallet(b)).reserved,0);
    await insert(1,newTable(a,"holdem",5000));
    assert.equal((await wallet(a)).reserved,0);

    await q("UPDATE poker_profiles SET balance=70 WHERE user_id=$1",[a.id]);
    await insert(2,newTable(a,"master",500));
    assert.equal((await wallet(a)).balance,500);
    await q("DELETE FROM channel_games");
    await q("UPDATE poker_profiles SET balance=0 WHERE user_id=$1",[a.id]);
    await denied(()=>insert(2,newTable(a,"master",500)));

    const profile=async p=>(await q("SELECT coins::int,earned::int,transactions FROM poker_profiles WHERE user_id=$1",[p.id])).rows[0];
    assert.equal((await profile(b)).earned,0); // no bonus for folds
    await q("UPDATE poker_profiles SET balance=550 WHERE user_id=$1",[a.id]);
    s=newTable(a,"master",500);
    await insert(1,s);
    await step(b,"join",{buyIn:500});
    await denied(()=>save(apply(s,{action:"gift",to:b.id,amount:100},a)));
    await step(a,"gift",{to:b.id,amount:50});
    await save(s);
    assert.equal((await wallet(a)).balance,500);
    assert.equal((await wallet(b)).balance,10100);
    assert.equal((await profile(b)).transactions[0].name,"A");
    assert.equal((await profile(a)).transactions[0].amount,-50);
    const reward=async(game,initial,result)=>{
      await q("DELETE FROM channel_games");
      await q("INSERT INTO channel_games VALUES (1,$1,$2)",[game,{phase:initial}]);
      const next={phase:"finished",...result};
      await save(next);
      const prizes=(await q("SELECT state->'prizes' AS prizes FROM channel_games")).rows[0].prizes;
      await save({...next,prizes});
      return prizes;
    };
    const bot={name:"Bot",id:"bot-1",isBot:true};
    assert.deepEqual(await reward("siqammon","playing",{players:[a,bot],turn:0,board:{off:[15,1]}}),{[a.id]:50});
    assert.deepEqual(await reward("siqhokm","collect",{seats:[a,bot,b,bot],scores:[7,5]}),{[a.id]:100,[b.id]:100});
    const finish={players:[a,b],rollCount:22,winnerId:b.id};
    await reward("monopoly","playing",{...finish,forfeit:true});
    assert.deepEqual(await reward("monopoly","playing",finish),{[b.id]:300});
    assert.deepEqual(await reward("siqpoker","playing",{mode:"holdem",phase:"result",
      seats:[{...a,rank:0,won:100,refund:0,paid:50},{...b,rank:2,won:0,refund:0,paid:50}]}),{[a.id]:10});
    assert.equal((await profile(a)).coins,160);
    assert.equal((await profile(b)).earned,400);
  }finally{
    await q("ROLLBACK");
    await client.end();
  }
});
