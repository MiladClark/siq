"use client";

import { useState } from "react";
import { NOISE_ENGINES } from "@siq/shared/lib/noise-engines";
import {
  createNoiseProcessor,
  type LiveConfigurableAudioProcessor,
  type NoiseCancellationMode,
} from "@siq/shared/lib/noise-processor";
import { DEFAULT_SIQ_DSP_CONFIG } from "@siq/shared/lib/siq-audio-worklet";

/*
 * Bench: a 6 s loop of synthetic speech (glottal pulses through moving vowel
 * formants, 4–5 syllables a second) over fan noise, mains hum and pink noise at
 * about 6 dB SNR. Each engine's real processor runs on it live; after a warm-up
 * the input and output are recorded through the same MediaStream path and compared:
 *   noise reduction  how far the noise-only parts dropped (dB, higher is better)
 *   voice kept       speech power left after removing the residual noise (0 dB = all kept)
 */
const SR = 48000;
const LOOP_S = 6;
const SEGMENTS: Array<{ from: number; to: number; speech: boolean }> = [
  { from: 0, to: 1.5, speech: false },
  { from: 1.5, to: 3, speech: true },
  { from: 3, to: 4.5, speech: false },
  { from: 4.5, to: 6, speech: true },
];
const EDGE_S = 0.25;
const WARMUP_S = 7;
const MEASURE_S = 12;

const REC_SOURCE = `
class NoiseLabRec extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage({ t: currentFrame, d: ch.slice(0) });
    return true;
  }
}
registerProcessor("noise-lab-rec", NoiseLabRec);
`;

interface Result {
  mode: NoiseCancellationMode;
  status: "ok" | "fail" | "skipped";
  effective?: string;
  reductionDb?: number;
  /** reduction over the last 0.5 s of each pause, once a gate has settled */
  pauseDepthDb?: number;
  voiceKeptDb?: number;
  outputPeak?: number;
  note?: string;
  ms?: number;
}

function rms(a: Float32Array, from: number, to: number) {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return to > from ? s / (to - from) : 0;
}

async function synthSpeech(): Promise<Float32Array> {
  const off = new OfflineAudioContext(1, SR * LOOP_S, SR);
  const src = off.createOscillator();
  src.type = "sawtooth";
  // gentle pitch contour 110–170 Hz
  for (let t = 0; t < LOOP_S; t += 0.1) {
    src.frequency.setValueAtTime(140 + 30 * Math.sin(t * 2.1) + 10 * Math.sin(t * 7.3), t);
  }
  const vowels = [
    [730, 1090, 2440],
    [270, 2290, 3010],
    [300, 870, 2240],
    [530, 1840, 2480],
    [640, 1190, 2390],
  ];
  const env = off.createGain();
  env.gain.value = 0;
  const mix = off.createGain();
  const formants = [0, 1, 2].map((i) => {
    const f = off.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = i === 0 ? 6 : 9;
    const g = off.createGain();
    g.gain.value = [1, 0.6, 0.35][i];
    src.connect(f).connect(g).connect(mix);
    return f;
  });
  mix.connect(env).connect(off.destination);

  for (const seg of SEGMENTS.filter((s) => s.speech)) {
    let t = seg.from;
    let k = 0;
    while (t < seg.to - 0.12) {
      const len = 0.16 + ((k * 37) % 7) * 0.012;
      const v = vowels[(k + Math.round(seg.from)) % vowels.length];
      formants.forEach((f, i) => f.frequency.setValueAtTime(v[i], t));
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(1, t + 0.03);
      env.gain.setValueAtTime(1, t + len - 0.05);
      env.gain.linearRampToValueAtTime(0, t + len);
      t += len + 0.05;
      k++;
    }
  }
  src.start(0);
  const buf = await off.startRendering();
  const data = buf.getChannelData(0);
  // normalise speech to -20 dBFS RMS over its active parts
  let p = 0;
  let n = 0;
  for (const seg of SEGMENTS.filter((s) => s.speech)) {
    const a = Math.floor(seg.from * SR);
    const b = Math.floor(seg.to * SR);
    for (let i = a; i < b; i++) p += data[i] * data[i];
    n += b - a;
  }
  const scale = 0.1 / Math.sqrt(p / n);
  for (let i = 0; i < data.length; i++) data[i] *= scale;
  return data;
}

function synthNoise(): Float32Array {
  const out = new Float32Array(SR * LOOP_S);
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff - 0.5;
  };
  // pink noise (Paul Kellet) + low "fan" rumble + 50 Hz hum with harmonics
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lp = 0;
  for (let i = 0; i < out.length; i++) {
    const w = rand();
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    lp += 0.02 * (rand() - lp);
    const t = i / SR;
    const hum = 0.5 * Math.sin(2 * Math.PI * 50 * t) + 0.25 * Math.sin(2 * Math.PI * 100 * t) + 0.12 * Math.sin(2 * Math.PI * 150 * t);
    out[i] = pink + lp * 2 + hum * 0.05;
  }
  // noise at -26 dBFS RMS → about 6 dB under the speech
  const r = Math.sqrt(rms(out, 0, out.length));
  const scale = 0.05 / r;
  for (let i = 0; i < out.length; i++) out[i] *= scale;
  return out;
}

