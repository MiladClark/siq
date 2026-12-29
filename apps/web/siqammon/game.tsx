import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Icon, Flag, Dialog } from "../activities/controls";
import { createRoot } from "react-dom/client";
import { Board, pipCount, startBoard, type Seat, type Step } from "backgammon-ui";
import "backgammon-ui/styles/board.css";
import { destinations, legalMoves, TURN_MS, type Command, type Match, type Player } from "../src/lib/games/siqammon-engine";

declare global {
  interface Window {
    siqDice: { paint: (root: HTMLElement) => void; roll: (root: HTMLElement) => Promise<void> };
  }
}
type Labels = (en: string, fa: string) => string;
type Table = { instanceId:string; slot:number; seats: Player[]; status:string };
type Menu = { limit:number; tables:Table[]; coins?:number };
type Session = { revision:number; slot:number; state:Match & {prizes?:Record<string,number>}; serverTime:number };
type Profile = { id:string; displayName:string; avatarUrl?:string };
type Preferences = { lang:"en"|"fa"; sound:boolean };
type Send = (command:Command & {instanceId?:string}) => void;
const post = (type:string, data = {}) => parent.postMessage({source:"siq-plugin",pluginId:"siqammon",type,...data},"*");
const initial = startBoard();
function Brand({t}:{t:Labels}) {
  return <>{t("Siq","سیکته ")}<span>{t("te","نرد")}</span></>;
}
function Dice({values,near=true,still=false}:{values:number[];near?:boolean;still?:boolean}) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if (!el.current) return;
    if (still || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) window.siqDice.paint(el.current);
    else void window.siqDice.roll(el.current);
  },[still]);
  return <div className={near?"near":"far"} ref={el}>
    <div className="dice">{values.map((n,i)=><span key={i} className="die" aria-label={String(n)}><canvas data-value={n}/></span>)}</div>
  </div>;
}

function Showcase() {
  return <div className="showcase" aria-hidden="true" dir="ltr">
    <div className="model"><Board board={initial} viewer={0}/><Dice values={[3,1]} still/></div>
  </div>;
}

function MenuView({menu,user,t,send,busy,server}:{menu:Menu;user:Profile;t:Labels;send:Send;busy:boolean;server:string}) {
  const full = menu.tables.length >= menu.limit;
  const [showHints,setHints]=useState(true);
  return <section className="welcome">
    <Showcase/>
    <div className="panel tables">
      <h1><Brand t={t}/></h1>
      <p className="siq-coins"><bdi>{menu.coins??0} SiqCoin</bdi> · {t("Win +100 · Spend in Master Poker","برد ۱۰۰ سکه · تبدیل در مستر پوکر")}</p>
      <div className="heading"><div><h2>{t("Backgammon","تخته‌نرد")}</h2><p><bdi>{server}</bdi> · {t("Two players","دونفره")}</p></div>
        <span className="count" dir="ltr">{menu.tables.length} / {menu.limit}</span></div>
      <button className="hints" role="switch" aria-checked={showHints} disabled={busy||full}
        onClick={()=>setHints(!showHints)}>
        <span>{t("Show legal moves","نمایش خانه‌های مجاز")}<small>{t("For both players","برای هر دو بازیکن")}</small></span>
        <i aria-hidden="true"/>
      </button>
      <button disabled={busy||full} className="primary" onClick={()=>send({action:"create",showHints})}>
        {!full && <Icon id="plus"/>}{full?t("All tables in use","همهٔ میزها پره"):t("Create table","ساخت میز")}</button>
      {!!menu.tables.length && <h3>{t("Server tables","میزهای سرور")}</h3>}
      {menu.tables.map(row=>{
        const mine = row.seats.some(p=>p.id===user.id);
        const join = row.status==="lobby" && row.seats.length<2;
        return <button className="row" key={row.instanceId} disabled={busy||(!mine&&!join)}
          onClick={()=>send({action:"join",instanceId:row.instanceId})}>
          <span className="faces">{row.seats.map(p=><Avatar key={p.id} p={p}/>)}</span>
          <strong>{t("Table","میز")} {row.slot}</strong><bdi>{row.seats.length}/2</bdi>
          <span>{mine?t("Resume","ادامه"):join?t("Join","پیوستن"):t("Full","پر")}</span>
        </button>;
      })}
      {!menu.tables.length && <p>{t("Invite a friend from this server or add a bot at your table.","بعد از ساخت میز می‌تونی با دوستت یا بات بازی کنی")}</p>}
    </div>
  </section>;
}

