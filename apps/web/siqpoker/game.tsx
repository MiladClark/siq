import {Chip, Pile, Pot, Transfers} from "./chips";
import {Shop,Coin,type Funds,type Leader} from "./wallet";
import {GiftTray} from "./gifts";
import { useCardGame } from "../activities/use-card-game";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Avatar, Icon, Flag, Dialog } from "../activities/controls";
import { Face, rank } from "../activities/playing-card";
import type { Command, Mode, PublicMatch as Match, Player } from "../src/lib/games/siqpoker-engine";

type Wallet=Funds & {balance:number;reserved:number;hands:number;wins:number;biggestWin:number;
  history:{amount:number;at:string;balance:number}[];refillAt:string|null};
type Labels=(en:string,fa:string)=>string;
type Table={instanceId:string;slot:number;seats:Player[];status:string;mode:Mode;buyIn:number};
type Menu={limit:number;tables:Table[];wallet?:Wallet;leaders?:Leader[]};
type Session={revision:number;slot:number;state:Match;serverTime:number;available:number};
type Profile={id:string;displayName:string;avatarUrl?:string};
type Send=(command:Command & {instanceId?:string})=>void;
type Controls={send:Send;busy:boolean;t:Labels};
const modes=(t:Labels)=>({
  holdem:t("Texas Hold’em","تگزاس هولدم"),omaha:t("Omaha","اوماها"),
  turbo:t("Turbo","توربو"),master:t("Master Poker","مستر پوکر"),
});
const ranks=(t:Labels)=>[t("Straight flush","استریت فلاش"),t("Four of a kind","کاره"),t("Full house","فول هاوس"),
  t("Flush","فلاش"),t("Straight","استریت"),t("Three of a kind","سه‌تایی"),t("Two pair","دو جفت"),t("Pair","یک جفت"),t("High card","کارت بالا")];