async function runOne(
  mode: NoiseCancellationMode,
  speech: Float32Array,
  noise: Float32Array,
  log: (s: string) => void
): Promise<Result> {
  const meta = NOISE_ENGINES.find((e) => e.id === mode);
  if (mode === "krisp") return { mode, status: "skipped", note: "needs a LiveKit Cloud room" };
  if (mode === "standard") return { mode, status: "skipped", note: "browser NS runs inside getUserMedia" };

  const started = performance.now();
  const ctx = new AudioContext({ sampleRate: SR, latencyHint: "interactive" });
  await ctx.resume();
  let processor: LiveConfigurableAudioProcessor | null = null;
  try {
    const blobUrl = URL.createObjectURL(new Blob([REC_SOURCE], { type: "application/javascript" }));
    await ctx.audioWorklet.addModule(blobUrl);

    const buf = ctx.createBuffer(1, SR * LOOP_S, SR);
    const mixed = buf.getChannelData(0);
    for (let i = 0; i < mixed.length; i++) mixed[i] = speech[i] + noise[i];
    const player = ctx.createBufferSource();
    player.buffer = buf;
    player.loop = true;
    const inDest = ctx.createMediaStreamDestination();
    player.connect(inDest);
    const inputTrack = inDest.stream.getAudioTracks()[0];

    const created = await createNoiseProcessor(mode, {
      isLiveKitCloud: false,
      siqConfig: { ...DEFAULT_SIQ_DSP_CONFIG },
      inputGainPct: 100,
    });
    processor = created.processor;
    let neural = "off";
    processor?.setStatusListener?.((s) => {
      neural = s.neuralState;
    });
    let outTrack = inputTrack;
    if (processor) {
      await processor.init({ kind: "audio", track: inputTrack, audioContext: ctx } as Parameters<
        LiveConfigurableAudioProcessor["init"]
      >[0]);
      if (!processor.processedTrack) throw new Error("processor produced no track");
      outTrack = processor.processedTrack;
    }

    const recIn = new AudioWorkletNode(ctx, "noise-lab-rec");
    const recOut = new AudioWorkletNode(ctx, "noise-lab-rec");
    ctx.createMediaStreamSource(new MediaStream([inputTrack])).connect(recIn);
    ctx.createMediaStreamSource(new MediaStream([outTrack])).connect(recOut);
    // keep both recorders pulled by the graph without making sound
    const sink = ctx.createGain();
    sink.gain.value = 0;
    recIn.connect(sink);
    recOut.connect(sink);
    sink.connect(ctx.destination);

    const t0 = ctx.currentTime + 0.05;
    player.start(t0);
    const startFrame = Math.round(t0 * SR);

    // neural engines: wait for the model before measuring
    if (mode === "siq" || mode === "dfn3") {
      const deadline = performance.now() + 90_000;
      while (neural !== "active" && performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 250));
      }
      log(`${mode}: neural ${neural}`);
    }
    await new Promise((r) => setTimeout(r, WARMUP_S * 1000));

    const total = MEASURE_S * SR;
    const capIn = new Float32Array(total);
    const capOut = new Float32Array(total);
    const capStart = Math.round(ctx.currentTime * SR);
    let filledIn = 0;
    let filledOut = 0;
    const handler = (cap: Float32Array, set: (n: number) => void) => (e: MessageEvent) => {
      const { t, d } = e.data as { t: number; d: Float32Array };
      const at = t - capStart;
      if (at < 0 || at >= total) return;
      cap.set(d.subarray(0, Math.min(d.length, total - at)), at);
      set(at + d.length);
    };
    recIn.port.onmessage = handler(capIn, (n) => (filledIn = Math.max(filledIn, n)));
    recOut.port.onmessage = handler(capOut, (n) => (filledOut = Math.max(filledOut, n)));
    await new Promise((r) => setTimeout(r, MEASURE_S * 1000 + 300));

    // segment statistics, aligned to the loop phase
    let inNoise = 0, outNoise = 0, inSpeech = 0, outSpeech = 0, nN = 0, nS = 0, peak = 0;
    let inTail = 0, outTail = 0;
    const cleanSpeechPow = (() => {
      let p = 0, n = 0;
      for (const seg of SEGMENTS.filter((s) => s.speech)) {
        const a = Math.floor((seg.from + EDGE_S) * SR);
        const b = Math.floor((seg.to - EDGE_S) * SR);
        p += rms(speech, a, b) * (b - a);
        n += b - a;
      }
      return p / n;
    })();
    for (let i = 0; i < total; i++) {
      peak = Math.max(peak, Math.abs(capOut[i]));
      const phase = (((capStart + i - startFrame) / SR) % LOOP_S + LOOP_S) % LOOP_S;
      const seg = SEGMENTS.find((s) => phase >= s.from + EDGE_S && phase < s.to - EDGE_S);
      if (!seg) continue;
      if (seg.speech) {
        inSpeech += capIn[i] * capIn[i];
        outSpeech += capOut[i] * capOut[i];
        nS++;
      } else {
        inNoise += capIn[i] * capIn[i];
        outNoise += capOut[i] * capOut[i];
        nN++;
        if (phase >= seg.to - EDGE_S - 0.5) {
          inTail += capIn[i] * capIn[i];
          outTail += capOut[i] * capOut[i];
        }
      }
    }
    inNoise /= nN;
    outNoise /= nN;
    inSpeech /= nS;
    outSpeech /= nS;
    const reductionDb = 10 * Math.log10(inNoise / Math.max(outNoise, 1e-12));
    const speechLeft = Math.max(outSpeech - outNoise, 1e-12);
    const voiceKeptDb = 10 * Math.log10(speechLeft / cleanSpeechPow);
    const alive = filledOut > total * 0.9 && peak > 1e-4;
    return {
      mode,
      status: alive && Number.isFinite(reductionDb) ? "ok" : "fail",
      effective: created.effectiveMode,
      reductionDb: Math.round(reductionDb * 10) / 10,
      pauseDepthDb: Math.round(10 * Math.log10(inTail / Math.max(outTail, 1e-14)) * 10) / 10,
      voiceKeptDb: Math.round(voiceKeptDb * 10) / 10,
      outputPeak: Math.round(peak * 1000) / 1000,
      note: [created.notice, alive ? "" : "output silent or incomplete", meta ? "" : "no metadata"]
        .filter(Boolean)
        .join(" · "),
      ms: Math.round(performance.now() - started),
    };
  } catch (err) {
    return { mode, status: "fail", note: err instanceof Error ? err.message : String(err) };
  } finally {
    await processor?.destroy().catch(() => {});
    await ctx.close().catch(() => {});
  }
}

