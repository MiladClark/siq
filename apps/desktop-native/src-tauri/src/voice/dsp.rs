use std::f64::consts::PI;
use std::time::Instant;

use livekit::webrtc::native::apm::AudioProcessingModule;

#[cfg(windows)]
use crate::voice::df3::NativeDeepFilter3;
#[cfg(windows)]
use crate::voice::rnnoise::NativeRnnoise;
use crate::voice::types::{NativeEngineAudioConfig, NativeSiqDspConfig, NativeTelemetry};

pub const SAMPLE_RATE: u32 = 48_000;
pub const FRAME_SAMPLES: usize = 480; // 10 ms at 48 kHz

#[inline]
fn clamp_f64(v: f64, lo: f64, hi: f64) -> f64 {
    if v < lo {
        lo
    } else if v > hi {
        hi
    } else {
        v
    }
}

#[inline]
fn lin_to_db(v: f64) -> f64 {
    20.0 * (if v > 1e-9 { v } else { 1e-9 }).log10()
}

#[inline]
fn db_to_lin(db: f64) -> f64 {
    10.0_f64.powf(db / 20.0)
}

#[inline]
fn coef(sr: f64, sec: f64) -> f64 {
    1.0 - (-1.0 / (sr * sec)).exp()
}

/// Exact same perceptual volume curve as `packages/shared/src/lib/audio-playback.ts`.
#[inline]
pub fn volume_to_gain(volume: f32) -> f32 {
    if !(volume > 0.0) || !volume.is_finite() {
        return 0.0;
    }
    let v = (volume as f64).min(2.5);
    let db = if v <= 1.0 {
        6.0 + 40.0 * v.log10()
    } else {
        6.0 + 12.0 * (v - 1.0)
    };
    10.0_f64.powf(db / 20.0) as f32
}

/// RBJ biquad, Direct Form II Transposed.
struct Biquad {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
    bypass: bool,
}

