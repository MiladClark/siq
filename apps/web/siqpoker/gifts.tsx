import {useRef,useState,type PointerEvent} from "react";
import {Dialog,Avatar,Icon} from "../activities/controls";
import {Chip} from "./chips";
import type {Command,PublicMatch} from "../src/lib/games/siqpoker-engine";

type Props={state:PublicMatch;me:string;available:number;busy:boolean;send:(cmd:Command)=>void;
  selected:number;select:(value:number)=>void;target:string;aim:(id:string)=>void;t:(en:string,fa:string)=>string};
const colors=["mint","blue","red","gold"];
const values=[10,50,100,500];
export function GiftTray({state,me,available,busy,send,selected,select,target,aim,t}:Props){
  const [open,setOpen]=useState(false);
  const start=useRef<{x:number;y:number;at:number;id:number} | null>(null);
  const token=useRef<HTMLSpanElement>(null);
  const players=state.seats.filter(p=>!p.left&&!p.isBot&&p.id!==me);
  const receiver=players.find(p=>p.id===target);
  function clear(){
    start.current=null;
    if(token.current)token.current.hidden=true;
    select(0);aim("");setOpen(false);
  }
  function point(e:PointerEvent<HTMLButtonElement>,amount:number){
    if(!e.isPrimary||e.button!==0)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current={x:e.clientX,y:e.clientY,at:e.timeStamp,id:e.pointerId};
    select(amount);
  }
  function drag(e:PointerEvent<HTMLButtonElement>){
    const a=start.current;
    if(!token.current||!a||a.id!==e.pointerId||Math.hypot(e.clientX-a.x,e.clientY-a.y)<6)return;
    token.current.hidden=false;
    token.current.style.transform="translate3d("+e.clientX+"px,"+e.clientY+"px,0) translate(-50%,-50%) rotate("+Math.round((e.clientX-a.x)*.8)+"deg)";
  }
  function drop(e:PointerEvent<HTMLButtonElement>){
    const a=start.current;
    if(!a||a.id!==e.pointerId)return;
    start.current=null;
    token.current!.hidden=true;
    const dx=e.clientX-a.x,dy=e.clientY-a.y,length=Math.hypot(dx,dy);
    if(length<10)return;
    // Accept a deliberate drop or a fast flick along the line to a seat.
    const flick=length>52&&length/(e.timeStamp-a.at)>.48;
    let best=Infinity,id="";
    for(const node of document.querySelectorAll<HTMLElement>("[data-receiver]")){
      const r=node.getBoundingClientRect(),x=r.left+r.width/2-a.x,y=r.top+r.height/2-a.y;
      const distance=Math.hypot(x-dx,y-dy);
      const miss=Math.abs(x*dy-y*dx)/length;
      const hit=Math.abs(x-dx)<r.width/2+12&&Math.abs(y-dy)<r.height/2+14;
      const score=hit?distance:flick&&x*dx+y*dy>0&&miss<48?100+miss:Infinity;
      if(score<best){best=score;id=node.dataset.receiver!;}
    }
    if(id)aim(id);
  }
  if(!players.length)return null;
  return <>
    <button className="gift-toggle" aria-expanded={open} disabled={busy} onClick={()=>open?clear():setOpen(true)}>
      <Chip color="gold"/>{t("Gift","هدیه")}</button>
    {open&&<div className="gift-rack" dir={t("ltr","rtl")}>
      <div className="line"><strong>{t("Free chips","چیپ آزاد")} <bdi>{available.toLocaleString("en-US")}</bdi></strong>
        <button aria-label={t("Close","بستن")} onClick={clear}><Icon id="close"/></button></div>
      <div dir="ltr">{values.map((n,i)=><button key={n} disabled={busy||n>available} aria-pressed={n===selected}
        onPointerDown={e=>point(e,n)} onPointerMove={drag} onPointerUp={drop} onPointerCancel={clear}
        onClick={e=>{if(e.detail===0)select(n);}}><Chip color={colors[i]}/>{n}</button>)}</div>
      <small>{available<10?t("Buy chips from the main menu","از منوی اصلی چیپ بخر"):t("Drag to a player or tap a chip, then a player","بکش سمت بازیکن یا اول چیپ و بعد بازیکن رو بزن")}</small>
      <span ref={token} className="flying-gift" hidden><Chip color={colors[values.indexOf(selected)]}/></span>
    </div>}
    {receiver&&selected>0&&<Dialog title={t("Send a gift","ارسال هدیه")} close={clear}>
      <div className="line summary"><Avatar p={receiver}/><bdi>{receiver.name}</bdi><bdi>{selected} <Chip color={colors[values.indexOf(selected)]}/></bdi></div>
      <p>{t("This comes from your saved Master chips. Your stack and the pot stay the same.","از چیپ‌های آزاد مستر پوکر کم می‌شه. چیپ روی میز و پات تغییری نمی‌کنن")}</p>
      <div className="line"><small>{t("Remaining","ماندهٔ آزاد")}</small><bdi>{(available-selected).toLocaleString("en-US")}</bdi></div>
      <button className="primary" disabled={busy||selected>available} onClick={()=>{send({action:"gift",amount:selected,to:receiver.id});clear();}}>
        {t("Send","بفرست")} {selected} {t("chips","چیپ")}</button>
    </Dialog>}
  </>;
}