function Lobby({s,slot,seat,t,busy,send}:{s:Match;slot:number;seat:Seat;t:Labels;busy:boolean;send:Send}) {
  const ready = s.players.length===2;
  return <section className="welcome"><Showcase/><div className="panel tables">
    <h1><Brand t={t}/></h1>
    <div className="heading"><h2>{t("Table","میز")} {slot}</h2><span className="count" dir="ltr">{s.players.length} / 2</span></div>
    <small>{s.showHints===false?t("Move hints off","راهنمای حرکت خاموشه"):t("Move hints on","راهنمای حرکت روشنه")}</small>
    {([0,1] as const).map(i=>{
      const p=s.players[i];
      return <div className="row lobby" key={p?.id||"open"}><Avatar p={p}/>
        <strong><bdi>{p?.name||t("Waiting for a player","منتظر بازیکن دوم")}</bdi></strong>
        {p && <span>{p.isBot?t("Bot","بات"):i?t("Guest","مهمان"):t("Host","میزبان")}</span>}
        <i className={"chip chip"+i}/></div>;
    })}
    {seat===0 && (!ready || s.players[1].isBot) &&
      <button className={ready?"":"primary"} disabled={busy} onClick={()=>send({action:ready?"remove_bot":"add_bot"})}>
        <Icon id="bot"/>{ready?t("Remove bot","حذف بات"):t("Add bot","افزودن بات")}</button>}
    {seat===0 && ready && <button className="primary" disabled={busy} onClick={()=>send({action:"start"})}>
      <Icon id="play"/>{t("Start game","شروع بازی")}</button>}
    <p>{s.departed && <><bdi>{s.departed}</bdi>{t(" left the table. "," از میز خارج شد · ")}</>}
      {!ready?t("Players on this server can join from the game menu.","بقیه از منوی بازی توی همین سرور می‌تونن به میزت ملحق بشن"):
        seat===0?t("The higher opening die starts.","هرکی تاس اولش بزرگ‌تر باشه شروع می‌کنه"):t("Waiting for the host to start","منتظر شروع بازی توسط میزبان")}</p>
  </div></section>;
}

function Clock({deadline,offset}:{deadline:number;offset:number}) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const refresh=()=>{
      const left = Math.max(0,Math.min(1,(deadline-Date.now()-offset)/TURN_MS));
      if(ref.current){
        ref.current.style.transform="scaleX("+left+")";
        ref.current.style.backgroundColor="hsl("+(left*126)+" 85% 59%)";
      }
    };
    refresh();
    const timer=setInterval(refresh,500);
    const sync=setTimeout(()=>post("sync"),Math.max(0,deadline-Date.now()-offset+50));
    return ()=>{clearInterval(timer); clearTimeout(sync);};
  },[deadline,offset]);
  return <div aria-hidden className="clock" ref={ref}/>;
}

