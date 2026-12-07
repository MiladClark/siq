/**
 * SIQ anti-transient & near-field voice gate (AudioWorklet source, loaded as a Blob module).
 *
 * Upgraded to Discord-grade gating:
 *  - 30 ms look-ahead ring buffer so multi-frame speech onset confirmation NEVER clips
 *    the first syllable of a word.
 *  - Voice-band (120–1800 Hz) vs High-band (3500 Hz+) Biquad + Crest-Factor transient guard
 *    so sharp mechanical keyboard clicks, hand claps, knocks, and breaking impacts stay muted.
 *  - Near-Field Primary Speaker Lock (`farFieldRejection` 0..100%) tracks the user's close-mic
 *    voice loudness and blocks people talking across the room / TVs.
 *  - True silence floor (-60 dB / hard 0.0 when fully closed) with smooth 42 ms release.
 */
export const SIQ_GATE_PROCESSOR_ID = "siq-smooth-gate";

export interface SiqGateOptions {
  /** fixed opening threshold in dBFS */
  openDb: number;
  /** closing threshold in dBFS (hysteresis, below openDb) */
  closeDb: number;
  /** keep the gate open this long after the level drops */
  holdMs: number;
  /** attenuation while closed, dB (negative) */
  rangeDb: number;
  /** follow the room's noise floor and stay 9 dB above it */
  adaptive: boolean;
  /** distant / background human voice rejection strength (0..100%) */
  farFieldRejection?: number;
}

export const DEFAULT_GATE_OPTIONS: SiqGateOptions = {
  openDb: -50,
  closeDb: -56,
  holdMs: 200,
  rangeDb: -60,
  adaptive: true,
  farFieldRejection: 65,
};

/** After a neural denoiser the floor is already low: a gentler floor with strong near-field lock */
export const POST_DENOISE_GATE_OPTIONS: SiqGateOptions = {
  openDb: -56,
  closeDb: -64,
  holdMs: 200,
  rangeDb: -60,
  adaptive: true,
  farFieldRejection: 65,
};

