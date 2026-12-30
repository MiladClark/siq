import { useCardGame } from "../activities/use-card-game";
import { useEffect, useLayoutEffect, useRef, type ReactNode, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { Avatar, Icon, Flag, Dialog } from "../activities/controls";
import { Face, rank } from "../activities/playing-card";
import type { Command, PublicMatch as Match, Player } from "../src/lib/games/siqhokm-engine";

type Labels = (en: string, fa: string) => string;
type Table = { instanceId:string; slot:number; seats: Player[]; status:string };
type Menu = { limit:number; tables:Table[]; coins?:number };
type Session = { revision:number; slot:number; state:Match & {prizes?:Record<string,number>}; serverTime:number };
type Profile = { id:string; displayName:string; avatarUrl?:string };
type Send = (command:Command & {instanceId?:string}) => void;

const marks=["♠","♥","♣","♦"];
const names=(t:Labels)=>[t("Spades","پیک"),t("Hearts","دل"),t("Clubs","گشنیز"),t("Diamonds","خشت")];
const style=(props:Record<string,number|string>)=>props as CSSProperties;
function Crown(){
  return <svg aria-hidden="true" width="22" height="17" viewBox="0 0 30 22" fill="currentColor">
    <path d="M2 4l7 6 6-9 6 9 7-6-3 13H5zM5 19h20v2H5z"/>
  </svg>;
}
function Hero(){
  return <div className="hero" dir="ltr" aria-hidden="true">
    <div className="show">{[50,10,25,37,12].map((card,i)=>
      <div className="sample" key={card} style={style({"--i":i-2,"--a":Math.abs(i-2)})}><Face id={card}/></div>)}</div>
    <h1>siq<span>hokm</span></h1>
  </div>;
}

type Controls={t:Labels;send:Send;busy:boolean};
function MenuView({menu,user,t,send,busy,server}:Controls & {menu:Menu;user:Profile;server:string}){
  const full=menu.tables.length>=menu.limit;
  return <section className="home">
    <Hero/>
    <div className="menu">
      <div className="subtitle"><span>♦</span>{t("Four-player Hokm","حکم چهار نفره")}<span>♦</span></div>
      <p className="siq-coins"><bdi>{menu.coins??0} SiqCoin</bdi> · {t("Win +100 each · Spend in Master Poker","هر برنده ۱۰۰ سکه · تبدیل در مستر پوکر")}</p>
      <button className="primary create" disabled={busy||full} onClick={()=>send({action:"create"})}>
        {!full&&<Icon id="plus"/>}{full?t("All tables in use","همهٔ میزها پره"):t("Create table","ساخت میز")}</button>
      <div className="heading"><strong><bdi>{server}</bdi></strong><span>{t("Tables","میزها")} <bdi>{menu.tables.length} / {menu.limit}</bdi></span></div>
      {!menu.tables.length && <p>{t("Invite friends or fill empty seats with bots.","یه میز بساز و با دوستات یا بات‌ها بازی کن")}</p>}
      {menu.tables.map(row=>{
        const mine=row.seats.some(p=>p.id===user.id);
        const join=row.status==="lobby"&&row.seats.length<4;
        return <button disabled={busy||(!join&&!mine)} key={row.instanceId} className="tableRow" onClick={()=>send({action:"join",instanceId:row.instanceId})}>
          <strong>{t("Table","میز")} {row.slot}</strong>
          <span className="faces">{row.seats.map(p=><Avatar key={p.id} p={p}/>)}</span>
          <bdi>{row.seats.length}/4</bdi>
          <span>{mine?t("Resume","ادامه"):join?t("Join","پیوستن"):t("Full","پر")}</span>
        </button>;
      })}
    </div>
  </section>;
}

function Lobby({s,slot,seat,t,busy,send}:Controls&{s:Match;slot:number;seat:number}){
  const host=s.seats[seat]?.id===s.hostId, full=s.seats.every(Boolean);
  return <section className="lobby">
    <div className="subtitle"><span>♠</span>siqhokm<span>♠</span></div>
    <h2>{t("Table","میز")} {slot}</h2>
    <p>{t("Choose a seat. Your teammate plays opposite you.","صندلی رو انتخاب کن، یارت روبه‌روت می‌شینه")}</p>
    <div className="teams">{[0,1].map(team=>
      <section key={team} className={"team team"+team}>
        <h3>{team?"♦":"♠"} {team===seat%2?t("Your team","تیم تو"):t("Rivals","تیم حریف")}</h3>
        {[team,team+2].map(i=>{
          const p=s.seats[i];
          return <div key={p?.id??i} className="lobbySeat">
            {p?<><Avatar p={p}/><div><strong><bdi>{p.name}</bdi></strong>
              <small>{p.isBot?t("Bot","بات"):i===seat?t("You","تو"):t("Player","بازیکن")}{p.id===s.hostId?" · "+t("Host","میزبان"):""}</small></div>
              {host&&p.isBot&&<button disabled={busy} aria-label={t("Remove bot","حذف بات")+" "+p.name} onClick={()=>send({action:"remove_bot",seat:i})}><Icon id="close"/></button>}
            </>:<>
              <button disabled={busy} className="sit" onClick={()=>send({action:"sit",seat:i})}><Icon id="user"/>{t("Sit here","بشین اینجا")}</button>
              {host&&<button title={t("Add bot","افزودن بات")} disabled={busy} onClick={()=>send({action:"add_bot",seat:i})}><Icon id="bot"/><Icon id="plus"/></button>}
            </>}
          </div>;
        })}
      </section>)}</div>
    {host?full?<button disabled={busy} className="primary" onClick={()=>send({action:"start"})}><Icon id="play"/>{t("Start game","شروع بازی")}</button>:
      <button disabled={busy} className="primary" onClick={()=>send({action:"fill_bots"})}><Icon id="bot"/>{t("Fill empty seats with bots","پر کردن صندلی‌ها با بات")}</button>
      :<p>{t("Waiting for the host","منتظر شروع بازی توسط میزبان")}</p>}
  </section>;
}

function HandCard({id,position,index,playable,onPlay,t}:{
  id:number;position:number;index:number;playable:boolean;onPlay:(origin:DOMRect)=>void;t:Labels;
}){
  const drag=useRef<{id:number;x:number;y:number}|null>(null);
  const ignore=useRef(false);
  const held=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    if(playable&&held.current?.classList.contains("releasing"))reset(held.current);
  },[playable]);
  function reset(el:HTMLButtonElement){
    drag.current=null;
    el.classList.remove("dragging","releasing");
    el.style.removeProperty("translate");
  }
  return <button className="held" ref={held} data-card={id} aria-label={rank[id%13]+" "+names(t)[Math.floor(id/13)]} disabled={!playable}
    style={style({"--i":position,"--rise":position*position,"--order":index})}
    onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return;
      for(const a of e.currentTarget.getAnimations())if(a.id==='reflow')a.cancel();
      ignore.current=false;
      drag.current={id:e.pointerId,x:e.clientX,y:e.clientY};
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e=>{
      const d=drag.current;
      if(!d||d.id!==e.pointerId)return;
      const dx=e.clientX-d.x,dy=e.clientY-d.y;
      if(!ignore.current&&Math.hypot(dx,dy)<9)return;
      ignore.current=true;
      e.currentTarget.classList.add("dragging");
      e.currentTarget.style.translate=dx+"px "+dy+"px";
    }}
    onPointerUp={e=>{
      const d=drag.current;
      if(!d||d.id!==e.pointerId)return;
      const played=ignore.current && d.y-e.clientY>45;
      if(played){
        // Keep the card at the release point while the server validates the move.
        drag.current=null;
        e.currentTarget.classList.add("releasing");
        onPlay(e.currentTarget.getBoundingClientRect());
      }else reset(e.currentTarget);
    }}
    onLostPointerCapture={e=>{if(drag.current)reset(e.currentTarget);}}
    onClick={e=>{if(!ignore.current||!e.detail)onPlay(e.currentTarget.getBoundingClientRect());}}>
    <Face id={id}/>
  </button>;
}