function Play({session,seat,offset,t,busy,send}:{session:Session;seat:Seat;offset:number;t:Labels;busy:boolean;send:Send}){
  const {state:s,slot,revision}=session;
  const [choice,select]=useState<{revision:number; from:Step["from"]|null}>({revision,from:null});
  const active=s.phase==="playing", mine=active&&seat===s.turn;
  const options=mine ? legalMoves(s) : [];
  const ready=mine && !busy;
  const selected = choice.revision===revision ? choice.from : null;
  const showHints = s.showHints !== false;
  const sources=[...new Set(options.map(m=>m.from))];
  const targets=selected===null ? [] : [...destinations(s,selected,options).keys()];
  function pick(spot:Step["from"]|Step["to"]){
    if(!ready) return;
    if(selected!==null && spot!=="bar" && targets.includes(spot)) send({action:"move",from:selected,to:spot});
    else if(spot!=="off"&&sources.includes(spot)) select({from:selected===spot?null:spot,revision});
  }
  const rolled=!!s.dice.length;
  const done=mine && rolled && !options.length;
  const used=s.dice[0]===s.dice[1] ? [...s.dice,...s.dice] : [...s.dice];
  for(const die of s.remaining) used.splice(used.indexOf(die),1);
  const hint = !mine ? s.players[s.turn].isBot ? t("The bot is playing","بات داره حرکت می‌کنه") : t("Your opponent is playing","حریفت داره بازی می‌کنه") :
    !rolled ? t("Roll both dice to begin","برای شروع نوبت تاس بنداز") :
    done ? s.history.length ? t("Confirm your moves or undo","حرکت‌هات رو تأیید کن یا برگردون") : t("No legal moves this turn","راهی برای حرکت نداری") :
    !showHints ? t("Drag a checker or tap a checker and its destination","مهره رو بکش یا روی مهره و مقصد بزن") :
    targets.includes("off") ? t("Move to the tray on the lower right","برای جمع کردن، روی سینی پایین سمت راست بزن") :
    selected!==null ? t("Choose a highlighted destination","یکی از مقصدهای روشن رو انتخاب کن") :
    s.board.bar[seat] ? t("Enter from the bar first","اول مهرهٔ زده‌شده رو وارد کن") :
    t("Drag a checker or tap it to see moves","مهره رو بکش یا روش بزن تا مقصدها رو ببینی");
  return <section className="play" dir="ltr">
    <div className={showHints?"board":"board unassisted"}>
      <Board board={s.board} viewer={seat} animate pick={ready && options.length ? {
        selectable:sources, selected, targets, onSelect:pick, onGrab:from=>select({from,revision}),
      }:null}/>
      {rolled && <Dice key={s.turnNumber} values={s.dice} near={s.turn===seat}/>}
    </div>
    <aside className="panel" dir={t("ltr","rtl")}>
      <div className="heading"><b><Brand t={t}/></b><span>{t("Table","میز")} {slot}</span></div>
      <div className="roster">{([seat===0?1:0, seat] as const).map(i=>{
        const current=active && s.turn===i;
        return <div key={i} className={"player"+(current?" current":"")}>
          <div className="who"><Avatar p={s.players[i]}/><strong><bdi>{s.players[i].name}</bdi>{i===seat ? <small>{t("You","تو")}</small> : s.players[i].isBot && <small>{t("Bot","بات")}</small>}</strong>
            <i className={"chip chip"+i} title={i?t("Black","سیاه"):t("White","سفید")}/></div>
          <div className="stats"><span title={t("Pips remaining","فاصله تا خروج")}>{t("Pips","فاصله")} {pipCount(s.board,i)}</span>
            <span>{t("Off","خارج")} <bdi>{s.board.off[i]}/15</bdi></span>
            <span>{t("Score","امتیاز")} {s.score[i]}</span></div>
          {current && <Clock key={s.turnNumber} deadline={s.deadline} offset={offset}/>}
        </div>;
      })}</div>
      {active ? <div className="turn">
        <div className="prompt"><h2 aria-live="polite">{mine ? t("Your turn","نوبت توئه") : <>{t("Turn · ","نوبت ")}<bdi>{s.players[s.turn].name}</bdi></>}</h2><p>{hint}</p></div>
        {rolled && <div className="numbers" dir="ltr">
          {used.map((d,i)=><del key={i}>{d}</del>)}
          {s.remaining.map((d,i)=><span key={i}>{d}</span>)}
        </div>}
        {mine && <div className="actions">
          {!!s.history.length && <button disabled={busy} title={t("Undo","برگرداندن حرکت")} aria-label={t("Undo","برگرداندن حرکت")} onClick={()=>send({action:"undo"})}><Icon id="undo"/></button>}
          {!rolled && <button className="primary" disabled={busy} onClick={()=>send({action:"roll"})}>{t("Roll dice","تاس بنداز")}</button>}
          {done && <button className="primary" disabled={busy} onClick={()=>send({action:"end_turn"})}><Icon id="check"/>{s.history.length?t("End turn","پایان نوبت"):t("Pass","رد کردن نوبت")}</button>}
          {showHints && targets.includes("off") && <button disabled={busy} className="primary" onClick={()=>pick("off")}>{t("Bear off","جمع کردن")}</button>}
        </div>}
      </div> : <div className="turn">
        <h2>{seat===s.turn?t("You won","تو بردی"):t("Your opponent won","حریفت برد")}</h2>
        <p>{s.win===3?t("Backgammon","مارس سیاه"):s.win===2?t("Gammon","مارس"):t("Single win","برد عادی")} · +{s.win}</p>
        {!!s.prizes?.[s.players[seat].id]&&<strong dir="ltr">+{s.prizes[s.players[seat].id]} SiqCoin</strong>}
        <button className="primary" disabled={busy||s.rematch.includes(s.players[seat].id)} onClick={()=>send({action:"rematch"})}>
          {s.rematch.includes(s.players[seat].id)?t("Waiting for opponent","منتظر حریف"):s.rematch.length?t("Accept rematch","قبول بازی دوباره"):t("Rematch","بازی دوباره")}</button>
      </div>}
    </aside>
  </section>;
}