export const SIQ_GATE_WORKLET_SOURCE = `
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dbToLin = (db) => Math.pow(10, db / 20);
const linToDb = (lin) => 20 * Math.log10(Math.max(lin, 1e-9));

class GateBiquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  set(b0, b1, b2, a0, a1, a2) {
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  setHighPass(sr, freq, q) {
    const w0 = (2 * Math.PI * clamp(freq, 20, sr * 0.45)) / sr;
    const c = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
    this.set((1 + c) * 0.5, -(1 + c), (1 + c) * 0.5, 1 + alpha, -2 * c, 1 - alpha);
  }
  setBandPass(sr, freq, q) {
    const w0 = (2 * Math.PI * clamp(freq, 40, sr * 0.45)) / sr;
    const c = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
    this.set(alpha, 0, -alpha, 1 + alpha, -2 * c, 1 - alpha);
  }
  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

class SiqSmoothGate extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.openDb = typeof o.openDb === "number" ? o.openDb : -50;
    this.closeDb = typeof o.closeDb === "number" ? o.closeDb : this.openDb - 6;
    this.holdSamples = Math.round(((typeof o.holdMs === "number" ? o.holdMs : 200) / 1000) * sampleRate);
    this.rangeLin = dbToLin(typeof o.rangeDb === "number" ? o.rangeDb : -60);
    this.adaptive = o.adaptive !== false;
    this.farFieldPct = typeof o.farFieldRejection === "number" ? clamp(o.farFieldRejection, 0, 100) : 65;

    // 30 ms look-ahead buffer so multi-frame speech confirmation never clips word onsets
    this.laLen = Math.max(1, Math.round(sampleRate * 0.030));
    this.laBuf = new Float32Array(this.laLen);
    this.laPos = 0;

    this.voiceBand = new GateBiquad(); this.voiceBand.setBandPass(sampleRate, 520, 0.55);
    this.highBand = new GateBiquad(); this.highBand.setHighPass(sampleRate, 3500, 0.70710678);

    this.slow = 0;
    this.primaryVoiceDb = -30;
    this.voiceCalibrated = false;
    this.calibratedBlocks = 0;
    this.quietBlocks = 0;

    this.subLen = Math.max(1, Math.round((0.5 * sampleRate) / 128));
    this.subCount = 0;
    this.subMin = 0;
    this.mins = [];
    this.floorDb = null;

    this.open = false;
    this.holdLeft = 0;
    this.confirmStreak = 0;
    this.gain = this.rangeLin;

    const block = 128 / sampleRate;
    this.slowK = 1 - Math.exp(-block / 0.06);
    this.gAtk = 1 - Math.exp(-1 / (0.0035 * sampleRate));
    this.gRel = 1 - Math.exp(-1 / (0.042 * sampleRate));

    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === "config") {
        if (typeof d.openDb === "number" && Number.isFinite(d.openDb)) this.openDb = d.openDb;
        if (typeof d.closeDb === "number" && Number.isFinite(d.closeDb)) this.closeDb = d.closeDb;
        if (typeof d.farFieldRejection === "number" && Number.isFinite(d.farFieldRejection)) {
          this.farFieldPct = clamp(d.farFieldRejection, 0, 100);
          this.holdSamples = Math.round((this.farFieldPct >= 70 ? 0.18 : 0.22) * sampleRate);
        }
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const out = output[0];
    if (!input || input.length === 0 || !input[0]) {
      out.fill(0);
      return true;
    }

    const chans = input.length;
    const n = out.length;
    let sum = 0, peak = 0, vbSq = 0, hbSq = 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let c = 0; c < chans; c++) s += input[c][i];
      s /= chans;
      out[i] = s;
      sum += s * s;
      const a = s < 0 ? -s : s;
      if (a > peak) peak = a;
      const vbs = this.voiceBand.process(s);
      const hbs = this.highBand.process(s);
      vbSq += vbs * vbs;
      hbSq += hbs * hbs;
    }
    const rms = Math.sqrt(sum / n);
    const levelDb = linToDb(rms);
    this.slow += this.slowK * (rms - this.slow);
    const slowDb = linToDb(this.slow);
    const crest = peak / (rms + 1e-9);
    const voiceRatio = vbSq / (vbSq + hbSq + 1e-12);
    const isImpulsive = crest > 4.6 || voiceRatio < 0.26;

    if (this.adaptive) {
      this.subMin = this.subCount === 0 ? slowDb : Math.min(this.subMin, slowDb);
      if (++this.subCount >= this.subLen) {
        this.mins.push(this.subMin);
        if (this.mins.length > 4) this.mins.shift();
        this.subCount = 0;
      }
      const settled = this.mins.length ? Math.min(...this.mins) : null;
      this.floorDb = settled !== null ? Math.min(settled, this.subCount ? this.subMin : settled) : this.subMin;
    }
    const floor = this.floorDb === null ? -80 : this.floorDb;

    // Near-Field Primary Speaker Lock
    const ffNorm = this.farFieldPct / 100;
    const marginDb = 24 - 14 * ffNorm;
    if (!isImpulsive && voiceRatio >= 0.34 && levelDb > floor + 13 && levelDb > -35) {
      const sampleDb = clamp(levelDb, -34, -10);
      if (!this.voiceCalibrated) {
        this.primaryVoiceDb = this.calibratedBlocks === 0 ? sampleDb : this.primaryVoiceDb * 0.94 + sampleDb * 0.06;
        if (++this.calibratedBlocks >= 45) this.voiceCalibrated = true;
      } else if (sampleDb > this.primaryVoiceDb) {
        this.primaryVoiceDb += (sampleDb - this.primaryVoiceDb) * 0.005;
      } else if (sampleDb > this.primaryVoiceDb - marginDb + 2) {
        this.primaryVoiceDb += (sampleDb - this.primaryVoiceDb) * 0.0012;
      }
      this.quietBlocks = 0;
    } else {
      this.quietBlocks++;
      if (this.voiceCalibrated && this.quietBlocks > 3750 && this.primaryVoiceDb > -30) {
        this.primaryVoiceDb = Math.max(-30, this.primaryVoiceDb - 0.0004);
      }
    }

    const nearFieldOpenDb = this.farFieldPct <= 1
      ? -90
      : this.voiceCalibrated
        ? clamp(this.primaryVoiceDb - marginDb, -52, -20)
        : clamp(-54 + 16 * ffNorm, -54, -34);

    const openAt = this.adaptive
      ? Math.max(this.openDb, floor + 9, nearFieldOpenDb)
      : Math.max(this.openDb, nearFieldOpenDb);
    const closeAt = Math.max(this.closeDb, openAt - 5);
    const confirmBlocks = this.farFieldPct >= 55 ? 9 : 6;

    if (this.open) {
      if (!isImpulsive && (levelDb >= closeAt || slowDb >= closeAt)) {
        this.holdLeft = this.holdSamples;
      } else {
        this.holdLeft -= n;
        if (this.holdLeft <= 0) {
          this.open = false;
          this.confirmStreak = 0;
        }
      }
    } else if (!isImpulsive && voiceRatio >= 0.30 && levelDb >= openAt) {
      if (++this.confirmStreak >= confirmBlocks) {
        this.open = true;
        this.holdLeft = this.holdSamples;
      }
    } else {
      this.confirmStreak = 0;
    }

    const target = this.open ? 1 : this.rangeLin;
    const k = target > this.gain ? this.gAtk : this.gRel;
    let g = this.gain;
    const laBuf = this.laBuf, laLen = this.laLen;
    for (let i = 0; i < n; i++) {
      g += k * (target - g);
      const delayed = laBuf[this.laPos];
      laBuf[this.laPos] = out[i];
      if (++this.laPos >= laLen) this.laPos = 0;
      out[i] = (!this.open && g <= 0.0012) ? 0 : delayed * g;
    }
    this.gain = g;
    for (let c = 1; c < output.length; c++) output[c].set(out);
    return true;
  }
}

registerProcessor("${SIQ_GATE_PROCESSOR_ID}", SiqSmoothGate);
`;
