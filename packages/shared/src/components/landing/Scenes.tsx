"use client";

import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "motion/react";
import {
  AppWindow, BatteryFull, Check, Hash, Headphones, Menu, Mic, MicOff, Monitor, MousePointer2,
  Paperclip, PhoneOff, Play, ScreenShare, Search, Signal, Smile, Sparkles, SplitSquareHorizontal,
  Users, Volume2, Wifi, X, Sliders, ChevronUp, LogOut, Activity, Lock,
} from "lucide-react";
import { Avatar, crew, Dock, Participants, Workspace } from "./Workspace";
import s from "./scenes.module.css";
import d from "./details.module.css";


// Milliseconds per keyframe. Only the visible demo advances.
const clips = {
  join: [900, 1000, 720, 3700],
  mic: [1400, 1100, 3200, 1100],
  share: [900, 1100, 900, 1100, 1300, 1050, 2300],
  chat: [1250, 1250, 1750, 1000, 2600],
  studio: [1450, 1150, 2500, 1150, 2500],
  network: [1250, 1150, 1400, 4400],
  tray: [1500, 1200, 1550, 1150, 2400],
};

function useClip(clip: keyof typeof clips, still: number) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { amount: .24 });
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState(still);
  useEffect(() => {
    if (!visible || reduced) return;
    const durations = clips[clip];
    const timer = window.setTimeout(() => setFrame((frame + 1) % durations.length), durations[frame]);
    return () => window.clearTimeout(timer);
  }, [frame, visible, reduced, clip]);
  return { ref, step: reduced ? still : frame, running: visible && !reduced };
}

function Cursor() {
  return <MousePointer2 className={s.cursor} fill="#070f26" strokeWidth={1.6}/>;
}

export function JoinRoom() {
  const { ref, step } = useClip("join", 3);
  return <div ref={ref} className={s.stage} aria-hidden dir="ltr" data-step={step}>
    <div className={s.lobby}>
      <div>{crew.slice(1).map((name, i) => <span key={name}><Avatar id={i+1}/>{name}</span>)}</div>
      <strong>Gaming</strong>
      <small>Aria, Kian and 1 more are in voice</small>
      <b><Headphones/>{step === 2 ? "Connecting…" : "Join voice"}</b>
    </div>
    <div className={s.joined}><Participants/><Dock/></div>
    <Cursor/>
  </div>;
}

function waveform(raw: boolean) {
  return Array.from({length:120}, (_, i) => {
    const level = Math.sin(i * .115) ** 4 * (.47 + .53 * Math.cos(i * .82) ** 2);
    const noise = raw ? .22 + .34 * Math.sin(i * 1.91) ** 2 : .028;
    const height = Math.round(91 * Math.max(level, noise));
    return `M${i * 6 + 3} ${50 - height / 2}v${height}`;
  }).join("");
}

const cleanWave = waveform(false);
const rawWave = waveform(true);

function Wave({ raw }: { raw: boolean }) {
  return <div className={s.wave}>
    <svg viewBox="0 0 1440 100" preserveAspectRatio="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
      {[0,720].map(x => <g key={x} transform={`translate(${x} 0)`}>
        <path d={cleanWave}/><path d={rawWave} opacity={raw ? 1 : 0}/>
      </g>)}
    </svg>
  </div>;
}

export function Microphone() {
  const { ref, step, running } = useClip("mic", 2);
  const raw = step < 2;
  return <div ref={ref} className={s.monitor} dir="ltr" aria-hidden data-running={running} data-step={step}>
    <div className={s.studio} data-raw={raw}>
      <div className={s.toolbar}>
        <strong>Studio Mic Monitor</strong><b>{raw ? "RAW BYPASS" : "SIQ AI · Ultra"}</b>
        <span><SplitSquareHorizontal/>{raw ? "A/B: Raw" : "A/B: SIQ AI"}</span>
        <span><Headphones/>Hear Myself</span><span><Mic/>Stop Test</span>
      </div>
      <Wave raw={raw}/>
      <div className={s.meter}><i/></div>
      <small>In: -16 dB　·　Out: {raw ? "-16 dB" : "-28 dB　·　AI NR: -12 dB"}<b>{raw ? "RAW" : "GATE OPEN"}</b></small>
      <Cursor/>
    </div>
    <div className={s.engine}><Sparkles/>Noise Cancellation Engine<span>Active: SIQ AI · Ultra</span></div>
    <div className={s.engines}>
      <strong>SIQ AI <small>Recommended</small><Check/></strong>
      <strong>DeepFilterNet 3 <small>Full-band AI</small></strong>
    </div>
  </div>;
}