type Origin={id:number;box:DOMRect};
function Rack({s,seat,busy,send,t,origin}:Controls&{s:Match;seat:number;origin:React.RefObject<Origin|null>}){
  const group=useRef<HTMLDivElement>(null);
  const layout=useRef(new Map<HTMLElement,{x:number;y:number}>());
  useLayoutEffect(()=>{
    // Measure untransformed layout so a hovered or dragged card cannot move its neighbours.
    const old=layout.current;
    const next=new Map<HTMLElement,{x:number;y:number}>();
    const animate=!document.hidden&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
    for(const card of group.current!.querySelectorAll<HTMLElement>(".held")){
      const x=card.offsetLeft,y=card.offsetTop,before=old.get(card);
      next.set(card,{x,y});
      if(before&&animate&&(before.x!==x||before.y!==y)){
        card.animate([{translate:(before.x-x)+"px "+(before.y-y)+"px"},{translate:"0px 0px"}],
          {id:"reflow",duration:340,easing:"cubic-bezier(.2,.76,.25,1)"});
      }
    }
    layout.current=next;
  },[s.hand]);
  const turn=s.phase==="playing"&&seat===s.turn;
  return <div dir="ltr" className={"rack"+(turn?" active":"")} key={s.round}>
    <div className="group" ref={group} style={style({"--count":s.hand.length})}>
      {s.hand.map((id,i)=><HandCard key={id} id={id} t={t} position={i-(s.hand.length-1)/2} index={i}
        playable={turn&&!busy&&s.legal.includes(id)} onPlay={box=>{origin.current={id,box};send({action:"play",card:id});}}/>)}
    </div>
  </div>;
}

