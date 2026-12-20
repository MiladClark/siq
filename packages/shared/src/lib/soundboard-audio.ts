"use client";

import { apiFetch, mediaUrl } from "@/lib/client-api";
import { getPlaybackBus, getPlaybackContext } from "@siq/shared/lib/audio-playback";
import type { NativeVoiceBridge } from "@siq/shared/lib/voice-controls";

export const SOUNDBOARD_MAX_DURATION_SEC = 7;
export const SOUNDBOARD_SAMPLE_RATE = 24000;
const MAX_CACHED_CLIPS = 8;

type CachedClip =
  | { kind: "pcm24k"; bytes: Uint8Array }
  | { kind: "buffer"; buffer: AudioBuffer };

const clipCache = new Map<string, CachedClip>();
const inflightFetches = new Map<string, Promise<ArrayBuffer>>();

function touchLru(url: string, entry: CachedClip): void {
  clipCache.delete(url);
  clipCache.set(url, entry);
  while (clipCache.size > MAX_CACHED_CLIPS) {
    const oldest = clipCache.keys().next().value;
    if (oldest === undefined) break;
    clipCache.delete(oldest);
  }
}

export function clearSoundboardAudioCache(): void {
  clipCache.clear();
  inflightFetches.clear();
}

export function evictSoundboardClip(url: string): void {
  clipCache.delete(url);
}

async function fetchAudioBytes(url: string): Promise<ArrayBuffer> {
  const existing = inflightFetches.get(url);
  if (existing) return existing;

  const task = (async () => {
    const res = url.startsWith("/api/")
      ? await apiFetch(url, { cache: "force-cache" })
      : await fetch(mediaUrl(url));
    if (!res.ok) {
      throw new Error(`Sound fetch failed (${res.status})`);
    }
    return res.arrayBuffer();
  })().finally(() => {
    inflightFetches.delete(url);
  });

  inflightFetches.set(url, task);
  return task;
}

function getDecodeAudioContext(): AudioContext | null {
  const shared = getPlaybackContext();
  if (shared && shared.state !== "closed") return shared;
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

async function decodeToAudioBuffer(raw: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = getDecodeAudioContext();
  if (!ctx) throw new Error("Audio playback is not available.");
  // Copy buffer because decodeAudioData detaches its input
  const decoded = await ctx.decodeAudioData(raw.slice(0));
  return decoded;
}

async function decodeToMonoPcm16_24k(raw: ArrayBuffer): Promise<Uint8Array> {
  const tempBuf = await decodeToAudioBuffer(raw);
  const clampedSec = Math.min(SOUNDBOARD_MAX_DURATION_SEC + 0.5, tempBuf.duration);
  const targetFrames = Math.max(1, Math.ceil(clampedSec * SOUNDBOARD_SAMPLE_RATE));

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  let samples: Float32Array;
  if (OfflineCtx) {
    const offline = new OfflineCtx(1, targetFrames, SOUNDBOARD_SAMPLE_RATE);
    const src = offline.createBufferSource();
    src.buffer = tempBuf;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    samples = rendered.getChannelData(0);
  } else {
    samples = resampleMonoLinear(tempBuf, targetFrames);
  }

  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
  }
  return out;
}

function resampleMonoLinear(buf: AudioBuffer, targetFrames: number): Float32Array {
  const chCount = Math.max(1, buf.numberOfChannels);
  const srcLen = buf.length;
  const out = new Float32Array(targetFrames);
  if (srcLen === 0) return out;
  const ratio = srcLen / targetFrames;
  const channels: Float32Array[] = [];
  for (let c = 0; c < chCount; c++) channels.push(buf.getChannelData(c));

  for (let i = 0; i < targetFrames; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(srcLen - 1, i0 + 1);
    const frac = pos - i0;
    let sum = 0;
    for (let c = 0; c < chCount; c++) {
      const data = channels[c];
      sum += data[i0] + (data[i1] - data[i0]) * frac;
    }
    out[i] = sum / chCount;
  }
  return out;
}

