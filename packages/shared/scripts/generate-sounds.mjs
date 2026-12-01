#!/usr/bin/env node
// Generates SIQ's UI sound effects (assets/sounds/*.wav) from scratch.
// Soft "glass bell" tones: sine partials with a raised-cosine attack, exponential decay,
// a gentle low-pass and a short room tail — no clicks, no harsh highs.
// Run: node packages/shared/scripts/generate-sounds.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const SR = 48_000;
const OUT = new URL("../assets/sounds/", import.meta.url);

const NOTE = {
  C4: 261.63, D4: 293.66, E4: 329.63, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51,
};

/** One soft bell note added into `buf`. */
function bell(buf, { freq, at, decay = 0.22, gain = 1, attack = 0.008, bright = 0.22 }) {
  const start = Math.round(at * SR);
  const len = Math.round((decay * 6 + attack) * SR);
  const partials = [
    { mul: 1, amp: 1, d: decay },
    { mul: 2, amp: bright, d: decay * 0.45 },
    { mul: 3, amp: bright * 0.28, d: decay * 0.25 },
    { mul: 0.5, amp: 0.12, d: decay * 1.2 }, // warm sub
  ];
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / SR;
    const env = t < attack ? 0.5 - 0.5 * Math.cos((Math.PI * t) / attack) : 1;
    let s = 0;
    for (const p of partials) {
      s += p.amp * Math.exp(-(t - Math.min(t, attack)) / p.d) * Math.sin(2 * Math.PI * freq * p.mul * t);
    }
    buf[start + i] += gain * env * s;
  }
}

/** Short pitched glide ("tock") for mute/deafen style toggles. */
function glide(buf, { from, to, at, dur = 0.12, gain = 1 }) {
  const start = Math.round(at * SR);
  const len = Math.round(dur * 2.2 * SR);
  let phase = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / SR;
    const k = Math.min(1, t / dur);
    const f = from * Math.pow(to / from, 1 - Math.pow(1 - k, 3)); // ease-out pitch glide
    phase += (2 * Math.PI * f) / SR;
    const env = (t < 0.006 ? 0.5 - 0.5 * Math.cos((Math.PI * t) / 0.006) : 1) * Math.exp(-t / (dur * 0.55));
    buf[start + i] += gain * env * (Math.sin(phase) + 0.12 * Math.sin(2 * phase));
  }
}

function render(lengthSec, draw) {
  const buf = new Float64Array(Math.round(lengthSec * SR));
  draw(buf);

  // Gentle one-pole low-pass (~6 kHz) to round off any edge
  const a = Math.exp((-2 * Math.PI * 6000) / SR);
  let lp = 0;
  for (let i = 0; i < buf.length; i++) buf[i] = lp = (1 - a) * buf[i] + a * lp;

  // Small room: a few quiet, darker taps
  const wet = new Float64Array(buf.length);
  for (const [ms, g] of [[23, 0.16], [41, 0.11], [67, 0.08], [97, 0.05]]) {
    const d = Math.round((ms / 1000) * SR);
    for (let i = d; i < buf.length; i++) wet[i] += g * buf[i - d];
  }
  let lp2 = 0;
  const a2 = Math.exp((-2 * Math.PI * 3000) / SR);
  for (let i = 0; i < buf.length; i++) {
    lp2 = (1 - a2) * wet[i] + a2 * lp2;
    buf[i] += lp2;
  }

  // Normalise to -7 dBFS peak and fade the last 30 ms to silence
  let peak = 0;
  for (const s of buf) peak = Math.max(peak, Math.abs(s));
  const norm = peak > 0 ? Math.pow(10, -7 / 20) / peak : 1;
  const fade = Math.round(0.03 * SR);
  const pcm = new Int16Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const tail = i > buf.length - fade ? (buf.length - i) / fade : 1;
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round(buf[i] * norm * tail * 32767)));
  }
  return pcm;
}

function wav(pcm) {
  const data = Buffer.from(pcm.buffer);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const SOUNDS = {
  // You joined / left a voice channel: two-note rising / falling chime
  join: [0.75, (b) => { bell(b, { freq: NOTE.C5, at: 0 }); bell(b, { freq: NOTE.G5, at: 0.085, gain: 0.9 }); }],
  leave: [0.75, (b) => { bell(b, { freq: NOTE.G5, at: 0, gain: 0.9 }); bell(b, { freq: NOTE.C5, at: 0.085 }); }],
  // Someone else joined / left: lighter and shorter
  "peer-join": [0.6, (b) => { bell(b, { freq: NOTE.E5, at: 0, decay: 0.16, bright: 0.15 }); bell(b, { freq: NOTE.A5, at: 0.07, decay: 0.18, bright: 0.15, gain: 0.85 }); }],
  "peer-leave": [0.6, (b) => { bell(b, { freq: NOTE.A5, at: 0, decay: 0.16, bright: 0.15, gain: 0.85 }); bell(b, { freq: NOTE.E5, at: 0.07, decay: 0.18, bright: 0.15 }); }],
  // Mic / headphone toggles: soft wooden glides
  mute: [0.35, (b) => glide(b, { from: NOTE.A4, to: NOTE.E4, at: 0, dur: 0.1 })],
  unmute: [0.35, (b) => glide(b, { from: NOTE.E4, to: NOTE.A4, at: 0, dur: 0.1 })],
  deafen: [0.45, (b) => { glide(b, { from: NOTE.G4, to: NOTE.D4, at: 0, dur: 0.1 }); glide(b, { from: NOTE.D4, to: NOTE.C4, at: 0.09, dur: 0.12, gain: 0.8 }); }],
  undeafen: [0.45, (b) => { glide(b, { from: NOTE.C4, to: NOTE.D4, at: 0, dur: 0.1, gain: 0.8 }); glide(b, { from: NOTE.D4, to: NOTE.G4, at: 0.09, dur: 0.12 }); }],
  // Screen share: three-note arpeggio up / down
  "stream-start": [0.9, (b) => { bell(b, { freq: NOTE.C5, at: 0 }); bell(b, { freq: NOTE.E5, at: 0.08, gain: 0.9 }); bell(b, { freq: NOTE.G5, at: 0.16, gain: 0.85, decay: 0.28 }); }],
  "stream-stop": [0.9, (b) => { bell(b, { freq: NOTE.G5, at: 0, gain: 0.85 }); bell(b, { freq: NOTE.E5, at: 0.08, gain: 0.9 }); bell(b, { freq: NOTE.C5, at: 0.16, decay: 0.28 }); }],
  // Message / mention: warm two-tone ding with a longer tail
  notification: [1.1, (b) => { bell(b, { freq: NOTE.E5, at: 0, decay: 0.3, bright: 0.18 }); bell(b, { freq: NOTE.B5, at: 0.11, decay: 0.38, bright: 0.12, gain: 0.8 }); }],
  // Copy: a tiny soft tap
  copy: [0.25, (b) => bell(b, { freq: NOTE.A5, at: 0, decay: 0.05, bright: 0.08, attack: 0.004 })],
};

mkdirSync(OUT, { recursive: true });
for (const [name, [len, draw]] of Object.entries(SOUNDS)) {
  const file = new URL(`${name}.wav`, OUT);
  writeFileSync(file, wav(render(len, draw)));
  console.log(`wrote assets/sounds/${name}.wav`);
}
