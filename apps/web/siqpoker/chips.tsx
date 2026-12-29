import {memo,useId,useLayoutEffect,useRef,useState} from "react";
import type { PublicMatch } from "../src/lib/games/siqpoker-engine";

type Color="mint"|"red"|"gold"|"blue";

// Project the inlays on the top and the exposed semicircle of each rim
// from the same angle so the stripes meet at the bevel.
const faceRadius=49, squash=.55, thickness=8;
const angles=[4,29,13,47,35,19,40,12,25,7];
function edge(angle:number,y:number){
  const a=angle*Math.PI/180;
  return (faceRadius*Math.cos(a)).toFixed(2)+" "+(y+squash*faceRadius*Math.sin(a)).toFixed(2);
}
function inlays(rotation:number){
  const paths:string[]=[];
  for(let angle=rotation-60;angle<=190;angle+=60){
    for(const offset of [-8,2]){
      const a=Math.max(0,angle+offset),b=Math.min(180,angle+offset+6);
      if(a>=b)continue;
      paths.push("M"+edge(a,0)+"L"+edge(b,0)+"v8L"+edge(a,8)+"Z");
    }
  }
  return paths.join("");
}
const rims=angles.map(inlays);
const rim="M-49 0a49 26.95 0 0 0 98 0v8a49 26.95 0 0 1-98 0Z";
const spade="M0-18C-5-10-16-6-16 3a9 9 0 0 0 15 7q-1 5-6 7H7q-5-2-6-7A9 9 0 0 0 16 3C16-6 5-10 0-18";

export const Pile=memo(function Pile({color,count=1}:{color:Color;count?:number}){
  const id=useId();
  const height=56+count*thickness;
  return <svg aria-hidden="true" className={"pile "+color} viewBox={`-52 -28 104 ${height}`} width="104" height={height}>
    <defs>
      <linearGradient id={id+"-wall"}>
        <stop stopColor="#060514" stopOpacity=".55"/><stop offset=".23" stopColor="white" stopOpacity=".2"/>
        <stop offset=".48" stopColor="#200616" stopOpacity=".03"/><stop offset=".86" stopColor="#080316" stopOpacity=".52"/>
        <stop offset="1" stopColor="#09071c" stopOpacity=".72"/>
      </linearGradient>
      <linearGradient id={id+"-shine"} x2=".7" y2="1">
        <stop stopColor="#fff" stopOpacity=".56"/><stop offset=".4" stopColor="#fff" stopOpacity=".06"/>
        <stop offset="1" stopColor="#351633" stopOpacity=".13"/>
      </linearGradient>
    </defs>
    {Array.from({length:count},(_,i)=>{
      const n=count-i-1;
      return <g key={n} transform={`translate(${[0,-.7,.8,-.4,1][n%5]} ${n*thickness})`}>
        <ellipse rx="49" ry="27" fill="var(--c)"/>
        <path d={rim} fill="var(--c)"/>
        <path d={rims[n%rims.length]} fill="#fffae6"/>
        <path d={rim} fill={`url(#${id}-wall)`}/>
        <path d="M-49 7.3a49 26.95 0 0 0 98 0" fill="none" stroke="#15071a" strokeOpacity=".55" strokeWidth="1.5"/>
        <path d="M-49 .7a49 26.95 0 0 0 98 0" fill="none" stroke="white" strokeOpacity=".4" strokeWidth="1.2"/>
      </g>;
    })}
    <g transform="scale(1 .55)">
      <g transform={`rotate(${angles[0]})`}>
        <circle r="48.7" fill="var(--c)"/>
        <circle r="41.5" fill="none" stroke="#fff7db" strokeWidth="14" pathLength="360" strokeDasharray="6 4 6 44" strokeDashoffset="8"/>
        <circle r="35" stroke="var(--d)" strokeWidth="2.5" fill="none"/>
        <circle r="31" stroke="#fff1c0" strokeWidth="3" strokeDasharray="2.6 4.3" fill="none"/>
        <circle r="26" fill="#101824" stroke="#ffe6a0" strokeWidth="2"/>
        <path d={spade} fill="#ffdf93"/>
      </g>
      <circle r="48" fill={`url(#${id}-shine)`} stroke="#fff9" strokeWidth="1.2"/>
    </g>
  </svg>;
});

// Reuse the compact face for balance labels and amount selectors.
export function Chip({color="mint"}:{color?:string}){
  return <span aria-hidden="true" className={"chip "+color}><i>♠</i></span>;
}

export function Pot({amount,blind}:{amount:number;blind:number}){
  const units=amount/blind;
  return <span className="pot-stack" aria-hidden="true">
    {units>=4&&<Pile color="mint" count={Math.min(6,Math.floor(units/3)+1)}/>}
    <Pile color="gold" count={Math.min(7,Math.ceil(units))}/>
    {units>=10&&<Pile color="red" count={Math.min(5,Math.floor(units/6)+1)}/>}
  </span>;
}

function center(node:Element){
  const box=node.getBoundingClientRect();
  return {x:box.left+box.width/2,y:box.top+box.height/2};
}

