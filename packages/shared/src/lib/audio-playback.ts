"use client";

/**
 * One shared, low-latency AudioContext for all remote voice playback and speaking meters.
 *
 * Creating an AudioContext per participant (the previous approach) multiplies output
 * streams, CPU wake-ups and hardware buffers, and forces an extra <audio> hop per player
 * when a custom output device is chosen. A single context with AudioContext.setSinkId()
 * keeps every voice on the same clock with the smallest possible output buffer.
 */

type SinkableContext = AudioContext & { setSinkId?: (id: string | { type: "none" }) => Promise<void> };

let sharedContext: SinkableContext | null = null;
let currentSinkId = "";
let pendingSink: Promise<void> | null = null;
let resumeListenerAttached = false;

function attachResumeOnGesture(ctx: AudioContext): void {
  if (resumeListenerAttached || typeof window === "undefined") return;
  resumeListenerAttached = true;
  const resume = () => {
    if (ctx.state !== "running" && ctx.state !== "closed") void ctx.resume().catch(() => {});
    if (ctx.state === "running") {
      window.removeEventListener("pointerdown", resume, true);
      window.removeEventListener("keydown", resume, true);
      resumeListenerAttached = false;
    }
  };
  window.addEventListener("pointerdown", resume, true);
  window.addEventListener("keydown", resume, true);
}

export function getPlaybackContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedContext && sharedContext.state !== "closed") return sharedContext;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedContext = new Ctx({ latencyHint: "interactive" }) as SinkableContext;
    currentSinkId = "";
    if (sharedContext.state === "suspended") {
      void sharedContext.resume().catch(() => {});
      attachResumeOnGesture(sharedContext);
    }
    return sharedContext;
  } catch {
    sharedContext = null;
    return null;
  }
}

/** True when the shared context can route straight to a chosen output device. */
export function playbackContextSupportsSinkId(): boolean {
  const ctx = getPlaybackContext() as SinkableContext | null;
  return Boolean(ctx && typeof ctx.setSinkId === "function");
}

/** Routes all voice playback to `deviceId` ("" = system default). */
export async function setPlaybackOutputDevice(deviceId: string): Promise<boolean> {
  const ctx = getPlaybackContext() as SinkableContext | null;
  if (!ctx || typeof ctx.setSinkId !== "function") return false;
  if (currentSinkId === deviceId) return true;
  const run = async () => {
    try {
      await ctx.setSinkId!(deviceId || "");
      currentSinkId = deviceId;
    } catch {
      // device vanished or permission denied — keep the current route
    }
  };
  pendingSink = (pendingSink ?? Promise.resolve()).then(run);
  await pendingSink;
  return currentSinkId === deviceId;
}

/**
 * Maps the 0–200 % volume sliders to an audible gain. 100 % already sits above unity
 * (+6 dB) and 200 % is a real booster (+18 dB); below 100 % it follows a perceptual (log)
 * taper instead of a linear one, so the lower half of the slider stays usable.
 * Values above 200 % (per-user × output volume) keep rising up to +24 dB.
 */
export function volumeToGain(volume: number): number {
  if (!(volume > 0)) return 0;
  const v = Math.min(volume, 2.5);
  const db = v <= 1 ? 6 + 40 * Math.log10(v) : 6 + 12 * (v - 1);
  return Math.pow(10, db / 20);
}

let masterBus: DynamicsCompressorNode | null = null;

/**
 * Shared output bus for all voices: a brick-wall limiter in front of the speakers, so
 * several boosted voices talking at once never clip.
 */
export function getPlaybackBus(ctx: AudioContext): AudioNode {
  if (masterBus && masterBus.context === ctx) return masterBus;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  limiter.connect(ctx.destination);
  masterBus = limiter;
  return limiter;
}

/** Per-voice soft limiter: lets the booster make quiet voices loud without distortion. */
export function createVoiceLimiter(ctx: AudioContext): DynamicsCompressorNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -6;
  comp.knee.value = 6;
  comp.ratio.value = 12;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  return comp;
}

export function ensurePlaybackRunning(): void {
  const ctx = getPlaybackContext();
  // WebKit also reports "interrupted" after a lock or a phone call.
  if (ctx && ctx.state !== "running" && ctx.state !== "closed") {
    void ctx.resume().catch(() => {});
    attachResumeOnGesture(ctx);
  }
}
