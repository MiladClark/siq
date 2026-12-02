/**
 * SIQ smooth voice gate (AudioWorklet source, loaded as a Blob module).
 *
 * A level gate that never clicks: the detector follows the block RMS with its own
 * attack/release. The room floor is the minimum level over the last ~2 s
 * (minimum statistics, so it settles within two seconds and follows a room that
 * gets louder). The gate opens 8 dB over that floor (never below `openDb`),
 * closes once the level stays under floor + 4 dB (never below `closeDb`) for
 * `holdMs`, and the output gain glides between 0 dB and `rangeDb` with a fast
 * attack and a slow release, sample by sample. `rangeDb` keeps a little room tone
 * instead of dead silence, which sounds far more natural on the other end.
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
}

export const DEFAULT_GATE_OPTIONS: SiqGateOptions = {
  openDb: -50,
  closeDb: -56,
  holdMs: 200,
  rangeDb: -40,
  adaptive: true,
};

/** After a neural denoiser the floor is already low: a gentler, fixed gate */
export const POST_DENOISE_GATE_OPTIONS: SiqGateOptions = {
  openDb: -62,
  closeDb: -70,
  holdMs: 240,
  rangeDb: -30,
  adaptive: true,
};

export const SIQ_GATE_WORKLET_SOURCE = `
const dbToLin = (db) => Math.pow(10, db / 20);
const linToDb = (lin) => 20 * Math.log10(Math.max(lin, 1e-9));

class SiqSmoothGate extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.openDb = typeof o.openDb === "number" ? o.openDb : -50;
    this.closeDb = typeof o.closeDb === "number" ? o.closeDb : this.openDb - 6;
    this.holdSamples = Math.round(((typeof o.holdMs === "number" ? o.holdMs : 200) / 1000) * sampleRate);
    this.rangeLin = dbToLin(typeof o.rangeDb === "number" ? o.rangeDb : -40);
    this.adaptive = o.adaptive !== false;

    this.env = 0;
    // slow, symmetric 60 ms level: closes the gate and feeds the floor estimate,
    // so short spikes in a denoiser's residual neither hold the gate open nor drag the floor
    this.slow = 0;
    // recent voice loudness: jumps up with speech, sinks 1.5 dB/s in silence
    this.voiceDb = -120;
    // minimum statistics: 4 sub-windows of 0.5 s, floor = min over them
    this.subLen = Math.max(1, Math.round((0.5 * sampleRate) / 128));
    this.subCount = 0;
    this.subMin = 0;
    this.mins = [];
    this.floorDb = null;
    this.open = false;
    this.holdLeft = 0;
    this.gain = this.rangeLin;

    const block = 128 / sampleRate;
    // detector envelope: 4 ms rise, 60 ms fall (per 128-sample block)
    this.envAtk = 1 - Math.exp(-block / 0.004);
    this.envRel = 1 - Math.exp(-block / 0.06);
    this.slowK = 1 - Math.exp(-block / 0.06);
    this.voiceDecay = 1.5 * block;
    // output gain glide: 3 ms open, 90 ms close (per sample)
    this.gAtk = 1 - Math.exp(-1 / (0.003 * sampleRate));
    this.gRel = 1 - Math.exp(-1 / (0.09 * sampleRate));
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === "config") {
        if (typeof d.openDb === "number") this.openDb = d.openDb;
        if (typeof d.closeDb === "number") this.closeDb = d.closeDb;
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

    // mono mix of every input channel
    const chans = input.length;
    const n = out.length;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let c = 0; c < chans; c++) s += input[c][i];
      s /= chans;
      out[i] = s;
      sum += s * s;
    }
    const rms = Math.sqrt(sum / n);
    this.env += (rms > this.env ? this.envAtk : this.envRel) * (rms - this.env);
    const levelDb = linToDb(this.env);
    this.slow += this.slowK * (rms - this.slow);
    const slowDb = linToDb(this.slow);

    if (this.adaptive) {
      this.subMin = this.subCount === 0 ? slowDb : Math.min(this.subMin, slowDb);
      if (++this.subCount >= this.subLen) {
        this.mins.push(this.subMin);
        if (this.mins.length > 4) this.mins.shift();
        this.subCount = 0;
      }
      const settled = this.mins.length ? Math.min(...this.mins) : null;
      // until the first window completes, use the quietest level seen so far
      this.floorDb = settled !== null ? Math.min(settled, this.subCount ? this.subMin : settled) : this.subMin;
    }
    const floor = this.floorDb === null ? -90 : this.floorDb;
    this.voiceDb = slowDb > this.voiceDb ? slowDb : this.voiceDb - this.voiceDecay;
    // once a voice stands well clear of the floor, residual noise far under it
    // (a denoiser's leftover bursts) must not reopen the gate
    const voiceRef = this.voiceDb > floor + 20 ? this.voiceDb - 24 : -120;
    const openAt = this.adaptive ? Math.max(this.openDb, floor + 8, voiceRef) : this.openDb;
    const closeAt = this.adaptive ? Math.max(this.closeDb, floor + 4, voiceRef - 6) : this.closeDb;

    if (levelDb >= openAt) {
      this.open = true;
      this.holdLeft = this.holdSamples;
    } else if (this.open && slowDb < closeAt) {
      this.holdLeft -= n;
      if (this.holdLeft <= 0) this.open = false;
    }

    const target = this.open ? 1 : this.rangeLin;
    const k = target > this.gain ? this.gAtk : this.gRel;
    let g = this.gain;
    for (let i = 0; i < n; i++) {
      g += k * (target - g);
      out[i] *= g;
    }
    this.gain = g;
    for (let c = 1; c < output.length; c++) output[c].set(out);
    return true;
  }
}

registerProcessor("${SIQ_GATE_PROCESSOR_ID}", SiqSmoothGate);
`;
