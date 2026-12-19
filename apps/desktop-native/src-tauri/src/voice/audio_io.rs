#[cfg(windows)]
mod imp {
    use std::borrow::Cow;
    use std::collections::{HashMap, VecDeque};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant};

    use livekit::webrtc::audio_frame::AudioFrame;
    use livekit::webrtc::audio_source::native::NativeAudioSource;
    use parking_lot::Mutex;
    use tokio::sync::Notify;
    use wasapi::{
        initialize_mta, AudioClient, DeviceEnumerator, Direction, SampleType, StreamMode, WaveFormat,
    };

    use crate::voice::dsp::{volume_to_gain, NativeVoiceDsp, FRAME_SAMPLES, SAMPLE_RATE};
    use crate::voice::types::{NativeEngineAudioConfig, NativeMicTestSample, NativeTelemetry};

    const PLAYBACK_CHANNELS: usize = 2;
    const MAX_TRACK_QUEUE_SAMPLES: usize = (SAMPLE_RATE as usize) * PLAYBACK_CHANNELS / 5; // 200ms cap
    // Discord-grade Schmitt trigger thresholds (post-DSP/gate transmitted & received voice audio)
    const LOCAL_SPEAK_OPEN_RMS: f32 = 0.012;   // ~ -38 dBFS to enter speaking
    const LOCAL_SPEAK_CLOSE_RMS: f32 = 0.0065; // ~ -44 dBFS to sustain speaking
    const REMOTE_SPEAK_OPEN_RMS: f32 = 0.010;  // ~ -40 dBFS
    const REMOTE_SPEAK_CLOSE_RMS: f32 = 0.0055;// ~ -45 dBFS
    const SPEAK_ONSET_FRAMES: u8 = 2;          // 20 ms consecutive voice (or instant if >= 3x open)
    const SPEAK_HOLD_MS: u64 = 220;            // smooth tail between syllables

    /// Per-voice soft limiter (threshold -6 dBFS, ratio 12:1) matching `AudioRenderer.tsx`.
    struct SoftLimiter {
        env: f32,
        gain: f32,
        atk: f32,
        rel: f32,
    }

    impl SoftLimiter {
        fn new(sr: f32) -> Self {
            Self {
                env: 0.0,
                gain: 1.0,
                atk: 1.0 - (-1.0 / (sr * 0.003)).exp(),
                rel: 1.0 - (-1.0 / (sr * 0.15)).exp(),
            }
        }

        #[inline]
        fn process_stereo(&mut self, l: f32, r: f32) -> (f32, f32) {
            let peak = l.abs().max(r.abs());
            let c = if peak > self.env { self.atk } else { self.rel };
            self.env += (peak - self.env) * c;
            let thresh = 0.501_187; // -6 dBFS
            let target = if self.env > thresh {
                let over = self.env / thresh;
                let reduced = thresh * over.powf(1.0 / 12.0);
                (reduced / self.env).min(1.0)
            } else {
                1.0
            };
            let gc = if target < self.gain { self.atk } else { self.rel };
            self.gain += (target - self.gain) * gc;
            (l * self.gain, r * self.gain)
        }
    }

    struct RemoteTrackChannel {
        participant_identity: String,
        is_screen_audio: bool,
        samples: VecDeque<f32>, // interleaved stereo 48 kHz
        smoothed_gain: f32,
        limiter: SoftLimiter,
        speaking: bool,
        onset_frames: u8,
        last_loud_at: Option<Instant>,
    }

    struct SoundboardClip {
        samples: Vec<f32>, // mono 48 kHz
        pos: usize,
        gain: f32,
    }

    struct MixerInner {
        tracks: HashMap<String, RemoteTrackChannel>,
        volumes: HashMap<String, f32>,
        output_volume_pct: f32,
        deafened: bool,
        /// Sidetone queue (mono 48 kHz f32) for Mic Test "Hear Myself"
        sidetone: VecDeque<f32>,
        sidetone_enabled: bool,
        /// Active one-shot soundboard clips mixed straight into WASAPI playback
        soundboard_clips: Vec<SoundboardClip>,
        /// Reverse speaker mix (mono 48 kHz i16) fed to WebRTC AEC3
        aec_reverse: VecDeque<i16>,
    }

    /// Single shared Windows WASAPI playback mixer for all remote voices, screen audio,
    /// and local sidetone monitoring. Never touches WebView2 Web Audio.
    pub struct NativeAudioPlayback {
        inner: Arc<Mutex<MixerInner>>,
        stop_flag: Arc<AtomicBool>,
        device_gen: Arc<AtomicU64>,
        desired_device_id: Arc<Mutex<String>>,
        speaker_notify: Arc<Notify>,
        thread: Option<JoinHandle<()>>,
    }

    impl NativeAudioPlayback {
        pub fn start(initial_device_id: String, speaker_notify: Arc<Notify>) -> Self {
            let inner = Arc::new(Mutex::new(MixerInner {
                tracks: HashMap::new(),
                volumes: HashMap::new(),
                output_volume_pct: 100.0,
                deafened: false,
                sidetone: VecDeque::with_capacity(4800),
                sidetone_enabled: false,
                soundboard_clips: Vec::new(),
                aec_reverse: VecDeque::with_capacity(FRAME_SAMPLES * 8),
            }));
            let stop_flag = Arc::new(AtomicBool::new(false));
            let device_gen = Arc::new(AtomicU64::new(1));
            let desired_device_id = Arc::new(Mutex::new(initial_device_id));

            let t_inner = inner.clone();
            let t_stop = stop_flag.clone();
            let t_gen = device_gen.clone();
            let t_dev = desired_device_id.clone();

            let thread = thread::Builder::new()
                .name("siq-wasapi-playback".to_string())
                .spawn(move || {
                    playback_thread_loop(t_inner, t_stop, t_gen, t_dev);
                })
                .ok();

            Self {
                inner,
                stop_flag,
                device_gen,
                desired_device_id,
                speaker_notify,
                thread,
            }
        }

        pub fn set_device(&self, device_id: String) {
            *self.desired_device_id.lock() = device_id;
            self.device_gen.fetch_add(1, Ordering::SeqCst);
        }

        pub fn set_deafened(&self, deafened: bool) {
            self.inner.lock().deafened = deafened;
        }

        pub fn set_volumes(&self, volumes: HashMap<String, f32>, output_volume_pct: f32) {
            let mut g = self.inner.lock();
            g.volumes = volumes;
            g.output_volume_pct = output_volume_pct.clamp(0.0, 200.0);
        }

        pub fn set_sidetone_enabled(&self, enabled: bool) {
            let mut g = self.inner.lock();
            g.sidetone_enabled = enabled;
            if !enabled {
                g.sidetone.clear();
            }
        }

        pub fn push_sidetone_mono(&self, samples: &[f32]) {
            let mut g = self.inner.lock();
            if !g.sidetone_enabled {
                return;
            }
            if g.sidetone.len() > FRAME_SAMPLES * 6 {
                let excess = g.sidetone.len() - FRAME_SAMPLES * 3;
                g.sidetone.drain(..excess);
            }
            for &s in samples {
                g.sidetone.push_back(s);
            }
        }

        /// Mixes a mono 24 kHz 16-bit PCM soundboard clip directly into the shared WASAPI mixer.
        pub fn push_soundboard_pcm16_24k(&self, bytes: &[u8], gain: f32) {
            if bytes.len() < 4 || gain <= 0.0 {
                return;
            }
            let src_len = (bytes.len() / 2).min(24_000 * 6);
            if src_len == 0 {
                return;
            }
            // Linearly upsample 24 kHz -> 48 kHz once at enqueue time.
            let mut samples = Vec::with_capacity(src_len * 2);
            let read_f32 = |idx: usize| -> f32 {
                let off = idx * 2;
                i16::from_le_bytes([bytes[off], bytes[off + 1]]) as f32 / 32768.0
            };
            let mut prev = read_f32(0);
            for i in 0..src_len {
                let cur = read_f32(i);
                samples.push(prev);
                samples.push((prev + cur) * 0.5);
                prev = cur;
            }
            let mut g = self.inner.lock();
            if g.soundboard_clips.len() >= 8 {
                g.soundboard_clips.remove(0);
            }
            g.soundboard_clips.push(SoundboardClip {
                samples,
                pos: 0,
                gain: gain.clamp(0.0, 2.0),
            });
        }

        pub fn push_remote_frame(
            &self,
            track_key: &str,
            participant_identity: &str,
            is_screen_audio: bool,
            pcm: &[i16],
            channels: u32,
        ) {
            let mut g = self.inner.lock();
            let ch = g
                .tracks
                .entry(track_key.to_string())
                .or_insert_with(|| RemoteTrackChannel {
                    participant_identity: participant_identity.to_string(),
                    is_screen_audio,
                    samples: VecDeque::with_capacity(FRAME_SAMPLES * 8 * PLAYBACK_CHANNELS),
                    smoothed_gain: 1.0,
                    limiter: SoftLimiter::new(SAMPLE_RATE as f32),
                    speaking: false,
                    onset_frames: 0,
                    last_loud_at: None,
                });

            // Discord-grade Schmitt trigger RMS detector on actual received remote voice PCM
            let mut state_changed = false;
            if !is_screen_audio && !pcm.is_empty() {
                let mut sq = 0.0f64;
                for &s in pcm {
                    let f = s as f64 / 32768.0;
                    sq += f * f;
                }
                let rms = (sq / pcm.len() as f64).sqrt() as f32;
                let now = Instant::now();
                if ch.speaking {
                    if rms >= REMOTE_SPEAK_CLOSE_RMS {
                        ch.last_loud_at = Some(now);
                    } else if ch
                        .last_loud_at
                        .map(|t| now.duration_since(t) > Duration::from_millis(SPEAK_HOLD_MS))
                        .unwrap_or(true)
                    {
                        ch.speaking = false;
                        ch.onset_frames = 0;
                        state_changed = true;
                    }
                } else if rms >= REMOTE_SPEAK_OPEN_RMS * 3.0 {
                    ch.speaking = true;
                    ch.onset_frames = SPEAK_ONSET_FRAMES;
                    ch.last_loud_at = Some(now);
                    state_changed = true;
                } else if rms >= REMOTE_SPEAK_OPEN_RMS {
                    ch.onset_frames = ch.onset_frames.saturating_add(1);
                    if ch.onset_frames >= SPEAK_ONSET_FRAMES {
                        ch.speaking = true;
                        ch.last_loud_at = Some(now);
                        state_changed = true;
                    }
                } else {
                    ch.onset_frames = 0;
                }
            }

            if ch.samples.len() > MAX_TRACK_QUEUE_SAMPLES {
                let excess = ch.samples.len() - (MAX_TRACK_QUEUE_SAMPLES / 2);
                let align_excess = excess & !1;
                ch.samples.drain(..align_excess);
            }

            if channels <= 1 {
                for &s in pcm {
                    let f = s as f32 / 32768.0;
                    ch.samples.push_back(f);
                    ch.samples.push_back(f);
                }
            } else {
                let stride = channels as usize;
                let mut i = 0;
                while i + 1 < pcm.len() {
                    ch.samples.push_back(pcm[i] as f32 / 32768.0);
                    ch.samples.push_back(pcm[i + 1] as f32 / 32768.0);
                    i += stride;
                }
            }
            drop(g);
            if state_changed {
                self.speaker_notify.notify_one();
            }
        }

        pub fn remove_track(&self, track_key: &str) {
            self.inner.lock().tracks.remove(track_key);
            self.speaker_notify.notify_one();
        }

        pub fn clear_tracks(&self) {
            let mut g = self.inner.lock();
            g.tracks.clear();
            g.aec_reverse.clear();
            drop(g);
            self.speaker_notify.notify_one();
        }

        pub fn speaking_remote_identities(&self) -> Vec<String> {
            let g = self.inner.lock();
            let now = Instant::now();
            let mut out = Vec::new();
            for ch in g.tracks.values() {
                if !ch.is_screen_audio && ch.speaking {
                    if let Some(t) = ch.last_loud_at {
                        if now.duration_since(t) <= Duration::from_millis(SPEAK_HOLD_MS) {
                            out.push(ch.participant_identity.clone());
                        }
                    }
                }
            }
            out
        }

        /// Pops one 10 ms mono reverse reference frame (480 samples) for WebRTC AEC3 if available.
        pub fn pop_aec_reverse_480(&self, out: &mut [i16; FRAME_SAMPLES]) -> bool {
            let mut g = self.inner.lock();
            if g.aec_reverse.len() < FRAME_SAMPLES {
                return false;
            }
            for slot in out.iter_mut() {
                *slot = g.aec_reverse.pop_front().unwrap_or(0);
            }
            true
        }

        pub fn stop(&mut self) {
            self.stop_flag.store(true, Ordering::SeqCst);
            if let Some(h) = self.thread.take() {
                let _ = h.join();
            }
        }
    }

    impl Drop for NativeAudioPlayback {
        fn drop(&mut self) {
            self.stop();
        }
    }

    fn open_wasapi_render(
        device_id: &str,
    ) -> Result<(AudioClient, wasapi::Handle, usize), String> {
        let enumerator = DeviceEnumerator::new().map_err(|e| format!("WASAPI enum: {e}"))?;
        let device = if !device_id.is_empty() {
            enumerator
                .get_device(device_id)
                .or_else(|_| enumerator.get_default_device(Direction::Render))
        } else {
            enumerator.get_default_device(Direction::Render)
        }
        .map_err(|e| format!("WASAPI render device: {e}"))?;

        let mut client = device
            .get_iaudioclient()
            .map_err(|e| format!("WASAPI render client: {e}"))?;
        let desired = WaveFormat::new(
            32,
            32,
            SampleType::Float,
            SAMPLE_RATE as usize,
            PLAYBACK_CHANNELS,
            None,
        );
        let mode = StreamMode::EventsShared {
            autoconvert: true,
            buffer_duration_hns: 200_000, // 20 ms low-latency shared buffer
        };
        client
            .initialize_client(&desired, Direction::Render, mode, None)
            .map_err(|e| format!("WASAPI render init: {e}"))?;
        let h_event = client
            .set_get_eventhandle()
            .map_err(|e| format!("WASAPI render event: {e}"))?;
        let buf_frames = client
            .get_buffer_size()
            .map_err(|e| format!("WASAPI buffer size: {e}"))? as usize;
        Ok((client, h_event, buf_frames))
    }

    fn playback_thread_loop(
        inner: Arc<Mutex<MixerInner>>,
        stop_flag: Arc<AtomicBool>,
        device_gen: Arc<AtomicU64>,
        desired_device_id: Arc<Mutex<String>>,
    ) {
        let _ = initialize_mta();
        let mut master_gain = 1.0f32;
        let master_atk = 1.0 - (-1.0 / (SAMPLE_RATE as f32 * 0.001)).exp();
        let master_rel = 1.0 - (-1.0 / (SAMPLE_RATE as f32 * 0.10)).exp();
        let gain_smooth = 1.0 - (-1.0 / (SAMPLE_RATE as f32 * 0.02)).exp();
        let mut out_bytes: Vec<u8> = Vec::with_capacity(4096 * PLAYBACK_CHANNELS * 4);

        while !stop_flag.load(Ordering::Relaxed) {
            let gen = device_gen.load(Ordering::SeqCst);
            let dev_id = desired_device_id.lock().clone();
            let Ok((client, h_event, buf_frames)) = open_wasapi_render(&dev_id) else {
                thread::sleep(Duration::from_millis(500));
                continue;
            };
            let Ok(render) = client.get_audiorenderclient() else {
                thread::sleep(Duration::from_millis(500));
                continue;
            };
            if client.start_stream().is_err() {
                thread::sleep(Duration::from_millis(500));
                continue;
            }

            while !stop_flag.load(Ordering::Relaxed) && device_gen.load(Ordering::SeqCst) == gen {
                let _ = h_event.wait_for_event(25);
                if stop_flag.load(Ordering::Relaxed) || device_gen.load(Ordering::SeqCst) != gen {
                    break;
                }
                let padding = match client.get_current_padding() {
                    Ok(p) => p as usize,
                    Err(_) => break,
                };
                let avail = buf_frames.saturating_sub(padding);
                if avail == 0 {
                    continue;
                }

                out_bytes.clear();
                out_bytes.reserve(avail * PLAYBACK_CHANNELS * 4);

                {
                    let mut mix = inner.lock();
                    let deafened = mix.deafened;
                    let out_scale = mix.output_volume_pct / 100.0;
                    let has_tracks = !mix.tracks.is_empty();
                    let has_sidetone = mix.sidetone_enabled && !mix.sidetone.is_empty();
                    let has_soundboard = !deafened && !mix.soundboard_clips.is_empty();

                    // Precompute target gain per track
                    let mut target_gains: Vec<(String, f32)> = Vec::with_capacity(mix.tracks.len());
                    for (key, ch) in &mix.tracks {
                        let vol_key = if ch.is_screen_audio {
                            format!("{}:screen", ch.participant_identity)
                        } else {
                            ch.participant_identity.clone()
                        };
                        let user_vol = mix.volumes.get(&vol_key).copied().unwrap_or(1.0);
                        let g = if deafened {
                            0.0
                        } else {
                            volume_to_gain(user_vol * out_scale)
                        };
                        target_gains.push((key.clone(), g));
                    }

                    // Keep AEC reverse buffer bounded to ~80 ms
                    if mix.aec_reverse.len() > FRAME_SAMPLES * 8 {
                        let drop_n = mix.aec_reverse.len() - FRAME_SAMPLES * 4;
                        mix.aec_reverse.drain(..drop_n);
                    }

                    for _ in 0..avail {
                        let mut sum_l = 0.0f32;
                        let mut sum_r = 0.0f32;

                        if has_tracks {
                            for (key, tgt_gain) in &target_gains {
                                if let Some(ch) = mix.tracks.get_mut(key) {
                                    ch.smoothed_gain += (*tgt_gain - ch.smoothed_gain) * gain_smooth;
                                    if let (Some(sl), Some(sr)) =
                                        (ch.samples.pop_front(), ch.samples.pop_front())
                                    {
                                        let (ll, rr) = ch.limiter.process_stereo(
                                            sl * ch.smoothed_gain,
                                            sr * ch.smoothed_gain,
                                        );
                                        sum_l += ll;
                                        sum_r += rr;
                                    }
                                }
                            }
                        }

                        if has_sidetone {
                            if let Some(s) = mix.sidetone.pop_front() {
                                sum_l += s * 0.92;
                                sum_r += s * 0.92;
                            }
                        }

                        if has_soundboard {
                            for clip in &mut mix.soundboard_clips {
                                if clip.pos < clip.samples.len() {
                                    let s = clip.samples[clip.pos] * clip.gain * out_scale;
                                    clip.pos += 1;
                                    sum_l += s;
                                    sum_r += s;
                                }
                            }
                        }

                        // Master brick-wall limiter (-1.5 dBFS ≈ 0.841)
                        let peak = sum_l.abs().max(sum_r.abs());
                        let ceil = 0.841f32;
                        let need = if peak > ceil { ceil / peak } else { 1.0 };
                        let mc = if need < master_gain {
                            master_atk
                        } else {
                            master_rel
                        };
                        master_gain += (need - master_gain) * mc;
                        let out_l = (sum_l * master_gain).clamp(-0.98, 0.98);
                        let out_r = (sum_r * master_gain).clamp(-0.98, 0.98);

                        out_bytes.extend_from_slice(&out_l.to_le_bytes());
                        out_bytes.extend_from_slice(&out_r.to_le_bytes());

                        if has_tracks {
                            let mono = ((out_l + out_r) * 0.5).clamp(-1.0, 1.0);
                            mix.aec_reverse.push_back((mono * 32767.0) as i16);
                        }
                    }

                    if !mix.soundboard_clips.is_empty() {
                        mix.soundboard_clips.retain(|c| c.pos < c.samples.len());
                    }
                }

                if render.write_to_device(&out_bytes, None).is_err() {
                    break;
                }
            }

            let _ = client.stop_stream();
        }
    }

    pub type MicTelemetryCallback = Arc<dyn Fn(NativeMicTestSample) + Send + Sync>;

    struct MicControlState {
        config: NativeEngineAudioConfig,
        config_gen: u64,
        muted: bool,
        bypassed: bool,
        sidetone: bool,
        speaking: bool,
        onset_frames: u8,
        last_loud_at: Option<Instant>,
    }

    /// Native Windows WASAPI microphone capture running our Rust DSP + WebRTC APM chain
    /// on a dedicated thread and pushing 10 ms frames into LiveKit's `NativeAudioSource`
    /// (and/or local sidetone + waveform telemetry during Mic Test).
    pub struct NativeMicCapture {
        control: Arc<Mutex<MicControlState>>,
        stop_flag: Arc<AtomicBool>,
        device_gen: Arc<AtomicU64>,
        desired_device_id: Arc<Mutex<String>>,
        speaker_notify: Option<Arc<Notify>>,
        thread: Option<JoinHandle<()>>,
    }

    impl NativeMicCapture {
        #[allow(clippy::too_many_arguments)]
        pub fn start(
            device_id: String,
            config: NativeEngineAudioConfig,
            start_muted: bool,
            bypassed: bool,
            sidetone: bool,
            audio_source: Option<NativeAudioSource>,
            runtime: tokio::runtime::Handle,
            playback: Arc<Mutex<Option<NativeAudioPlayback>>>,
            telemetry_cb: Option<MicTelemetryCallback>,
            speaker_notify: Option<Arc<Notify>>,
        ) -> Self {
            let control = Arc::new(Mutex::new(MicControlState {
                config,
                config_gen: 1,
                muted: start_muted,
                bypassed,
                sidetone,
                speaking: false,
                onset_frames: 0,
                last_loud_at: None,
            }));
            let stop_flag = Arc::new(AtomicBool::new(false));
            let device_gen = Arc::new(AtomicU64::new(1));
            let desired_device_id = Arc::new(Mutex::new(device_id));

            let t_ctrl = control.clone();
            let t_stop = stop_flag.clone();
            let t_gen = device_gen.clone();
            let t_dev = desired_device_id.clone();
            let t_notify = speaker_notify.clone();

            let thread = thread::Builder::new()
                .name("siq-wasapi-mic".to_string())
                .spawn(move || {
                    mic_capture_loop(
                        t_ctrl,
                        t_stop,
                        t_gen,
                        t_dev,
                        audio_source,
                        runtime,
                        playback,
                        telemetry_cb,
                        t_notify,
                    );
                })
                .ok();

            Self {
                control,
                stop_flag,
                device_gen,
                desired_device_id,
                speaker_notify,
                thread,
            }
        }

        pub fn set_device(&self, device_id: String) {
            *self.desired_device_id.lock() = device_id;
            self.device_gen.fetch_add(1, Ordering::SeqCst);
        }

        pub fn set_muted(&self, muted: bool) {
            let mut g = self.control.lock();
            g.muted = muted;
            if muted {
                g.speaking = false;
                g.onset_frames = 0;
                g.last_loud_at = None;
            }
            drop(g);
            if muted {
                if let Some(ref notify) = self.speaker_notify {
                    notify.notify_one();
                }
            }
        }

        pub fn set_bypassed(&self, bypassed: bool) {
            self.control.lock().bypassed = bypassed;
        }

        pub fn set_sidetone(&self, sidetone: bool) {
            self.control.lock().sidetone = sidetone;
        }

        pub fn update_config(&self, config: NativeEngineAudioConfig) {
            let mut g = self.control.lock();
            g.config = config;
            g.config_gen += 1;
        }

        pub fn is_speaking(&self) -> bool {
            let g = self.control.lock();
            if g.muted || !g.speaking {
                return false;
            }
            g.last_loud_at
                .map(|t| t.elapsed() <= Duration::from_millis(SPEAK_HOLD_MS))
                .unwrap_or(false)
        }

        pub fn stop(&mut self) {
            self.stop_flag.store(true, Ordering::SeqCst);
            if let Some(h) = self.thread.take() {
                let _ = h.join();
            }
        }
    }

    impl Drop for NativeMicCapture {
        fn drop(&mut self) {
            self.stop();
        }
    }

    fn open_wasapi_capture(device_id: &str) -> Result<(AudioClient, wasapi::Handle, WaveFormat), String> {
        let enumerator = DeviceEnumerator::new().map_err(|e| format!("WASAPI enum: {e}"))?;
        let device = if !device_id.is_empty() {
            enumerator
                .get_device(device_id)
                .or_else(|_| enumerator.get_default_device(Direction::Capture))
        } else {
            enumerator.get_default_device(Direction::Capture)
        }
        .map_err(|e| format!("WASAPI mic device: {e}"))?;

        let mut client = device
            .get_iaudioclient()
            .map_err(|e| format!("WASAPI mic client: {e}"))?;
        let desired = WaveFormat::new(32, 32, SampleType::Float, SAMPLE_RATE as usize, 1, None);
        let mode = StreamMode::EventsShared {
            autoconvert: true,
            buffer_duration_hns: 200_000, // 20 ms
        };
        client
            .initialize_client(&desired, Direction::Capture, mode, None)
            .map_err(|e| format!("WASAPI mic init: {e}"))?;
        let h_event = client
            .set_get_eventhandle()
            .map_err(|e| format!("WASAPI mic event: {e}"))?;
        Ok((client, h_event, desired))
    }

    #[allow(clippy::too_many_arguments)]
    fn mic_capture_loop(
        control: Arc<Mutex<MicControlState>>,
        stop_flag: Arc<AtomicBool>,
        device_gen: Arc<AtomicU64>,
        desired_device_id: Arc<Mutex<String>>,
        audio_source: Option<NativeAudioSource>,
        runtime: tokio::runtime::Handle,
        playback: Arc<Mutex<Option<NativeAudioPlayback>>>,
        telemetry_cb: Option<MicTelemetryCallback>,
        speaker_notify: Option<Arc<Notify>>,
    ) {
        let _ = initialize_mta();
        let initial_cfg = control.lock().config.clone();
        let mut applied_gen = control.lock().config_gen;
        let mut dsp = NativeVoiceDsp::new(&initial_cfg);

        let mut raw_bytes: VecDeque<u8> = VecDeque::with_capacity(FRAME_SAMPLES * 4 * 8);
        let mut in_f32 = [0.0f32; FRAME_SAMPLES];
        let mut out_i16 = [0i16; FRAME_SAMPLES];
        let mut out_f32 = [0.0f32; FRAME_SAMPLES];
        let mut aec_rev = [0i16; FRAME_SAMPLES];

        while !stop_flag.load(Ordering::Relaxed) {
            let gen = device_gen.load(Ordering::SeqCst);
            let dev_id = desired_device_id.lock().clone();
            let Ok((client, h_event, wave_fmt)) = open_wasapi_capture(&dev_id) else {
                thread::sleep(Duration::from_millis(500));
                continue;
            };
            let Ok(capture) = client.get_audiocaptureclient() else {
                thread::sleep(Duration::from_millis(500));
                continue;
            };
            if client.start_stream().is_err() {
                thread::sleep(Duration::from_millis(500));
                continue;
            }

            raw_bytes.clear();
            let block_align = wave_fmt.get_blockalign() as usize;

            while !stop_flag.load(Ordering::Relaxed) && device_gen.load(Ordering::SeqCst) == gen {
                let _ = h_event.wait_for_event(30);
                if stop_flag.load(Ordering::Relaxed) || device_gen.load(Ordering::SeqCst) != gen {
                    break;
                }

                loop {
                    let next_frames = match capture.get_next_packet_size() {
                        Ok(Some(n)) => n as usize,
                        _ => 0,
                    };
                    if next_frames == 0 {
                        break;
                    }
                    let needed = next_frames.saturating_mul(block_align);
                    if raw_bytes.capacity() - raw_bytes.len() < needed {
                        raw_bytes.reserve(needed);
                    }
                    if capture.read_from_device_to_deque(&mut raw_bytes).is_err() {
                        break;
                    }

                    let bytes_per_10ms = FRAME_SAMPLES * 4;
                    while raw_bytes.len() >= bytes_per_10ms {
                        for slot in in_f32.iter_mut() {
                            let b0 = raw_bytes.pop_front().unwrap_or(0);
                            let b1 = raw_bytes.pop_front().unwrap_or(0);
                            let b2 = raw_bytes.pop_front().unwrap_or(0);
                            let b3 = raw_bytes.pop_front().unwrap_or(0);
                            *slot = f32::from_le_bytes([b0, b1, b2, b3]);
                        }

                        // Sync live config & mute/bypass flags
                        let (muted, bypassed, sidetone) = {
                            let g = control.lock();
                            if g.config_gen != applied_gen {
                                applied_gen = g.config_gen;
                                dsp.apply_config(&g.config);
                            }
                            (g.muted, g.bypassed, g.sidetone)
                        };
                        dsp.set_bypass(bypassed);

                        // Drain speaker reverse audio into WebRTC AEC3
                        if let Some(ref pb) = *playback.lock() {
                            while pb.pop_aec_reverse_480(&mut aec_rev) {
                                dsp.feed_aec_reverse(&mut aec_rev);
                            }
                        }

                        let (_dsp_rms, telemetry_opt) =
                            dsp.process_frame(&in_f32, &mut out_i16, &mut out_f32, muted);

                        // Measure RMS strictly from the post-DSP/post-gate transmitted PCM frame
                        let tx_rms = if muted {
                            0.0f32
                        } else {
                            let mut sq = 0.0f64;
                            for &s in &out_i16 {
                                let f = s as f64 / 32768.0;
                                sq += f * f;
                            }
                            (sq / FRAME_SAMPLES as f64).sqrt() as f32
                        };

                        {
                            let now = Instant::now();
                            let mut g = control.lock();
                            let mut changed = false;
                            if muted {
                                if g.speaking {
                                    g.speaking = false;
                                    changed = true;
                                }
                                g.onset_frames = 0;
                                g.last_loud_at = None;
                            } else if g.speaking {
                                if tx_rms >= LOCAL_SPEAK_CLOSE_RMS {
                                    g.last_loud_at = Some(now);
                                } else if g
                                    .last_loud_at
                                    .map(|t| now.duration_since(t) > Duration::from_millis(SPEAK_HOLD_MS))
                                    .unwrap_or(true)
                                {
                                    g.speaking = false;
                                    g.onset_frames = 0;
                                    changed = true;
                                }
                            } else if tx_rms >= LOCAL_SPEAK_OPEN_RMS * 3.0 {
                                g.speaking = true;
                                g.onset_frames = SPEAK_ONSET_FRAMES;
                                g.last_loud_at = Some(now);
                                changed = true;
                            } else if tx_rms >= LOCAL_SPEAK_OPEN_RMS {
                                g.onset_frames = g.onset_frames.saturating_add(1);
                                if g.onset_frames >= SPEAK_ONSET_FRAMES {
                                    g.speaking = true;
                                    g.last_loud_at = Some(now);
                                    changed = true;
                                }
                            } else {
                                g.onset_frames = 0;
                            }
                            drop(g);
                            if changed {
                                if let Some(ref notify) = speaker_notify {
                                    notify.notify_one();
                                }
                            }
                        }

                        // Push to LiveKit NativeAudioSource when in a voice room
                        if let Some(ref src) = audio_source {
                            let frame = AudioFrame {
                                data: Cow::Borrowed(&out_i16),
                                sample_rate: SAMPLE_RATE,
                                num_channels: 1,
                                samples_per_channel: FRAME_SAMPLES as u32,
                            };
                            let _ = runtime.block_on(src.capture_frame(&frame));
                        }

                        // Push sidetone during Mic Test ("Hear Myself")
                        if sidetone {
                            if let Some(ref pb) = *playback.lock() {
                                pb.push_sidetone_mono(&out_f32);
                            }
                        }

                        // Emit 20 Hz telemetry + 128-point waveform during Mic Test
                        if let (Some(cb), Some(telemetry)) = (&telemetry_cb, telemetry_opt) {
                            emit_mic_sample(cb, telemetry, &out_f32);
                        }
                    }
                }
            }

            let _ = client.stop_stream();
        }
    }

    fn emit_mic_sample(
        cb: &MicTelemetryCallback,
        telemetry: NativeTelemetry,
        frame: &[f32; FRAME_SAMPLES],
    ) {
        let mut waveform = Vec::with_capacity(128);
        for i in 0..128 {
            let idx = (i * FRAME_SAMPLES) / 128;
            waveform.push(frame[idx]);
        }
        cb(NativeMicTestSample {
            telemetry,
            waveform,
        });
    }
}

#[cfg(windows)]
pub use imp::{NativeAudioPlayback, NativeMicCapture};
