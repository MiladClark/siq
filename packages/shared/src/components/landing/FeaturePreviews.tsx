"use client";

import { useState } from "react";
import { Check, ChevronUp, Mic, MonitorUp, Music2, Plus, Shield, Undo2 } from "lucide-react";
import { NOISE_ENGINES, type NoiseEngineMeta } from "../../lib/noise-engines";
import { PERMISSION_DEFINITIONS, EMPTY_PERMISSIONS } from "../../lib/permissions";
import { APP_THEME_PRESETS, type ScreenFpsOption, type ScreenResolutionOption } from "../../lib/preferences";
import { FRAME_RATES, RECOMMENDED_MBPS, RESOLUTIONS } from "../../lib/screen-quality";
import { BUILTIN_AVATAR_DECORATIONS } from "../../lib/profile-style";
import { CapsuleSlider } from "../ui/CapsuleSlider";
import { TrackCard } from "../music/TrackCard";
import { GameActivityBadge } from "../plugins/GameActivityBadge";
import { Chat, Face, Meter } from "./VoicePreview";
import s from "./preview.module.css";

export function NoisePreview({ engine, onChange }: { engine: NoiseEngineMeta; onChange: (next: NoiseEngineMeta) => void }) {
  return <div className={s.panel} dir="ltr">
    <strong><Mic/> Noise Cancellation Engine</strong>
    <div className={s.signal}><Meter quiet={engine.id === "off"}/><b>{engine.name}</b></div>
    <div className={s.engines}>
      {NOISE_ENGINES.filter(e => ["siq","rnnoise","gtcrn","off"].includes(e.id)).map(option =>
        <button key={option.id} aria-pressed={option.id === engine.id} onClick={() => onChange(option)}>
          {option.name}<small>{option.badge}</small>{option.id === engine.id && <Check size={15}/>}
        </button>)}
    </div>
    <output>CPU · {engine.cpu} <span>~{engine.latencyMs} ms</span></output>
  </div>;
}

export function ScreenPreview() {
  const [quality, setQuality] = useState<ScreenResolutionOption>("2160p");
  const [fps, setFps] = useState<ScreenFpsOption>(60);
  const recommended = RECOMMENDED_MBPS[quality][fps];
  const [bitrate, setBitrate] = useState<number>();
  return <div className={s.panel} dir="ltr">
    <strong><MonitorUp/> Share Screen</strong>
    <span>Resolution</span>
    <div className={s.options}>
      {RESOLUTIONS.map(({ id, label }) => <button key={id} aria-pressed={quality === id}
        onClick={() => {setQuality(id); setBitrate(undefined);}}>{label}</button>)}
    </div>
    <span>Frame rate</span>
    <div className={s.options}>
      {FRAME_RATES.map(rate => <button key={rate} aria-pressed={fps === rate}
        onClick={() => {setFps(rate); setBitrate(undefined);}}>{rate} fps</button>)}
    </div>
    <output>Bitrate <b>{bitrate ?? recommended} Mbps</b></output>
    <CapsuleSlider min={1} max={30} value={bitrate ?? recommended} aria-label="Bitrate" onChange={setBitrate}/>
    <small>Recommended · {recommended} Mbps</small>
  </div>;
}

export function ServerPreview({ tab, fa, frame, changeFrame }: {
  tab: number; fa: boolean; frame: number; changeFrame: (index: number) => void;
}) {
  const [role, setRole] = useState({ ...EMPTY_PERMISSIONS, connectVoice: true, streamScreen: true });
  const [theme, setTheme] = useState(APP_THEME_PRESETS[0]);
  const [color, setColor] = useState<string>();
  return <div dir="ltr" className={s.panel}>
    {tab === 0 && <Chat mobile fa={fa}/>}
    {tab === 1 && <>
      <strong><Shield/> Roles · Moderator</strong>
      {PERMISSION_DEFINITIONS.filter(p => ["moveMembers","connectVoice","streamScreen","muteMembers"].includes(p.key)).map(({ key, label, description }) =>
        <button key={key} className={s.permission} role="switch" aria-checked={role[key]}
          onClick={() => setRole({ ...role, [key]: !role[key] })}>
          <span>{label}<small>{description}</small></span><i/>
        </button>)}
    </>}
    {tab === 2 && <>
      <strong>Avatar Decoration</strong>
      <div className={s.profile}><Face id={0} frame={frame}/><b>Nika</b>{BUILTIN_AVATAR_DECORATIONS[frame].label}</div>
      <div className={s.options}>
        {BUILTIN_AVATAR_DECORATIONS.slice(0,5).map((item, i) => <button key={item.id}
          aria-label={item.label} aria-pressed={frame === i} onClick={() => changeFrame(i)}><Face id={0} frame={i}/></button>)}
      </div>
    </>}
    {tab === 3 && <>
      <strong>Color Themes</strong>
      <div className={s.swatch} style={{background: color ?? theme.dark.swatchGradient}}>
        <span style={{background:theme.primary}}/>{color ?? theme.name}
      </div>
      <div className={s.options}>
        {APP_THEME_PRESETS.slice(0,5).map(item => <button key={item.id} title={item.name} aria-label={item.name}
          aria-pressed={!color && theme.id === item.id} onClick={() => {setTheme(item);setColor(undefined);}}
          style={{background:item.dark.swatchGradient}}>{!color && theme.id === item.id && <Check color="white" size={16}/>}</button>)}
      </div>
      <label className={s.custom}>Custom background<input type="color" value={color ?? "#000000"} onChange={e => setColor(e.target.value)}/></label>
    </>}
  </div>;
}

export function QueuePreview({ queue, onChange }: { queue: string[]; onChange: (queue: string[]) => void }) {
  const [likes, setLikes] = useState<string[]>([]);
  const [activity, setActivity] = useState(true);
  const current = queue[0];
  const liked = likes.includes(current);
  return <div className={s.panel} dir="ltr">
    <strong><Music2/> Siqotify · Lounge</strong>
    <TrackCard title={current} by="Nika" liked={liked}
      onLike={() => setLikes(liked ? likes.filter(song => song !== current) : [...likes,current])}/>
    {queue.slice(1).map(song => <button key={song} className={s.song} onClick={() => onChange([song,...queue.filter(t => t !== song)])}>
      <ChevronUp size={16}/>{song}<small>Move to top</small>
    </button>)}
    <button className={s.activity} aria-pressed={activity} aria-label="Show game activity" onClick={() => setActivity(!activity)}>
      {activity ? <><GameActivityBadge variant="card" activity={{gameId:"",gameName:"Rocket League",startedAt:""}}/><Undo2 size={16}/></>
        : <><Plus size={16}/> Show game activity</>}
    </button>
  </div>;
}
