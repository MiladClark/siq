"use client";

import { useId, useRef, useState } from "react";
import {
  ArrowUp, AudioLines, ChevronDown, Hash, Headphones, HeadphoneOff, Maximize2,
  MessageSquare, MousePointerClick, Mic, MicOff, Minimize2, Music2, PhoneOff, ScreenShare, Signal, Volume2,
} from "lucide-react";
import { FloatingDock, DockItem } from "../ui/MotionPrimitives";
import { SiqMark } from "../ui/SiqMark";
import { AvatarDecorationLayer } from "../ui/ProfileCosmetics";
import { BUILTIN_AVATAR_DECORATIONS } from "../../lib/profile-style";
import s from "./preview.module.css";

const names = ["Nika", "Sam", "Kian", "Ava"];
const channels = ["Lounge", "Gaming"];
export function Face({ id, frame }: { id: number; frame?: number }) {
  return <span className={s.face} data-face={id}>
    {frame !== undefined && <AvatarDecorationLayer decoration={BUILTIN_AVATAR_DECORATIONS[frame].asset} />}
  </span>;
}

export function Meter({ quiet = false }: { quiet?: boolean }) {
  return <span className={s.meter} data-quiet={quiet} aria-hidden="true">
    {[4,9,6,15,23,10,18,30,18,8,14,6,8,11,24,19,10,6,14,8,4].map((v, i) =>
      <i key={i} style={{ height: v, animationDelay: -i * .17 + "s" }} />)}
  </span>;
}

export function Chat({ fa, mobile = false }: { fa: boolean; mobile?: boolean }) {
  const [messages, setMessages] = useState<string[]>([]);
  const inputId = useId();
  const log = useRef<HTMLDivElement>(null);
  const initial = fa
    ? ["امشب کی میاد بازی؟", "من تا ده دقیقه دیگه می‌رسم", "کلیپ دیشب رو دیدین؟", "آخرش رو سه بار دیدم 😂", "من توی Lounge هستم 🎧"]
    : ["Who's playing tonight?", "Give me ten minutes", "Did you see last night's clip?", "Watched the ending three times 😂", "I’m in Lounge 🎧"];
  return <div className={s.chat} data-mobile={mobile} dir="ltr">
    {mobile && <div className={s.chatTop}><Hash size={18}/> general <SiqMark /></div>}
    <div role="log" className={s.log} ref={log}>
      {[...initial.slice(0, mobile ? 5 : 3), ...messages].map((text, i) => {
        const id = i < (mobile ? 5 : 3) ? [1,2,3,1,2][i] : 0;
        return <div key={i}><Face id={id}/><div><b>{names[id]}</b><span dir="auto">{text}</span></div></div>;
      })}
    </div>
    <label htmlFor={inputId} dir={fa ? "rtl" : "ltr"}>{fa ? "چت آزمایشی" : "Demo chat"}</label>
    <form onSubmit={e => {
      e.preventDefault();
      const form = e.currentTarget;
      const text = String(new FormData(form).get("text")).trim();
      if (!text) return;
      setMessages(list => [...list.slice(-39), text]);
      form.reset();
      requestAnimationFrame(() => log.current?.scrollTo(0, log.current.scrollHeight));
    }}>
      <input id={inputId} name="text" dir="auto" autoComplete="off" maxLength={300} aria-label={fa ? "پیام آزمایشی" : "Demo message"}
        placeholder={fa ? "پیام آزمایشی بنویس…" : "Try sending a message…"} />
      <button aria-label={fa ? "ارسال در دمو" : "Send in demo"}><ArrowUp size={17}/></button>
    </form>
  </div>;
}