function App(){
  const [profile,setProfile]=useState<Profile>();
  const [server,setServer]=useState("");
  const [prefs,save]=useState<Preferences>({lang:"fa",sound:true});
  const [menu,setMenu]=useState<Menu>();
  const [session,update]=useState<Session>();
  const [hub,setHub]=useState(false);
  const [busy,lock]=useState(false);
  const [modal,show]=useState<"help"|"exit">();
  const [error,warn]=useState("");
  const pending=useRef(false);
  const offset=useRef(0);
  const audio=useRef<AudioContext|null>(null);
  const fa=prefs.lang==="fa";
  const t:Labels=(en,faText)=>fa?faText:en;
  useLayoutEffect(()=>{
    document.documentElement.dir=fa?"rtl":"ltr";
    document.documentElement.lang=prefs.lang;
    document.title=fa?"سیکته نرد":"Siqte";
  },[fa,prefs.lang]);
  useEffect(()=>{
    function unlock(){
      if(!window.AudioContext)return;
      audio.current??=new AudioContext();
      if(audio.current.state==="suspended")void audio.current.resume();
    }
    function receive(e:MessageEvent){
      const data=e.data;
      if(e.source!==parent||data?.source!=="siq-host"||data.pluginId!=="siqammon")return;
      if(data.type==="init"){
        clearInterval(retry);
        setProfile(data.user);setServer(data.server.name);
        setHub(data.hub===true);
        save({lang:data.preferences?.lang==="en"?"en":"fa",sound:data.preferences?.sound!==false});
        return;
      }
      if(data.type==="menu")setMenu(data);
      else if(data.type==="state"){
        offset.current=data.serverTime-Date.now();
        setMenu(undefined);
        update(data);
      } else if(data.type==="error") warn(data.message);
      else return;
      pending.current=false;
      lock(false);
    }
    const retry=setInterval(()=>post("ready"),1000);
    window.addEventListener("message",receive);
    window.addEventListener("pointerdown",unlock);
    window.addEventListener("keydown",unlock);
    post("ready");
    return ()=>{
      clearInterval(retry);
      window.removeEventListener("message",receive);
      window.removeEventListener("pointerdown",unlock);
      window.removeEventListener("keydown",unlock);
      void audio.current?.close().catch(()=>{});
      audio.current=null;
    };
  },[]);
  useEffect(()=>{
    if(!error)return;
    const timer=setTimeout(()=>warn(""),3200);
    return ()=>clearTimeout(timer);
  },[error]);
  const prev=useRef<Match|undefined>(undefined);
  useEffect(()=>{
    const s=session?.state, last=prev.current;
    prev.current=s;
    const ctx=audio.current;
    if(!s||!last||!prefs.sound||document.hidden||!ctx||s.phase==="lobby")return;
    const roll=s.dice.length && (!last.dice.length||s.turnNumber!==last.turnNumber);
    if(!roll && s.history.length===last.history.length && s.phase===last.phase)return;
    for(let i=0;i<(roll?5:1);i++){
      const osc=ctx.createOscillator(), gain=ctx.createGain(), at=ctx.currentTime+i*.055;
      osc.frequency.setValueAtTime(roll?520+i*95:380,at);
      osc.frequency.exponentialRampToValueAtTime(130,at+.035);
      gain.gain.setValueAtTime(.14,at);
      gain.gain.exponentialRampToValueAtTime(.001,at+.065);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);osc.stop(at+.07);
    }
  },[session,prefs.sound]);
  const send:Send=command=>{
    if(pending.current)return;
    pending.current=true;
    lock(true);warn("");
    post("action",{command,revision:session?.revision??0});
  };
  function prefer(changes:Partial<Preferences>){
    const preferences={...prefs,...changes};
    save(preferences);post("preferences",{preferences});
  }
  if(!profile||(!session&&!menu))return null;
  const seat:Seat=session?.state.players[1]?.id===profile.id?1:0;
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
      <p>{t("Your seat will be released and the current game will end.","با خروج از میز، صندلیت آزاد می‌شه و بازی فعلی تموم می‌شه")}</p>
      <button className="primary" disabled={busy} onClick={()=>send({action:"leave"})}>{hub?t("All games","همهٔ بازی‌ها"):t("Back to game menu","برگشت به منوی بازی")}</button>
      <button disabled={busy} onClick={()=>post("close")}>{t("Exit game","خروج از بازی")}</button>
    </Dialog>}
    {modal==="help" && <Dialog title={t("How to play","راهنمای بازی")} close={close}>
      <p>{t("The higher opening die starts and uses both numbers. Move from 24 down to 1. Your home is on the lower right.","در شروع، صاحب تاس بزرگ‌تر با هر دو عدد بازی می‌کنه. مهره‌ها رو از ۲۴ به سمت ۱ ببر. خونهٔ تو پایین سمت راسته")}</p>
      <p>{t("Drag a checker or tap it and its destination. Dice are used automatically. A longer move requires a legal path. Play both dice if possible, otherwise the higher playable one. Doubles give four moves.","مهره رو بکش یا روی مهره و مقصد بزن. تاس‌ها خودکار مصرف می‌شن. برای حرکت ترکیبی باید مسیر باز باشه. اگه بشه باید هر دو تاس رو بازی کنی، وگرنه عدد بزرگ‌ترِ قابل بازی رو. جفت چهار حرکت می‌ده")}</p>
      <p>{t("A lone opposing checker gets hit. Two or more block you. Re-enter hit checkers from the bar first.","مهرهٔ تک حریف رو می‌زنی. روی دو مهره یا بیشتر نمی‌تونی بشینی. اول مهره‌های زده‌شده رو از وسط تخته وارد کن")}</p>
      <p>{t("Bring all 15 home, then bear them off into the right tray. Each turn lasts 90 seconds. Remaining moves play automatically at timeout.","وقتی هر ۱۵ مهره توی خونه‌های ۱ تا ۶ باشن، می‌تونی اون‌ها رو توی سینی سمت راست جمع کنی. هر نوبت ۹۰ ثانیه‌ست و بعدش حرکت‌های باقی‌مونده خودکار انجام می‌شن")}</p>
    </Dialog>}
    {error&&<div className="toast" role="alert">{fa ? error==="All tables are full."?"همهٔ میزها پره":"وضعیت میز تغییر کرد، دوباره امتحان کن" : error}</div>}
  </>;
}

const root=createRoot(document.getElementById("root")!);
root.render(<App/>);
window.addEventListener("pagehide",event=>{if(!event.persisted)root.unmount();},{once:true});
