"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Play, RotateCcw, Trash2, Upload, Volume2, VolumeX } from "lucide-react";
import { getSoundPrefs, previewSound, setSoundPrefs, stopPreview } from "@siq/shared/lib/sounds";
import { classicSounds, events, selection, soundGroups, studioSounds, type SoundId, type SoundEffectName, type SoundChoices } from "@siq/shared/lib/sound-library";
import { deleteClip, importClip, listClips, type LocalClip } from "@siq/shared/lib/local-clips";

type Group = keyof typeof soundGroups;
const groups = Object.keys(soundGroups) as Group[];
const originals = Object.keys(classicSounds) as (keyof typeof classicSounds)[];
const studio = Object.keys(studioSounds) as (keyof typeof studioSounds)[];
const tool = "inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[.08] hover:text-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-400";
const accent = "bg-emerald-500/[0.13] text-emerald-300";
const normal = "text-zinc-400 hover:bg-white/[.055] hover:text-zinc-100";

export function SoundSettings() {
  const [group, setGroup] = useState<Group>("Voice");
  const [event, setEvent] = useState<SoundEffectName | null>(null);
  const [choices, setChoices] = useState(() => getSoundPrefs().choices);
  const [local, setLocal] = useState<LocalClip[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [bank, setBank] = useState<"Studio" | "Classic" | "Mine">("Studio");
  useEffect(() => {
    let mounted = true;
    void listClips().then(items => { if (mounted) setLocal(items); }).catch(() => {});
    return () => { mounted = false; stopPreview(); };
  }, []);
  function save(next: SoundChoices) {
    const saved = setSoundPrefs({ choices: next });
    setChoices(saved.choices);
    setError(saved.choices !== next ? "Could not save sound preferences on this device." : "");
  }
  function title(id: SoundId) {
    if (id.startsWith("local:")) return local.find(clip => clip.id === id)?.label ?? "Local sound";
    return Object.hasOwn(classicSounds, id) ? classicSounds[id as keyof typeof classicSounds] : id;
  }
  function choose(key: SoundEffectName, id: SoundId) {
    save({ ...choices, [key]: { sound: id, muted: false } });
    previewSound(id, key);
  }
  async function addClip(input: HTMLInputElement) {
    const blob = input.files?.[0];
    input.value = "";
    if (!blob || busy) return;
    setBusy(true);
    setError("");
    try {
      const clip = await importClip(blob);
      setLocal(prev => [...prev, clip]);
      if (event) previewSound(clip.id, event);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the audio clip.");
    } finally { setBusy(false); }
  }
  async function remove(id: string) {
    try {
      stopPreview();
      await deleteClip(id);
      setLocal(prev => prev.filter(item => item.id !== id));
      const next = { ...choices };
      for (const [key] of events) {
        if (next[key]?.sound === id) {
          const muted = next[key]?.muted;
          delete next[key];
          if (muted) next[key] = { ...selection(key, {}), muted: true };
        }
      }
      save(next);
    } catch { setError("Could not remove the local clip."); }
  }
  const sounds = bank === "Studio" ? studio : bank === "Classic" ? originals : local.map(item => item.id);
  return <div className="space-y-2 border-t border-white/[.06] pt-3 text-xs">
    <div className="flex items-center gap-1">
      <div className="grid min-w-0 flex-1 grid-cols-5 rounded-xl bg-black/[.14] p-1 text-[11px]" role="group" aria-label="Sound events">
        {groups.map(g => <button type="button" key={g} aria-pressed={g === group}
          className={`rounded-lg py-2 font-semibold ${g === group ? accent : normal}`}
          onClick={() => { setGroup(g); setEvent(null); stopPreview(); }}>{g}</button>)}
      </div>
      <button type="button" title="Reset all event sounds" aria-label="Reset all event sounds"
        className={tool} onClick={() => { stopPreview(); save({}); }}><RotateCcw size={14} /></button>
    </div>
    {soundGroups[group].map(([key, label]) => {
      const choice = selection(key, choices);
      const open = event === key;
      return <div key={key} className={open ? "rounded-xl bg-black/[.12] p-1" : "p-1"}>
        <div className="flex items-center gap-1">
          <button type="button" className={tool} title="Preview" aria-label={`Preview ${label}`}
            onClick={() => previewSound(choice.sound, key)}><Play size={14} /></button>
          <button type="button" aria-expanded={open} onClick={() => { setEvent(open ? null : key); stopPreview(); }}
            className="flex min-h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-1 text-left hover:bg-white/[.04]">
            <span className="font-medium text-zinc-100">{label}</span>
            <span className="flex min-w-0 max-w-[48%] items-center gap-1 text-zinc-400">
              <span className="truncate">{choice.muted ? "Off" : title(choice.sound)}</span>
              <ChevronDown size={13} className={open ? "shrink-0 rotate-180" : "shrink-0"} />
            </span>
          </button>
          <button type="button" role="switch" aria-label={`${label} sound`} aria-checked={!choice.muted}
            className={`${tool} ${choice.muted ? "" : "text-emerald-300"}`}
            onClick={() => { stopPreview(); save({ ...choices, [key]: { ...choice, muted: !choice.muted } }); }}>
            {choice.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
        {open && <div className="space-y-2 px-2 pb-2 pt-1">
          <div className="flex flex-wrap items-center gap-1">
            {(["Studio", "Classic", "Mine"] as const).map(name =>
              <button key={name} type="button" aria-pressed={bank === name} onClick={() => setBank(name)}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold ${bank === name ? accent : normal}`}>{name}</button>)}
            <button type="button" className="ml-auto text-[11px] text-zinc-400 hover:text-zinc-100" onClick={() => {
              const next = { ...choices }; delete next[key]; stopPreview(); save(next);
            }}>Default</button>
          </div>
          <p className="text-[11px] text-zinc-400">Press play to listen. Select a name to assign it.</p>
          {bank === "Mine" && <>
            <input hidden type="file" accept="audio/*" ref={file} onChange={e => void addClip(e.currentTarget)} />
            <button className="flex items-center gap-2 py-2 font-semibold text-emerald-300" type="button"
              disabled={busy} onClick={() => file.current?.click()}><Upload size={14} />Add sound</button>
            <p className="text-[11px] text-zinc-400">Up to 4 seconds and 1 MB. Saved only on this device.</p>
          </>}
          <div className={bank === "Mine" ? "space-y-1" : "grid grid-cols-2 gap-1 sm:grid-cols-3"}>
            {sounds.map(id => {
              const selected = choice.sound === id && !choice.muted;
              return <div key={id} className={`flex items-center rounded-lg ${selected ? accent : "bg-white/[.035]"}`}>
                <button type="button" aria-label={`Listen to ${title(id)}`} className={tool}
                  onClick={() => previewSound(id, key)}><Play size={12} /></button>
                <button type="button" className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-1 pr-2 text-left text-[11px]"
                  aria-pressed={selected} onClick={() => choose(key, id)}>
                  <span className="truncate">{title(id)}</span>{selected && <Check size={12} className="shrink-0" />}
                </button>
                {bank === "Mine" && <button type="button" className={tool} aria-label={`Remove ${title(id)}`}
                  onClick={() => void remove(id)}><Trash2 size={13} /></button>}
              </div>;
            })}
          </div>
        </div>}
      </div>;
    })}
    {error && <p role="alert" className="text-rose-300">{error}</p>}
  </div>;
}
