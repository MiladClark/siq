#[cfg(windows)]
mod imp {
    use std::borrow::Cow;
    use std::collections::VecDeque;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc;
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::Duration;

    use livekit::webrtc::audio_frame::AudioFrame;
    use livekit::webrtc::audio_source::native::NativeAudioSource;
    use wasapi::{
        initialize_mta, AudioClient, DeviceEnumerator, Direction, SampleType, StreamMode, WaveFormat,
    };

    use crate::screen_share::types::ScreenAudioMode;

    pub const AUDIO_SAMPLE_RATE: u32 = 48_000;
    pub const AUDIO_CHANNELS: u32 = 2;
    const FRAME_SAMPLES_PER_CHANNEL: usize = (AUDIO_SAMPLE_RATE / 100) as usize; // 10ms = 480
    const FRAME_TOTAL_SAMPLES: usize = FRAME_SAMPLES_PER_CHANNEL * AUDIO_CHANNELS as usize; // 960

    pub struct NativeAudioCapture {
        stop_flag: Arc<AtomicBool>,
        thread_handle: Option<JoinHandle<()>>,
        pub label: String,
    }

    enum LoopbackBackend {
        EventDriven {
            audio_client: AudioClient,
            h_event: wasapi::Handle,
            label: String,
        },
        Polling {
            audio_client: AudioClient,
            label: String,
        },
    }

    fn open_process_loopback(
        pid: u32,
        include_tree: bool,
        desired_format: &WaveFormat,
        label: String,
    ) -> Result<LoopbackBackend, String> {
        let mut audio_client = AudioClient::new_application_loopback_client(pid, include_tree)
            .map_err(|e| format!("Process loopback unavailable: {e}"))?;
        let mode = StreamMode::EventsShared {
            autoconvert: true,
            buffer_duration_hns: 0,
        };
        audio_client
            .initialize_client(desired_format, Direction::Capture, mode, None)
            .map_err(|e| format!("Process loopback init failed: {e}"))?;
        let h_event = audio_client
            .set_get_eventhandle()
            .map_err(|e| format!("Process loopback event handle failed: {e}"))?;
        Ok(LoopbackBackend::EventDriven {
            audio_client,
            h_event,
            label,
        })
    }

    fn open_default_render_loopback(desired_format: &WaveFormat) -> Result<LoopbackBackend, String> {
        let enumerator = DeviceEnumerator::new()
            .map_err(|e| format!("Failed to create WASAPI device enumerator: {e}"))?;
        let device = enumerator
            .get_default_device(Direction::Render)
            .map_err(|e| format!("No default playback device found: {e}"))?;
        let mut audio_client = device
            .get_iaudioclient()
            .map_err(|e| format!("Failed to open playback device client: {e}"))?;
        let mode = StreamMode::PollingShared {
            autoconvert: true,
            buffer_duration_hns: 200_000, // 20ms
        };
        audio_client
            .initialize_client(desired_format, Direction::Capture, mode, None)
            .map_err(|e| format!("Default render loopback init failed: {e}"))?;
        Ok(LoopbackBackend::Polling {
            audio_client,
            label: "Desktop audio (Legacy loopback)".to_string(),
        })
    }

    fn init_backend(
        mode: ScreenAudioMode,
        target_pid: Option<u32>,
        desired_format: &WaveFormat,
    ) -> Result<LoopbackBackend, String> {
        let own_pid = std::process::id();
        match mode {
            ScreenAudioMode::None => Err("Audio capture disabled.".to_string()),
            ScreenAudioMode::App => {
                if let Some(pid) = target_pid.filter(|&p| p > 0 && p != own_pid) {
                    if let Ok(backend) = open_process_loopback(
                        pid,
                        true,
                        desired_format,
                        format!("App audio (PID {pid})"),
                    ) {
                        return Ok(backend);
                    }
                }
                // Fall back to echo-free desktop capture if target app PID isn't available or older OS
                open_process_loopback(
                    own_pid,
                    false,
                    desired_format,
                    "Desktop audio (SIQ excluded)".to_string(),
                )
                .or_else(|_| open_default_render_loopback(desired_format))
            }
            ScreenAudioMode::SystemExcludeSelf => open_process_loopback(
                own_pid,
                false,
                desired_format,
                "Desktop audio (SIQ excluded)".to_string(),
            )
            .or_else(|_| open_default_render_loopback(desired_format)),
        }
    }

    #[inline]
    fn f32_to_i16(sample: f32) -> i16 {
        if !sample.is_finite() {
            return 0;
        }
        let clamped = sample.clamp(-1.0, 1.0);
        (clamped * 32767.0).round() as i16
    }