const presets = [["Light","720p · 30"],["Standard","1080p · 60"],["Text & code","1080p · sharp"],["High","1440p · 60"],["4K","2160p · 60"]];
function Setting({ label, values, selected }: { label:string; values:string[]; selected:string }) {
  return <div><small>{label}</small><div className={s.segment}>
    {values.map(value => <span key={value} data-on={selected === value}>{value}</span>)}
  </div></div>;
}

export function ShareScreen() {
  const { ref, step } = useClip("share", 4);
  const ultra = step >= 4;
  return <div ref={ref} className={s.share} aria-hidden dir="ltr" data-step={step}>
    <div className={s.dialog}>
      <strong>Share your screen<X/></strong>
      <small>What to share</small>
      <div className={s.sources}>
        <span data-on={step < 2}><Monitor/>Entire screen</span>
        <span data-on={step >= 2}><AppWindow/>A window</span>
      </div>
      <small>Quality</small>
      <div className={s.presets}>
        {presets.map(([name, spec], i) => <div key={name} data-on={i === (ultra ? 4 : 1)}>{name}<small>{spec}</small></div>)}
      </div>
      <div className={s.options}>
        <Setting label="Resolution" values={["720p","1080p","1440p","4K","Native"]} selected={ultra ? "4K" : "1080p"}/>
        <Setting label="Frame rate" values={["15","30","60"]} selected="60"/>
        <Setting label="Optimise for" values={["Motion","Sharp text"]} selected="Motion"/>
        <Setting label="Codec" values={["H.264","VP9","VP8"]} selected="H.264"/>
      </div>
      <small>Bitrate<b>{ultra ? "22" : "8"} Mbps</b></small>
      <div className={s.slider}><i/></div>
      <div className={s.audio}><Volume2/>Share audio<i/></div>
      <div className={s.confirm}>Cancel<b><ScreenShare/>Go live</b></div>
      <Cursor/>
    </div>
    <div className={s.broadcast}>
      <span><b>LIVE</b>Sharing your screen</span>
      <Participants/><Dock sharing/>
    </div>
  </div>;
}

const messages = [
  ["Aria", "21:04", "Ready for one more round?", 1],
  ["Kian", "21:05", "Give me a minute!", 2],
  ["Mina", "21:05", "I’m in Gaming.", 0],
  ["Mochi", "21:06", "Joining from my phone.", 3],
] as const;

export function MobileChat() {
  const { ref, step } = useClip("chat", 4);
  const muted = step >= 4;
  return <div ref={ref} className={s.handset} data-step={step} aria-hidden dir="ltr">
    <div className={s.phone}>
      <div className={s.status}>21:06 <Signal/><Wifi/><BatteryFull/></div>
      <div className={s.channel}><Menu/><Hash/>general<Search/><Users/></div>
      <div className={s.call}><span>Gaming</span>{muted ? <MicOff/> : <Mic/>}<Headphones/><PhoneOff/></div>
      <div className={s.chat}>
        {messages.slice(0, step === 0 ? 3 : 4).map(([name,time,message,id]) =>
          <div key={name}><Avatar id={id}/><strong>{name}</strong><small>{time}</small>
            <div>{message}</div>
            {id === 2 && <div className={s.note}><Play/><Wave raw={false}/>0:06</div>}
          </div>
        )}
      </div>
      <div className={s.input}><Paperclip/>Message #general<Smile/><Mic/></div>
    </div>
    <div className={s.notification}>
      <strong><Headphones/> siqord</strong>
      {muted ? "Mic muted" : "Voice connected"}
      <div><span>{muted ? "Unmute" : "Mute"}</span><span>Deafen</span><span>Leave</span></div>
    </div>
  </div>;
}

const environments = [
  { name: "Light", strength: 45, rejection: 35 },
  { name: "Balanced", strength: 78, rejection: 65 },
  { name: "Studio", strength: 82, rejection: 55 },
  { name: "Aggressive", strength: 96, rejection: 85 },
];

