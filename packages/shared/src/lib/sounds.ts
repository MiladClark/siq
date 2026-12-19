"use client";

export type SoundEffectName =
  | "join"
  | "leave"
  | "peer-join"
  | "peer-leave"
  | "mute"
  | "unmute"
  | "deafen"
  | "undeafen"
  | "stream-start"
  | "stream-stop"
  | "notification"
  | "message-sent"
  | "copy"
  | "poke";

/*
 * Every UI sound is one of the recorded siq sound set in /sounds. Related
 * actions share a file: someone else joining sounds like you joining, undeafen
 * reuses the unmute cue, and copy reuses the short "sent" tick.
 */
const SOUND_PATHS: Record<SoundEffectName, string> = {
  join: "/sounds/join.wav",
  leave: "/sounds/leave.wav",
  "peer-join": "/sounds/join.wav",
  "peer-leave": "/sounds/leave.wav",
  mute: "/sounds/mute.wav",
  unmute: "/sounds/unmute.wav",
  deafen: "/sounds/deafen.wav",
  undeafen: "/sounds/unmute.wav",
  "stream-start": "/sounds/stream-start.wav",
  "stream-stop": "/sounds/stream-stop.wav",
  notification: "/sounds/notification.wav",
  "message-sent": "/sounds/message-sent.wav",
  copy: "/sounds/message-sent.wav",
  poke: "/sounds/poke.wav",
};

const RINGTONE_PATH = "/sounds/call-ringtone.wav";

/** Others joining/leaving and the copy tick sit a little under the main cues */
const RELATIVE_GAIN: Partial<Record<SoundEffectName, number>> = {
  "peer-join": 0.8,
  "peer-leave": 0.8,
  copy: 0.6,
  "message-sent": 0.75,
};

const STORAGE_KEY = "siq_ui_sounds_v1";

interface SoundPrefs {
  enabled: boolean;
  volume: number; // 0..1
}

const DEFAULT_PREFS: SoundPrefs = {
  enabled: true,
  volume: 0.45,
};

const audioPool = new Map<string, HTMLAudioElement>();

export function getSoundPrefs(): SoundPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>;
    return {
      enabled: parsed.enabled ?? true,
      volume:
        typeof parsed.volume === "number"
          ? Math.max(0, Math.min(1, parsed.volume))
          : DEFAULT_PREFS.volume,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setSoundPrefs(next: Partial<SoundPrefs>): SoundPrefs {
  const merged = { ...getSoundPrefs(), ...next };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore storage quota errors
    }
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

/** Warms the cache so the first click/join plays without a network delay */
export function preloadSounds(): void {
  if (typeof window === "undefined" || isTauriDesktop()) return;
  for (const path of new Set([...Object.values(SOUND_PATHS), RINGTONE_PATH])) {
    baseAudio(path).load();
  }
}

export function playSound(name: SoundEffectName): void {
  if (typeof window === "undefined") return;
  const prefs = getSoundPrefs();
  if (!prefs.enabled || prefs.volume <= 0) return;

  if (isTauriDesktop()) {
    invokeDesktopSound("desktop_play_sound", { name, volume: prefs.volume });
    return;
  }

  try {
    const instance = baseAudio(SOUND_PATHS[name]).cloneNode(true) as HTMLAudioElement;
    instance.volume = Math.min(1, prefs.volume * (RELATIVE_GAIN[name] ?? 1));
    void instance.play().catch(() => {
      // autoplay locked before the first user gesture: stay silent
    });
  } catch {
    // ignore
  }
}

/* ============================================================================
 * Direct-call ringtone (call_ringtone.wav, looped)
 * Incoming: plays while the incoming-call popup is up.
 * Outgoing: plays, a little quieter, while you wait alone in a call you started.
 * ============================================================================ */

let incomingRing: HTMLAudioElement | null = null;
let outgoingRing: HTMLAudioElement | null = null;

function startLoop(gain: number): HTMLAudioElement | null {
  const prefs = getSoundPrefs();
  if (!prefs.enabled || prefs.volume <= 0) return null;
  try {
    const el = baseAudio(RINGTONE_PATH).cloneNode(true) as HTMLAudioElement;
    el.loop = true;
    el.volume = Math.min(1, prefs.volume * gain);
    void el.play().catch(() => {});
    return el;
  } catch {
    return null;
  }
}

function stopLoop(el: HTMLAudioElement | null) {
  if (!el) return;
  el.pause();
  el.currentTime = 0;
  el.removeAttribute("src");
  el.load();
}

let nativeRingMode: "none" | "incoming" | "outgoing" = "none";

export function startIncomingRingtone(): void {
  if (typeof window === "undefined") return;
  if (isTauriDesktop()) {
    const prefs = getSoundPrefs();
    if (!prefs.enabled || prefs.volume <= 0 || nativeRingMode === "incoming") return;
    nativeRingMode = "incoming";
    invokeDesktopSound("desktop_set_ringtone", { mode: "incoming", volume: prefs.volume });
    return;
  }
  if (incomingRing) return;
  incomingRing = startLoop(1);
}

export function stopIncomingRingtone(): void {
  if (isTauriDesktop()) {
    if (nativeRingMode === "incoming") {
      nativeRingMode = "none";
      invokeDesktopSound("desktop_set_ringtone", { mode: "none", volume: 0 });
    }
    return;
  }
  stopLoop(incomingRing);
  incomingRing = null;
}

export function startOutgoingRingtone(): void {
  if (typeof window === "undefined") return;
  if (isTauriDesktop()) {
    const prefs = getSoundPrefs();
    if (!prefs.enabled || prefs.volume <= 0 || nativeRingMode === "outgoing") return;
    nativeRingMode = "outgoing";
    invokeDesktopSound("desktop_set_ringtone", { mode: "outgoing", volume: prefs.volume });
    return;
  }
  if (outgoingRing) return;
  outgoingRing = startLoop(0.6);
}

export function stopOutgoingRingtone(): void {
  if (isTauriDesktop()) {
    if (nativeRingMode === "outgoing") {
      nativeRingMode = "none";
      invokeDesktopSound("desktop_set_ringtone", { mode: "none", volume: 0 });
    }
    return;
  }
  stopLoop(outgoingRing);
  outgoingRing = null;
}

/** Played when a direct call is declined or nobody picks up */
export function playCallDeclinedSound(): void {
  playSound("leave");
}