export function NoiseLab() {
  const [results, setResults] = useState<Result[]>([]);
  const [lines, setLines] = useState<string[]>([]);
  const [running, setRunning] = useState(false);

  async function runAll() {
    setRunning(true);
    setResults([]);
    const log = (s: string) => setLines((l) => [...l, s]);
    const speech = await synthSpeech();
    const noise = synthNoise();
    const out: Result[] = [];
    const only = new URLSearchParams(window.location.search).get("only")?.split(",");
    for (const engine of NOISE_ENGINES.filter((e) => !only || only.includes(e.id))) {
      log(`running ${engine.id}…`);
      const r = await runOne(engine.id, speech, noise, log);
      out.push(r);
      setResults([...out]);
      (window as unknown as { __noiseLab?: Result[] }).__noiseLab = [...out];
    }
    (window as unknown as { __noiseLabDone?: boolean }).__noiseLabDone = true;
    setRunning(false);
  }

  return (
    <main className="min-h-dvh bg-[var(--siq-frame)] p-8 text-zinc-100">
      <h1 className="text-lg font-semibold">Noise engine bench</h1>
      <p className="mt-1 text-sm text-zinc-400">
        Synthetic speech over fan noise, hum and pink noise (≈6 dB SNR). Higher reduction is better; voice kept near 0 dB is better.
      </p>
      <button
        type="button"
        id="run-all"
        disabled={running}
        onClick={() => void runAll()}
        className="siq-btn siq-btn-primary mt-4"
      >
        {running ? "Running…" : "Run all engines"}
      </button>
      <table className="mt-6 w-full max-w-4xl text-left text-sm">
        <thead className="text-zinc-500">
          <tr>
            <th className="py-1.5">Engine</th>
            <th>Status</th>
            <th>Ran as</th>
            <th>Noise reduction</th>
            <th>Pause depth</th>
            <th>Voice kept</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => (
            <tr key={r.mode} className="border-t border-white/5">
              <td className="py-1.5 font-medium">{NOISE_ENGINES.find((e) => e.id === r.mode)?.name}</td>
              <td className={r.status === "ok" ? "text-green-400" : r.status === "fail" ? "text-rose-400" : "text-zinc-500"}>
                {r.status}
              </td>
              <td className="font-mono text-xs">{r.effective ?? "—"}</td>
              <td className="font-mono">{r.reductionDb !== undefined ? `${r.reductionDb} dB` : "—"}</td>
              <td className="font-mono">{r.pauseDepthDb !== undefined ? `${r.pauseDepthDb} dB` : "—"}</td>
              <td className="font-mono">{r.voiceKeptDb !== undefined ? `${r.voiceKeptDb} dB` : "—"}</td>
              <td className="text-xs text-zinc-400">{r.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <pre className="mt-6 text-xs text-zinc-500">{lines.join("\n")}</pre>
    </main>
  );
}