const number=(value:number)=>value.toLocaleString("en-US");
function Cards({cards,hidden=0}:{cards:number[];hidden?:number}){
  return <div className="cards" dir="ltr">{(hidden?Array(hidden).fill(-1) as number[]:cards).map((c,i)=>
    <div key={i+"-"+c} className={"card"+(c<0?" covered":"")} role="img"
      aria-label={c<0?"Hidden":rank[c%13]+"♠♥♣♦"[Math.floor(c/13)]} style={{"--i":i} as CSSProperties}>
      {c>=0&&<Face id={c}/>}
    </div>)}</div>;
}
function MenuView({menu,user,t,send,busy,server,error}:Controls&{menu:Menu;user:Profile;server:string;error:string}){
  const [mode,select]=useState<Mode>("holdem");
  const [buyIn,stake]=useState(2000);
  const [joining,confirm]=useState<Table>();
  const [history,open]=useState(false);
  const [shop,openShop]=useState(false);
  const [leaders,saveLeaders]=useState(menu.leaders);
  useEffect(()=>{if(menu.leaders)saveLeaders(menu.leaders);},[menu.leaders]);
  const w=menu.wallet??{balance:10000,reserved:0,wins:0,hands:0,biggestWin:0,refillAt:null,history:[],coins:0,exchangeNo:0,transactions:[],earned:0};
  const available=w.balance-w.reserved;
  const refill=w.balance<500&&!w.reserved&&(!w.refillAt||Date.parse(w.refillAt)+86400000<=Date.now());
  const canPay=(value:number)=>value<=available||(refill&&value===500);
  const recovery=t("Below 500? With no chips in play, a 500 table tops you up to 500 once per 24 hours.","اگه کل موجودی کمتر از ۵۰۰ باشه و چیپی روی میز نداشته باشی، ورود به میز ۵۰۰‌تایی هر ۲۴ ساعت یک‌بار موجودی رو تا ۵۰۰ پر می‌کنه");
  const full=menu.tables.length>=menu.limit;
  const names=modes(t);
  const desc={
    holdem:t("Two cards each · No limit · 30s turns","دو کارت شخصی · بدون سقف افزایش · ۳۰ ثانیه"),
    omaha:t("Play two of four cards and three from the board · Pot limit","دو کارت از چهار کارت خودت و سه کارت زمین · سقف افزایش به اندازهٔ پات"),
    turbo:t("Hold’em · 12s turns · Blinds double every four hands, up to 32×","هولدم · نوبت ۱۲ ثانیه‌ای · بلایند هر چهار دست دو برابر می‌شه، تا ۳۲ برابر"),
    master:t("Hold’em with friends · Saved balance and wins · No bots","هولدم با دوستان · ذخیرهٔ چیپ‌ها و بردها · بدون بات"),
  };
  const join=(row:Table)=>send({action:"join",instanceId:row.instanceId,buyIn:row.buyIn});
  return <section className="home" dir="ltr">
    <div className="brand">
      <div className="hero" aria-hidden="true">
        <Cards cards={[25,12]}/><Pile color="red" count={8}/><Pile color="gold" count={3}/><Pile color="mint" count={11}/><Pile color="blue" count={4}/>
      </div>
      <h1>siq<span>poker</span></h1>
      <button className="wallet" dir={t("ltr","rtl")} onClick={()=>open(true)} aria-label={t("Master Poker history","تاریخچهٔ مستر پوکر")}>
        <span className="line"><b>{names.master} ⓘ</b><strong><Chip color="gold"/> <bdi>{number(w.balance)}</bdi></strong></span>
        <span className="stats">{[[t("Hands","دست‌ها"),w.hands],[t("Wins","بردها"),w.wins],[t("Best win","بهترین برد"),number(w.biggestWin)]].map(([label,v])=><span key={label}>{label}<b>{v}</b></span>)}</span>
        {w.reserved>0&&<small>{t("Available","آزاد")} {number(available)} · {t("At tables","سر میزها")} {number(w.reserved)}</small>}
      </button>
      <button className="shop-link" dir={t("ltr","rtl")} onClick={()=>openShop(true)}>
        <bdi><Coin/> {number(w.coins)} SiqCoin</bdi><span>{t("Buy chips","خرید چیپ")}</span>
      </button>
      {shop&&<Shop {...{t,busy,send,available,error,leaders}} wallet={w} close={()=>openShop(false)}/>}
    </div>
    <div className="menu" dir={t("ltr","rtl")}>
      <h2>{t("New table","میز جدید")}</h2>
      <div className="modes">{(Object.keys(names) as Mode[]).map((id,i)=>
        <button key={id} data-mode={id} aria-pressed={mode===id} onClick={()=>select(id)}>
          <span>{"♠♦♣♥"[i]}</span>{names[id]}</button>)}</div>
      <p className="desc" key={mode}>{desc[mode]}</p>
      <div className="line"><b>{t("Buy-in","ورودی")}</b><small>{t("Blinds","بلایند")} <bdi>{buyIn/100} / {buyIn/50}</bdi></small></div>
      <div className="stakes" dir="ltr">{[500,2000,5000].map((value,i)=><button key={value} aria-pressed={buyIn===value} onClick={()=>stake(value)}><Chip color={["blue","red","gold"][i]}/>{number(value)}</button>)}</div>
      {mode==="master"&&w.balance<500&&<p>{recovery}</p>}
      <button className="primary create" disabled={busy||full||(mode==="master"&&!canPay(buyIn))} onClick={()=>send({action:"create",mode,buyIn})}>
        {full?t("All tables in use","همهٔ میزها پره"):mode==="master"&&!canPay(buyIn)?t("Not enough available chips","چیپ آزاد کافی نداری"):<><Icon id="plus"/>{t("Create table","ساخت میز")}</>}</button>
      <div className="line list"><bdi>{server}</bdi><small>{t("Tables","میزها")} <bdi>{menu.tables.length} / {menu.limit}</bdi></small></div>
      {!menu.tables.length&&<p>{t("No tables yet. Start one for 2–6 players.","هنوز میزی نیست، برای ۲ تا ۶ نفر میز بساز")}</p>}
      {menu.tables.map(row=>{
        const mine=row.seats.some(p=>p.id===user.id);
        const open=row.status!=="playing"&&row.seats.length<6;
        return <button className="row" key={row.instanceId} disabled={busy||(!mine&&!open)}
          onClick={()=>!mine&&row.mode==="master"?confirm(row):join(row)}>
          <span>{names[row.mode]}<small>#{row.slot} · {number(row.buyIn)}</small></span>
          <span className="faces">{row.seats.map(p=><Avatar key={p.id} p={p}/>)}</span>
          <bdi>{row.seats.length}/6</bdi>
          {mine?t("Resume","ادامه"):open?t("Join","پیوستن"):row.seats.length===6?t("Full","پر"):t("Playing","در بازی")}
        </button>;
      })}
    </div>
    {history&&<Dialog title={names.master} close={()=>open(false)}>
      <p>{t("Available chips","چیپ آزاد")} · {number(available)}</p>
      <div className="line"><span>{t("Last 10 hands","۱۰ دست اخیر")}</span><span>{t("Net","سود و زیان")}</span><span>{t("Balance","موجودی")}</span></div>
      {!w.history.length&&<p>{t("Play a Master hand to see your results here.","نتیجهٔ دست‌های مستر اینجا ذخیره می‌شه")}</p>}
      {w.history.map((entry,i)=><div className="line summary" key={i}>
        <small>{new Date(entry.at).toLocaleString(t("en-US","fa-IR"),{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</small>
        <bdi style={{color:entry.amount<0?"#ffa1a6":"var(--mint)"}}>{entry.amount>0?"+":""}{number(entry.amount)}</bdi>
        <bdi>{number(entry.balance)}</bdi>
      </div>)}
      <small>{recovery}</small>
    </Dialog>}
    {joining&&<Dialog title={names.master} close={()=>confirm(undefined)}>
      <p>{t("Buy-in from your saved chips","ورودی از چیپ‌های ذخیره‌شده")} · {number(joining.buyIn)}</p>
      {w.balance<500&&<p>{recovery}</p>}
      <button className="primary" disabled={busy||!canPay(joining.buyIn)} onClick={()=>join(joining)}>
        {!canPay(joining.buyIn)?t("Insufficient chips","چیپ کافی نداری"):t("Join table","پیوستن به میز")}</button>
    </Dialog>}
  </section>;
}

function Actions({s,p,t,send,busy}:Controls&{s:Match;p:Match["seats"][number]}){
  const l=s.limits!;
  const [amount,set]=useState(l.min);
  const all=p.stack+p.bet;
  const raise=()=>send({action:"raise",to:amount});
  return <div className="actions">
    {l.canRaise&&<div className="slider" dir="ltr">
      <button disabled={busy} onClick={()=>set(l.min)}>{t("Min","حداقل")}</button>
      <button disabled={busy} onClick={()=>set(Math.min(l.max,Math.max(l.min,s.price+Math.floor((s.pot+l.call)/2))))}>½ {t("Pot","پات")}</button>
      <input type="range" min={l.min} max={l.max} value={amount} onChange={e=>set(+e.target.value)} aria-label={t("Raise to","افزایش تا")}/>
      <input type="number" min={l.min} max={l.max} value={amount||""} onChange={e=>set(+e.target.value)} aria-label={t("Amount","مبلغ")}/>
      <button disabled={busy} onClick={()=>set(l.max)}>{all===l.max?t("All in","آل‌این"):t("Pot","پات")}</button>
    </div>}
    <div className="moves">
      <button className="fold" disabled={busy} onClick={()=>send({action:"fold"})}>{t("Fold","فولد")}</button>
      <button className="primary" disabled={busy} onClick={()=>send({action:l.call?"call":"check"})}>
        {l.call?(l.call===p.stack?t("All in","آل‌این"):t("Call","کال"))+" "+number(l.call):t("Check","چک")}</button>
      {l.canRaise&&<button className="raise" disabled={busy||!Number.isInteger(amount)||amount<l.min||amount>l.max} onClick={raise}>
        {amount===all?t("All in","آل‌این"):s.price?t("Raise to","افزایش تا"):t("Bet","شرط")} {number(amount)}</button>}
    </div>
  </div>;
}

const positions=[[0],[0,3],[0,2,4],[0,1,3,5],[0,1,2,4,5],[0,1,2,3,4,5]];
function Stack({amount,delay=0}:{amount:number;delay?:number}){
  const value=useRef<HTMLSpanElement>(null);
  const prior=useRef(amount);
  useLayoutEffect(()=>{
    const node=value.current,from=prior.current;
    if(!node||from===amount||document.hidden||matchMedia("(prefers-reduced-motion: reduce)").matches){
      prior.current=amount;
      return;
    }
    const start=performance.now()+delay;
    let frame=0;
    function animate(now:number){
      const progress=Math.min(1,Math.max(0,(now-start)/430));
      prior.current=Math.round(amount+(from-amount)*(1-progress)**3);
      node!.textContent=number(prior.current);
      if(progress<1)frame=requestAnimationFrame(animate);
    }
    animate(start);
    return ()=>cancelAnimationFrame(frame);
  },[amount,delay]);
  return <span ref={value}>{number(amount)}</span>;
}
function TurnTimer({deadline,duration,serverTime}:{deadline:number;duration:number;serverTime:number}){
  // A gift or a seat change can refresh the table without starting another turn.
  const [delay]=useState(()=>Math.min(0,deadline-serverTime-duration));
  return <svg className="turn-ring" aria-hidden="true">
    <rect className="time" width="100%" height="100%" rx="16" pathLength="100"
      style={{animationDuration:duration+"ms",animationDelay:delay+"ms"}}/>
  </svg>;
}

function TableView({session,seat,t,busy,send}:Controls&{session:Session;seat:number}){
  const {state:s}=session;
  const [details,show]=useState(false);
  const [selected,select]=useState(0);
  const [target,aim]=useState("");
  const me=s.seats[seat],host=me.id===s.hostId;
  const playing=s.phase==="playing",result=s.phase==="result";
  const players=s.seats.filter(p=>!p.left);
  const mine=players.indexOf(me);
  const live=players.filter(p=>p.stack||p.isBot);
  const ready=live.length>=2&&live.some(p=>!p.isBot)&&live.every(p=>p.isBot||p.id===s.hostId||p.ready);
  const labels={fold:t("Fold","فولد"),check:t("Check","چک"),call:t("Call","کال"),raise:t("Raise","افزایش"),allin:t("All in","آل‌این"),sb:"SB",bb:"BB","":""};
  const street=s.board.length===0?t("Preflop","پیش‌فلاپ"):s.board.length===3?t("Flop","فلاپ"):s.board.length===4?t("Turn","ترن"):t("River","ریور");
  const winners=s.seats.filter(p=>p.won);
  const first=winners.find(p=>s.pots[0]?.winners.includes(p.id));
  const canBot=host&&s.mode!=="master"&&players.length<6;
  const turn=s.seats[s.turn];
  const prompt=playing?(s.limits?t("Your turn","نوبت توئه"):t("To play · ","نوبت ")+turn.name):
    ready?t("Ready to deal","آمادهٔ شروع"):live.length<2?t("Waiting for a player","منتظر بازیکن دوم"):t("Waiting for ready players","منتظر آماده شدن بازیکن‌ها");
  const help=<button className="info" onClick={()=>show(true)}>{t("Table","میز")} {session.slot} · {modes(t)[s.mode]} <span>ⓘ</span></button>;
  return <section className="play">
    {help}
    <div className="arena" dir="ltr">
      <div className="felt">
        <div className="middle" dir={t("ltr","rtl")}>
          {s.phase==="lobby"?<>
            <div className="logo"><Pile color="gold" count={3}/>siq<span>poker</span></div>
            <strong><bdi dir="ltr">{players.length} / 6</bdi> · {t("Buy-in","ورودی")} {number(s.buyIn)}</strong>
            <small>{s.mode==="master"?t("Friends only · Saved chips","فقط دوستان · چیپ‌های ماندگار"):t("Virtual chips","چیپ‌های مجازی")}</small>
          </>:<>
            <div className={"pot"+(result?" awarded":"")}><Pot amount={s.pot} blind={s.blind}/>{t("Pot","پات")} <bdi><Stack amount={s.pot} delay={160}/></bdi></div>
            <div className="board" key={s.hand}>
              <Cards cards={s.board}/>
              {Array.from({length:5-s.board.length},(_,i)=><i key={i}/>)}
            </div>
            <small>{result&&first?<button className="payout" onClick={()=>show(true)}><bdi>{winners.map(p=>p.name).join(" + ")}</bdi> · {first.rank===null?t("Won","برنده"):ranks(t)[first.rank]} ⓘ</button>:
              <>{street} · <bdi>{s.blind/2} / {s.blind}</bdi> · #{s.hand}</>}</small>
          </>}
        </div>
      </div>
      {players.map((p,i)=>{
        const pos=positions[players.length-1][(i+players.length-mine)%players.length];
        const active=p===turn;
        const cards=p.cards.length||(playing&&(p.stack||p.paid));
        const profit=p.won+p.refund-p.paid;
        const text=p.ready?t("Ready","آماده"):p.won&&result?(profit>0?"+":"")+number(profit):!playing?(p.isBot?t("Bot","بات"):p.id===s.hostId?t("Host","میزبان"):""):
          active?t("Playing","نوبت"):labels[p.last];
        return <div data-seat={s.seats.indexOf(p)} className={"seat pos"+pos+(active?" active":"")+(p.folded?" folded":"")+(result&&p.won?" winner":"")} key={p.id}>
          {!!cards&&<div className="hole" key={s.hand} style={{"--seat":(s.seats.indexOf(p)-s.dealer+s.seats.length)%s.seats.length} as CSSProperties}><Cards cards={p.cards} hidden={p.cards.length?0:s.mode==="omaha"?4:2}/></div>}
          <div className="identity" dir={t("ltr","rtl")}>
            {!!selected&&p!==me&&!p.isBot&&<button data-receiver={p.id} aria-label={t("Gift to ","هدیه به ")+p.name} onClick={()=>aim(p.id)}/>}
            <Avatar p={p}/>
            <div><strong><bdi>{p.name}</bdi></strong><span><Chip color="gold"/><Stack amount={p.stack} delay={result&&p.won?340:0}/></span></div>
            {active&&!p.isBot&&<TurnTimer key={s.deadline} deadline={s.deadline} duration={s.duration} serverTime={session.serverTime}/>}
            {s.seats[s.dealer]===p&&<i className="dealer">D</i>}
          </div>
          {(text||playing&&p.bet>0)&&<small className="tag" key={text}>{text}{playing&&p.bet>0&&<bdi key={p.bet}> <Chip color="red"/>{number(p.bet)}</bdi>}</small>}
          {!playing&&host&&p.isBot&&<button className="kick" aria-label={t("Remove bot","حذف بات")+" "+p.name} disabled={busy} onClick={()=>send({action:"remove_bot",id:p.id})}><Icon id="close"/></button>}
        </div>;
      })}
      <Transfers state={s}/>
      <GiftTray {...{t,busy,send,selected,select,target,aim}} state={s} me={me.id} available={session.available}/>
    </div>
    <div className="dock">
      <div className="prompt" key={prompt} role="status">{prompt}{playing&&me.rank!==null&&!me.folded&&" · "+ranks(t)[me.rank]}
        {result&&!!s.prizes[me.id]&&<bdi className="bonus"> +{s.prizes[me.id]} SiqCoin</bdi>}</div>
      {playing?s.limits?<Actions {...{s,p:me,t,send,busy}} key={s.deadline}/>:<div className="waiting"><span/><span/><span/></div>:
        <div className="moves">
          {canBot&&<button disabled={busy} onClick={()=>send({action:"add_bot"})}><Icon id="bot"/>{t("Add bot","افزودن بات")}</button>}
          {!me.stack&&<button disabled={busy} className="raise" onClick={()=>send({action:"rebuy"})}>{t("Rebuy","خرید مجدد")} {number(s.buyIn)}</button>}
          {host?<button className="primary" disabled={busy||!ready} onClick={()=>send({action:"start"})}>
            <Icon id="play"/>{result?t("Next hand","دست بعد"):t("Deal cards","پخش کارت‌ها")}</button>:
            !!me.stack&&<button disabled={busy} className="primary" onClick={()=>send({action:"ready"})}>{me.ready?t("Cancel ready","لغو آمادگی"):t("Ready","آماده‌ام")}</button>}
        </div>}
    </div>
    {details&&<Dialog title={modes(t)[s.mode]} close={()=>show(false)}>
      <p>{t("Hand","دست")} {s.hand} · {t("Blinds","بلایند")} <bdi>{s.blind/2} / {s.blind}</bdi></p>
      {s.pots.map((pot,i)=><div className="line" key={i}>
        <span>{i===0?t("Main pot","پات اصلی"):t("Side pot","پات فرعی")+" "+i} · {number(pot.amount)}</span>
        <bdi>{s.seats.filter(p=>pot.winners.includes(p.id)).map(p=>p.name).join(" + ")}</bdi></div>)}
      {s.seats.filter(p=>!p.left||p.paid).map(p=><div className="line summary" key={p.id}>
        <bdi>{p.name}</bdi>
        <small>{p.folded?t("Fold","فولد"):p.rank!==null?ranks(t)[p.rank]:""}</small>
        <bdi>{result?number(p.won+p.refund-p.paid):number(p.stack)}</bdi></div>)}
    </Dialog>}
  </section>;
}

function App(){
  const {hub,profile,server,prefs,menu,session,busy,modal,show,error,audio,fa,t,send,prefer,post}=useCardGame<Menu,Session,Command>("siqpoker");
  const previous=useRef<Match|undefined>(undefined);
  useEffect(()=>{
    const s=session?.state, last=previous.current;
    previous.current=s;
    const ctx=audio.current;
    if(!s||!last||!prefs.sound||document.hidden||!ctx)return;
    const gift=s.gifts.at(-1)?.seq!==last.gifts.at(-1)?.seq;
    // Separate the paper rustle from the short impacts on the felt.
    const dealt=s.hand!==last.hand||s.board.length>last.board.length;
    const payout=s.phase==="result"&&last.phase==="playing";
    const paid=s.hand===last.hand&&s.seats.some(p=>p.paid>(last.seats.find(q=>q.id===p.id)?.paid??0));
    if(!dealt&&!paid&&!payout&&!gift)return;
    const duration=.115;
    const buffer=ctx.createBuffer(1,Math.floor(ctx.sampleRate*duration),ctx.sampleRate);
    const noise=buffer.getChannelData(0);
    for(let i=0;i<noise.length;i++)noise[i]=(Math.random()*2-1)*(1-i/noise.length)**3;
    for(let i=0;dealt&&i<2;i++){
      const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
      src.buffer=buffer;filter.frequency.value=2100;
      gain.gain.value=.12;
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(ctx.currentTime+i*.065);
    }
    if(paid||payout||gift){
      const impact=ctx.currentTime+(payout ? .45 : .3);
      for(const [i,frequency] of [3100,1920,4350].entries()){
        const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
        const start=impact+i*.041;
        src.buffer=buffer;
        filter.type="bandpass";filter.frequency.value=frequency;filter.Q.value=6;
        gain.gain.setValueAtTime(.38/(1+i),start);
        gain.gain.exponentialRampToValueAtTime(.001,start+.044);
        src.connect(filter).connect(gain).connect(ctx.destination);
        src.start(start,0,.05);
      }
    }
  },[session,prefs.sound,audio]);

  if(!profile||(!session&&!menu))return null;
  const seat=session?.state.seats.findIndex(p=>p?.id===profile.id)??-1;
  const close=()=>show(undefined);
  const tool=(label:string,icon:ReactNode,click:()=>void)=><button title={label} aria-label={label} onClick={click}>{icon}</button>;
  return <>
    <nav dir="ltr">
      {hub&&!session&&<button className="all-games" disabled={busy} onClick={()=>post("back")} title={t("All games","همهٔ بازی‌ها")}>
        <Icon id="undo"/><span>{t("All games","همهٔ بازی‌ها")}</span>
      </button>}
      {tool(fa?"English":"فارسی",<Flag fa={!fa}/>,()=>prefer({lang:fa?"en":"fa"}))}
      {tool(t("How to play","راهنمای بازی"),<Icon id="help"/>,()=>show("help"))}
      {tool(prefs.sound?t("Mute","قطع صدا"):t("Sound on","فعال کردن صدا"),<Icon id={prefs.sound?"audio":"mute"}/>,()=>prefer({sound:!prefs.sound}))}
      {tool(t("Fullscreen","تمام صفحه"),<Icon id="fullscreen"/>,()=>post("fullscreen"))}
      {tool(t("Exit","خروج"),<Icon id="exit"/>,()=>session?show("exit"):post("close"))}
    </nav>
    {menu && <MenuView {...{menu,user:profile,t,send,busy,server,error}}/>}

    {session&&seat>=0&&<TableView {...{session,seat,t,busy,send}}/>}
    {modal==="exit"&&<Dialog title={t("Leave table","خروج از میز")} close={close}>
      <p>{t("Leaving folds your hand unless you are all in. Unplayed Master chips return to your wallet.","خروج وسط دست یعنی فولد، مگر اینکه آل‌این کرده باشی. چیپ‌های استفاده‌نشدهٔ مستر به کیف پولت برمی‌گردن")}</p>
      <button className="primary" disabled={busy} onClick={()=>send({action:"leave"})}>{hub?t("All games","همهٔ بازی‌ها"):t("Back to menu","برگشت به منو")}</button>
      <button disabled={busy} onClick={()=>post("close")}>{t("Exit game","خروج از بازی")}</button>
    </Dialog>}
    {modal==="help"&&<Dialog title={t("How to play","راهنمای پوکر")} close={close}>
      <p>{t("Make the best five cards with your hand and the five community cards. In Omaha use exactly two of your four and three from the table.","با کارت‌های خودت و پنج کارت روی میز، بهترین ترکیب پنج‌کارتی رو بساز. توی اوماها دقیقاً دو کارت خودت و سه کارت زمین رو انتخاب کن")}</p>
      <p>{t("Check to pass for free. Call to match. Raise sets your total bet this street. Fold gives up this hand. Timeouts check or fold.","چک یعنی عبور بدون پرداخت. کال یعنی برابر کردن شرط. افزایش، مبلغ کل شرط تو در این مرحله‌ست. فولد یعنی انصراف از دست. آخر زمان، چک یا فولد خودکاره")}</p>
      <p>{t("Strongest first","از قوی‌ترین دست")} · {ranks(t).join(t(" · ","، "))}</p>
      <p>{t("Master Poker starts at 10,000 virtual chips across servers. Your buy-in stays reserved at the table. Only profitable hands count as wins. Other modes use temporary chips. No cash value.","مستر پوکر با ۱۰٬۰۰۰ چیپ مجازی مشترک بین سرورها شروع می‌شه. ورودی روی میز رزرو می‌شه. فقط دست سودده برد حساب می‌شه. چیپ بقیهٔ حالت‌ها موقته. چیپ‌ها ارزش پولی ندارن")}</p>
    </Dialog>}
    {error&&<div className="toast" role="alert">{!fa?error:error==="Insufficient chips"?"چیپ آزاد کافی نداری":error==="Please wait"?"کمی صبر کن":error==="Check coin balance"?"موجودی سکه رو بررسی کن":error==="All tables are full."?"همهٔ میزها پره":"وضعیت میز عوض شد، دوباره امتحان کن"}</div>}
  </>;
}
const root=createRoot(document.getElementById("root")!);
root.render(<App/>);
window.addEventListener("pagehide",event=>{if(!event.persisted)root.unmount();},{once:true});