impl Biquad {
    fn new() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            z1: 0.0,
            z2: 0.0,
            bypass: true,
        }
    }

    fn set_bypass(&mut self) {
        self.b0 = 1.0;
        self.b1 = 0.0;
        self.b2 = 0.0;
        self.a1 = 0.0;
        self.a2 = 0.0;
        self.bypass = true;
    }

    fn set(&mut self, b0: f64, b1: f64, b2: f64, a0: f64, a1: f64, a2: f64) {
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
        self.bypass = false;
    }

    fn set_high_pass(&mut self, sr: f64, freq: f64, q: f64) {
        let w0 = (2.0 * PI * clamp_f64(freq, 10.0, sr * 0.45)) / sr;
        let c = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        self.set(
            (1.0 + c) * 0.5,
            -(1.0 + c),
            (1.0 + c) * 0.5,
            1.0 + alpha,
            -2.0 * c,
            1.0 - alpha,
        );
    }

    fn set_band_pass(&mut self, sr: f64, freq: f64, q: f64) {
        let w0 = (2.0 * PI * clamp_f64(freq, 40.0, sr * 0.45)) / sr;
        let c = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        self.set(alpha, 0.0, -alpha, 1.0 + alpha, -2.0 * c, 1.0 - alpha);
    }

    fn set_peaking(&mut self, sr: f64, freq: f64, q: f64, gain_db: f64) {
        if gain_db.abs() < 0.05 {
            self.set_bypass();
            return;
        }
        let a = 10.0_f64.powf(gain_db / 40.0);
        let w0 = (2.0 * PI * clamp_f64(freq, 20.0, sr * 0.45)) / sr;
        let c = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        self.set(
            1.0 + alpha * a,
            -2.0 * c,
            1.0 - alpha * a,
            1.0 + alpha / a,
            -2.0 * c,
            1.0 - alpha / a,
        );
    }

    fn set_high_shelf(&mut self, sr: f64, freq: f64, slope: f64, gain_db: f64) {
        if gain_db.abs() < 0.05 {
            self.set_bypass();
            return;
        }
        let a = 10.0_f64.powf(gain_db / 40.0);
        let w0 = (2.0 * PI * clamp_f64(freq, 100.0, sr * 0.45)) / sr;
        let c = w0.cos();
        let s = w0.sin();
        let alpha = (s / 2.0) * ((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0).max(0.0).sqrt();
        let k = 2.0 * a.sqrt() * alpha;
        self.set(
            a * ((a + 1.0) + (a - 1.0) * c + k),
            -2.0 * a * ((a - 1.0) + (a + 1.0) * c),
            a * ((a + 1.0) + (a - 1.0) * c - k),
            (a + 1.0) - (a - 1.0) * c + k,
            2.0 * ((a - 1.0) - (a + 1.0) * c),
            (a + 1.0) - (a - 1.0) * c - k,
        );
    }

    #[inline]
    fn process(&mut self, x: f64) -> f64 {
        if self.bypass {
            return x;
        }
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

struct Fft {
    n: usize,
    cos: Vec<f64>,
    sin: Vec<f64>,
    rev: Vec<usize>,
}

impl Fft {
    fn new(n: usize) -> Self {
        let half = n >> 1;
        let mut cos = vec![0.0; half];
        let mut sin = vec![0.0; half];
        for i in 0..half {
            let ang = (2.0 * PI * i as f64) / n as f64;
            cos[i] = ang.cos();
            sin[i] = ang.sin();
        }
        let bits = (n as f64).log2().round() as u32;
        let mut rev = vec![0usize; n];
        for i in 0..n {
            let mut r = 0usize;
            let mut x = i;
            for _ in 0..bits {
                r = (r << 1) | (x & 1);
                x >>= 1;
            }
            rev[i] = r;
        }
        Self { n, cos, sin, rev }
    }

    fn transform(&self, re: &mut [f64], im: &mut [f64], inverse: bool) {
        let n = self.n;
        for i in 0..n {
            let j = self.rev[i];
            if j > i {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let sgn = if inverse { 1.0 } else { -1.0 };
        let mut size = 2;
        while size <= n {
            let half = size >> 1;
            let step = n / size;
            let mut start = 0;
            while start < n {
                let mut k = 0;
                for j in 0..half {
                    let a = start + j;
                    let b = a + half;
                    let wr = self.cos[k];
                    let wi = sgn * self.sin[k];
                    let tr = re[b] * wr - im[b] * wi;
                    let ti = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - tr;
                    im[b] = im[a] - ti;
                    re[a] += tr;
                    im[a] += ti;
                    k += step;
                }
                start += size;
            }
            size <<= 1;
        }
    }
}

struct RealFft {
    m: usize,
    fft: Fft,
    zr: Vec<f64>,
    zi: Vec<f64>,
    wr: Vec<f64>,
    wi: Vec<f64>,
}

impl RealFft {
    fn new(n: usize) -> Self {
        let m = n >> 1;
        let mut wr = vec![0.0; m + 1];
        let mut wi = vec![0.0; m + 1];
        for k in 0..=m {
            let ang = (2.0 * PI * k as f64) / n as f64;
            wr[k] = ang.cos();
            wi[k] = -ang.sin();
        }
        Self {
            m,
            fft: Fft::new(m),
            zr: vec![0.0; m],
            zi: vec![0.0; m],
            wr,
            wi,
        }
    }

    fn forward(&mut self, x: &[f64], re: &mut [f64], im: &mut [f64]) {
        let m = self.m;
        for i in 0..m {
            self.zr[i] = x[2 * i];
            self.zi[i] = x[2 * i + 1];
        }
        self.fft.transform(&mut self.zr, &mut self.zi, false);
        for k in 0..=m {
            let k1 = if k == m { 0 } else { k };
            let k2 = if k == 0 || k == m { 0 } else { m - k };
            let ar = self.zr[k1];
            let ai = self.zi[k1];
            let br = self.zr[k2];
            let bi = -self.zi[k2];
            let fer = 0.5 * (ar + br);
            let fei = 0.5 * (ai + bi);
            let fr = 0.5 * (ai - bi);
            let fi = -0.5 * (ar - br);
            re[k] = fer + self.wr[k] * fr - self.wi[k] * fi;
            im[k] = fei + self.wr[k] * fi + self.wi[k] * fr;
        }
    }

    fn inverse(&mut self, re: &[f64], im: &[f64], x: &mut [f64]) {
        let m = self.m;
        for k in 0..m {
            let ar = re[k];
            let ai = im[k];
            let br = re[m - k];
            let bi = -im[m - k];
            let fer = 0.5 * (ar + br);
            let fei = 0.5 * (ai + bi);
            let dr = 0.5 * (ar - br);
            let di = 0.5 * (ai - bi);
            let cr = self.wr[k];
            let ci = -self.wi[k];
            let fr = dr * cr - di * ci;
            let fi = dr * ci + di * cr;
            self.zr[k] = fer - fi;
            self.zi[k] = fei + fr;
        }
        self.fft.transform(&mut self.zr, &mut self.zi, true);
        let inv = 1.0 / m as f64;
        for i in 0..m {
            x[2 * i] = self.zr[i] * inv;
            x[2 * i + 1] = self.zi[i] * inv;
        }
    }
}

/// Native Rust port of SIQ Spectral Denoiser (1024-pt STFT, hop 128, MCRA + decision-directed Wiener).
struct SpectralDenoiser {
    n: usize,
    h: usize,
    b: usize,
    fft: RealFft,
    win: Vec<f64>,
    frame: Vec<f64>,
    td: Vec<f64>,
    ola: Vec<f64>,
    re: Vec<f64>,
    im: Vec<f64>,
    s: Vec<f64>,
    s_min: Vec<f64>,
    s_tmp: Vec<f64>,
    noise: Vec<f64>,
    p: Vec<f64>,
    g: Vec<f64>,
    gs: Vec<f64>,
    gsm: Vec<f64>,
    post: Vec<f64>,
    q_ratio: f64,
    frames: u64,
    a_s: f64,
    a_d: f64,
    a_p: f64,
    a_guard: f64,
    min_window: u64,
    a_dd: f64,
    v_lo: usize,
    v_hi: usize,
    vad: f64,
    vad_up: f64,
    vad_down: f64,
    g_min: f64,
    in_buf: Vec<f64>,
    out_buf: Vec<f64>,
    idx: usize,
}

impl SpectralDenoiser {
    fn new(sr: f64) -> Self {
        let n = 1024usize;
        let h = 128usize;
        let b = n / 2 + 1;
        let mut win = vec![0.0; n];
        for i in 0..n {
            win[i] = (0.5 - 0.5 * ((2.0 * PI * i as f64) / n as f64).cos()).sqrt();
        }
        let hop = h as f64 / sr;
        let bin_hz = sr / n as f64;
        let v_lo = ((240.0 / bin_hz).round() as usize).max(2);
        let v_hi = ((3800.0 / bin_hz).round() as usize).min(b - 2);
        let mut me = Self {
            n,
            h,
            b,
            fft: RealFft::new(n),
            win,
            frame: vec![0.0; n],
            td: vec![0.0; n],
            ola: vec![0.0; n],
            re: vec![0.0; b],
            im: vec![0.0; b],
            s: vec![0.0; b],
            s_min: vec![0.0; b],
            s_tmp: vec![0.0; b],
            noise: vec![0.0; b],
            p: vec![0.0; b],
            g: vec![1.0; b],
            gs: vec![1.0; b],
            gsm: vec![1.0; b],
            post: vec![1.0; b],
            q_ratio: 0.3 / 0.7,
            frames: 0,
            a_s: (-hop / 0.025).exp(),
            a_d: (-hop / 0.25).exp(),
            a_p: (-hop / 0.015).exp(),
            a_guard: (-hop / 1.5).exp(),
            min_window: ((0.8 / hop).round() as u64).max(32),
            a_dd: 0.975,
            v_lo,
            v_hi,
            vad: 0.0,
            vad_up: 1.0 - (-hop / 0.008).exp(),
            vad_down: 1.0 - (-hop / 0.08).exp(),
            g_min: db_to_lin(-(6.0 + 18.0 * 0.78)),
            in_buf: vec![0.0; h],
            out_buf: vec![0.0; h],
            idx: 0,
        };
        me.set_strength(0.78);
        me
    }

    fn set_strength(&mut self, s: f64) {
        self.g_min = db_to_lin(-(6.0 + 18.0 * clamp_f64(s, 0.0, 1.0)));
    }

    fn reset_delay(&mut self) {
        self.frame.fill(0.0);
        self.ola.fill(0.0);
        self.out_buf.fill(0.0);
    }

    fn process_hop(&mut self) {
        let n = self.n;
        let h = self.h;
        let b = self.b;

        self.frame.copy_within(h..n, 0);
        for i in 0..h {
            self.frame[n - h + i] = self.in_buf[i];
        }
        for i in 0..n {
            self.td[i] = self.frame[i] * self.win[i];
        }
        self.fft.forward(&self.td, &mut self.re, &mut self.im);

        let reset_min = self.frames > 0 && (self.frames % self.min_window) == 0;
        self.frames += 1;
        let warm = self.frames < 48;
        let warm_a = if warm {
            1.0 - 1.0 / self.frames as f64
        } else {
            0.0
        };
        let g_min = self.g_min;
        let mut presence = 0.0;

        for k in 0..b {
            let p_k = self.re[k] * self.re[k] + self.im[k] * self.im[k] + 1e-14;
            let sk = self.a_s * self.s[k] + (1.0 - self.a_s) * p_k;
            self.s[k] = sk;
            if self.frames == 1 {
                self.s_min[k] = sk;
                self.s_tmp[k] = sk;
                self.noise[k] = p_k;
            } else if reset_min {
                self.s_min[k] = if self.s_tmp[k] < sk { self.s_tmp[k] } else { sk };
                self.s_tmp[k] = sk;
            } else {
                if sk < self.s_min[k] {
                    self.s_min[k] = sk;
                }
                if sk < self.s_tmp[k] {
                    self.s_tmp[k] = sk;
                }
            }
            let ind = if sk > 5.0 * self.s_min[k] { 1.0 } else { 0.0 };
            self.p[k] = self.a_p * self.p[k] + (1.0 - self.a_p) * ind;
            let mut ad = self.a_d + (1.0 - self.a_d) * self.p[k];
            if p_k > 9.0 * self.noise[k] && ad < self.a_guard {
                ad = self.a_guard;
            }
            if warm && warm_a < ad {
                ad = warm_a;
            }
            self.noise[k] = ad * self.noise[k] + (1.0 - ad) * p_k;

            let gamma_k = p_k / (self.noise[k] + 1e-14);
            let mut xi = self.a_dd * self.g[k] * self.g[k] * self.post[k]
                + (1.0 - self.a_dd) * if gamma_k > 1.0 { gamma_k - 1.0 } else { 0.0 };
            if xi < 0.003 {
                xi = 0.003;
            }
            self.post[k] = gamma_k.min(1000.0);
            let gw = xi / (1.0 + xi);
            self.g[k] = gw;
            let v = gw * gamma_k;
            let p_sp = if v > 50.0 {
                1.0
            } else {
                1.0 / (1.0 + self.q_ratio * (1.0 + xi) * (-v).exp())
            };
            let g = p_sp * gw + (1.0 - p_sp) * g_min;
            self.gs[k] = if g > g_min { g } else { g_min };
            if k >= self.v_lo && k <= self.v_hi {
                presence += self.p[k];
            }
        }

        for k in 0..b {
            let g = self.gs[k];
            let sm = if g > self.gsm[k] {
                g
            } else {
                0.75 * self.gsm[k] + 0.25 * g
            };
            self.gsm[k] = sm;
            self.re[k] *= sm;
            self.im[k] *= sm;
        }
        self.fft.inverse(&self.re, &self.im, &mut self.td);

        for i in 0..n {
            self.ola[i] += self.td[i] * self.win[i] * 0.25;
        }
        self.out_buf.copy_from_slice(&self.ola[..h]);
        self.ola.copy_within(h..n, 0);
        for v in &mut self.ola[n - h..n] {
            *v = 0.0;
        }

        let mean_presence = presence / (self.v_hi - self.v_lo + 1) as f64;
        let target = clamp_f64((mean_presence - 0.12) * 3.5, 0.0, 1.0);
        let c = if target > self.vad {
            self.vad_up
        } else {
            self.vad_down
        };
        self.vad += (target - self.vad) * c;
    }

    fn process_block(&mut self, input: &[f64], output: &mut [f64]) {
        for i in 0..input.len() {
            output[i] = self.out_buf[self.idx];
            self.in_buf[self.idx] = input[i];
            self.idx += 1;
            if self.idx == self.h {
                self.process_hop();
                self.idx = 0;
            }
        }
    }
}

struct StudioMasteringChain {
    sr: f64,
    voice_tone: String,
    de_esser_enabled: bool,
    compressor_enabled: bool,
    agc_enabled: bool,
    eq_low: Biquad,
    eq_mid: Biquad,
    eq_high: Biquad,
    sib: Biquad,
    sib_env: f64,
    body_env: f64,
    de_ess_gain: f64,
    comp_env: f64,
    comp_gain: f64,
    makeup: f64,
    sib_attack: f64,
    sib_release: f64,
    env_attack: f64,
    env_release: f64,
    gain_attack: f64,
    gain_release: f64,
    makeup_smooth: f64,
    agc_pow: f64,
    agc_gain: f64,
    agc_pow_c: f64,
    agc_up: f64,
    agc_down: f64,
    lim_la: usize,
    lim_buf: Vec<f64>,
    lim_pos: usize,
    lim_ceil: f64,
    lim_target: f64,
    lim_gain: f64,
    lim_hold: usize,
    lim_attack: f64,
    lim_release: f64,
}

impl StudioMasteringChain {
    fn new(sr: f64) -> Self {
        let mut sib = Biquad::new();
        sib.set_band_pass(sr, 6800.0, 1.35);
        let lim_la = ((sr * 0.001).round() as usize).max(1);
        let mut me = Self {
            sr,
            voice_tone: "clarity".to_string(),
            de_esser_enabled: true,
            compressor_enabled: true,
            agc_enabled: true,
            eq_low: Biquad::new(),
            eq_mid: Biquad::new(),
            eq_high: Biquad::new(),
            sib,
            sib_env: 1e-4,
            body_env: 1e-4,
            de_ess_gain: 1.0,
            comp_env: 1e-4,
            comp_gain: 1.0,
            makeup: 1.0,
            sib_attack: coef(sr, 0.002),
            sib_release: coef(sr, 0.035),
            env_attack: coef(sr, 0.006),
            env_release: coef(sr, 0.11),
            gain_attack: coef(sr, 0.008),
            gain_release: coef(sr, 0.095),
            makeup_smooth: coef(sr, 0.25),
            agc_pow: 0.0093,
            agc_gain: 1.0,
            agc_pow_c: coef(sr, 0.4),
            agc_up: coef(sr, 2.0),
            agc_down: coef(sr, 0.3),
            lim_la,
            lim_buf: vec![0.0; lim_la],
            lim_pos: 0,
            lim_ceil: 0.891,
            lim_target: 1.0,
            lim_gain: 1.0,
            lim_hold: 0,
            lim_attack: coef(sr, 0.0003),
            lim_release: coef(sr, 0.08),
        };
        me.configure_tone_eq();
        me
    }

    fn apply_config(&mut self, cfg: &NativeSiqDspConfig, polish_enabled: bool, agc_enabled: bool) {
        let target_tone = if polish_enabled {
            cfg.voice_tone.as_str()
        } else {
            "natural"
        };
        if target_tone != self.voice_tone {
            self.voice_tone = target_tone.to_string();
            self.configure_tone_eq();
        }
        self.de_esser_enabled = polish_enabled && cfg.de_esser;
        self.compressor_enabled = polish_enabled && cfg.compressor;
        self.agc_enabled = polish_enabled && agc_enabled;
    }

    fn configure_tone_eq(&mut self) {
        let sr = self.sr;
        match self.voice_tone.as_str() {
            "clarity" => {
                self.eq_low.set_peaking(sr, 280.0, 1.1, -2.0);
                self.eq_mid.set_peaking(sr, 3200.0, 1.0, 2.5);
                self.eq_high.set_high_shelf(sr, 9500.0, 0.7, -1.0);
            }
            "warm" => {
                self.eq_low.set_peaking(sr, 165.0, 0.9, 2.4);
                self.eq_mid.set_peaking(sr, 420.0, 1.2, -1.5);
                self.eq_high.set_peaking(sr, 3500.0, 1.0, 1.7);
            }
            "crisp" => {
                self.eq_low.set_peaking(sr, 250.0, 1.0, -3.2);
                self.eq_mid.set_peaking(sr, 2900.0, 1.1, 3.2);
                self.eq_high.set_high_shelf(sr, 8000.0, 0.7, -2.2);
            }
            _ => {
                self.eq_low.set_bypass();
                self.eq_mid.set_bypass();
                self.eq_high.set_bypass();
            }
        }
    }

    #[inline]
    fn process_sample(&mut self, x: f64, speech_active: bool) -> f64 {
        let mut y = x;
        y = self.eq_low.process(y);
        y = self.eq_mid.process(y);
        y = self.eq_high.process(y);

        if self.de_esser_enabled {
            let s = self.sib.process(y);
            let a_s = s.abs();
            let a_b = y.abs();
            self.sib_env += (a_s - self.sib_env)
                * if a_s > self.sib_env {
                    self.sib_attack
                } else {
                    self.sib_release
                };
            self.body_env += (a_b - self.body_env)
                * if a_b > self.body_env {
                    self.sib_attack
                } else {
                    self.sib_release
                };
            let mut target = 1.0;
            let ref_env = self.body_env * 0.34;
            if self.sib_env > 0.016 && self.sib_env > ref_env {
                let excess = clamp_f64(lin_to_db(self.sib_env / (ref_env + 1e-9)), 0.0, 14.0);
                target = db_to_lin(-(excess * 0.55).min(7.0));
            }
            self.de_ess_gain += (target - self.de_ess_gain)
                * if target < self.de_ess_gain {
                    self.sib_attack
                } else {
                    self.sib_release
                };
            y -= s * (1.0 - self.de_ess_gain);
        }

        if self.agc_enabled {
            if speech_active {
                self.agc_pow += (y * y - self.agc_pow) * self.agc_pow_c;
            }
            // Cap AGC boost at +7.6 dB (2.4x) instead of +15 dB (5.6x) so quiet room/distant
            // speech is never violently dragged up to full volume.
            let tgt = clamp_f64(0.0965 / (self.agc_pow + 1e-12).sqrt(), 0.5, 2.4);
            self.agc_gain += (tgt - self.agc_gain)
                * if tgt > self.agc_gain {
                    self.agc_up
                } else {
                    self.agc_down
                };
            y *= self.agc_gain;
        }

        if self.compressor_enabled {
            let a = y.abs();
            self.comp_env += (a - self.comp_env)
                * if a > self.comp_env {
                    self.env_attack
                } else {
                    self.env_release
                };
            let env_db = lin_to_db(self.comp_env);
            let t = -14.0;
            let k = 6.0;
            let r = 3.0;
            let red = if env_db > t - k / 2.0 {
                if env_db < t + k / 2.0 {
                    let d = env_db - (t - k / 2.0);
                    ((1.0 - 1.0 / r) * d * d) / (2.0 * k)
                } else {
                    (env_db - t) * (1.0 - 1.0 / r)
                }
            } else {
                0.0
            };
            let tg = if red > 0.01 { db_to_lin(-red) } else { 1.0 };
            self.comp_gain += (tg - self.comp_gain)
                * if tg < self.comp_gain {
                    self.gain_attack
                } else {
                    self.gain_release
                };
            let mk = db_to_lin(clamp_f64(1.0 + red * 0.3, 0.0, 3.0));
            self.makeup += (mk - self.makeup) * self.makeup_smooth;
            y *= self.comp_gain * self.makeup;
        }

        // Brick-wall look-ahead peak limiter (-1 dBFS ceiling)
        let ay = y.abs();
        let need = if ay > self.lim_ceil {
            self.lim_ceil / ay
        } else {
            1.0
        };
        if need < self.lim_target {
            self.lim_target = need;
            self.lim_hold = self.lim_la + 48;
        } else if self.lim_hold > 0 {
            self.lim_hold -= 1;
        } else {
            self.lim_target += (1.0 - self.lim_target) * self.lim_release;
        }
        self.lim_gain += (self.lim_target - self.lim_gain)
            * if self.lim_target < self.lim_gain {
                self.lim_attack
            } else {
                1.0
            };
        let delayed = self.lim_buf[self.lim_pos];
        self.lim_buf[self.lim_pos] = y;
        self.lim_pos += 1;
        if self.lim_pos >= self.lim_la {
            self.lim_pos = 0;
        }
        let out = delayed * self.lim_gain;
        clamp_f64(out, -0.98, 0.98)
    }
}

/// Maps SIQ suppression strength (0..100%) to native DeepFilterNet 3 attenuation limit (dB).
/// Unlike the old browser cap (27 dB at 78%), native DF3 scales smoothly up to full 100 dB
/// suppression so mechanical keyboards, claps, and room noise are aggressively eliminated.
fn suppression_to_df3_atten_db(supp_0_1: f64) -> f32 {
    let s = clamp_f64(supp_0_1, 0.0, 1.0);
    if s <= 0.005 {
        0.0
    } else if s >= 0.88 {
        100.0
    } else {
        // 0.45 -> 30 dB, 0.78 -> 66 dB, 0.88+ -> 100 dB
        (8.0 + 78.0 * s.powf(1.35)).clamp(8.0, 100.0) as f32
    }
}

fn suppression_to_df3_pf_beta(supp_0_1: f64) -> f32 {
    let s = clamp_f64(supp_0_1, 0.0, 1.0);
    (0.012 + 0.033 * s).clamp(0.0, 0.045) as f32
}

fn normalize_native_mode(raw: &str) -> &'static str {
    match raw {
        "siq" | "krisp" => "siq",
        "dfn3" => "dfn3",
        "rnnoise-gate" => "rnnoise-gate",
        "rnnoise" | "gtcrn" | "speex" => "rnnoise",
        "gate" => "gate",
        "standard" => "standard",
        "off" => "off",
        _ => "siq",
    }
}

/// Complete native Rust voice DSP processor operating on 10 ms (480-sample) 48 kHz mono frames.
/// Combines:
///  1. Front-end Gain + HPF + WebRTC APM AEC3
///  2. REAL Native Neural Denoisers (DeepFilterNet 3 48kHz DLL + Xiph RNNoise v0.2 AVX2)
///  3. Discord-grade Anti-Transient Neural VAD + Near-Field Primary Speaker Lock Gate (30ms look-ahead)
///  4. Smart Speech-Gated Studio Mastering (capped AGC + EQ + De-esser + Compressor + Limiter)
pub struct NativeVoiceDsp {
    sr: f64,
    mode: String,
    ai_engine: String,
    aec_enabled: bool,
    agc_enabled: bool,
    apm_ns_enabled: bool,
    apm_agc_enabled: bool,
    apm: AudioProcessingModule,

    // Real native neural engines
    #[cfg(windows)]
    df3: Option<NativeDeepFilter3>,
    #[cfg(windows)]
    df3_failed: bool,
    #[cfg(windows)]
    rnnoise: Option<NativeRnnoise>,
    #[cfg(windows)]
    rnnoise_failed: bool,

    gain_target: f64,
    gain: f64,
    gain_coef: f64,
    hpf: Biquad,
    hpf_hz: i32,

    // Voice-band (120..1800 Hz) vs High-band (3500 Hz+) transient/click analyzers
    voice_band: Biquad,
    high_band: Biquad,

    supp: f64,
    far_field_pct: f64,
    spectral: SpectralDenoiser,
    master: StudioMasteringChain,

    // 30 ms look-ahead buffer (1440 samples @ 48 kHz) so multi-frame neural confirmation
    // NEVER clips the first syllable of speech while blocking 100% of sharp clicks/claps!
    la_len: usize,
    la_buf: Vec<f64>,
    la_pos: usize,
    auto_gate: bool,
    gate_enabled: bool,
    gate_threshold_db: f64,
    gate_open: bool,
    gate_gain: f64,
    gate_hold_frames: u32,
    gate_hold_max_frames: u32,
    speech_confirm_streak: u32,
    gate_open_coef: f64,
    gate_close_coef: f64,

    // Adaptive room floors & Near-Field Primary Speaker Loudness Lock
    clean_floor: f64,
    dry_floor: f64,
    wet_pow: f64,
    dry_pow: f64,
    pow_smooth: f64,
    floor_down: f64,
    floor_up: f64,
    primary_voice_db: f64,
    voice_calibrated: bool,
    calibrated_speech_frames: u32,
    quiet_frames_since_voice: u32,
    last_neural_vad: f32,

    bypassed: bool,
    bypass_mix: f64,
    bypass_coef: f64,
    was_muted: bool,

    // Scratch buffers (zero allocation per frame)
    apm_pcm: Vec<i16>,
    pre_buf: [f64; FRAME_SAMPLES],
    aec_buf: [f64; FRAME_SAMPLES],
    wet_buf: [f64; FRAME_SAMPLES],

    // Telemetry accumulators (emitted at 20 Hz = every 5 frames of 10 ms)
    m_frames: u32,
    m_dry: f64,
    m_wet: f64,
    m_out: f64,
    m_n: usize,
    m_min_gate: f64,
    m_infer_us: u64,
}

#[allow(dead_code)]
pub fn prewarm_native_ai_models() {
    #[cfg(windows)]
    {
        NativeRnnoise::prewarm();
        NativeDeepFilter3::prewarm();
    }
}

impl NativeVoiceDsp {
    pub fn new(config: &NativeEngineAudioConfig) -> Self {
        let sr = SAMPLE_RATE as f64;
        // 30 ms look-ahead (3 frames of 10 ms) completely covers 2-3 frame neural confirmation
        let la_len = FRAME_SAMPLES * 3;
        let block_sec = FRAME_SAMPLES as f64 / sr;
        let apm = AudioProcessingModule::new(config.echo_cancellation, false, true, false);
        let mut voice_band = Biquad::new();
        voice_band.set_band_pass(sr, 520.0, 0.55);
        let mut high_band = Biquad::new();
        high_band.set_high_pass(sr, 3500.0, 0.70710678);

        let mut dsp = Self {
            sr,
            mode: String::new(),
            ai_engine: "ultra".to_string(),
            aec_enabled: config.echo_cancellation,
            agc_enabled: config.auto_gain_control,
            apm_ns_enabled: false,
            apm_agc_enabled: false,
            apm,
            #[cfg(windows)]
            df3: None,
            #[cfg(windows)]
            df3_failed: false,
            #[cfg(windows)]
            rnnoise: None,
            #[cfg(windows)]
            rnnoise_failed: false,
            gain_target: 1.0,
            gain: 1.0,
            gain_coef: coef(sr, 0.015),
            hpf: Biquad::new(),
            hpf_hz: -1,
            voice_band,
            high_band,
            supp: 0.78,
            far_field_pct: 65.0,
            spectral: SpectralDenoiser::new(sr),
            master: StudioMasteringChain::new(sr),
            la_len,
            la_buf: vec![0.0; la_len],
            la_pos: 0,
            auto_gate: true,
            gate_enabled: true,
            gate_threshold_db: -48.0,
            gate_open: false,
            gate_gain: 0.0008,
            gate_hold_frames: 0,
            gate_hold_max_frames: 20, // 200 ms hold
            speech_confirm_streak: 0,
            gate_open_coef: coef(sr, 0.0035),
            gate_close_coef: coef(sr, 0.042),
            clean_floor: 2.5e-4,
            dry_floor: 1.5e-3,
            wet_pow: 1e-7,
            dry_pow: 4e-6,
            pow_smooth: 1.0 - (-block_sec / 0.06).exp(),
            floor_down: 1.0 - (-block_sec / 0.15).exp(),
            floor_up: 1.0 - (-block_sec / 2.5).exp(),
            primary_voice_db: -30.0,
            voice_calibrated: false,
            calibrated_speech_frames: 0,
            quiet_frames_since_voice: 0,
            last_neural_vad: 0.0,
            bypassed: false,
            bypass_mix: 0.0,
            bypass_coef: coef(sr, 0.006),
            was_muted: false,
            apm_pcm: vec![0i16; FRAME_SAMPLES],
            pre_buf: [0.0; FRAME_SAMPLES],
            aec_buf: [0.0; FRAME_SAMPLES],
            wet_buf: [0.0; FRAME_SAMPLES],
            m_frames: 0,
            m_dry: 0.0,
            m_wet: 0.0,
            m_out: 0.0,
            m_n: 0,
            m_min_gate: 1.0,
            m_infer_us: 0,
        };
        dsp.apply_config(config);
        dsp.gain = dsp.gain_target;
        dsp
    }

    pub fn set_bypass(&mut self, bypassed: bool) {
        self.bypassed = bypassed;
    }

    #[cfg(test)]
    pub fn active_backend_name(&self) -> &'static str {
        #[cfg(windows)]
        {
            if self.uses_df3() && self.df3.is_some() {
                return "deepfilternet3-native";
            }
            if self.uses_rnnoise_denoiser() && self.rnnoise.is_some() {
                return "rnnoise-v0.2-native";
            }
        }
        if self.mode == "off" {
            "off"
        } else if self.mode == "gate" {
            "neural-gate"
        } else if self.apm_ns_enabled {
            "webrtc-apm-ns2"
        } else {
            "spectral"
        }
    }

    #[cfg(test)]
    pub fn last_neural_vad(&self) -> f32 {
        self.last_neural_vad
    }

    #[cfg(test)]
    pub fn is_gate_open(&self) -> bool {
        self.gate_open
    }

    #[cfg(test)]
    pub fn primary_voice_db(&self) -> f64 {
        self.primary_voice_db
    }

    fn uses_df3(&self) -> bool {
        (self.mode == "siq" && self.ai_engine == "ultra") || self.mode == "dfn3"
    }

    fn uses_rnnoise_denoiser(&self) -> bool {
        (self.mode == "siq" && self.ai_engine == "fast")
            || self.mode == "rnnoise"
            || self.mode == "rnnoise-gate"
    }

    fn needs_rnnoise(&self) -> bool {
        self.uses_rnnoise_denoiser() || self.gate_enabled || self.uses_df3()
    }

    pub fn apply_config(&mut self, cfg: &NativeEngineAudioConfig) {
        let mode = normalize_native_mode(&cfg.noise_mode);
        self.mode = mode.to_string();
        self.ai_engine = cfg.siq_dsp.ai_engine.clone();

        let gain_pct = if cfg.input_gain_pct.is_finite() {
            cfg.input_gain_pct
        } else {
            100.0
        };
        self.gain_target = clamp_f64(gain_pct as f64, 0.0, 250.0) / 100.0;

        let polish = mode == "siq";
        // CRITICAL QUALITY FIX: Do NOT run WebRTC APM NS2 in front of DeepFilterNet 3 or RNNoise v0.2!
        // Running APM NS2 before neural networks smears harmonics and degrades neural suppression.
        // Only enable APM NS2 for "standard" or "siq" low-latency ("pure") mode.
        let use_apm_ns = mode == "standard" || (mode == "siq" && self.ai_engine == "pure");
        let use_apm_agc = cfg.auto_gain_control && mode == "standard";

        if self.aec_enabled != cfg.echo_cancellation
            || self.apm_ns_enabled != use_apm_ns
            || self.apm_agc_enabled != use_apm_agc
        {
            self.aec_enabled = cfg.echo_cancellation;
            self.apm_ns_enabled = use_apm_ns;
            self.apm_agc_enabled = use_apm_agc;
            self.apm = AudioProcessingModule::new(
                self.aec_enabled,
                self.apm_agc_enabled,
                true,
                self.apm_ns_enabled,
            );
            let _ = self.apm.set_stream_delay_ms(20);
        }
        self.agc_enabled = cfg.auto_gain_control;

        let target_hpf = if polish {
            match cfg.siq_dsp.high_pass_hz {
                120 => 120,
                0 => 0,
                _ => 80,
            }
        } else if mode == "off" {
            0
        } else {
            // Gentle 70 Hz sub-rumble filter removes desk thumps & wind without affecting voice
            70
        };
        if target_hpf != self.hpf_hz {
            self.hpf_hz = target_hpf;
            self.hpf.set_high_pass(
                self.sr,
                if target_hpf > 0 {
                    target_hpf as f64
                } else {
                    18.0
                },
                0.70710678,
            );
        }

        let supp = if cfg.siq_dsp.suppression_strength.is_finite() {
            clamp_f64(cfg.siq_dsp.suppression_strength as f64, 0.0, 100.0) / 100.0
        } else {
            0.78
        };
        self.supp = match mode {
            "off" | "gate" | "standard" => 0.0,
            "dfn3" => 0.86,
            _ => supp,
        };
        self.spectral.set_strength(self.supp);

        let ff = if cfg.siq_dsp.far_field_rejection.is_finite() {
            clamp_f64(cfg.siq_dsp.far_field_rejection as f64, 0.0, 100.0)
        } else {
            65.0
        };
        self.far_field_pct = ff;

        // Enable our Discord-grade Neural VAD Anti-Transient + Near-Field Gate on SIQ AI,
        // DeepFilterNet 3, RNNoise + Gate, and Noise Gate modes.
        self.gate_enabled = matches!(mode, "siq" | "dfn3" | "rnnoise-gate" | "gate");
        self.auto_gate = if mode == "siq" {
            cfg.siq_dsp.auto_gate
        } else {
            true
        };
        self.gate_threshold_db = clamp_f64(cfg.siq_dsp.gate_threshold_db as f64, -65.0, -15.0);
        self.gate_hold_max_frames = if ff >= 70.0 { 18 } else { 22 }; // 180-220 ms natural tail

        // Lazily initialize & live-update real native neural engines
        #[cfg(windows)]
        {
            if self.uses_df3() {
                let atten_db = suppression_to_df3_atten_db(self.supp);
                let pf_beta = suppression_to_df3_pf_beta(self.supp);
                if let Some(ref mut df) = self.df3 {
                    df.set_params(atten_db, pf_beta);
                } else if !self.df3_failed {
                    match NativeDeepFilter3::new(atten_db, pf_beta) {
                        Ok(df) => self.df3 = Some(df),
                        Err(e) => {
                            eprintln!("[siq-dsp] DeepFilterNet 3 unavailable, falling back to RNNoise v0.2: {e}");
                            self.df3_failed = true;
                        }
                    }
                }
            }
            if self.needs_rnnoise() && self.rnnoise.is_none() && !self.rnnoise_failed {
                match NativeRnnoise::new() {
                    Ok(rn) => self.rnnoise = Some(rn),
                    Err(e) => {
                        eprintln!("[siq-dsp] RNNoise v0.2 unavailable: {e}");
                        self.rnnoise_failed = true;
                    }
                }
            }
        }

        // Only run StudioMasteringChain's voice leveler when SIQ polish is active.
        self.master.apply_config(
            &cfg.siq_dsp,
            polish,
            polish && cfg.auto_gain_control && cfg.siq_dsp.auto_level,
        );
    }

    /// Feeds the latest 10 ms mono speaker render mix into WebRTC AEC3 reverse stream.
    pub fn feed_aec_reverse(&mut self, reverse_480: &mut [i16]) {
        if self.aec_enabled && reverse_480.len() == FRAME_SAMPLES {
            let _ = self
                .apm
                .process_reverse_stream(reverse_480, SAMPLE_RATE as i32, 1);
        }
    }

    /// Processes one 480-sample (10 ms) mono mic frame in f32 (-1..1).
    /// Returns `(rms_output, optional_20hz_telemetry)`.
    pub fn process_frame(
        &mut self,
        input: &[f32; FRAME_SAMPLES],
        output_i16: &mut [i16; FRAME_SAMPLES],
        output_f32: &mut [f32; FRAME_SAMPLES],
        muted: bool,
    ) -> (f32, Option<NativeTelemetry>) {
        if muted && !self.bypassed {
            self.was_muted = true;
            self.gate_open = false;
            self.speech_confirm_streak = 0;
            output_i16.fill(0);
            output_f32.fill(0.0);
            return (0.0, None);
        }
        if self.was_muted {
            self.was_muted = false;
            self.la_buf.fill(0.0);
            self.spectral.reset_delay();
            self.gate_open = false;
            self.gate_gain = 0.0008;
            self.speech_confirm_streak = 0;
        }

        // 1. Pre-gain + HPF (dry signal reference)
        for i in 0..FRAME_SAMPLES {
            self.gain += (self.gain_target - self.gain) * self.gain_coef;
            let raw = if input[i].is_finite() {
                input[i] as f64
            } else {
                0.0
            };
            self.pre_buf[i] = self.hpf.process(raw * self.gain);
        }

        // 2. Native WebRTC APM stage (AEC3, plus NS2/AGC ONLY for standard or pure-low-latency)
        let use_apm = self.aec_enabled || self.apm_ns_enabled || self.apm_agc_enabled;
        if use_apm && !self.bypassed {
            for i in 0..FRAME_SAMPLES {
                let s = clamp_f64(self.pre_buf[i], -1.0, 1.0);
                self.apm_pcm[i] = (s * 32767.0) as i16;
            }
            let _ = self
                .apm
                .process_stream(&mut self.apm_pcm, SAMPLE_RATE as i32, 1);
            for i in 0..FRAME_SAMPLES {
                self.aec_buf[i] = self.apm_pcm[i] as f64 / 32768.0;
            }
        } else {
            self.aec_buf.copy_from_slice(&self.pre_buf);
        }

        // 3. Acoustic features on pre-denoiser AEC-cleaned frame (for transient + near-field analysis)
        let inv = 1.0 / FRAME_SAMPLES as f64;
        let mut raw_sq = 0.0;
        let mut raw_peak = 0.0;
        let mut voice_band_sq = 0.0;
        let mut high_band_sq = 0.0;
        for i in 0..FRAME_SAMPLES {
            let x = self.aec_buf[i];
            raw_sq += x * x;
            let ax = x.abs();
            if ax > raw_peak {
                raw_peak = ax;
            }
            let vb = self.voice_band.process(x);
            let hb = self.high_band.process(x);
            voice_band_sq += vb * vb;
            high_band_sq += hb * hb;
        }
        let raw_rms = (raw_sq * inv).sqrt();
        let raw_db = lin_to_db(raw_rms);
        let crest = raw_peak / (raw_rms + 1e-9);
        let voice_ratio = voice_band_sq / (voice_band_sq + high_band_sq + 1e-12);

        // 4. REAL Native Neural Noise Suppression + Neural Speech VAD
        let t_infer = Instant::now();
        let mut neural_vad: f32 = 0.0;
        let mut used_neural_denoiser = false;
        let mut used_spectral = false;

        if self.bypassed || self.mode == "off" || self.mode == "standard" {
            self.wet_buf.copy_from_slice(&self.aec_buf);
        } else if self.mode == "gate" {
            self.wet_buf.copy_from_slice(&self.aec_buf);
            #[cfg(windows)]
            if let Some(ref mut rn) = self.rnnoise {
                neural_vad = rn.compute_vad(&self.aec_buf);
            }
        } else if self.uses_df3() {
            #[cfg(windows)]
            if let Some(ref mut df) = self.df3 {
                if self.supp > 0.005 {
                    df.process_frame(&self.aec_buf, &mut self.wet_buf);
                } else {
                    self.wet_buf.copy_from_slice(&self.aec_buf);
                }
                used_neural_denoiser = true;
                if let Some(ref mut rn) = self.rnnoise {
                    // Score neural speech probability on the AEC-cleaned frame (zero DF3 delay)
                    // AND verify DF3 output didn't completely wipe it out below.
                    neural_vad = rn.compute_vad(&self.aec_buf);
                }
            } else if let Some(ref mut rn) = self.rnnoise {
                neural_vad = rn.process_frame(&self.aec_buf, &mut self.wet_buf);
                used_neural_denoiser = true;
            } else {
                let mut spec_in = [0.0f64; FRAME_SAMPLES];
                spec_in.copy_from_slice(&self.aec_buf);
                self.spectral.process_block(&spec_in, &mut self.wet_buf);
                neural_vad = self.spectral.vad as f32;
                used_spectral = true;
            }
            #[cfg(not(windows))]
            {
                let mut spec_in = [0.0f64; FRAME_SAMPLES];
                spec_in.copy_from_slice(&self.aec_buf);
                self.spectral.process_block(&spec_in, &mut self.wet_buf);
                neural_vad = self.spectral.vad as f32;
                used_spectral = true;
            }
        } else if self.uses_rnnoise_denoiser() {
            #[cfg(windows)]
            if let Some(ref mut rn) = self.rnnoise {
                neural_vad = rn.process_frame(&self.aec_buf, &mut self.wet_buf);
                used_neural_denoiser = true;
            } else {
                let mut spec_in = [0.0f64; FRAME_SAMPLES];
                spec_in.copy_from_slice(&self.aec_buf);
                self.spectral.process_block(&spec_in, &mut self.wet_buf);
                neural_vad = self.spectral.vad as f32;
                used_spectral = true;
            }
            #[cfg(not(windows))]
            {
                let mut spec_in = [0.0f64; FRAME_SAMPLES];
                spec_in.copy_from_slice(&self.aec_buf);
                self.spectral.process_block(&spec_in, &mut self.wet_buf);
                neural_vad = self.spectral.vad as f32;
                used_spectral = true;
            }
        } else {
            // "siq" + "pure" low-latency mode
            if self.supp > 0.005 {
                let mut spec_in = [0.0f64; FRAME_SAMPLES];
                spec_in.copy_from_slice(&self.aec_buf);
                self.spectral.process_block(&spec_in, &mut self.wet_buf);
                used_spectral = true;
            } else {
                self.wet_buf.copy_from_slice(&self.aec_buf);
            }
            #[cfg(windows)]
            if let Some(ref mut rn) = self.rnnoise {
                neural_vad = rn.compute_vad(&self.aec_buf);
            } else {
                neural_vad = self.spectral.vad as f32;
            }
        }

        let infer_us = t_infer.elapsed().as_micros() as u64;
        self.m_infer_us += infer_us;
        self.last_neural_vad = neural_vad;

        let mut wet_sq = 0.0;
        for i in 0..FRAME_SAMPLES {
            let w = self.wet_buf[i];
            wet_sq += w * w;
        }
        let wet_rms = (wet_sq * inv).sqrt();
        let wet_db = lin_to_db(wet_rms);

        // 5. Discord-Grade Anti-Transient Neural VAD + Near-Field Primary Speaker Lock Gate
        let dry_floor_db = lin_to_db(self.dry_floor);
        let clean_floor_db = lin_to_db(self.clean_floor);

        // Impulsive click / clap / breaking-object detector:
        // Short, sharp high-crest or high-frequency broadband impacts fail this check.
        let is_impulsive =
            (crest > 4.8 && neural_vad < 0.78) || (voice_ratio < 0.24 && neural_vad < 0.80);

        // Near-Field Primary Speaker Loudness Lock ("اون‌ور دنیا" / Far-Field Voice Blocker)
        let ff_norm = self.far_field_pct / 100.0;
        let margin_db = 24.0 - 14.0 * ff_norm; // 0%->24dB(off), 65%->14.9dB, 85%->12.1dB, 100%->10dB

        // Update primary close-mic voice tracker ONLY on strong, non-impulsive confirmed speech
        let strong_close_speech = neural_vad >= 0.72
            && !is_impulsive
            && raw_db > dry_floor_db + 12.0
            && raw_db > -36.0;
        if strong_close_speech {
            // Clamp single shout impact to [-34, -10] dBFS so one yell never locks out normal speech
            let sample_db = clamp_f64(raw_db, -34.0, -10.0);
            if !self.voice_calibrated {
                self.primary_voice_db = if self.calibrated_speech_frames == 0 {
                    sample_db
                } else {
                    self.primary_voice_db * 0.85 + sample_db * 0.15
                };
                self.calibrated_speech_frames += 1;
                if self.calibrated_speech_frames >= 12 {
                    self.voice_calibrated = true;
                }
            } else if sample_db > self.primary_voice_db {
                // Fast-ish upward tracking (tau ~ 0.6 s)
                self.primary_voice_db += (sample_db - self.primary_voice_db) * 0.018;
            } else if sample_db > self.primary_voice_db - margin_db + 2.0 {
                // Gentle downward adaptation if user speaks slightly quieter (tau ~ 2.5 s)
                self.primary_voice_db += (sample_db - self.primary_voice_db) * 0.004;
            }
            self.quiet_frames_since_voice = 0;
        } else {
            self.quiet_frames_since_voice = self.quiet_frames_since_voice.saturating_add(1);
            // After 10 seconds without primary speech, gently relax primary_voice_db toward -30 dBFS
            // so moving farther from the mic later never leaves the user locked out.
            if self.voice_calibrated && self.quiet_frames_since_voice > 1000 && self.primary_voice_db > -30.0 {
                self.primary_voice_db = (self.primary_voice_db - 0.0015).max(-30.0);
            }
        }

        let near_field_open_db = if self.far_field_pct <= 1.0 {
            -90.0
        } else if self.voice_calibrated {
            clamp_f64(self.primary_voice_db - margin_db, -52.0, -20.0)
        } else {
            // Sensible pre-calibration near-field floor before the user's first spoken sentence
            clamp_f64(-54.0 + 16.0 * ff_norm, -54.0, -34.0)
        };

        let base_open_db = if self.auto_gate {
            clamp_f64(clean_floor_db + 10.0 + 4.0 * self.supp, -58.0, -28.0)
        } else {
            self.gate_threshold_db
        };
        let eff_open_db = base_open_db.max(near_field_open_db);

        // True silence floor when closed (-62 dB = 0.0008 linear, NOT -10 dB!)
        let closed_gain = if self.gate_enabled {
            db_to_lin(-62.0)
        } else {
            1.0
        };

        let has_neural_vad = {
            #[cfg(windows)]
            {
                self.rnnoise.is_some()
            }
            #[cfg(not(windows))]
            {
                false
            }
        };

        if self.gate_enabled && !self.bypassed {
            // Thresholds tighten slightly with higher far-field rejection
            let vad_open_thresh = (0.50 + 0.18 * ff_norm) as f32; // 0.62 at 65%, 0.65 at 85%
            let vad_keep_thresh = (0.30 + 0.10 * ff_norm) as f32;
            let confirm_needed: u32 = if self.far_field_pct >= 55.0 { 3 } else { 2 };

            let vad_ok_open = if has_neural_vad {
                neural_vad >= vad_open_thresh
            } else {
                raw_db >= eff_open_db + 3.0
            };
            let vad_ok_keep = if has_neural_vad {
                neural_vad >= vad_keep_thresh
            } else {
                raw_db >= eff_open_db - 4.0
            };

            // Also verify denoiser didn't wipe the frame out (if DF3 already killed a keyboard
            // hit down to -60 dBFS, it must NEVER open the gate!)
            let wet_survived = wet_db >= (eff_open_db - 12.0).max(-58.0);
            let wet_keep_survived = wet_db >= (eff_open_db - 16.0).max(-64.0);

            let is_open_candidate = !is_impulsive
                && vad_ok_open
                && raw_db >= eff_open_db
                && wet_survived;

            let is_keep_candidate = !is_impulsive
                && vad_ok_keep
                && raw_db >= eff_open_db - 5.0
                && wet_keep_survived;

            if self.gate_open {
                if is_keep_candidate {
                    self.gate_hold_frames = self.gate_hold_max_frames;
                } else if self.gate_hold_frames > 0 {
                    self.gate_hold_frames -= 1;
                } else {
                    self.gate_open = false;
                    self.speech_confirm_streak = 0;
                }
            } else if is_open_candidate {
                self.speech_confirm_streak = self.speech_confirm_streak.saturating_add(1);
                if self.speech_confirm_streak >= confirm_needed {
                    self.gate_open = true;
                    self.gate_hold_frames = self.gate_hold_max_frames;
                }
            } else {
                self.speech_confirm_streak = 0;
            }
        } else {
            self.gate_open = true;
            self.speech_confirm_streak = 0;
        }

        // Strict speech flag for StudioMasteringChain AGC: ONLY learn gain on confirmed
        // close-mic primary speech — NEVER on distant chatter or transient noise!
        let confirmed_primary_speech = self.gate_open
            && !is_impulsive
            && (!has_neural_vad || neural_vad >= 0.62)
            && raw_db >= near_field_open_db + 3.0;

        let mut dry_sq = 0.0;
        let mut out_sq = 0.0;
        let tg = if self.gate_open { 1.0 } else { closed_gain };
        let use_lookahead = self.gate_enabled && !self.bypassed;

        for i in 0..FRAME_SAMPLES {
            let w = self.wet_buf[i];
            let d = self.pre_buf[i];
            dry_sq += d * d;

            self.gate_gain += (tg - self.gate_gain)
                * if tg > self.gate_gain {
                    self.gate_open_coef
                } else {
                    self.gate_close_coef
                };
            if self.gate_gain < self.m_min_gate {
                self.m_min_gate = self.gate_gain;
            }

            let sample_for_master = if use_lookahead {
                let delayed = self.la_buf[self.la_pos];
                self.la_buf[self.la_pos] = w;
                self.la_pos += 1;
                if self.la_pos >= self.la_len {
                    self.la_pos = 0;
                }
                // Hard silence floor below -60 dB when fully closed so residual line hiss is 0.0
                if !self.gate_open && self.gate_gain <= 0.0011 {
                    0.0
                } else {
                    delayed * self.gate_gain
                }
            } else {
                w
            };

            let mut y = self
                .master
                .process_sample(sample_for_master, confirmed_primary_speech);

            if use_lookahead && !self.gate_open && self.gate_gain <= 0.0011 {
                y = 0.0;
            }

            let tb = if self.bypassed { 1.0 } else { 0.0 };
            self.bypass_mix += (tb - self.bypass_mix) * self.bypass_coef;
            if self.bypass_mix > 0.0005 {
                y = y * (1.0 - self.bypass_mix) + d * self.bypass_mix;
            }

            let y_clamped = clamp_f64(y, -1.0, 1.0);
            out_sq += y_clamped * y_clamped;
            output_f32[i] = y_clamped as f32;
            output_i16[i] = (y_clamped * 32767.0) as i16;
        }

        // 6. Update adaptive room noise floors (frozen during confirmed speech!)
        self.wet_pow += (wet_sq * inv - self.wet_pow) * self.pow_smooth;
        self.dry_pow += (dry_sq * inv - self.dry_pow) * self.pow_smooth;
        let rms_w = self.wet_pow.sqrt();
        let rms_d = self.dry_pow.sqrt();
        let speech_present = (has_neural_vad && neural_vad > 0.45)
            || (used_spectral && self.spectral.vad > 0.5)
            || (self.gate_open && rms_w > self.clean_floor * 4.0);

        if rms_w < self.clean_floor {
            self.clean_floor += (rms_w - self.clean_floor) * self.floor_down;
        } else if !speech_present {
            self.clean_floor += (rms_w.min(0.03) - self.clean_floor) * self.floor_up;
        }
        self.clean_floor = clamp_f64(self.clean_floor, 3e-5, 0.03);

        if rms_d < self.dry_floor {
            self.dry_floor += (rms_d - self.dry_floor) * self.floor_down;
        } else if !speech_present {
            self.dry_floor += (rms_d.min(0.08) - self.dry_floor) * self.floor_up;
        }
        self.dry_floor = clamp_f64(self.dry_floor, 1e-4, 0.065);

        self.m_dry += dry_sq;
        self.m_wet += wet_sq;
        self.m_out += out_sq;
        self.m_n += FRAME_SAMPLES;
        self.m_frames += 1;

        let rms_out = (out_sq * inv).sqrt() as f32;
        let telemetry = if self.m_frames >= 5 {
            let n = self.m_n.max(1) as f64;
            let dry_db = clamp_f64(lin_to_db((self.m_dry / n).sqrt()), -75.0, 0.0);
            let wet_db_avg = clamp_f64(lin_to_db((self.m_wet / n).sqrt()), -75.0, 0.0);
            let out_db = clamp_f64(lin_to_db((self.m_out / n).sqrt()), -75.0, 0.0);
            let byp = self.bypassed;
            let nr = if byp {
                0.0
            } else {
                clamp_f64(dry_db - wet_db_avg, 0.0, 60.0)
            };
            let gr = if byp {
                0.0
            } else {
                clamp_f64(
                    nr.max(dry_db - out_db).max(-lin_to_db(self.m_min_gate)),
                    0.0,
                    62.0,
                )
            };
            let latency_ms = if self.mode == "off" {
                0.0
            } else if self.gate_enabled {
                if self.uses_df3() {
                    40.0 // 10ms DF3 + 30ms look-ahead gate
                } else {
                    30.0 // 30ms look-ahead gate
                }
            } else if used_neural_denoiser {
                10.0
            } else {
                10.0
            };
            let engine = if self.mode == "off" {
                "off"
            } else if used_neural_denoiser {
                "neural"
            } else {
                "spectral"
            };
            let neural_state = if self.uses_df3() {
                #[cfg(windows)]
                {
                    if self.df3.is_some() {
                        "active"
                    } else if self.rnnoise.is_some() {
                        "degraded"
                    } else {
                        "degraded"
                    }
                }
                #[cfg(not(windows))]
                {
                    "off"
                }
            } else if used_neural_denoiser {
                "active"
            } else {
                "off"
            };
            // Real measured neural CPU load: total infer_us across 5 frames (50,000 us budget)
            let load_pct = ((self.m_infer_us as f64 / 50_000.0) * 100.0).round() as u32;

            self.m_frames = 0;
            self.m_dry = 0.0;
            self.m_wet = 0.0;
            self.m_out = 0.0;
            self.m_n = 0;
            self.m_min_gate = 1.0;
            self.m_infer_us = 0;

            Some(NativeTelemetry {
                input_db: dry_db as f32,
                output_db: out_db as f32,
                noise_floor_db: clamp_f64(lin_to_db(self.dry_floor), -75.0, -15.0) as f32,
                effective_threshold_db: eff_open_db as f32,
                gate_open: self.gate_open,
                gain_reduction_db: gr as f32,
                ai_noise_reduction_db: nr as f32,
                bypassed: byp,
                engine: engine.to_string(),
                neural_state: neural_state.to_string(),
                latency_ms,
                neural_load_pct: load_pct.min(100),
                underruns: 0,
            })
        } else {
            None
        };

        (rms_out, telemetry)
    }
}
