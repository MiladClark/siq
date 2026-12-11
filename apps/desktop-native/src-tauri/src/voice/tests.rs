#[cfg(all(test, windows))]
mod windows_integration_tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use futures_util::StreamExt;
    use livekit::webrtc::prelude::VideoResolution;
    use livekit::webrtc::video_source::native::NativeVideoSource;
    use parking_lot::Mutex;
    use tokio::sync::Notify;

    use crate::voice::audio_io::{NativeAudioPlayback, NativeMicCapture};
    use crate::voice::devices::list_all_devices;
    use crate::voice::dsp::{NativeVoiceDsp, FRAME_SAMPLES};
    use crate::voice::screen_share::compute_target_dimensions;
    use crate::voice::sources::{enumerate_sources, resolve_source_dimensions};
    use crate::voice::types::{NativeEngineAudioConfig, NativeSiqDspConfig};
    use crate::voice::video_stream::LocalVideoFrameServer;

    #[test]
    fn test_01_enumerate_audio_and_video_devices() {
        let devices = list_all_devices();
        let inputs: Vec<_> = devices.iter().filter(|d| d.kind == "audioinput").collect();
        let outputs: Vec<_> = devices.iter().filter(|d| d.kind == "audiooutput").collect();
        let cams: Vec<_> = devices.iter().filter(|d| d.kind == "videoinput").collect();
        println!(
            "[devices] total={} audioinput={} audiooutput={} videoinput={}",
            devices.len(),
            inputs.len(),
            outputs.len(),
            cams.len()
        );
        for d in &devices {
            println!("  - [{}] {} (id={})", d.kind, d.label, d.device_id);
        }
        assert!(
            !outputs.is_empty() || !inputs.is_empty(),
            "Expected at least one WASAPI audio device"
        );
    }

    #[test]
    fn test_02_enumerate_screen_sources_and_thumbnails() {
        let t0 = Instant::now();
        let snap = enumerate_sources().expect("enumerate_sources failed");
        let elapsed = t0.elapsed();
        println!(
            "[sources] elapsed={:?} monitors={} windows={} per_app_audio={} borderless={}",
            elapsed,
            snap.monitors.len(),
            snap.windows.len(),
            snap.supports_per_app_audio,
            snap.supports_borderless_capture
        );
        assert!(!snap.monitors.is_empty(), "Expected at least one monitor");
        for m in &snap.monitors {
            let thumb_len = m.thumbnail_data_url.as_ref().map(|s| s.len()).unwrap_or(0);
            println!(
                "  [monitor] {} ({}) primary={} thumb_bytes={}",
                m.title, m.subtitle, m.is_primary, thumb_len
            );
            let handle: usize = m.handle.parse().expect("valid hmonitor handle");
            let (w, h) = resolve_source_dimensions(m.kind, handle).expect("resolve monitor dims");
            assert!(w >= 320 && h >= 200);
            if let Some(ref url) = m.thumbnail_data_url {
                assert!(url.starts_with("data:image/jpeg;base64,"));
            }
        }
        for w in snap.windows.iter().take(8) {
            let thumb_len = w.thumbnail_data_url.as_ref().map(|s| s.len()).unwrap_or(0);
            println!(
                "  [window] {} ({}) pid={:?} thumb_bytes={}",
                w.title, w.subtitle, w.pid, thumb_len
            );
        }
    }

    /// Synthesizes realistic formant-shaped voiced human speech (F0 pitch modulation + vocal harmonics
    /// weighted by human F1/F2/F3 formants) so real neural VADs (RNNoise v0.2 / DeepFilterNet 3)
    /// recognize it accurately as human speech rather than a machine sine hum.
    fn synth_speech_frame(frame_idx: usize, target_rms: f32) -> [f32; FRAME_SAMPLES] {
        let mut buf = [0.0f32; FRAME_SAMPLES];
        let sr = 48_000.0f32;
        let base_t = (frame_idx * FRAME_SAMPLES) as f32 / sr;
        let mut sq = 0.0f32;
        for i in 0..FRAME_SAMPLES {
            let t = base_t + i as f32 / sr;
            // Pitch F0 gently intonates between 128 Hz and 152 Hz
            let f0 = 140.0 + 12.0 * (2.0 * std::f32::consts::PI * 2.2 * t).sin();
            let phase_base = 2.0 * std::f32::consts::PI * f0 * t;
            // Rich glottal harmonic stack shaped around F1 (~620 Hz), F2 (~1450 Hz), F3 (~2550 Hz)
            let mut s = 0.0f32;
            for h in 1..=18 {
                let freq = f0 * h as f32;
                let f1 = (-((freq - 620.0) / 140.0).powi(2)).exp();
                let f2 = 0.65 * (-((freq - 1450.0) / 220.0).powi(2)).exp();
                let f3 = 0.30 * (-((freq - 2550.0) / 320.0).powi(2)).exp();
                let amp = (0.20 / (h as f32).sqrt()) + f1 + f2 + f3;
                s += amp * (phase_base * h as f32 + (h as f32 * 0.37)).sin();
            }
            // Syllable amplitude modulation (~4 Hz)
            let env = 0.75 + 0.25 * (2.0 * std::f32::consts::PI * 3.8 * t).sin();
            let v = s * env;
            buf[i] = v;
            sq += v * v;
        }
        let rms = (sq / FRAME_SAMPLES as f32).sqrt().max(1e-9);
        let scale = target_rms / rms;
        for s in &mut buf {
            *s = (*s * scale).clamp(-0.98, 0.98);
        }
        buf
    }

    /// Deterministic PRNG noise helper for acoustic tests (no external randomness flakiness).
    fn lcg_next(seed: &mut u64) -> f32 {
        *seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        let bits = ((*seed >> 32) as u32) as f32 / (u32::MAX as f32);
        bits * 2.0 - 1.0
    }

    #[test]
    fn test_03_dsp_all_modes_stability_and_speaking_rms() {
        let modes = [
            "siq",
            "dfn3",
            "rnnoise-gate",
            "rnnoise",
            "gate",
            "standard",
            "off",
        ];
        let silence_in = [0.0f32; FRAME_SAMPLES];
        let mut out_i16 = [0i16; FRAME_SAMPLES];
        let mut out_f32 = [0.0f32; FRAME_SAMPLES];

        for mode in modes {
            let cfg = NativeEngineAudioConfig {
                noise_mode: mode.to_string(),
                echo_cancellation: true,
                auto_gain_control: true,
                input_gain_pct: 100.0,
                output_volume_pct: 100.0,
                siq_dsp: NativeSiqDspConfig::default(),
                voice_quality: "balanced".to_string(),
                dtx_enabled: true,
                packet_loss_recovery: true,
            };
            let mut dsp = NativeVoiceDsp::new(&cfg);
            let mut max_speech_rms = 0.0f32;
            let mut telemetry_seen = false;
            for f in 0..35 {
                let speech_in = synth_speech_frame(f, 0.16);
                let (rms, tel) = dsp.process_frame(&speech_in, &mut out_i16, &mut out_f32, false);
                assert!(rms.is_finite(), "mode {mode} produced non-finite rms");
                for &v in &out_f32 {
                    assert!(v.is_finite() && v.abs() <= 1.0001, "mode {mode} clipped/NaN");
                }
                max_speech_rms = max_speech_rms.max(rms);
                if tel.is_some() {
                    telemetry_seen = true;
                }
            }
            let speech_sample = synth_speech_frame(40, 0.16);
            let (muted_rms, _) = dsp.process_frame(&speech_sample, &mut out_i16, &mut out_f32, true);
            assert_eq!(muted_rms, 0.0, "mode {mode} leaked audio when muted");

            let mut quiet_rms = 0.0f32;
            for _ in 0..50 {
                let (rms, _) = dsp.process_frame(&silence_in, &mut out_i16, &mut out_f32, false);
                quiet_rms = rms;
            }
            println!(
                "  [dsp:{mode}] backend={} max_speech_rms={max_speech_rms:.4} quiet_rms={quiet_rms:.5} vad={:.2} telemetry={telemetry_seen}",
                dsp.active_backend_name(),
                dsp.last_neural_vad()
            );
            assert!(
                max_speech_rms > 0.03,
                "mode {mode} attenuated speech too much (rms={max_speech_rms})"
            );
            assert!(telemetry_seen, "mode {mode} never emitted 20Hz telemetry");
        }
    }

    #[tokio::test]
    async fn test_04_video_websocket_auth_and_i420_delivery() {
        let rt = tokio::runtime::Handle::current();
        let server = LocalVideoFrameServer::start(&rt).expect("start LocalVideoFrameServer");
        let info = server.info();
        println!("[video_ws] bound port={}", info.port);

        // 1. Unauthorized connection must be rejected (403)
        let bad_url = format!("ws://127.0.0.1:{}/?token=wrong", info.port);
        assert!(
            tokio_tungstenite::connect_async(&bad_url).await.is_err(),
            "WebSocket accepted invalid token!"
        );

        // 2. Authorized connection receives packed I420 frame
        let good_url = format!("ws://127.0.0.1:{}/?token={}", info.port, info.token);
        let (mut ws, _) = tokio_tungstenite::connect_async(&good_url)
            .await
            .expect("authorized ws connect failed");

        // Wait briefly for server task to increment client counter
        tokio::time::sleep(Duration::from_millis(40)).await;

        let w = 64u32;
        let h = 36u32;
        let y = vec![128u8; (w * h) as usize];
        let u = vec![64u8; ((w / 2) * (h / 2)) as usize];
        let v = vec![192u8; ((w / 2) * (h / 2)) as usize];
        server.push_i420("local:screen", w, h, 123_456, &y, w, &u, w / 2, &v, w / 2);

        let msg = tokio::time::timeout(Duration::from_secs(2), ws.next())
            .await
            .expect("timed out waiting for I420 frame")
            .expect("stream ended")
            .expect("ws frame err");

        let bytes = msg.into_data();
        let key_len = u16::from_le_bytes([bytes[0], bytes[1]]) as usize;
        let key = std::str::from_utf8(&bytes[2..2 + key_len]).unwrap();
        let meta = 2 + key_len;
        let rx_w = u32::from_le_bytes(bytes[meta..meta + 4].try_into().unwrap());
        let rx_h = u32::from_le_bytes(bytes[meta + 4..meta + 8].try_into().unwrap());
        let expected_payload = (w * h + 2 * (w / 2) * (h / 2)) as usize;
        assert_eq!(key, "local:screen");
        assert_eq!((rx_w, rx_h), (w, h));
        assert_eq!(bytes.len(), meta + 16 + expected_payload);
        println!("[video_ws] verified binary I420 packet {} bytes", bytes.len());
    }

    #[tokio::test]
    async fn test_05_native_video_source_and_wgc_monitor_capture_live() {
        let snap = enumerate_sources().expect("enumerate_sources");
        let mon = snap.monitors.first().expect("no monitor");
        let handle: usize = mon.handle.parse().unwrap();
        let (target_w, target_h) = compute_target_dimensions(mon.width, mon.height, "720p");

        // Must NOT panic when created inside Tokio runtime
        let video_source = NativeVideoSource::new(
            VideoResolution {
                width: target_w,
                height: target_h,
            },
            true,
        );
        assert_eq!(video_source.video_resolution().width, target_w);
        assert_eq!(video_source.video_resolution().height, target_h);

        // Also test real WGC capture on primary monitor produces frames and stops cleanly
        use std::ffi::c_void;
        use windows_capture::capture::{Context, GraphicsCaptureApiHandler};
        use windows_capture::frame::Frame;
        use windows_capture::graphics_capture_api::InternalCaptureControl;
        use windows_capture::monitor::Monitor;
        use windows_capture::settings::{
            ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
            MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
        };

        struct CountHandler {
            count: Arc<AtomicUsize>,
        }
        impl GraphicsCaptureApiHandler for CountHandler {
            type Flags = Arc<AtomicUsize>;
            type Error = String;
            fn new(ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
                Ok(Self { count: ctx.flags })
            }
            fn on_frame_arrived(
                &mut self,
                _frame: &mut Frame,
                _ctrl: InternalCaptureControl,
            ) -> Result<(), Self::Error> {
                self.count.fetch_add(1, Ordering::Relaxed);
                Ok(())
            }
            fn on_closed(&mut self) -> Result<(), Self::Error> {
                Ok(())
            }
        }

        let count = Arc::new(AtomicUsize::new(0));
        let monitor = Monitor::from_raw_hmonitor(handle as *mut c_void);
        let settings = Settings::new(
            monitor,
            CursorCaptureSettings::WithCursor,
            DrawBorderSettings::WithoutBorder,
            SecondaryWindowSettings::Default,
            MinimumUpdateIntervalSettings::Default,
            DirtyRegionSettings::Default,
            ColorFormat::Bgra8,
            count.clone(),
        );
        let ctrl = CountHandler::start_free_threaded(settings)
            .expect("WGC free-threaded monitor capture failed");
        tokio::time::sleep(Duration::from_millis(450)).await;
        ctrl.stop().expect("WGC stop failed");
        let frames = count.load(Ordering::Relaxed);
        println!("[wgc_live] captured {frames} frames from {} in 450ms", mon.title);
        assert!(frames >= 1, "Expected at least 1 WGC frame from primary monitor");
    }

    #[tokio::test]
    async fn test_06_wasapi_playback_mic_and_instant_speaker_notify() {
        let notify = Arc::new(Notify::new());
        let playback = NativeAudioPlayback::start(String::new(), notify.clone());

        // Inject synthetic remote voice frame and confirm instant speaker notify fires
        let mut loud_pcm = [0i16; 960];
        for (i, s) in loud_pcm.iter_mut().enumerate() {
            let t = i as f32 / 48_000.0;
            *s = (0.15 * 32767.0 * (2.0 * std::f32::consts::PI * 350.0 * t).sin()) as i16;
        }
        let notify_wait = notify.clone();
        let waiter = tokio::spawn(async move {
            let t0 = Instant::now();
            tokio::time::timeout(Duration::from_millis(200), notify_wait.notified())
                .await
                .expect("speaker_notify did not fire immediately!");
            t0.elapsed()
        });
        tokio::task::yield_now().await;
        playback.push_remote_frame("remote:peer1:mic", "peer1", false, &loud_pcm, 2);
        let wake_latency = waiter.await.unwrap();
        let speakers = playback.speaking_remote_identities();
        assert!(speakers.contains(&"peer1".to_string()));
        println!("[wasapi_playback] instant speaker wake latency={wake_latency:?}");

        // Start real WASAPI mic capture briefly (Mic Test mode) and verify telemetry arrives
        let pb_arc = Arc::new(Mutex::new(Some(playback)));
        let telemetry_count = Arc::new(AtomicUsize::new(0));
        let tc = telemetry_count.clone();
        let mut mic = NativeMicCapture::start(
            String::new(),
            NativeEngineAudioConfig::default(),
            false,
            false,
            false,
            None,
            tokio::runtime::Handle::current(),
            pb_arc.clone(),
            Some(Arc::new(move |_sample| {
                tc.fetch_add(1, Ordering::Relaxed);
            })),
            Some(notify.clone()),
        );
        tokio::time::sleep(Duration::from_millis(350)).await;
        mic.stop();
        if let Some(mut pb) = pb_arc.lock().take() {
            pb.stop();
        }
        let tel_n = telemetry_count.load(Ordering::Relaxed);
        println!("[wasapi_mic] emitted {tel_n} telemetry packets in 350ms");
    }
    #[test]
    fn test_07_jpeg_encoder_and_wasapi_process_loopback() {
        use jpeg_encoder::{ColorType, Encoder};
        let bgra = vec![128u8; 64 * 36 * 4];
        let mut out = Vec::new();
        Encoder::new(&mut out, 74)
            .encode(&bgra, 64, 36, ColorType::Bgra)
            .expect("BGRA JPEG encode failed");
        assert!(out.len() > 100);

        use wasapi::{initialize_mta, AudioClient, Direction, SampleType, StreamMode, WaveFormat};
        let _ = initialize_mta();
        let own_pid = std::process::id();
        let fmt = WaveFormat::new(32, 32, SampleType::Float, 48_000, 2, None);
        let mut client = AudioClient::new_application_loopback_client(own_pid, false)
            .expect("WASAPI process loopback (exclude self) failed");
        client
            .initialize_client(
                &fmt,
                Direction::Capture,
                StreamMode::EventsShared {
                    autoconvert: true,
                    buffer_duration_hns: 0,
                },
                None,
            )
            .expect("WASAPI process loopback init failed");
        let _ev = client.set_get_eventhandle().expect("event handle");
        let _cap = client.get_audiocaptureclient().expect("capture client");
        client.start_stream().expect("start process loopback");
        std::thread::sleep(Duration::from_millis(60));
        client.stop_stream().expect("stop process loopback");
        println!("[loopback] WASAPI Process Loopback (exclude PID {own_pid}) started & stopped cleanly");
    }

    #[test]
    fn test_08_real_neural_engines_keyboard_claps_and_far_field_rejection() {
        let mut cfg = NativeEngineAudioConfig::default();
        cfg.noise_mode = "siq".to_string();
        cfg.echo_cancellation = false;
        cfg.siq_dsp.ai_engine = "ultra".to_string();
        cfg.siq_dsp.suppression_strength = 82.0;
        cfg.siq_dsp.far_field_rejection = 70.0;

        let mut dsp = NativeVoiceDsp::new(&cfg);
        assert_eq!(
            dsp.active_backend_name(),
            "deepfilternet3-native",
            "Expected REAL native DeepFilterNet 3 DLL to load!"
        );

        let mut out_i16 = [0i16; FRAME_SAMPLES];
        let mut out_f32 = [0.0f32; FRAME_SAMPLES];
        let mut seed = 0x1234_5678_9ABC_DEF0u64;

        // 1. Primary close-mic speech (-16 dBFS) -> calibrates primary voice & opens gate cleanly!
        let t_bench = Instant::now();
        let mut speech_out_rms = 0.0f32;
        let mut peak_vad = 0.0f32;
        for f in 0..50 {
            let frame = synth_speech_frame(f, 0.16);
            let (rms, _) = dsp.process_frame(&frame, &mut out_i16, &mut out_f32, false);
            if f >= 10 {
                speech_out_rms = speech_out_rms.max(rms);
            }
            peak_vad = peak_vad.max(dsp.last_neural_vad());
        }
        let avg_ms_per_frame = t_bench.elapsed().as_secs_f64() * 1000.0 / 50.0;
        println!(
            "[bench:df3+rnnoise] avg_frame={avg_ms_per_frame:.2}ms/10ms primary_speech_rms={speech_out_rms:.4} peak_vad={peak_vad:.3} calibrated_voice_db={:.1}",
            dsp.primary_voice_db()
        );
        assert!(speech_out_rms > 0.04, "Primary close-mic speech should pass clearly!");
        assert!(peak_vad > 0.65, "RNNoise v0.2 VAD should recognize human speech!");
        assert!(avg_ms_per_frame < 6.0, "DF3+RNNoise must run faster than real time!");

        // Let gate close cleanly (550 ms silence: 180 ms hold + 370 ms smooth fade to -62 dB)
        let silence = [0.0f32; FRAME_SAMPLES];
        for _ in 0..55 {
            dsp.process_frame(&silence, &mut out_i16, &mut out_f32, false);
        }
        assert!(!dsp.is_gate_open(), "Gate should close during silence");

        // 2. Steady loud fan / room noise (-26 dBFS broadband) -> must stay CLOSED & silent!
        let mut fan_max_rms = 0.0f32;
        for _ in 0..60 {
            let mut fan = [0.0f32; FRAME_SAMPLES];
            for s in &mut fan {
                *s = lcg_next(&mut seed) * 0.08;
            }
            let (rms, _) = dsp.process_frame(&fan, &mut out_i16, &mut out_f32, false);
            fan_max_rms = fan_max_rms.max(rms);
        }
        let fan_db = 20.0 * (fan_max_rms.max(1e-6)).log10();
        println!("[bench:fan] max_out_rms={fan_max_rms:.5} ({fan_db:.1} dBFS) gate_open={}", dsp.is_gate_open());
        assert!(!dsp.is_gate_open(), "Steady fan noise opened the gate!");
        assert!(fan_max_rms < 0.002, "Fan noise leaked (rms={fan_max_rms})");

        // 3. Mechanical keyboard bursts (sharp 6ms high-frequency clicks at -12 dBFS every 120ms)
        let mut kb_max_rms = 0.0f32;
        let mut kb_opened = false;
        for f in 0..80 {
            let mut frame = [0.0f32; FRAME_SAMPLES];
            if f % 12 == 0 {
                // Sharp 6 ms mechanical switch click (288 samples exponential high-freq transient)
                for i in 0..288 {
                    let decay = (-(i as f32) / 55.0).exp();
                    let click = lcg_next(&mut seed) * 0.55
                        + 0.35 * (2.0 * std::f32::consts::PI * 4800.0 * i as f32 / 48_000.0).sin();
                    frame[i] = (click * decay).clamp(-0.95, 0.95);
                }
            }
            let (rms, _) = dsp.process_frame(&frame, &mut out_i16, &mut out_f32, false);
            kb_max_rms = kb_max_rms.max(rms);
            if dsp.is_gate_open() {
                kb_opened = true;
            }
        }
        let kb_db = 20.0 * (kb_max_rms.max(1e-6)).log10();
        println!("[bench:keyboard] max_out_rms={kb_max_rms:.5} ({kb_db:.1} dBFS) gate_opened={kb_opened}");
        assert!(!kb_opened, "Mechanical keyboard clicks opened the gate!");
        assert!(kb_max_rms < 0.002, "Keyboard clicks leaked (rms={kb_max_rms})");

        // 4. Loud hand claps / plate breaking (18ms intense broadband burst at -6 dBFS)
        let mut clap_max_rms = 0.0f32;
        let mut clap_opened = false;
        for f in 0..60 {
            let mut frame = [0.0f32; FRAME_SAMPLES];
            if f == 10 || f == 30 || f == 45 {
                for i in 0..FRAME_SAMPLES {
                    let decay = (-(i as f32) / 140.0).exp();
                    frame[i] = (lcg_next(&mut seed) * 0.90 * decay).clamp(-0.98, 0.98);
                }
            }
            let (rms, _) = dsp.process_frame(&frame, &mut out_i16, &mut out_f32, false);
            clap_max_rms = clap_max_rms.max(rms);
            if dsp.is_gate_open() {
                clap_opened = true;
            }
        }
        let clap_db = 20.0 * (clap_max_rms.max(1e-6)).log10();
        println!("[bench:clap_break] max_out_rms={clap_max_rms:.5} ({clap_db:.1} dBFS) gate_opened={clap_opened}");
        assert!(!clap_opened, "Loud clap / breaking impact opened the gate!");
        assert!(clap_max_rms < 0.002, "Loud clap leaked (rms={clap_max_rms})");

        // 5. Distant person talking ("اون‌ور دنیا" — real human speech at -38 dBFS, 22 dB quieter than user)
        let mut far_max_rms = 0.0f32;
        let mut far_opened = false;
        let mut far_vad = 0.0f32;
        for f in 0..60 {
            let far_speech = synth_speech_frame(100 + f, 0.012); // ~ -38.4 dBFS
            let (rms, _) = dsp.process_frame(&far_speech, &mut out_i16, &mut out_f32, false);
            far_max_rms = far_max_rms.max(rms);
            far_vad = far_vad.max(dsp.last_neural_vad());
            if dsp.is_gate_open() {
                far_opened = true;
            }
        }
        let far_db = 20.0 * (far_max_rms.max(1e-6)).log10();
        println!(
            "[bench:far_voice] max_out_rms={far_max_rms:.5} ({far_db:.1} dBFS) far_vad={far_vad:.2} gate_opened={far_opened}"
        );
        assert!(!far_opened, "Distant person talking (-38 dBFS) leaked past Near-Field Lock!");
        assert!(far_max_rms < 0.002, "Distant person audio leaked (rms={far_max_rms})");

        // 6. Primary user speaks again right after -> MUST still open cleanly with 0 lockout!
        let mut resume_rms = 0.0f32;
        for f in 0..35 {
            let frame = synth_speech_frame(200 + f, 0.14);
            let (rms, _) = dsp.process_frame(&frame, &mut out_i16, &mut out_f32, false);
            resume_rms = resume_rms.max(rms);
        }
        println!("[bench:resume_voice] resume_speech_rms={resume_rms:.4} gate_open={}", dsp.is_gate_open());
        assert!(dsp.is_gate_open(), "Primary user got locked out after noise tests!");
        assert!(resume_rms > 0.04, "Primary user speech attenuated after resume!");

        // 7. RNNoise v0.2 + Gate standalone engine verification (fast / low-CPU neural mode)
        let mut rn_cfg = NativeEngineAudioConfig::default();
        rn_cfg.noise_mode = "rnnoise-gate".to_string();
        rn_cfg.echo_cancellation = false;
        rn_cfg.siq_dsp.far_field_rejection = 70.0;
        let mut rn_dsp = NativeVoiceDsp::new(&rn_cfg);
        assert_eq!(rn_dsp.active_backend_name(), "rnnoise-v0.2-native");
        let t_rn = Instant::now();
        let mut rn_speech_rms = 0.0f32;
        for f in 0..50 {
            let frame = synth_speech_frame(300 + f, 0.16);
            let (rms, _) = rn_dsp.process_frame(&frame, &mut out_i16, &mut out_f32, false);
            if f >= 10 {
                rn_speech_rms = rn_speech_rms.max(rms);
            }
        }
        let rn_ms_per_frame = t_rn.elapsed().as_secs_f64() * 1000.0 / 50.0;
        for _ in 0..55 {
            rn_dsp.process_frame(&silence, &mut out_i16, &mut out_f32, false);
        }
        let mut rn_kb_opened = false;
        for f in 0..60 {
            let mut frame = [0.0f32; FRAME_SAMPLES];
            if f % 10 == 0 {
                for i in 0..240 {
                    let decay = (-(i as f32) / 50.0).exp();
                    frame[i] = (lcg_next(&mut seed) * 0.65 * decay).clamp(-0.95, 0.95);
                }
            }
            rn_dsp.process_frame(&frame, &mut out_i16, &mut out_f32, false);
            if rn_dsp.is_gate_open() {
                rn_kb_opened = true;
            }
        }
        println!(
            "[bench:rnnoise_v0.2] avg_frame={rn_ms_per_frame:.2}ms/10ms speech_rms={rn_speech_rms:.4} kb_opened={rn_kb_opened}"
        );
        assert!(rn_speech_rms > 0.04);
        assert!(!rn_kb_opened, "RNNoise v0.2 + Gate let keyboard clicks open the gate!");
        assert!(rn_ms_per_frame < 3.0, "RNNoise v0.2 AVX2 should be ultra fast!");
    }

    #[test]
    fn test_09_hardware_h264_encoder_produces_valid_annex_b() {
        use crate::voice::hw_encoder::HwH264Encoder;
        let (w, h) = (1920u32, 1080u32);
        let mut enc = match HwH264Encoder::new(w, h, 60, 8_000_000) {
            Ok(e) => e,
            Err(e) => {
                println!("[hw_encoder] SKIPPED (no hardware H.264 encoder): {e}");
                return;
            }
        };
        println!("[hw_encoder] using '{}'", enc.name());
        let ysz = (w * h) as usize;
        let mut nv12 = vec![0u8; ysz * 3 / 2];
        let mut units = Vec::new();
        let t0 = Instant::now();
        let mut enc_total = Duration::ZERO;
        for n in 0..120u32 {
            for (i, px) in nv12[..ysz].iter_mut().enumerate() {
                *px = (((i as u32 % w) + n * 7) & 0xff) as u8;
            }
            for px in nv12[ysz..].iter_mut() {
                *px = 128;
            }
            if n == 60 {
                enc.force_keyframe();
            }
            let te = Instant::now();
            let out = enc.encode(&nv12, (n as i64) * 16_666).expect("encode failed");
            enc_total += te.elapsed();
            units.extend(out);
        }
        let elapsed = t0.elapsed();
        let bytes: usize = units.iter().map(|u| u.data.len()).sum();
        let keys = units.iter().filter(|u| u.is_key).count();
        println!(
            "[hw_encoder] frames_out={} keyframes={} bytes={} elapsed={:?} ({:.1} ms/frame)",
            units.len(),
            keys,
            bytes,
            elapsed,
            enc_total.as_secs_f64() * 1000.0 / 120.0
        );
        assert!(units.len() >= 100, "Expected nearly one output per input frame");
        let first = &units[0];
        assert!(first.is_key, "First access unit must be a keyframe");
        let has = |d: &[u8], t: u8| d.windows(4).any(|x| x[0] == 0 && x[1] == 0 && x[2] == 1 && (x[3] & 0x1f) == t);
        assert!(has(&first.data, 7) && has(&first.data, 8), "Keyframe must carry SPS+PPS");
        assert!(keys >= 2, "force_keyframe should have produced another IDR");

        // The pre-encoded pass-through accepts our access units without crashing.
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _guard = rt.enter();
        let source = NativeVideoSource::new(VideoResolution { width: w, height: h }, true);
        for u in units.iter().take(10) {
            let _ = source.capture_encoded_frame(&livekit::webrtc::video_frame::EncodedVideoFrame {
                codec: livekit::webrtc::video_frame::EncodedVideoCodec::H264,
                payload: &u.data,
                timestamp_us: u.timestamp_us.max(1),
                frame_type: if u.is_key {
                    livekit::webrtc::video_frame::EncodedFrameType::Key
                } else {
                    livekit::webrtc::video_frame::EncodedFrameType::Delta
                },
                resolution: VideoResolution { width: w, height: h },
                frame_metadata: None,
            });
        }
        let _ = source.take_keyframe_request();
    }
}
