// windows-capture creates and tears down a WinRT apartment per capture. Keep an
// MTA reference across restarts so cached WinRT activation factories stay valid.
#[cfg(windows)]
pub fn capture_runtime() -> windows::core::Result<windows::core::Owned<windows::Win32::System::Com::CO_MTA_USAGE_COOKIE>> {
    use windows::Win32::System::Com::CoIncrementMTAUsage;
    // SAFETY: the new cookie is uniquely owned and released once by Owned::drop.
    unsafe { Ok(windows::core::Owned::new(CoIncrementMTAUsage()?)) }
}

#[cfg(windows)]
mod imp {
    use std::borrow::Cow;
    use std::collections::VecDeque;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc;
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant};

    use livekit::options::{
        AudioEncoding, DegradationPreference, TrackPublishOptions, VideoCodec, VideoEncoderBackend,
        VideoEncoding, VideoPreset,
    };
    use livekit::prelude::*;
    use livekit::webrtc::audio_frame::AudioFrame;
    use livekit::webrtc::audio_source::native::NativeAudioSource;
    use livekit::webrtc::audio_source::AudioSourceOptions;
    use livekit::webrtc::native::yuv_helper;
    use livekit::webrtc::prelude::{RtcAudioSource, RtcVideoSource, VideoBuffer, VideoResolution};
    use livekit::webrtc::video_frame::{
        EncodedFrameType, EncodedVideoCodec, EncodedVideoFrame, I420Buffer, VideoFrame,
        VideoRotation,
    };
    use livekit::webrtc::video_source::native::NativeVideoSource;
    use parking_lot::{Condvar, Mutex};
    use wasapi::{
        initialize_mta, AudioClient, DeviceEnumerator, Direction, SampleType, StreamMode, WaveFormat,
    };
    use windows_capture::capture::{CaptureControl, Context, GraphicsCaptureApiHandler};
    use windows_capture::frame::Frame;
    use windows_capture::graphics_capture_api::InternalCaptureControl;
    use windows_capture::monitor::Monitor;
    use windows_capture::settings::{
        ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
        MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
    };
    use windows_capture::window::Window;

    use crate::voice::hw_encoder::{hardware_h264_available, HwH264Encoder};
    use crate::voice::sources::resolve_source_dimensions;
    use crate::voice::types::{CaptureSourceKind, NativeScreenShareRequest};
    use crate::voice::video_stream::LocalVideoFrameServer;

    pub const SCREEN_AUDIO_RATE: u32 = 48_000;
    pub const SCREEN_AUDIO_CHANNELS: u32 = 2;
    const FRAME_SAMPLES_PER_CH: usize = (SCREEN_AUDIO_RATE / 100) as usize; // 480
    const FRAME_TOTAL_SAMPLES: usize = FRAME_SAMPLES_PER_CH * SCREEN_AUDIO_CHANNELS as usize; // 960

    fn next_monotonic_us(started_at: Instant, last_ts_us: &mut i64) -> i64 {
        let elapsed = started_at.elapsed().as_micros() as i64;
        let ts = if elapsed <= *last_ts_us {
            *last_ts_us + 1
        } else {
            elapsed
        };
        *last_ts_us = ts;
        ts
    }

    pub fn compute_target_dimensions(src_w: u32, src_h: u32, resolution: &str) -> (u32, u32) {
        if resolution == "source" {
            return ((src_w & !1).max(2), (src_h & !1).max(2));
        }
        let max_h = match resolution {
            "720p" => 720,
            "1080p" => 1080,
            "1440p" => 1440,
            "2160p" => 2160,
            _ => 1080,
        };
        if src_h <= max_h {
            return ((src_w & !1).max(2), (src_h & !1).max(2));
        }
        let scale = max_h as f64 / src_h as f64;
        let out_w = (((src_w as f64 * scale).round() as u32) & !1).max(2);
        let out_h = (max_h & !1).max(2);
        (out_w, out_h)
    }

    // Keep a fixed encoder canvas when a shared window is dragged/resized. Recreating an
    // H.264 MFT for every intermediate size stalls output and can exhaust GPU sessions.
    fn fit_canvas(mut src: I420Buffer, width: u32, height: u32) -> I420Buffer {
        if (src.width(), src.height()) == (width, height) {
            return src;
        }
        let scale = (width as f64 / src.width() as f64).min(height as f64 / src.height() as f64);
        let even = |n: u32, limit| (((n as f64 * scale).round() as u32) & !1).clamp(2, limit);
        let w = even(src.width(), width);
        let h = even(src.height(), height);
        let scaled = src.scale(w as i32, h as i32);
        if (w, h) == (width, height) {
            return scaled;
        }
        let mut dst = I420Buffer::new(width, height);
        let (sy, su, sv) = scaled.strides();
        let (dy, du, dv) = dst.strides();
        let (y, u, v) = scaled.data();
        let (oy, ou, ov) = dst.data_mut();
        let x = ((width - w) / 2) & !1;
        let top = ((height - h) / 2) & !1;
        for (input, output, stride, pitch, div, black) in [
            (y, oy, sy, dy, 1, 16), (u, ou, su, du, 2, 128), (v, ov, sv, dv, 2, 128),
        ] {
            output.fill(black);
            let len = (w / div) as usize;
            for row in 0..h / div {
                let from = (row * stride) as usize;
                let to = ((top / div + row) * pitch + x / div) as usize;
                output[to..to + len].copy_from_slice(&input[from..from + len]);
            }
        }
        dst
    }

    fn next_frame_time(previous: Option<Instant>, now: Instant, interval: Duration) -> Instant {
        // Preserve fractional deadlines through scheduler jitter. Skip missed slots, never
        // queue a burst of stale frames after a slow conversion or a suspended window.
        match previous {
            Some(deadline) if deadline + interval > now => deadline + interval,
            _ => now + interval,
        }
    }

    #[test]
    fn screen_deadlines_resist_jitter_without_catchup_bursts() {
        for fps in [15, 30, 60] {
            let interval = Duration::from_nanos(1_000_000_000 / fps);
            let start = Instant::now();
            let mut at = next_frame_time(None, start, interval);
            for i in 1..=300 {
                assert_eq!(at, start + interval * i);
                at = next_frame_time(Some(at), at + Duration::from_millis(u64::from(i % 4)), interval);
            }
            let late = at + interval * 4;
            assert_eq!(next_frame_time(Some(at), late, interval), late + interval);
        }
    }

    #[test]
    fn screen_window_resize_keeps_canvas_and_aspect_ratio() {
        for (res, h) in [("720p", 720), ("1080p", 1080), ("1440p", 1440), ("2160p", 2160), ("source", 2160)] {
            assert_eq!(compute_target_dimensions(3840, 2160, res), (h * 16 / 9, h));
        }
        assert_eq!(compute_target_dimensions(1280, 720, "1080p"), (1280, 720));
        for (w, h) in [(720, 1280), (1280, 720), (2560, 1080), (400, 400), (802, 604)] {
            let mut input = I420Buffer::new(w, h);
            let (y, u, v) = input.data_mut();
            y.fill(180);
            u.fill(80);
            v.fill(100);
            let out = fit_canvas(input, 1280, 720);
            assert_eq!((out.width(), out.height()), (1280, 720));
            let (y, u, _) = out.data();
            assert_eq!(y[(360 * out.strides().0 + 640) as usize], 180);
            if w * 9 != h * 16 {
                assert_eq!((y[0], u[0]), (16, 128));
            }
        }
    }

    fn resolve_video_codec(codec: &str, mode: &str) -> VideoCodec {
        // The bundled libwebrtc only has CPU encoders on Windows. Software VP9 at 1080p60 eats
        // several cores and starves the game being shared, so VP9 is always mapped to H.264.
        let _ = mode;
        match codec.to_ascii_lowercase().as_str() {
            "vp8" => VideoCodec::VP8,
            _ => VideoCodec::H264,
        }
    }

    fn build_video_publish_options(
        req: &NativeScreenShareRequest,
        height: u32,
        hardware: bool,
    ) -> TrackPublishOptions {
        let is_detail = req.mode == "detail";
        let codec = resolve_video_codec(&req.codec, &req.mode);
        let bitrate = (req.bitrate_mbps.clamp(1, 30) as u64) * 1_000_000;
        let fps = req.fps.clamp(15, 60) as f64;
        // In motion/gaming mode, lock both framerate & resolution so libwebrtc does not silently
        // downscale to 540p/360p or halve FPS on full-screen pixel motion.
        let degradation = if is_detail {
            DegradationPreference::MaintainResolution
        } else {
            DegradationPreference::MaintainFramerateAndResolution
        };
        // Avoid double-encoding a 360p simulcast stream during high-motion / 60 fps gaming so
        // the encoder keeps full headroom and dynacast never drops viewers to 360p/15fps.
        let enable_simulcast =
            !hardware && is_detail && req.fps <= 30 && matches!(codec, VideoCodec::H264 | VideoCodec::VP8) && height > 480;
        let simulcast_layers = if enable_simulcast {
            Some(vec![VideoPreset::new(640, 360, 450_000, 15.0)])
        } else {
            None
        };

        TrackPublishOptions {
            source: TrackSource::Screenshare,
            video_codec: codec,
            // Hardware path: we encode on the GPU ourselves and LiveKit only packetises our H.264.
            video_encoder: if hardware {
                VideoEncoderBackend::PreEncoded
            } else {
                VideoEncoderBackend::Auto
            },
            video_encoding: Some(VideoEncoding {
                max_bitrate: bitrate,
                max_framerate: fps,
            }),
            simulcast: enable_simulcast,
            simulcast_layers,
            degradation_preference: Some(degradation),
            ..Default::default()
        }
    }

    /// Delivers finished I420 frames to LiveKit: through the GPU H.264 encoder when available
    /// (pre-encoded pass-through), otherwise as raw frames for libwebrtc's software encoder.
    struct FrameSink {
        source: NativeVideoSource,
        hardware: bool,
        fps: u32,
        max_bitrate_bps: u32,
        encoder: Option<HwH264Encoder>,
        nv12: Vec<u8>,
        consecutive_failures: u32,
        last_create_attempt: Option<Instant>,
    }

    impl FrameSink {
        fn new(source: NativeVideoSource, hardware: bool, fps: u32, max_bitrate_bps: u32) -> Self {
            Self {
                source,
                hardware,
                fps,
                max_bitrate_bps,
                encoder: None,
                nv12: Vec::new(),
                consecutive_failures: 0,
                last_create_attempt: None,
            }
        }

        fn send(&mut self, frame: &VideoFrame<I420Buffer>) {
            if !self.hardware {
                self.source.capture_frame(frame);
                return;
            }
            let w = frame.buffer.width();
            let h = frame.buffer.height();

            let needs_new = match &self.encoder {
                Some(e) => e.width() != w || e.height() != h || self.consecutive_failures >= 5,
                None => true,
            };
            if needs_new {
                // Throttle re-creation so a broken driver cannot spin the thread.
                if self
                    .last_create_attempt
                    .map(|t| t.elapsed() < Duration::from_secs(2))
                    .unwrap_or(false)
                {
                    return;
                }
                self.last_create_attempt = Some(Instant::now());
                self.encoder = None;
                match HwH264Encoder::new(w, h, self.fps, self.max_bitrate_bps) {
                    Ok(e) => {
                        eprintln!("[screen-share] hardware encoder '{}' {}x{}", e.name(), e.width(), e.height());
                        self.encoder = Some(e);
                        self.consecutive_failures = 0;
                    }
                    Err(err) => {
                        eprintln!("[screen-share] hardware encoder failed: {err}");
                        return;
                    }
                }
            }
            let Some(enc) = self.encoder.as_mut() else {
                return;
            };

            if self.source.take_keyframe_request() {
                enc.force_keyframe();
            }
            if let Some(rc) = self.source.take_rate_control_request() {
                enc.set_bitrate((rc.target_bitrate_bps as u32).min(self.max_bitrate_bps));
            }

            let (ew, eh) = (enc.width() as usize, enc.height() as usize);
            let need = ew * eh * 3 / 2;
            if self.nv12.len() != need {
                self.nv12.resize(need, 0);
            }
            {
                let (sy, su, sv) = frame.buffer.strides();
                let (py, pu, pv) = frame.buffer.data();
                let (dst_y, dst_uv) = self.nv12.split_at_mut(ew * eh);
                yuv_helper::i420_to_nv12(
                    py, sy, pu, su, pv, sv, dst_y, ew as u32, dst_uv, ew as u32, ew as i32, eh as i32,
                );
            }

            match enc.encode(&self.nv12, frame.timestamp_us) {
                Ok(units) => {
                    self.consecutive_failures = 0;
                    for unit in units {
                        self.source.capture_encoded_frame(&EncodedVideoFrame {
                            codec: EncodedVideoCodec::H264,
                            payload: &unit.data,
                            timestamp_us: unit.timestamp_us.max(1),
                            frame_type: if unit.is_key {
                                EncodedFrameType::Key
                            } else {
                                EncodedFrameType::Delta
                            },
                            resolution: VideoResolution {
                                width: ew as u32,
                                height: eh as u32,
                            },
                            frame_metadata: None,
                        });
                    }
                }
                Err(err) => {
                    self.consecutive_failures += 1;
                    eprintln!("[screen-share] hardware encode error: {err}");
                }
            }
        }
    }

    struct RawBgraFrame {
        width: u32,
        height: u32,
        row_pitch: u32,
        data: Vec<u8>,
    }

    struct FrameMailbox {
        pending: Option<RawBgraFrame>,
        recycle: Option<Vec<u8>>,
    }

    struct HandlerFlags {
        fps: u32,
        /// WGC itself is limited to the target fps (MinimumUpdateInterval), so no manual skipping.
        os_paced: bool,
        mailbox: Arc<(Mutex<FrameMailbox>, Condvar)>,
        on_closed: Arc<dyn Fn() + Send + Sync>,
        stop_flag: Arc<AtomicBool>,
    }

    struct WgcHandler {
        os_paced: bool,
        frame_interval: Duration,
        next_deadline: Option<Instant>,
        mailbox: Arc<(Mutex<FrameMailbox>, Condvar)>,
        on_closed: Arc<dyn Fn() + Send + Sync>,
        stop_flag: Arc<AtomicBool>,
    }

    impl GraphicsCaptureApiHandler for WgcHandler {
        type Flags = HandlerFlags;
        type Error = String;

        fn new(ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
            let fps = ctx.flags.fps.clamp(5, 60);
            let interval_ns = 1_000_000_000u64 / fps as u64;
            Ok(Self {
                os_paced: ctx.flags.os_paced,
                frame_interval: Duration::from_nanos(interval_ns),
                next_deadline: None,
                mailbox: ctx.flags.mailbox,
                on_closed: ctx.flags.on_closed,
                stop_flag: ctx.flags.stop_flag,
            })
        }

        fn on_frame_arrived(
            &mut self,
            frame: &mut Frame,
            capture_control: InternalCaptureControl,
        ) -> Result<(), Self::Error> {
            if self.stop_flag.load(Ordering::Relaxed) {
                capture_control.stop();
                return Ok(());
            }

            // Drift-tolerant deadline pacer: tolerates ±2.5 ms VSync/scheduler jitter without
            // dropping 60 fps frames while capping 144/240 Hz monitors cleanly to target fps.
            let now = Instant::now();
            const JITTER_TOLERANCE: Duration = Duration::from_micros(2_500);
            if let Some(deadline) = self.next_deadline.filter(|_| !self.os_paced) {
                if now + JITTER_TOLERANCE < deadline {
                    return Ok(());
                }
            }

            let src_w = frame.width() & !1;
            let src_h = frame.height() & !1;
            if src_w < 16 || src_h < 16 {
                return Ok(());
            }

            let mut fb = match frame.buffer() {
                Ok(b) => b,
                Err(_) => return Ok(()),
            };
            let row_pitch = fb.row_pitch();
            let raw_bgra = fb.as_raw_buffer();

            // Reuse a pre-allocated buffer so WGC callback never stalls on heap allocation or CPU YUV work.
            let (lock, cvar) = &*self.mailbox;
            let mut buf = {
                let mut guard = lock.lock();
                guard
                    .recycle
                    .take()
                    .unwrap_or_else(|| Vec::with_capacity(raw_bgra.len()))
            };
            buf.clear();
            buf.extend_from_slice(raw_bgra);

            {
                let mut guard = lock.lock();
                if let Some(old) = guard.pending.replace(RawBgraFrame {
                    width: src_w,
                    height: src_h,
                    row_pitch,
                    data: buf,
                }) {
                    guard.recycle = Some(old.data);
                }
            }
            cvar.notify_one();

            self.next_deadline = Some(match self.next_deadline {
                Some(prev) => {
                    let next = prev + self.frame_interval;
                    if next + self.frame_interval < now {
                        now + self.frame_interval
                    } else {
                        next
                    }
                }
                None => now + self.frame_interval,
            });
            Ok(())
        }

        fn on_closed(&mut self) -> Result<(), Self::Error> {
            if !self.stop_flag.swap(true, Ordering::SeqCst) {
                let (_, cvar) = &*self.mailbox;
                cvar.notify_all();
                (self.on_closed)();
            }
            Ok(())
        }
    }

    // ------------------------------------------------------------------------
    // Per-app or echo-free system WASAPI Process Loopback audio capture
    // ------------------------------------------------------------------------

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    enum LoopbackMode {
        AppOnly(u32),
        SystemExcludeSelf,
    }

    struct LoopbackCapture {
        stop_flag: Arc<AtomicBool>,
        thread: Option<JoinHandle<()>>,
    }

    enum LoopbackBackend {
        EventDriven {
            audio_client: AudioClient,
            h_event: wasapi::Handle,
        },
        Polling {
            audio_client: AudioClient,
        },
    }

    fn open_process_loopback(
        pid: u32,
        include_tree: bool,
        fmt: &WaveFormat,
    ) -> Result<LoopbackBackend, String> {
        let mut client = AudioClient::new_application_loopback_client(pid, include_tree)
            .map_err(|e| format!("Process loopback unavailable: {e}"))?;
        let mode = StreamMode::EventsShared {
            autoconvert: true,
            buffer_duration_hns: 0,
        };
        client
            .initialize_client(fmt, Direction::Capture, mode, None)
            .map_err(|e| format!("Process loopback init failed: {e}"))?;
        let h_event = client
            .set_get_eventhandle()
            .map_err(|e| format!("Process loopback event failed: {e}"))?;
        Ok(LoopbackBackend::EventDriven {
            audio_client: client,
            h_event,
        })
    }

    fn open_default_render_loopback(fmt: &WaveFormat) -> Result<LoopbackBackend, String> {
        let enumerator = DeviceEnumerator::new().map_err(|e| format!("WASAPI enum: {e}"))?;
        let dev = enumerator
            .get_default_device(Direction::Render)
            .map_err(|e| format!("No default output device: {e}"))?;
        let mut client = dev
            .get_iaudioclient()
            .map_err(|e| format!("WASAPI audio client: {e}"))?;
        let mode = StreamMode::PollingShared {
            autoconvert: true,
            buffer_duration_hns: 200_000,
        };
        client
            .initialize_client(fmt, Direction::Capture, mode, None)
            .map_err(|e| format!("Default loopback init: {e}"))?;
        Ok(LoopbackBackend::Polling {
            audio_client: client,
        })
    }

    fn open_loopback_backend(
        mode: LoopbackMode,
        fmt: &WaveFormat,
    ) -> Result<(LoopbackBackend, Option<String>), String> {
        let own_pid = std::process::id();
        match mode {
            LoopbackMode::AppOnly(pid) if pid > 0 && pid != own_pid => {
                if let Ok(b) = open_process_loopback(pid, true, fmt) {
                    return Ok((b, None));
                }
                if let Ok(b) = open_process_loopback(own_pid, false, fmt) {
                    return Ok((
                        b,
                        Some(
                            "App-only audio was unavailable; sharing desktop audio (siqord excluded)."
                                .to_string(),
                        ),
                    ));
                }
                open_default_render_loopback(fmt).map(|b| {
                    (
                        b,
                        Some(
                            "Process audio isolation unavailable; sharing full system output."
                                .to_string(),
                        ),
                    )
                })
            }
            _ => {
                if let Ok(b) = open_process_loopback(own_pid, false, fmt) {
                    return Ok((b, None));
                }
                open_default_render_loopback(fmt).map(|b| {
                    (
                        b,
                        Some(
                            "Echo-free desktop audio unavailable; sharing full system output."
                                .to_string(),
                        ),
                    )
                })
            }
        }
    }

    #[inline]
    fn f32_to_i16(s: f32) -> i16 {
        if !s.is_finite() {
            return 0;
        }
        (s.clamp(-1.0, 1.0) * 32767.0).round() as i16
    }

    impl LoopbackCapture {
        fn start(
            mode: LoopbackMode,
            audio_source: NativeAudioSource,
            runtime: tokio::runtime::Handle,
        ) -> Result<(Self, Option<String>), String> {
            let stop_flag = Arc::new(AtomicBool::new(false));
            let t_stop = stop_flag.clone();
            let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<Option<String>, String>>(1);

            let thread = thread::Builder::new()
                .name("siq-screen-loopback".to_string())
                .spawn(move || {
                    let _ = initialize_mta();
                    let fmt = WaveFormat::new(
                        32,
                        32,
                        SampleType::Float,
                        SCREEN_AUDIO_RATE as usize,
                        SCREEN_AUDIO_CHANNELS as usize,
                        None,
                    );
                    let (backend, notice) = match open_loopback_backend(mode, &fmt) {
                        Ok(res) => res,
                        Err(err) => {
                            let _ = ready_tx.send(Err(err));
                            return;
                        }
                    };
                    let (client, h_event) = match backend {
                        LoopbackBackend::EventDriven {
                            audio_client,
                            h_event,
                        } => (audio_client, Some(h_event)),
                        LoopbackBackend::Polling { audio_client } => (audio_client, None),
                    };
                    let capture = match client.get_audiocaptureclient() {
                        Ok(c) => c,
                        Err(e) => {
                            let _ = ready_tx.send(Err(format!("Capture client: {e}")));
                            return;
                        }
                    };
                    if let Err(e) = client.start_stream() {
                        let _ = ready_tx.send(Err(format!("Start loopback: {e}")));
                        return;
                    }
                    let _ = ready_tx.send(Ok(notice));

                    let mut raw_bytes: VecDeque<u8> =
                        VecDeque::with_capacity(FRAME_TOTAL_SAMPLES * 4 * 8);
                    let mut pcm_buf: Vec<i16> = Vec::with_capacity(FRAME_TOTAL_SAMPLES);
                    let block_align = fmt.get_blockalign() as usize;
                    let bytes_per_10ms = FRAME_TOTAL_SAMPLES * 4;

                    while !t_stop.load(Ordering::Relaxed) {
                        if let Some(ref ev) = h_event {
                            let _ = ev.wait_for_event(40);
                        } else {
                            thread::sleep(Duration::from_millis(10));
                        }
                        if t_stop.load(Ordering::Relaxed) {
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
                            while raw_bytes.len() >= bytes_per_10ms {
                                let slice = raw_bytes.make_contiguous();
                                pcm_buf.clear();
                                for chunk in slice[..bytes_per_10ms].chunks_exact(4) {
                                    pcm_buf.push(f32_to_i16(f32::from_le_bytes([
                                        chunk[0], chunk[1], chunk[2], chunk[3],
                                    ])));
                                }
                                raw_bytes.drain(..bytes_per_10ms);
                                let frame = AudioFrame {
                                    data: Cow::Borrowed(&pcm_buf),
                                    sample_rate: SCREEN_AUDIO_RATE,
                                    num_channels: SCREEN_AUDIO_CHANNELS,
                                    samples_per_channel: FRAME_SAMPLES_PER_CH as u32,
                                };
                                let _ = runtime.block_on(audio_source.capture_frame(&frame));
                            }
                        }
                    }

                    let _ = client.stop_stream();
                })
                .map_err(|e| format!("Failed to spawn screen audio thread: {e}"))?;

            let notice = ready_rx
                .recv()
                .map_err(|_| "Screen audio worker exited unexpectedly".to_string())??;

            Ok((
                Self {
                    stop_flag,
                    thread: Some(thread),
                },
                notice,
            ))
        }

        fn stop(&mut self) {
            self.stop_flag.store(true, Ordering::SeqCst);
            if let Some(h) = self.thread.take() {
                let _ = h.join();
            }
        }
    }

    impl Drop for LoopbackCapture {
        fn drop(&mut self) {
            self.stop();
        }
    }

    // ------------------------------------------------------------------------
    // Active native WGC + WASAPI screen share published on the unified room
    // ------------------------------------------------------------------------

    pub struct ActiveScreenShare {
        pub preview_key: String,
        pub video_track: LocalVideoTrack,
        video_pub_sid: TrackSid,
        audio_pub_sid: Option<TrackSid>,
        stop_flag: Arc<AtomicBool>,
        local_preview_enabled: Arc<AtomicBool>,
        mailbox: Arc<(Mutex<FrameMailbox>, Condvar)>,
        control: Option<CaptureControl<WgcHandler, String>>,
        encoder_thread: Option<JoinHandle<()>>,
        loopback: Option<LoopbackCapture>,
        preview_server: LocalVideoFrameServer,
    }

    impl ActiveScreenShare {
        pub async fn start(
            room: &Room,
            req: NativeScreenShareRequest,
            preview_server: LocalVideoFrameServer,
            local_preview_enabled: Arc<AtomicBool>,
            on_closed: Arc<dyn Fn() + Send + Sync>,
        ) -> Result<(Self, Option<String>), String> {
            let raw_handle: usize = req
                .source_handle
                .trim()
                .parse()
                .map_err(|_| "Invalid screen or window handle.".to_string())?;
            if raw_handle == 0 {
                return Err("Selected screen or window handle is empty.".to_string());
            }

            let (src_w, src_h) = resolve_source_dimensions(req.source_kind, raw_handle)?;
            let (target_w, target_h) = compute_target_dimensions(src_w, src_h, &req.resolution);
            let is_screencast = req.mode == "detail";

            // IMPORTANT: NativeVideoSource::new MUST be created on a Tokio async task because
            // libwebrtc spawns an internal frame dispatch task on the active Tokio runtime.
            let video_source = NativeVideoSource::new(
                VideoResolution {
                    width: target_w,
                    height: target_h,
                },
                is_screencast,
            );
            let video_track = LocalVideoTrack::create_video_track(
                "siq-screen-video",
                RtcVideoSource::Native(video_source.clone()),
            );

            let wants_h264 = matches!(resolve_video_codec(&req.codec, &req.mode), VideoCodec::H264);
            let use_hw = wants_h264 && hardware_h264_available(target_w, target_h, req.fps.clamp(15, 60));
            eprintln!(
                "[screen-share] encoder = {}",
                if use_hw { "GPU hardware H.264" } else { "software (libwebrtc)" }
            );
            let pub_opts = build_video_publish_options(&req, target_h, use_hw);
            let video_pub = room
                .local_participant()
                .publish_track(LocalTrack::Video(video_track.clone()), pub_opts)
                .await
                .map_err(|e| format!("Failed to publish screen video: {e}"))?;

            // Each publisher starts timestamps at zero. Never feed a new timeline into
            // the previous WebCodecs generator or reuse its last cached frame.
            let preview_key = format!("local:screen:{}", video_pub.sid());
            let enc_preview_key = preview_key.clone();
            let stop_flag = Arc::new(AtomicBool::new(false));
            let mailbox = Arc::new((
                Mutex::new(FrameMailbox {
                    pending: None,
                    recycle: None,
                }),
                Condvar::new(),
            ));

            let target_fps = req.fps.clamp(15, 60);
            let interval = Duration::from_nanos(1_000_000_000u64 / target_fps as u64);

            // Dedicated conversion/encoding & steady-cadence static-screen keepalive thread (keeps
            // WGC callback sub-millisecond and feeds CBR hardware encoders a smooth frame stream).
            let enc_stop = stop_flag.clone();
            let enc_mailbox = mailbox.clone();
            let mut sink = FrameSink::new(
                video_source.clone(),
                use_hw,
                target_fps,
                req.bitrate_mbps.clamp(1, 30) * 1_000_000,
            );
            let enc_preview = preview_server.clone();
            let enc_preview_enabled = local_preview_enabled.clone();
            let encoder_thread = thread::Builder::new()
                .name("siq-wgc-encoder".to_string())
                .spawn(move || {
                    let _timer = crate::voice::HighResTimerGuard::acquire();
                    // Software encoding must never win CPU against the game being shared. The GPU
                    // path is light, and under load a starved low-priority thread would deliver
                    // frames late (viewer judder), so it keeps normal priority.
                    if !use_hw {
                        unsafe {
                            use windows::Win32::System::Threading::{
                                GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
                            };
                            let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
                        }
                    }
                    let started_at = Instant::now();
                    let mut last_ts_us: i64 = 0;
                    // Downscale only the local copy. Never alter the outgoing encoder frame.
                    let preview = |frame: &mut VideoFrame<I420Buffer>| {
                        if !enc_preview_enabled.load(Ordering::Relaxed) || !enc_preview.has_clients() {
                            return;
                        }
                        let buf = &mut frame.buffer;
                        let scale = (960.0 / buf.width().max(buf.height()) as f64).min(1.0);
                        let scaled;
                        let image = if scale < 1.0 {
                            let dim = |v: u32| ((v as f64 * scale) as i32 & !1).max(2);
                            scaled = buf.scale(dim(buf.width()), dim(buf.height()));
                            &scaled
                        } else { buf };
                        let (sy, su, sv) = image.strides();
                        let (y, u, v) = image.data();
                        enc_preview.push_i420(&enc_preview_key, image.width(), image.height(),
                            frame.timestamp_us, y, sy, u, su, v, sv);
                    };
                    let mut deadline: Option<Instant> = None;
                    let mut last_frame: Option<VideoFrame<I420Buffer>> = None;

                    let (lock, cvar) = &*enc_mailbox;
                    while !enc_stop.load(Ordering::Relaxed) {
                        let raw_opt = {
                            let mut guard = lock.lock();
                            while !enc_stop.load(Ordering::Relaxed) {
                                match deadline {
                                    Some(at) if at > Instant::now() => {
                                        cvar.wait_until(&mut guard, at);
                                    }
                                    None if guard.pending.is_none() => {
                                        cvar.wait_for(&mut guard, interval);
                                    }
                                    _ => break,
                                }
                            }
                            if enc_stop.load(Ordering::Relaxed) {
                                break;
                            }
                            guard.pending.take()
                        };
                        deadline = Some(next_frame_time(deadline, Instant::now(), interval));

                        if let Some(raw) = raw_opt {
                            let mut i420 = I420Buffer::new(raw.width, raw.height);
                            let (sy, su, sv) = i420.strides();
                            {
                                let (dst_y, dst_u, dst_v) = i420.data_mut();
                                yuv_helper::argb_to_i420(
                                    &raw.data,
                                    raw.row_pitch,
                                    dst_y,
                                    sy,
                                    dst_u,
                                    su,
                                    dst_v,
                                    sv,
                                    raw.width as i32,
                                    raw.height as i32,
                                );
                            }
                            // Recycle raw BGRA allocation immediately for the next WGC callback
                            {
                                let mut guard = lock.lock();
                                if guard.recycle.is_none() {
                                    guard.recycle = Some(raw.data);
                                }
                            }

                            last_frame = Some(VideoFrame {
                                rotation: VideoRotation::VideoRotation0,
                                timestamp_us: 0,
                                frame_metadata: None,
                                buffer: fit_canvas(i420, target_w, target_h),
                            });
                        }
                        // WGC is change-driven. Reuse the last frame on static screens.
                        if let Some(frame) = last_frame.as_mut() {
                            frame.timestamp_us = next_monotonic_us(started_at, &mut last_ts_us);
                            sink.send(frame);
                            preview(frame);
                        }
                    }
                })
                .map_err(|e| format!("Failed to spawn screen encoder thread: {e}"))?;

            let fps = req.fps.clamp(5, 60);
            let desired_border = if req.hide_border {
                DrawBorderSettings::WithoutBorder
            } else {
                DrawBorderSettings::Default
            };

            let min_interval = MinimumUpdateIntervalSettings::Custom(Duration::from_nanos(
                1_000_000_000u64 / fps as u64 * 85 / 100,
            ));
            let start_capture_with = |draw_border: DrawBorderSettings,
                                      paced: bool|
             -> Result<CaptureControl<WgcHandler, String>, String> {
                let interval = if paced {
                    min_interval
                } else {
                    MinimumUpdateIntervalSettings::Default
                };
                let flags = HandlerFlags {
                    fps,
                    os_paced: paced,
                    mailbox: mailbox.clone(),
                    on_closed: on_closed.clone(),
                    stop_flag: stop_flag.clone(),
                };
                match req.source_kind {
                    CaptureSourceKind::Monitor => {
                        let monitor = Monitor::from_raw_hmonitor(raw_handle as *mut c_void);
                        let settings = Settings::new(
                            monitor,
                            CursorCaptureSettings::WithCursor,
                            draw_border,
                            SecondaryWindowSettings::Default,
                            interval,
                            DirtyRegionSettings::Default,
                            ColorFormat::Bgra8,
                            flags,
                        );
                        WgcHandler::start_free_threaded(settings)
                            .map_err(|e| format!("Monitor capture failed: {e}"))
                    }
                    CaptureSourceKind::Window => {
                        let window = Window::from_raw_hwnd(raw_handle as *mut c_void);
                        let settings = Settings::new(
                            window,
                            CursorCaptureSettings::WithCursor,
                            draw_border,
                            SecondaryWindowSettings::Default,
                            interval,
                            DirtyRegionSettings::Default,
                            ColorFormat::Bgra8,
                            flags,
                        );
                        WgcHandler::start_free_threaded(settings)
                            .map_err(|e| format!("Window capture failed: {e}"))
                    }
                }
            };

            // Prefer OS-level pacing (smooth cadence on 120/144/240 Hz); fall back if unsupported.
            let start_capture = |b: DrawBorderSettings| {
                start_capture_with(b, true).or_else(|_| start_capture_with(b, false))
            };
            let control = match start_capture(desired_border) {
                Ok(ctrl) => ctrl,
                Err(_) if req.hide_border => match start_capture(DrawBorderSettings::Default) {
                    Ok(ctrl) => ctrl,
                    Err(err) => {
                        stop_flag.store(true, Ordering::SeqCst);
                        mailbox.1.notify_all();
                        let _ = encoder_thread.join();
                        let _ = room
                            .local_participant()
                            .unpublish_track(&video_pub.sid())
                            .await;
                        return Err(err);
                    }
                },
                Err(err) => {
                    stop_flag.store(true, Ordering::SeqCst);
                    mailbox.1.notify_all();
                    let _ = encoder_thread.join();
                    let _ = room
                        .local_participant()
                        .unpublish_track(&video_pub.sid())
                        .await;
                    return Err(err);
                }
            };

            let mut audio_pub_sid = None;
            let mut loopback = None;
            let mut audio_notice: Option<String> = None;
            let requested_audio_mode = req.audio_mode.as_deref().unwrap_or("auto");
            if req.share_audio && requested_audio_mode != "none" {
                let lb_mode = match (req.source_kind, requested_audio_mode, req.source_pid) {
                    (CaptureSourceKind::Window, "app" | "auto", Some(pid)) => {
                        LoopbackMode::AppOnly(pid)
                    }
                    _ => LoopbackMode::SystemExcludeSelf,
                };
                if let Ok(rt_handle) = tokio::runtime::Handle::try_current() {
                    let audio_source = NativeAudioSource::new(
                        AudioSourceOptions {
                            echo_cancellation: false,
                            noise_suppression: false,
                            auto_gain_control: false,
                        },
                        SCREEN_AUDIO_RATE,
                        SCREEN_AUDIO_CHANNELS,
                        0,
                    );
                    match LoopbackCapture::start(lb_mode, audio_source.clone(), rt_handle) {
                        Ok((cap, fallback_notice)) => {
                            let audio_track = LocalAudioTrack::create_audio_track(
                                "siq-screen-audio",
                                RtcAudioSource::Native(audio_source),
                            );
                            let audio_opts = TrackPublishOptions {
                                source: TrackSource::ScreenshareAudio,
                                dtx: false,
                                red: true,
                                audio_encoding: Some(AudioEncoding {
                                    max_bitrate: 128_000,
                                }),
                                ..Default::default()
                            };
                            match room
                                .local_participant()
                                .publish_track(LocalTrack::Audio(audio_track), audio_opts)
                                .await
                            {
                                Ok(apub) => {
                                    audio_pub_sid = Some(apub.sid());
                                    loopback = Some(cap);
                                    audio_notice = fallback_notice;
                                }
                                Err(_) => {
                                    audio_notice = Some(
                                        "Screen video is live, but stream audio could not be published."
                                            .to_string(),
                                    );
                                }
                            }
                        }
                        Err(_) => {
                            audio_notice = Some(
                                "Screen video is live, but Windows audio capture could not start."
                                    .to_string(),
                            );
                        }
                    }
                }
            }

            let shared_target = match req.source_kind {
                CaptureSourceKind::Monitor => crate::remote_control::SharedTarget::Monitor(raw_handle),
                CaptureSourceKind::Window => crate::remote_control::SharedTarget::Window(raw_handle),
            };
            crate::remote_control::set_shared_target(Some(shared_target));

            Ok((
                Self {
                    preview_key,
                    video_track,
                    video_pub_sid: video_pub.sid(),
                    audio_pub_sid,
                    stop_flag,
                    local_preview_enabled,
                    mailbox,
                    control: Some(control),
                    encoder_thread: Some(encoder_thread),
                    loopback,
                    preview_server,
                },
                audio_notice,
            ))
        }

        pub fn is_closed(&self) -> bool {
            self.stop_flag.load(Ordering::SeqCst)
        }

        pub fn set_local_preview_enabled(&self, enabled: bool) {
            self.local_preview_enabled.store(enabled, Ordering::Relaxed);
            if !enabled {
                self.preview_server.remove_track(&self.preview_key);
            }
        }

        pub async fn stop(mut self, room: &Room) {
            crate::remote_control::set_shared_target(None);
            // Halt frame dispatch immediately, then unpublish FIRST so capture thread shutdown
            // delays/timeouts can never leave a stale LIVE track on the LiveKit server.
            self.stop_flag.store(true, Ordering::SeqCst);
            self.mailbox.1.notify_all();

            let local = room.local_participant();
            if local.unpublish_track(&self.video_pub_sid).await.is_err() {
                tokio::time::sleep(Duration::from_millis(120)).await;
                let _ = local.unpublish_track(&self.video_pub_sid).await;
            }
            if let Some(ref asid) = self.audio_pub_sid {
                if local.unpublish_track(asid).await.is_err() {
                    tokio::time::sleep(Duration::from_millis(120)).await;
                    let _ = local.unpublish_track(asid).await;
                }
            }

            self.stop_capture_only();
        }

        pub fn stop_capture_only(&mut self) {
            self.stop_flag.store(true, Ordering::SeqCst);
            crate::remote_control::set_shared_target(None);
            self.mailbox.1.notify_all();
            if let Some(mut lb) = self.loopback.take() {
                lb.stop();
            }
            if let Some(ctrl) = self.control.take() {
                let _ = ctrl.stop();
            }
            if let Some(h) = self.encoder_thread.take() {
                let _ = h.join();
            }
            // Release potentially multi-MB BGRA staging buffers immediately when capture stops.
            {
                let mut guard = self.mailbox.0.lock();
                guard.pending = None;
                guard.recycle = None;
            }
            self.preview_server.remove_track(&self.preview_key);
        }
    }

    impl Drop for ActiveScreenShare {
        fn drop(&mut self) {
            self.stop_capture_only();
        }
    }
}

#[cfg(windows)]
pub use imp::ActiveScreenShare;
#[cfg(all(test, windows))]
pub use imp::compute_target_dimensions;