// Demo state is local to this page. No device permissions, voice session or chat API.
export function VoicePreview({ fa, engine, song, frame }: { frame: number; fa: boolean; engine: string; song: string }) {
  const [channel, setChannel] = useState(0);
  const [joined, setJoined] = useState(true);
  const [muted, setMuted] = useState(false);
  const [deaf, setDeaf] = useState(false);
  const [chat, setChat] = useState(false);
  const [focus, setFocus] = useState<number>();
  const members = channel ? [0,2] : [0,1,2,3];
  const talking = channel ? 2 : 1;
  function select(index: number) {
    setChannel(index);
    setJoined(true);
    setChat(false);
    setFocus(undefined);
  }
  return <div className={s.scene} dir="ltr" role="group" aria-label={fa ? "دموی تعاملی سیکورد" : "Interactive Siqord demo"}>
    <div className={s.window}>
      <div className={s.top}><SiqMark /><small dir={fa ? "rtl" : "ltr"}><MousePointerClick size={13}/>{fa ? "دموی تعاملی" : "Interactive demo"}</small><span><Signal size={14}/>{joined ? "Voice Connected" : "Disconnected"}</span></div>
      <div className={s.shell}>
        <div className={s.side}>
          <strong>Night Shift</strong>
          <small><ChevronDown size={12}/> Text channels</small>
          <button aria-pressed={chat} onClick={() => setChat(true)}><Hash/> general</button>
          <small><ChevronDown size={12}/> Voice channels</small>
          {channels.map((name, index) => <button key={name} aria-pressed={joined && !chat && channel === index}
            onClick={() => select(index)}><Volume2/>{name}</button>)}
          {joined && members.map(id => <span key={id}><Face id={id}/>{names[id]}
            {(id === 3 || (!id && (muted || deaf))) && <MicOff size={12}/>}</span>)}
        </div>
        <div className={s.main}>
          <div className={s.channel}>
            <button onClick={() => setChat(false)} aria-pressed={!chat}><Volume2 size={16}/>{channels[channel]}</button>
            <button aria-label="Toggle chat" aria-pressed={chat} onClick={() => setChat(!chat)}><MessageSquare size={16}/>{chat && " general"}</button>
          </div>
          <div hidden={!chat} className={s.conversation}><Chat fa={fa}/></div>
          {!chat && (joined ? <div className={s.tiles} data-focused={focus !== undefined}>
            {members.map(id => {
              const silent = id === 3 || (!id && (muted || deaf));
              const active = id === talking && !deaf;
              return <button key={id} data-face={id} data-speaking={active} hidden={focus !== undefined && focus !== id}
                aria-pressed={focus === id} aria-label={names[id] + (focus === id ? " · Show everyone" : " · Focus")}
                onClick={() => setFocus(focus === id ? undefined : id)}>
                <Face id={id} frame={id === 0 ? frame : undefined}/>
                <span className={s.tag}>{silent ? <MicOff size={13}/> : <AudioLines size={13}/>}{names[id]}{!id && " (you)"}</span>
                {active && <Meter/>}
                {focus === id ? <Minimize2/> : <Maximize2/>}
              </button>;
            })}
          </div> : <button className={s.join} onClick={() => select(channel)}><Headphones size={17}/> Join {channels[channel]}</button>)}
          <FloatingDock className={s.dock}>
            {joined ? <>
              <DockItem label={muted || deaf ? "Unmute" : "Mute"} danger={muted || deaf} onClick={() => {
                if (deaf) setDeaf(false);
                setMuted(!(muted || deaf));
              }}>{muted || deaf ? <MicOff/> : <Mic/>}</DockItem>
              <DockItem label={deaf ? "Undeafen" : "Deafen"} danger={deaf} onClick={() => setDeaf(!deaf)}>{deaf ? <HeadphoneOff/> : <Headphones/>}</DockItem>
              <a href="#screen" aria-label="Screen sharing settings"><ScreenShare/></a>
              <DockItem label="Leave voice" solidDanger onClick={() => {setChat(false); setJoined(false);}}><PhoneOff/></DockItem>
            </> : <button onClick={() => select(channel)}><Headphones/> Join voice</button>}
          </FloatingDock>
        </div>
      </div>
    </div>
    <a href="#voice" className={s.engine}><span><Mic size={14}/>{engine}</span><Meter quiet={!joined || muted || deaf}/></a>
    <a href="#plugins" className={s.track}><span><Music2 size={21}/></span><div>Siqotify<strong>{song}</strong></div></a>
  </div>;
}
