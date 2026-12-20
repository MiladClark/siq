import { useEffect, useRef, useState } from "react";
import { AudioLines, Bell, Hash, Heart, Headphones, Mic, Music2, Paperclip, Pin, Play, Search, Smile, Volume2 } from "lucide-react";
import { TrackCard } from "../music/TrackCard";
import { Avatar } from "./Workspace";
import s from "./extras.module.css";

export function Chat() {
  const [liked, like] = useState(false);
  return <div className={s.frame} dir="ltr">
    <div className={s.panel}>
      <strong><Hash/> general <Pin/><Search/></strong>
      <div className={s.message}><Avatar id={1}/><div>Aria <small>21:04</small>
        <p dir="auto">فیلم دور آخر رو کسی گرفت؟</p></div></div>
      <div className={s.message}><Avatar id={0}/><div>Mina <small>21:05</small>
        <p dir="auto">آره، صدا رو هم گوش کن 😄</p>
        <div className={s.clip}><Play/>last-round.mp4 <small>0:28</small></div>
        <button aria-pressed={liked} aria-label="واکنش قلب" onClick={() => like(!liked)}>
          <Heart fill="#ff688a" stroke="#ff688a"/> {liked ? 4 : 3}
        </button>
      </div></div>
      <div className={s.message}><Avatar id={2}/><div>Kian <small>21:06</small>
        <p dir="auto">فردا ساعت ۹ همین‌جا؟</p></div></div>
      <div className={s.compose}><Paperclip/>Message #general<Smile/><Mic/></div>
    </div>
  </div>;
}

export function Music() {
  return <div className={s.frame} dir="ltr" role="img" aria-label="پیش‌نمایش صف آهنگ و پخش همزمان در کانال">
    <div className={s.playlist}>
      <strong><Headphones/> Gaming <Volume2/></strong>
      {["Mina","Aria","Kian","Mochi"].map((n,i) => <div key={n}><Avatar id={i}/>{n}</div>)}
      <div><AudioLines/>Tehran Nights</div>
    </div>
    <div className={s.player}>
      <strong><Music2/> Siqotify <Search/></strong>
      <TrackCard title="Tehran Nights" by="Mina"/>
      <div className={s.progress}><i/></div>
      <small>1:28　 /　3:34</small>
      <div className={s.queue}><b>Queue</b>　 History　 Favorites</div>
      <div className={s.song}><Music2/>Blue Hour <small>Aria</small></div>
      <div className={s.song}><Music2/>In Orbit <small>Kian</small></div>
    </div>
  </div>;
}

const accents = ["#7986cb","#28d4b0","#fd8053","#ec5893"];
const sounds = [["join","Join",Headphones],["poke","Poke",AudioLines],["notification","Notification",Bell]] as const;
export function Profile() {
  const [accent, change] = useState(accents[0]);
  const [playing, setPlaying] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const sound = audio.current;
    return () => sound?.pause();
  }, []);
  return <div className={s.frame} dir="ltr">
    <div className={s.profile}>
      <div className={s.banner} style={{color:accent}}><Avatar id={0}/></div>
      <strong>Mina <small>● Online</small></strong>
      <div className={s.dots}>{accents.map((color,i) => <button key={color} style={{background:color}}
        aria-pressed={color === accent} aria-label={["آبی","سبز","نارنجی","صورتی"][i]} onClick={() => change(color)}/>)}</div>
      <strong>Sounds <Volume2/></strong>
      <audio ref={audio} onEnded={() => setPlaying("")} onError={() => setPlaying("")}/>
      <div className={s.sounds}>
        {sounds.map(([id,label,Icon]) => <button key={id} aria-pressed={id === playing} onClick={() => {
          const sound = audio.current;
          if (!sound) return;
          sound.src = "/sounds/" + id + ".wav";
          sound.volume = .45;
          setPlaying(id);
          void sound.play().catch(() => setPlaying(""));
        }}><Icon/>{label}</button>)}
      </div>
    </div>
  </div>;
}