function Played({card,position,winner,index,origin}:{card:number;position:string;winner:boolean;index:number;origin:React.RefObject<Origin|null>}){
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(document.hidden||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const node=ref.current!;
    const local=position==="south"&&origin.current?.id===card;
    const start=local?origin.current!.box:node.closest(".stage")!.querySelector(".seat."+position)!.getBoundingClientRect();
    if(local)origin.current=null;
    const end=node.getBoundingClientRect();
    const dx=start.left-end.left+(start.width-end.width)/2;
    const dy=start.top-end.top+(start.height-end.height)/2;
    const angle=position==="east"?14:-14;
    node.animate([
      {translate:dx+"px "+dy+"px",rotate:angle+"deg",scale:local?String(Math.min(1.5,start.width/end.width)):".62",opacity:local?1:0},
      {translate:dx*.48+"px "+(dy*.48-18)+"px",rotate:angle*.38+"deg",scale:"1.06",opacity:1,offset:.48},
      {translate:"0px 0px",scale:"1",rotate:"0deg",opacity:1}
    ],{duration:390,easing:"cubic-bezier(.2,.62,.24,1)"});
  },[card,position,origin]);
  return <div ref={ref} className={"played "+position+(winner?" winner":"")} style={{zIndex:index}}><Face id={card}/></div>;
}

