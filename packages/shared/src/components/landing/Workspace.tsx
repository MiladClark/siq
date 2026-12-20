import {
  AudioLines, Bell, ChevronDown, ChevronRight, Gamepad2, Hash,
  Headphones, Mic, MicOff, Music2, PhoneOff, Plus, RefreshCw, ScreenShare,
  Search, Settings, Signal, Users, VideoOff, Volume2,
} from "lucide-react";
import s from "./workspace.module.css";

export const crew = ["Mina", "Aria", "Kian", "Mochi"];

export function Avatar({ id }: { id: number }) {
  return <i className={s.avatar} data-id={id}/>;
}

export function Dock({ sharing = false }: { sharing?: boolean }) {
  return <div className={s.dock}>
    <Mic/><Headphones/><VideoOff/><ScreenShare data-live={sharing}/><Settings/><PhoneOff/>
  </div>;
}

function Sidebar() {
  return <div className={s.side}>
    <div className={s.nav}>
      <div className={s.servers}>
        <div><AudioLines/></div><div><Gamepad2/></div><div><Music2/></div><div><Plus/></div>
      </div>
      <div className={s.channels}>
        <strong>Night Shift <ChevronDown/></strong>
        <small><ChevronDown/>Text channels<Plus/></small>
        <div><Hash/>general</div><div><Hash/>clips</div>
        <small><ChevronDown/>Voice channels<Plus/></small>
        <div><Volume2/>Lounge</div>
        <div className={s.active}><Volume2/>Gaming<span>4</span></div>
        {crew.map((name, i) => <div className={s.member} key={name}><Avatar id={i}/>{name}
          {i === 3 && <MicOff/>}
        </div>)}
      </div>
    </div>
    <div className={s.profile}>
      <div><Signal/><strong>Voice Connected</strong><PhoneOff/></div>
      <small>Gaming / Night Shift</small>
      <div><VideoOff/><ScreenShare/><AudioLines/></div>
      <div><Avatar id={0}/><strong>Mina</strong><Mic/><Headphones/><Settings/></div>
    </div>
  </div>;
}

export function Participants() {
  return <div className={s.tiles}>
    {crew.map((name, i) => <div key={name}>
      <Avatar id={i}/>
      {i === 1 && <div className={s.levels}>
        {[3,5,8,4,11,7,14,9,6,11,7,3,6,4,2].map((h, j) =>
          <i key={j} style={{height: h + "em", animationDelay: -j * .17 + "s"}}/>)}
      </div>}
      <span>{i === 3 ? <MicOff/> : <AudioLines/>}{name}{i === 0 && " (you)"}</span>
    </div>)}
  </div>;
}

export function Workspace({ hero = false }: { hero?: boolean }) {
  return <div className={s.shell} dir="ltr" aria-hidden data-hero={hero}>
    <div className={s.app}>
      <Sidebar/>
      <div className={s.main}>
        <div className={s.header}>
          <Volume2/> Gaming <ChevronRight/><span>Night Shift</span>
          <RefreshCw/><Search/><Bell/><Users/>
        </div>
        <Participants/>
        <Dock/>
      </div>
    </div>
  </div>;
}