// The felt shadow follows the ground track. Height follows a ballistic arc
// with a short secondary hop, while horizontal motion slows on contact.
function slide(token:HTMLElement,from:Element,to:Element,index:number,payout:boolean){
  const start=center(from),end=center(to),origin=center(token);
  const x=end.x-start.x,y=end.y-start.y;
  const distance=Math.hypot(x,y);
  const height=Math.min(40,distance*.14)+index*2;
  const duration=Math.min(560,310+distance*.55);
  const sign=index%2?-1:1;
  const path:Keyframe[]=[],lift:Keyframe[]=[],shade:Keyframe[]=[];
  for(let i=0;i<=30;i++){
    const t=i/30,travel=1-(1-t)**1.65;
    const hop=t<.7?t/.7:(t-.7)/.3;
    const z=4*hop*(1-hop)*height*(t<.7?1:.12);
    const dx=start.x-origin.x+x*travel+sign*Math.sin(t*Math.PI)*(9+index*3);
    const dy=start.y-origin.y+y*travel;
    path.push({transform:`translate3d(${dx}px,${dy}px,0)`,opacity:Math.min(1,t*10,(1-t)*8)});
    lift.push({transform:`translateY(${-z}px) rotate(${sign*z*.32}deg) scaleY(${1+z*.008})`});
    shade.push({transform:`scale(${1+z*.016})`,opacity:.42/(1+z*.08)});
  }
  const options={duration,delay:index*48+(payout?150:0)};
  const coin=token.querySelector(".chip")!;
  return [token.animate(path,options),token.querySelector(".lift")!.animate(lift,options),
    token.querySelector(".shade")!.animate(shade,options),
    coin.animate([{rotate:"0deg"},{rotate:sign*(160+25*index)+"deg"}],{...options,easing:"ease-out"})];
}

function GiftFlight({from,to,amount,notice}:{from:number;to:number;amount:number;notice:string}){
  const ref=useRef<HTMLSpanElement>(null);
  const [visible,show]=useState(true);
  useLayoutEffect(()=>{
    const el=ref.current;
    if(!visible||!el)return;
    const seat=(i:number)=>el.closest(".arena")?.querySelector('[data-seat="'+i+'"] .identity .chip');
    const start=seat(from),end=seat(to);
    const animations=start&&end&&!document.hidden&&!matchMedia("(prefers-reduced-motion: reduce)").matches
      ?slide(el,start,end,0,false):[];
    const timer=setTimeout(()=>show(false),2350);
    return ()=>{clearTimeout(timer);animations.forEach(a=>a.cancel());};
  },[from,to,visible]);
  if(!visible)return null;
  return <>
    <span ref={ref} className="flight gift-flight"><span className="shade"/><span className="lift">
      <Chip color={amount===10?"mint":amount===50?"blue":amount===100?"red":"gold"}/></span></span>
    <span className="gift-notice" dir="ltr">{notice} <Chip color="gold"/></span>
  </>;
}

export function Transfers({state}:{state:PublicMatch}){
  const [initial]=useState(()=>state.gifts.at(-1)?.seq??0);
  const layer=useRef<HTMLDivElement>(null);
  const previous=useRef(state);
  useLayoutEffect(()=>{
    const old=previous.current;
    previous.current=state;
    const root=layer.current!,arena=root.parentElement!;
    const pot=arena.querySelector(".pot-stack");
    if(!pot||old===state||document.hidden||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const animations:Animation[]=[];
    let token=0;
    for(const [i,p] of state.seats.entries()){
      const seat=arena.querySelector('[data-seat="'+i+'"] .identity .chip');
      if(!seat)continue;
      const prev=old.seats.find(q=>q.id===p.id);
      const paid=p.paid-(state.hand===old.hand?(prev?.paid??0):0);
      const payout=state.phase==="result"&&old.phase!=="result"&&p.won>0;
      if(!payout&&!(paid>0&&state.hand>0))continue;
      const count=payout?3:paid>=state.blind*2?2:1;
      for(let n=0;n<count;n++){
        const el=root.children[token++] as HTMLElement;
        el.classList.toggle("collect",payout);
        animations.push(...slide(el,payout?pot:seat,payout?seat:pot,n,payout));
      }
    }
    return ()=>animations.forEach(a=>a.cancel());
  },[state]);
  return <div ref={layer} className="transfers" aria-hidden="true">
    {Array.from({length:18},(_,i)=><span className="flight" key={i}>
      <span className="shade"/><span className="lift"><Chip color="red"/></span>
    </span>)}
    <div className="gift-feed">{state.gifts.filter(g=>g.seq>initial).map(g=>{
      const from=state.seats.findIndex(p=>p.id===g.from&&!p.left);
      const to=state.seats.findIndex(p=>p.id===g.to&&!p.left);
      if(from<0||to<0)return null;
      return <GiftFlight key={g.seq} from={from} to={to} amount={g.amount}
        notice={state.seats[from].name+" → "+state.seats[to].name+"  +"+g.amount}/>;
    })}</div>
  </div>;
}