const engines = [
  ["Ultra", "~40 ms", "Best keyboard, clap & fan removal"],
  ["Fast", "~30 ms", "Ultra-low CPU (~0.5 ms/frame)"],
  ["Low latency", "~30 ms", "Lightest fallback DSP"],
];

function Level({ label, value }: { label: string; value: number }) {
  return <div className={d.level}>
    <strong>{label}<b>{value}%</b></strong>
    <div><i style={{ transform: `scaleX(${value / 100})` }}/></div>
  </div>;
}

export function StudioConsole() {
  const { ref, step } = useClip("studio", 4);
  const preset = environments[step < 2 ? 0 : step < 4 ? 1 : 3];
  return <div className={d.scene} ref={ref} data-step={step} dir="ltr" aria-hidden>
    <div className={d.console}>
      <strong><Sliders/>SIQ AI Studio Console</strong>
      <small>Engine</small>
      <div className={d.modes}>
        {engines.map(([name, time, desc]) => <div key={name} data-selected={name === "Ultra"}>
          <strong>{name}<small>{time}</small></strong><small>{desc}</small>
        </div>)}
      </div>
      <div className={d.presets}>{environments.map(item =>
        <span key={item.name} data-selected={preset === item}>{item.name}</span>
      )}</div>
      <Level label="AI Noise Suppression Strength" value={preset.strength}/>
      <div className={d.gate}>
        <strong>Smart Voice Gate</strong><span data-selected>Auto</span><span>Manual</span>
      </div>
      <Level label="Distant Voice Rejection" value={preset.rejection}/>
      <div className={d.toggle}>Studio Comp &amp; Limiter<i/></div>
      <Cursor/>
    </div>
  </div>;
}

const profiles = [["Low-Ping", 32], ["Studio Voice", 64], ["High-Fidelity", 96]] as const;

export function Network() {
  const { ref, step } = useClip("network", 3);
  return <div className={d.scene} ref={ref} data-step={step} dir="ltr" aria-hidden>
    <div className={d.net}>
      <div className={d.quality}>
        <strong><Signal/>Voice Quality &amp; Network Resilience</strong>
        <div className={d.modes}>
          {profiles.map(([name, rate], index) =>
            <div key={name} data-selected={index === (step < 2 ? 1 : 0)}>
              <b>{rate} kbps</b><strong>{name}</strong>
            </div>)}
        </div>
        <div className={d.toggle}>Echo Cancellation (AEC3)<i/></div>
        <div className={d.toggle}>Auto Gain Control (AGC)<i/></div>
        <div className={d.toggle}>Packet-Loss Recovery (RED)<i/></div>
        <div className={d.toggle}>Silence Saver (DTX)<i/></div>
        <Cursor/>
      </div>
      <div className={d.popover}>
        <strong><Activity/>Connection<Lock/>Privacy</strong>
        <div className={d.chart}>
          <svg viewBox="0 0 300 78" fill="none" stroke="#47dc91" strokeWidth="2.4">
            <path pathLength="1" d="M0 59L18 61 34 58 51 60 68 54 85 60 100 58 119 61 136 58 154 59 169 54 187 56 205 61 222 56 238 60 255 61 273 60 288 62 300 61"/>
          </svg>
          <small>21:02<span>21:04</span>Now</small>
        </div>
        <div>Average voice ping<b>43 ms</b></div>
        <div>Latest voice ping<b>38 ms</b></div>
        <div>Outbound audio loss<b>0.3%</b></div>
        <div>Transport<b>UDP</b></div>
        <div>Noise cancellation<b>SIQ AI · Ultra</b></div>
      </div>
    </div>
  </div>;
}

export function WindowsTray() {
  const { ref, step } = useClip("tray", 2);
  return <div className={d.scene} ref={ref} data-step={step} dir="ltr" aria-hidden>
    <div className={d.desktop}>
      <div className={d.window}>
        <div>siqord<span>—　 □　</span><X/></div>
        <Workspace/>
        <div className={d.prompt}>
          <strong>Close siqord?<X/></strong>
          <p>Keep it in the system tray to stay in voice, or quit to disconnect.</p>
          <div className={d.toggle}>Ask every time<i/></div>
          <div><span><AppWindow/>Move to tray</span><span><LogOut/>Quit siqord</span></div>
        </div>
        <Cursor/>
      </div>
      <div className={d.taskbar}>
        <ChevronUp/><i/><Wifi/><Volume2/>21:06
      </div>
    </div>
  </div>;
}
