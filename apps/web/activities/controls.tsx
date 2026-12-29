import { useEffect, useState, useRef, type ReactNode } from "react";
type Player = { name:string; avatarUrl?:string|null; avatarColor?:string; isBot?:boolean };
const paths = {
  fullscreen:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  exit:"M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m-1-8h12m-4-4 4 4-4 4",
  audio:"M4 9h4l5-5v16l-5-5H4zM16 9q3 3 0 6m3-9q5 6 0 12",
  mute:"M4 9h4l5-5v16l-5-5H4zM17 10l4 4m0-4-4 4",
  help:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3h.01",
  plus:"M5 12h14M12 5v14", undo:"M9 5l-6 6 6 6m-6-6h11q7 0 7 8",
  close:"M6 6l12 12M6 18 18 6", check:"M4 12l5 5L20 6", play:"M7 4v16l12-8z",
  user:"M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 6 0 1 1 16 0",
  bot:"M12 3v4M10 3h4M6 7h12q3 0 3 3v7q0 3-3 3H6q-3 0-3-3v-7q0-3 3-3M8 12v2m8-2v2m-6 3h4",
};
export function Icon({id}:{id:keyof typeof paths}) {
  return <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[id]}/></svg>;
}
export function Flag({fa}:{fa:boolean}) {
  return <svg aria-hidden width="24" height="16" viewBox="0 0 30 20" className="flag">
    <rect width="30" height="20" fill="white"/>
    {fa ? <><rect width="30" height="6.67" fill="#239f40"/><rect width="30" y="13.33" height="6.67" fill="#da0000"/></> :
      <>{Array.from({length:7},(_,i)=><rect key={i} width="30" height="1.54" y={i*40/13} fill="#b22234"/>)}
        <rect width="13" height="10.77" fill="#254384"/>
        {Array.from({length:20},(_,i)=><circle key={i} cx={1.5+(i%5)*2.45} cy={1.6+Math.floor(i/5)*2.5} r=".64" fill="white"/>)}</>}
  </svg>;
}

export function Avatar({p}:{p?:Player}) {
  const [failed,fail] = useState(false);
  return <span className="avatar" title={p?.name} style={{backgroundColor:p?.avatarColor}}>
    {!p ? <Icon id="user"/> : p.isBot ? <Icon id="bot"/> : p.avatarUrl && !failed ?
      // The isolated activity has no Next image loader. Avatar origins are restricted by its CSP.
      // eslint-disable-next-line @next/next/no-img-element
      <img alt={p.name} src={p.avatarUrl} onError={()=>fail(true)}/> : <bdi>{Array.from(p.name)[0]?.toUpperCase()}</bdi>}
  </span>;
}

export function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  function dismiss(){
    const dialog=ref.current;
    if(!dialog||dialog.dataset.closing)return;
    if(!getComputedStyle(dialog).getPropertyValue("--dialog-exit"))return close();
    dialog.dataset.closing="true";
    const fade=dialog.animate([{opacity:1,scale:1},{opacity:0,scale:.97}],
      {duration:155,easing:"ease-in",fill:"forwards"});
    fade.onfinish=()=>{if(dialog.isConnected)close();};
  }
  return <dialog ref={ref} aria-labelledby="title" onCancel={e=>{e.preventDefault();dismiss();}} onClick={e=>{if(e.target===e.currentTarget)dismiss();}}>
    <div className="panel tables">
      <div className="heading"><h2 id="title">{title}</h2><button aria-label="Close" onClick={dismiss}><Icon id="close"/></button></div>{children}
    </div>
  </dialog>;
}
