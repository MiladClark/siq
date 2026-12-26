"use client";

import { classicSounds, renderCue, selection, type SoundChoices, type SoundEffectName, type SoundId, type StudioSound } from "./sound-library";
import { readClip } from "./local-clips";
export type { SoundEffectName } from "./sound-library";

const RELATIVE_GAIN: Partial<Record<SoundEffectName, number>> = {
  "peer-join": .8, "peer-leave": .8, copy: .6, "message-sent": .75, outgoing: .6,
};
const STORAGE_KEY = "siq_ui_sounds_v1";
interface SoundPrefs { enabled: boolean; volume: number; choices: SoundChoices }
const DEFAULT_PREFS: SoundPrefs = { enabled: true, volume: .45, choices: {} };
const audioPool = new Map<string, HTMLAudioElement>();

export function getSoundPrefs(): SoundPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}");
    return {
      enabled: parsed.enabled !== false,
      volume: Number.isFinite(parsed.volume) ? Math.max(0, Math.min(1, parsed.volume)) : DEFAULT_PREFS.volume,
      choices: parsed.choices && typeof parsed.choices === "object" ? parsed.choices : {},
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setSoundPrefs(next: Partial<SoundPrefs>): SoundPrefs {
  const before = getSoundPrefs();
  const merged = { ...before, ...next };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch {
      return before;
    }
    if (!merged.enabled || merged.volume <= 0) stopPreview();
    if (ring && (before.enabled !== merged.enabled || before.volume !== merged.volume ||
      JSON.stringify(before.choices[ring]) !== JSON.stringify(merged.choices[ring]))) refreshRing();
  }
  return merged;
}

function isTauriDesktop(): boolean {
  return typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);
}

function invokeDesktopSound(cmd: string, args: Record<string, unknown>): void {
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: (command: string, payload?: Record<string, unknown>) => Promise<unknown> };
    }
  ).__TAURI_INTERNALS__;
  if (typeof internals?.invoke === "function") {
    void internals.invoke(cmd, args).catch(() => {});
  }
}

function baseAudio(path: string): HTMLAudioElement {
  let base = audioPool.get(path);
  if (!base) {
    base = new Audio(path);
    base.preload = "auto";
    audioPool.set(path, base);
  }
  return base;
}

/** Only warm the short recordings in use. New effects need no downloads. */
export function preloadSounds(): void {
  if (typeof window === "undefined" || isTauriDesktop() || !getSoundPrefs().enabled) return;
  for (const id of ["join", "mute", "unmute", "notification"]) baseAudio("/sounds/" + id + ".wav").load();
}

let context: AudioContext | undefined;
let pendingPreview = 0;
let cancelPreview: (() => void) | undefined;
let ring: "incoming" | "outgoing" | undefined;
let cancelRing: (() => void) | undefined;

export function stopPreview() {
  pendingPreview++;
  cancelPreview?.();
  cancelPreview = undefined;
}

async function play(id: SoundId, gain: number, kind: "once" | "preview" | "ring", event?: SoundEffectName) {
  const version = pendingPreview;
  const active = () => kind !== "preview" || pendingPreview === version;
  const remember = (stop: () => void) => {
    if (kind === "preview") cancelPreview = stop;
    if (kind === "ring") cancelRing = stop;
  };
  const loop = kind === "ring";
  if (Object.hasOwn(classicSounds, id)) {
    if (isTauriDesktop()) {
      if (loop && id === "call-ringtone") {
        invokeDesktopSound("desktop_set_ringtone", { mode: ring, volume: getSoundPrefs().volume });
        remember(() => invokeDesktopSound("desktop_set_ringtone", { mode: "none", volume: 0 }));
        return;
      }
      // The native mixer applies its own gain for the sent cue.
      const trigger = () => invokeDesktopSound("desktop_play_sound", { name: id, volume: id === "message-sent" ? Math.min(1, gain / .75) : gain });
      trigger();
      if (loop) {
        const interval = window.setInterval(trigger, 3000);
        remember(() => window.clearInterval(interval));
      }
      return;
    }
    const el = baseAudio("/sounds/" + id + ".wav").cloneNode(true) as HTMLAudioElement;
    el.volume = gain;
    el.loop = loop && id === "call-ringtone";
    const repeat = loop && !el.loop ? window.setInterval(() => void el.play().catch(() => {}), 3000) : undefined;
    remember(() => { window.clearInterval(repeat); el.pause(); });
    await el.play();
    return;
  }

  context ??= new AudioContext();
  const ctx = context;
  let cancelled = false;
  const player = ctx.createBufferSource();
  remember(() => { cancelled = true; if (player.buffer) player.stop(); });
  if (ctx.state === "suspended") await ctx.resume();
  const pcm = id.startsWith("local:") ? (await readClip(id))?.pcm : renderCue(id as StudioSound);
  if (!pcm || !active() || cancelled || !getSoundPrefs().enabled || (loop && event !== ring)) return;
  const buffer = ctx.createBuffer(1, loop ? Math.max(48000, pcm.length + 8000) : pcm.length, 16000);
  buffer.getChannelData(0).set(pcm);
  const volume = ctx.createGain();
  volume.gain.value = gain;
  player.buffer = buffer;
  player.loop = loop;
  player.connect(volume).connect(ctx.destination);
  player.start();
}

export function previewSound(id: SoundId, event: SoundEffectName) {
  stopPreview();
  const prefs = getSoundPrefs();
  if (!prefs.enabled || !prefs.volume || ring) return;
  void play(id, prefs.volume * (RELATIVE_GAIN[event] ?? 1), "preview").catch(() => {});
}

export function playSound(name: SoundEffectName): void {
  if (typeof window === "undefined") return;
  const prefs = getSoundPrefs();
  const { sound, muted } = selection(name, prefs.choices);
  if (!prefs.enabled || !prefs.volume || muted) return;
  void play(sound, prefs.volume * (RELATIVE_GAIN[name] ?? 1), "once").catch(() => {});
}

function refreshRing() {
  cancelRing?.();
  cancelRing = undefined;
  if (!ring) return;
  stopPreview();
  const prefs = getSoundPrefs();
  const { sound, muted } = selection(ring, prefs.choices);
  if (muted || !prefs.enabled || !prefs.volume) return;
  void play(sound, prefs.volume * (RELATIVE_GAIN[ring] ?? 1), "ring", ring).catch(() => {});
}

function setRing(next: typeof ring) {
  if (typeof window === "undefined" || ring === next) return;
  ring = next;
  refreshRing();
}
export function startIncomingRingtone() { setRing("incoming"); }
export function startOutgoingRingtone() { if (ring !== "incoming") setRing("outgoing"); }
export function stopIncomingRingtone() { if (ring === "incoming") setRing(undefined); }
export function stopOutgoingRingtone() { if (ring === "outgoing") setRing(undefined); }
export function playCallDeclinedSound() { playSound("declined"); }