function playBufferOnWebAudio(buffer: AudioBuffer, gain: number): void {
  const ctx = getPlaybackContext();
  if (!ctx || ctx.state === "closed") return;
  if (ctx.state !== "running") {
    void ctx.resume().catch(() => {});
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gainNode = ctx.createGain();
  gainNode.gain.value = Math.max(0, Math.min(2, gain));
  source.connect(gainNode);
  gainNode.connect(getPlaybackBus(ctx));
  source.onended = () => {
    try {
      source.disconnect();
      gainNode.disconnect();
    } catch {
      // ignore
    }
  };
  source.start(0);
}

export async function playSoundboardClip(opts: {
  url: string;
  clipVolumePct: number;
  localVolumePct: number;
  localMuted: boolean;
  isDeafened: boolean;
  /** When true (e.g. local preview while not in voice), play through Web Audio */
  forceWebAudio?: boolean;
  nativeEngine?: NativeVoiceBridge | null;
}): Promise<void> {
  if (typeof window === "undefined" || !opts.url) return;
  if (opts.localMuted || opts.isDeafened) return;

  const gain = Math.max(
    0,
    Math.min(2, (opts.localVolumePct / 100) * (opts.clipVolumePct / 100))
  );
  if (gain <= 0.001) return;

  const useNative = !opts.forceWebAudio && Boolean(opts.nativeEngine?.playSoundboardPcm16);
  const cached = clipCache.get(opts.url);

  try {
    if (useNative && opts.nativeEngine) {
      if (cached && cached.kind === "pcm24k") {
        touchLru(opts.url, cached);
        await opts.nativeEngine.playSoundboardPcm16(cached.bytes, gain);
        return;
      }
      const raw = await fetchAudioBytes(opts.url);
      const pcmBytes = await decodeToMonoPcm16_24k(raw);
      touchLru(opts.url, { kind: "pcm24k", bytes: pcmBytes });
      await opts.nativeEngine.playSoundboardPcm16(pcmBytes, gain);
      return;
    }

    if (cached && cached.kind === "buffer") {
      touchLru(opts.url, cached);
      playBufferOnWebAudio(cached.buffer, gain);
      return;
    }

    const raw = await fetchAudioBytes(opts.url);
    const buffer = await decodeToAudioBuffer(raw);
    touchLru(opts.url, { kind: "buffer", buffer });
    playBufferOnWebAudio(buffer, gain);
  } catch (err) {
    console.warn("[soundboard] playback failed:", err);
  }
}

export async function decodeSoundForTrim(
  file: File,
  bars = 96
): Promise<{ durationSec: number; peaks: number[]; buffer: AudioBuffer }> {
  const raw = await file.arrayBuffer();
  const buffer = await decodeToAudioBuffer(raw);
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const total = ch0.length;
  const bucket = Math.max(1, Math.floor(total / bars));
  const rawPeaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * bucket;
    const end = Math.min(total, start + bucket);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 256));
    for (let j = start; j < end; j += step) {
      const v = ch1 ? Math.max(Math.abs(ch0[j]), Math.abs(ch1[j])) : Math.abs(ch0[j]);
      if (v > peak) peak = v;
    }
    rawPeaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return {
    durationSec: buffer.duration,
    peaks: rawPeaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak))),
    buffer,
  };
}

/**
 * Client-side pre-trimmer & normalizer: slices [startSec, endSec] (capped at 7s),
 * downmixes to mono 24 kHz, peak-normalizes to -1 dBFS, and encodes compact 16-bit WAV
 * before upload so even servers without ffmpeg receive small, normalized audio.
 */
export async function encodeTrimmedWav24k(
  file: File,
  startSec: number,
  endSec: number,
  preDecoded?: AudioBuffer | null
): Promise<{ blob: Blob; durationSec: number }> {
  const buffer = preDecoded ?? (await decodeToAudioBuffer(await file.arrayBuffer()));
  const safeStart = Math.max(0, Math.min(buffer.duration, startSec));
  const safeEnd = Math.max(
    safeStart + 0.1,
    Math.min(buffer.duration, Math.min(endSec, safeStart + SOUNDBOARD_MAX_DURATION_SEC))
  );
  const sliceSec = safeEnd - safeStart;
  const targetFrames = Math.max(1, Math.round(sliceSec * SOUNDBOARD_SAMPLE_RATE));

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  let mono: Float32Array;
  if (OfflineCtx) {
    const offline = new OfflineCtx(1, targetFrames, SOUNDBOARD_SAMPLE_RATE);
    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.connect(offline.destination);
    src.start(0, safeStart, sliceSec);
    const rendered = await offline.startRendering();
    mono = new Float32Array(rendered.getChannelData(0));
  } else {
    const srcStart = Math.floor(safeStart * buffer.sampleRate);
    const srcCount = Math.max(1, Math.floor(sliceSec * buffer.sampleRate));
    const ratio = srcCount / targetFrames;
    mono = new Float32Array(targetFrames);
    const chCount = Math.max(1, buffer.numberOfChannels);
    const chans: Float32Array[] = [];
    for (let c = 0; c < chCount; c++) chans.push(buffer.getChannelData(c));
    for (let i = 0; i < targetFrames; i++) {
      const idx = Math.min(buffer.length - 1, srcStart + Math.floor(i * ratio));
      let s = 0;
      for (let c = 0; c < chCount; c++) s += chans[c][idx];
      mono[i] = s / chCount;
    }
  }

  // Peak-normalize to -1 dBFS (~0.891) without boosting dead silence
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
  }
  const scale = peak > 0.02 ? 0.891 / peak : 1;
  const dataBytes = mono.length * 2;
  const wav = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(wav);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SOUNDBOARD_SAMPLE_RATE, true);
  view.setUint32(28, SOUNDBOARD_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < mono.length; i++) {
    const s = Math.max(-1, Math.min(1, mono[i] * scale));
    view.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
  }

  return { blob: new Blob([wav], { type: "audio/wav" }), durationSec: sliceSec };
}

export async function previewAudioSlice(
  file: File,
  startSec: number,
  endSec: number,
  volumePct: number,
  preDecoded?: AudioBuffer | null
): Promise<() => void> {
  const buffer = preDecoded ?? (await decodeToAudioBuffer(await file.arrayBuffer()));
  const ctx = getPlaybackContext();
  if (!ctx || ctx.state === "closed") return () => {};
  if (ctx.state !== "running") void ctx.resume().catch(() => {});

  const safeStart = Math.max(0, Math.min(buffer.duration, startSec));
  const safeDur = Math.max(
    0.1,
    Math.min(buffer.duration - safeStart, Math.min(endSec - safeStart, SOUNDBOARD_MAX_DURATION_SEC))
  );
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = Math.max(0, Math.min(2, volumePct / 100));
  src.connect(gain);
  gain.connect(getPlaybackBus(ctx));
  src.start(0, safeStart, safeDur);

  return () => {
    try {
      src.stop();
      src.disconnect();
      gain.disconnect();
    } catch {
      // ignore
    }
  };
}