function Play({session,seat,offset,t,send,busy}:Controls&{session:Session;seat:number;offset:number}){
  const {state:s,slot}=session;
  const origin=useRef<Origin|null>(null);
  const me=seat%2,them=1-me;
  const active=s.phase==="trump"||s.phase==="playing";
  const turn=active&&s.turn===seat;
  const pos=(idx:number)=>["south","east","north","west"][(idx-seat+4)%4];
  const caller=s.seats[s.hakim]!;
  const current=s.seats[s.turn]!;
  const suitLabel=names(t);
  const waiting=s.phase==="trump";
  const result=s.phase==="finished"||s.phase==="round";
  const victory=s.turn%2===me;
  const title=waiting ? (turn?t("Call trump","حکم رو انتخاب کن"):t("Choosing trump","در حال انتخاب حکم")) :
    s.phase==="collect"?t("Trick won","دست رو برد"):turn?t("Your turn","نوبت توئه"):t("To play","نوبت بازی");
  const side=(i:number)=><div className={"score "+(i===me?"ours":"theirs")}>
    <div><strong>{i===me?t("Your team","تیم تو"):t("Rivals","حریف")}</strong>
      <small>{t("Points","امتیاز")} <bdi>{s.scores[i]} / 7</bdi></small></div>
    <b title={t("Tricks won","دست‌های برده")}><span key={s.tricks[i]}>{s.tricks[i]}</span><small>{t("Tricks","دست")}</small></b>
  </div>;
  return <section className="game">
    <div className="dashboard">
      {side(me)}
      <div className="suit">{s.trump===null?<Crown/>:<b className={"s"+s.trump}>{marks[s.trump]}</b>}
        <div>{s.trump===null?t("Hakem","حاکم"):t("Trump","حکم")}<strong>{s.trump===null?<bdi>{caller.name}</bdi>:suitLabel[s.trump]}</strong></div>
      </div>
      {side(them)}
    </div>
    <div className="stage" dir="ltr">
      <div className="felt"><span className="seal">♠</span></div>
      {s.seats.map((p,i)=>p&&<div key={p.id} className={"seat "+pos(i)+(i%2===me?" ours":" theirs")+(active&&s.turn===i?" current":"")}>
        {i!==seat && s.counts[i]>0&&<div className="backs" aria-hidden>
          {Array.from({length:s.counts[i]},(_,j)=><i key={j} className="back" style={style({"--j":j-(s.counts[i]-1)/2})}/>)}
        </div>}
        <div className="badge">
          <Avatar p={p}/>
          <div className="name"><bdi>{i===seat?t("You","تو"):p.name}</bdi><small>{i===seat+2||i===seat-2?t("Partner","یار تو"):i===seat?t("Table","میز")+" "+slot:t("Rival","حریف")}</small></div>
          {s.hakim===i&&<span className="crown" title={t("Hakem","حاکم")}><Crown/></span>}
          {active&&i===s.turn&&!p.isBot&&<i className="progress" key={s.deadline} style={{animationDelay:Math.min(0,s.deadline-Date.now()-offset-30000)+"ms"}}/>}
        </div>
      </div>)}
      {!waiting&&!result&&<div className={"trick"+(s.phase==="collect"?" collecting":"")} key={s.round}>
        {s.trick.map((play,i)=><Played key={play.card} card={play.card} position={pos(play.seat)} index={i}
          winner={s.phase==="collect"&&s.turn===play.seat} origin={origin}/> )}
      </div>}
      {waiting && <div className="call" dir={t("ltr","rtl")}>
        <Crown/><h2>{title}</h2>
        {turn?<div className="suits">{marks.map((mark,i)=>
          <button className={"s"+i} key={i} disabled={busy} onClick={()=>send({action:"trump",suit:i})}>
            <b>{mark}</b>{suitLabel[i]}</button>)}</div>:<bdi>{caller.name}</bdi>}
      </div>}
      {result&&<div className="result" dir={t("ltr","rtl")}>
        <Crown/><h2>{s.phase==="finished"?(victory?t("You won","تیم تو برنده شد"):t("Rivals won","تیم حریف برنده شد")):
          victory?t("Your team takes the round","این دور برای تیم تو"):t("Rivals take the round","این دور برای حریف")}</h2>
        <p>{s.points===3?t("Hakem Koti","حاکم‌کُتی"):s.points===2?t("Kot","کُت"):t("Round","دور")+" "+s.round} · {s.points} {t("points","امتیاز")}</p>
        {!!s.prizes?.[s.seats[seat]!.id]&&<strong dir="ltr">+{s.prizes[s.seats[seat]!.id]} SiqCoin</strong>}
        {s.phase==="finished"&&<button className="primary" disabled={busy||s.rematch.includes(s.seats[seat]!.id)}
          onClick={()=>send({action:"rematch"})}>{s.rematch.includes(s.seats[seat]!.id)?t("Waiting for others","منتظر بقیه"):t("Play again","بازی دوباره")}</button>}
      </div>}
    </div>
    <div key={s.phase+"-"+s.turn} className="prompt" aria-live="polite">
      {waiting ? turn?t("Choose from your first five cards","با پنج کارت اولت حکم کن"):t("Cards are dealt after trump is chosen","بعد از انتخاب حکم کارت‌ها پخش می‌شن") :
        result ? t("Round","دور")+" "+s.round :
        turn ? <><strong>{title}</strong> · {s.trick.length&&s.legal.length<s.hand.length?t("Follow ","خال ")+suitLabel[Math.floor(s.trick[0].card/13)]:t("Tap a card or drag it up","کارت رو بزن یا به بالا بکش")}</> :
        <><strong><bdi>{current.name}</bdi></strong> · {title}</>}
    </div>
    <Rack {...{s,seat,busy,send,t,origin}}/>
  </section>;
}
function App(){
  const {hub,profile,server,prefs,menu,session,busy,modal,show,error,audio,fa,t,send,prefer,post,offset}=useCardGame<Menu,Session,Command>("siqhokm");
  const previous=useRef<Match|undefined>(undefined);
  useEffect(()=>{
    const s=session?.state, last=previous.current;
    previous.current=s;
    const ctx=audio.current;
    if(!s||!last||!prefs.sound||document.hidden||!ctx||s.phase==="lobby")return;
    // A filtered paper rustle on a deal, a single slap on a play.
    const dealt=s.hand.length>last.hand.length;
    if(!dealt && s.trick.length===last.trick.length)return;
    const duration=.115;
    const buffer=ctx.createBuffer(1,Math.floor(ctx.sampleRate*duration),ctx.sampleRate);
    const noise=buffer.getChannelData(0);
    for(let i=0;i<noise.length;i++)noise[i]=(Math.random()*2-1)*(1-i/noise.length)**3;
    for(let i=0;i<(dealt?5:1);i++){
      const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
      src.buffer=buffer;filter.frequency.value=dealt?2100:1200;
      gain.gain.value=dealt ? .12 : .23;
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(ctx.currentTime+i*.065);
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
    {menu && <MenuView {...{menu,user:profile,t,send,busy,server}}/>}
    {session && (session.state.phase==="lobby" ? <Lobby {...{s:session.state,slot:session.slot,seat,t,busy,send}}/> :
      <Play {...{session,seat,offset:offset.current,t,busy,send}}/>)}
    {modal==="exit" && <Dialog title={t("Leave table","خروج از میز")} close={close}>
      <p>{t("A bot takes your seat during play. When everyone leaves, the table closes.","وسط بازی، بات جات رو می‌گیره و وقتی همه خارج بشن میز بسته می‌شه")}</p>
      <button className="primary" disabled={busy} onClick={()=>send({action:"leave"})}>{hub?t("All games","همهٔ بازی‌ها"):t("Back to game menu","برگشت به منوی بازی")}</button>
      <button disabled={busy} onClick={()=>post("close")}>{t("Exit game","خروج از بازی")}</button>
    </Dialog>}
    {modal==="help" && <Dialog title={t("How to play","راهنمای حکم")} close={close}>
      <p>{t("Your partner sits opposite. The first Hakem is chosen at random and calls trump after seeing five cards.","یار تو روبه‌روت می‌شینه. حاکم اول به قید قرعه انتخاب می‌شه و با دیدن پنج کارت حکم می‌کنه")}</p>
      <p>{t("The Hakem leads. Follow the first suit if you can, otherwise play any card. The highest trump wins, or the highest of the led suit if nobody trumps.","حاکم شروع می‌کنه. اگه از خال اول داری باید همون خال رو بازی کنی، وگرنه هر کارتی می‌تونی بندازی. بالاترین حکم یا در نبودش بالاترین کارت خال اول برنده‌ست")}</p>
      <p>{t("Take seven tricks to score one point. A sweep scores two, or three against the Hakem. First to seven points wins.","با هفت دست یک امتیاز می‌گیری. هفت به صفر یا همون کُت دو امتیاز داره و حاکم‌کُتی سه امتیاز. اولین تیمی که به هفت امتیاز برسه برنده‌ست")}</p>
      <p>{t("You have 30 seconds to act. If time runs out the bot plays for you.","برای هر حرکت ۳۰ ثانیه وقت داری. اگه زمان تموم بشه، بات اون حرکت رو انجام می‌ده")}</p>
    </Dialog>}
    {error&&<div className="toast" role="alert">{fa ? error==="All tables are full."?"همهٔ میزها پره":"وضعیت میز تغییر کرد، دوباره امتحان کن" : error}</div>}
  </>;
}
const root=createRoot(document.getElementById("root")!);
root.render(<App/>);
window.addEventListener("pagehide",event=>{if(!event.persisted)root.unmount();},{once:true});