    fn drain_and_push_frames(
        raw_bytes: &mut VecDeque<u8>,
        pcm_buf: &mut Vec<i16>,
        audio_source: &NativeAudioSource,
        tokio_handle: &tokio::runtime::Handle,
    ) {
        let bytes_per_frame_10ms = FRAME_TOTAL_SAMPLES * 4; // f32 = 4 bytes
        while raw_bytes.len() >= bytes_per_frame_10ms {
            pcm_buf.clear();
            for _ in 0..FRAME_TOTAL_SAMPLES {
                let b0 = raw_bytes.pop_front().unwrap_or(0);
                let b1 = raw_bytes.pop_front().unwrap_or(0);
                let b2 = raw_bytes.pop_front().unwrap_or(0);
                let b3 = raw_bytes.pop_front().unwrap_or(0);
                let sample = f32::from_le_bytes([b0, b1, b2, b3]);
                pcm_buf.push(f32_to_i16(sample));
            }
            let frame = AudioFrame {
                data: Cow::Borrowed(pcm_buf.as_slice()),
                sample_rate: AUDIO_SAMPLE_RATE,
                num_channels: AUDIO_CHANNELS,
                samples_per_channel: FRAME_SAMPLES_PER_CHANNEL as u32,
            };
            let _ = tokio_handle.block_on(audio_source.capture_frame(&frame));
        }
    }

    impl NativeAudioCapture {
        pub fn start(
            mode: ScreenAudioMode,
            target_pid: Option<u32>,
            audio_source: NativeAudioSource,
            tokio_handle: tokio::runtime::Handle,
        ) -> Result<Self, String> {
            let stop_flag = Arc::new(AtomicBool::new(false));
            let thread_stop = stop_flag.clone();
            let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<String, String>>(1);

            let thread_handle = thread::Builder::new()
                .name("siq-wasapi-loopback".to_string())
                .spawn(move || {
                    let _ = initialize_mta();
                    let desired_format = WaveFormat::new(
                        32,
                        32,
                        SampleType::Float,
                        AUDIO_SAMPLE_RATE as usize,
                        AUDIO_CHANNELS as usize,
                        None,
                    );

                    let backend = match init_backend(mode, target_pid, &desired_format) {
                        Ok(b) => b,
                        Err(err) => {
                            let _ = ready_tx.send(Err(err));
                            return;
                        }
                    };

                    let (audio_client, h_event, label) = match backend {
                        LoopbackBackend::EventDriven {
                            audio_client,
                            h_event,
                            label,
                        } => (audio_client, Some(h_event), label),
                        LoopbackBackend::Polling {
                            audio_client,
                            label,
                        } => (audio_client, None, label),
                    };

                    let capture_client = match audio_client.get_audiocaptureclient() {
                        Ok(c) => c,
                        Err(e) => {
                            let _ = ready_tx.send(Err(format!("Failed to get capture client: {e}")));
                            return;
                        }
                    };

                    if let Err(e) = audio_client.start_stream() {
                        let _ = ready_tx.send(Err(format!("Failed to start audio loopback: {e}")));
                        return;
                    }

                    let _ = ready_tx.send(Ok(label));

                    let mut raw_bytes: VecDeque<u8> = VecDeque::with_capacity(FRAME_TOTAL_SAMPLES * 4 * 8);
                    let mut pcm_buf: Vec<i16> = Vec::with_capacity(FRAME_TOTAL_SAMPLES);
                    let block_align = desired_format.get_blockalign() as usize;

                    while !thread_stop.load(Ordering::Relaxed) {
                        if let Some(ref ev) = h_event {
                            // Short timeout so silence never blocks shutdown
                            let _ = ev.wait_for_event(40);
                        } else {
                            thread::sleep(Duration::from_millis(10));
                        }

                        if thread_stop.load(Ordering::Relaxed) {
                            break;
                        }

                        loop {
                            let next_frames = match capture_client.get_next_packet_size() {
                                Ok(Some(n)) => n as usize,
                                Ok(None) => 0,
                                Err(_) => 0,
                            };
                            if next_frames == 0 {
                                break;
                            }
                            let needed = next_frames.saturating_mul(block_align);
                            if raw_bytes.capacity() - raw_bytes.len() < needed {
                                raw_bytes.reserve(needed);
                            }
                            if capture_client.read_from_device_to_deque(&mut raw_bytes).is_err() {
                                break;
                            }
                            drain_and_push_frames(
                                &mut raw_bytes,
                                &mut pcm_buf,
                                &audio_source,
                                &tokio_handle,
                            );
                        }
                    }

                    let _ = audio_client.stop_stream();
                })
                .map_err(|e| format!("Failed to spawn audio loopback thread: {e}"))?;

            let label = ready_rx
                .recv()
                .map_err(|_| "Audio loopback worker terminated unexpectedly.".to_string())??;

            Ok(Self {
                stop_flag,
                thread_handle: Some(thread_handle),
                label,
            })
        }

        pub fn stop(&mut self) {
            self.stop_flag.store(true, Ordering::SeqCst);
            if let Some(handle) = self.thread_handle.take() {
                let _ = handle.join();
            }
        }
    }

    impl Drop for NativeAudioCapture {
        fn drop(&mut self) {
            self.stop();
        }
    }
}

#[cfg(windows)]
pub use imp::{NativeAudioCapture, AUDIO_CHANNELS, AUDIO_SAMPLE_RATE};
