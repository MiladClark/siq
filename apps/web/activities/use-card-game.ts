import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type Profile={id:string;displayName:string;avatarUrl?:string};
type Preferences={lang:"en"|"fa";sound:boolean};
type Labels=(en:string,fa:string)=>string;
export function useCardGame<Menu, Session extends {revision:number}, Command>(pluginId:string){
  const post=useCallback((type:string,data={})=>parent.postMessage({source:"siq-plugin",pluginId,type,...data},"*"),[pluginId]);
  const [profile,setProfile]=useState<Profile>();
  const [server,setServer]=useState("");
  const [hub,setHub]=useState(false);
  const [prefs,save]=useState<Preferences>({lang:"fa",sound:true});
  const [menu,setMenu]=useState<Menu>();
  const [session,update]=useState<Session>();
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
  },[fa,prefs.lang]);
  useEffect(()=>{
    function unlock(){
      if(!window.AudioContext)return;
      audio.current??=new AudioContext();
      if(audio.current.state==="suspended")void audio.current.resume();
    }
    function receive(e:MessageEvent){
      const data=e.data;
      if(e.source!==parent||data?.source!=="siq-host"||data.pluginId!==pluginId)return;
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
  },[pluginId,post]);
  useEffect(()=>{
    if(!error)return;
    const timer=setTimeout(()=>warn(""),3200);
    return ()=>clearTimeout(timer);
  },[error]);


  const send=(command:Command & {instanceId?:string})=>{
    if(pending.current)return;
    pending.current=true;
    lock(true);warn("");
    post("action",{command,revision:session?.revision??0});
  };
  function prefer(changes:Partial<Preferences>){
    const preferences={...prefs,...changes};
    save(preferences);post("preferences",{preferences});
  }

  return {profile,server,prefs,menu,session,busy,modal,show,error,audio,fa,t,send,prefer,post,offset,hub};
}
