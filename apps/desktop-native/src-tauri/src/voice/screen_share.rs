#[cfg(windows)]
mod imp {
    use std::borrow::Cow;
    use std::collections::VecDeque;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::mpsc;
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

    use livekit::options::{
        AudioEncoding, DegradationPreference, TrackPublishOptions, VideoCodec, VideoEncoderBackend,
        VideoEncoding, VideoPreset,
    };
    use livekit::prelude::*;
    use livekit::webrtc::audio_frame::AudioFrame;
    use livekit::webrtc::audio_source::native::NativeAudioSource;
    use livekit::webrtc::audio_source::AudioSourceOptions;
    use livekit::webrtc::native::yuv_helper;
    use livekit::webrtc::prelude::{RtcAudioSource, RtcVideoSource, VideoResolution};
    use livekit::webrtc::video_frame::{I420Buffer, VideoFrame, VideoRotation};
    use livekit::webrtc::video_source::native::NativeVideoSource;
    use parking_lot::Mutex;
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

    use crate::voice::sources::resolve_source_dimensions;
    use crate::voice::types::{CaptureSourceKind, NativeScreenShareRequest};
    use crate::voice::video_stream::LocalVideoFrameServer;

    pub const SCREEN_AUDIO_RATE: u32 = 48_000;
    pub const SCREEN_AUDIO_CHANNELS: u32 = 2;
    const FRAME_SAMPLES_PER_CH: usize = (SCREEN_AUDIO_RATE / 100) as usize; // 480
    const FRAME_TOTAL_SAMPLES: usize = FRAME_SAMPLES_PER_CH * SCREEN_AUDIO_CHANNELS as usize; // 960
    pub const LOCAL_SCREEN_TRACK_KEY: &str = "local:screen";

    fn current_timestamp_us() -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_micros() as i64)
            .unwrap_or(0)
    }

    pub fn compute_target_dimensions(src_w: u32, src_h: u32, resolution: &str) -> (u32, u32) {
        let max_h = match resolution {
            "720p" => 720,
            "1080p" => 1080,
            "1440p" => 1440,
            "2160p" | "source" => 2160,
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

    fn resolve_video_codec(codec: &str, mode: &str) -> VideoCodec {
        if mode == "detail" && codec.eq_ignore_ascii_case("vp9") {
            return VideoCodec::H264;
        }
        match codec.to_ascii_lowercase().as_str() {
            "h264" => VideoCodec::H264,
            "vp8" => VideoCodec::VP8,
            "vp9" => VideoCodec::VP9,
            _ => VideoCodec::H264,
        }
    }

    fn build_video_publish_options(req: &NativeScreenShareRequest, height: u32) -> TrackPublishOptions {
        let codec = resolve_video_codec(&req.codec, &req.mode);
        let bitrate = (req.bitrate_mbps.clamp(1, 30) as u64) * 1_000_000;
        let fps = req.fps.clamp(15, 60) as f64;
        let degradation = if req.mode == "detail" {
            DegradationPreference::MaintainResolution
        } else {
            DegradationPreference::MaintainFramerate
        };
        let enable_simulcast = matches!(codec, VideoCodec::H264 | VideoCodec::VP8) && height > 480;
        let simulcast_layers = if enable_simulcast {
            Some(vec![VideoPreset::new(640, 360, 450_000, 15.0)])
        } else {
            None
        };

        TrackPublishOptions {
            source: TrackSource::Screenshare,
            video_codec: codec,
            video_encoder: VideoEncoderBackend::Auto,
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

    struct CachedI420 {
        width: u32,
        height: u32,
        y: Vec<u8>,
        u: Vec<u8>,
        v: Vec<u8>,
        stride_y: u32,
        stride_u: u32,
        stride_v: u32,
        captured_at: Instant,
    }

    struct HandlerFlags {
        resolution: String,
        fps: u32,
        video_source: NativeVideoSource,
        preview_server: LocalVideoFrameServer,
        on_closed: Arc<dyn Fn() + Send + Sync>,
        stop_flag: Arc<AtomicBool>,
        cached_frame: Arc<Mutex<Option<CachedI420>>>,
        actual_width: Arc<AtomicU32>,
        actual_height: Arc<AtomicU32>,
    }

    struct WgcHandler {
        resolution: String,
        min_frame_interval: Duration,
        last_sent_at: Option<Instant>,
        last_preview_at: Option<Instant>,
        video_source: NativeVideoSource,
        preview_server: LocalVideoFrameServer,
        on_closed: Arc<dyn Fn() + Send + Sync>,
        stop_flag: Arc<AtomicBool>,
        cached_frame: Arc<Mutex<Option<CachedI420>>>,
        actual_width: Arc<AtomicU32>,
        actual_height: Arc<AtomicU32>,
    }

    impl GraphicsCaptureApiHandler for WgcHandler {
        type Flags = HandlerFlags;
        type Error = String;

        fn new(ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
            let fps = ctx.flags.fps.clamp(5, 60);
            let nominal_ns = 1_000_000_000u64 / fps as u64;
            let paced_ns = nominal_ns.saturating_sub(1_500_000);
            Ok(Self {
                resolution: ctx.flags.resolution,
                min_frame_interval: Duration::from_nanos(paced_ns),
                last_sent_at: None,
                last_preview_at: None,
                video_source: ctx.flags.video_source,
                preview_server: ctx.flags.preview_server,
                on_closed: ctx.flags.on_closed,
                stop_flag: ctx.flags.stop_flag,
                cached_frame: ctx.flags.cached_frame,
                actual_width: ctx.flags.actual_width,
                actual_height: ctx.flags.actual_height,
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

            let now = Instant::now();
            if let Some(prev) = self.last_sent_at {
                if now.duration_since(prev) < self.min_frame_interval {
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

            let mut i420 = I420Buffer::new(src_w, src_h);
            let (sy, su, sv) = i420.strides();
            {
                let (dst_y, dst_u, dst_v) = i420.data_mut();
                yuv_helper::argb_to_i420(
                    raw_bgra,
                    row_pitch,
                    dst_y,
                    sy,
                    dst_u,
                    su,
                    dst_v,
                    sv,
                    src_w as i32,
                    src_h as i32,
                );
            }

            let (out_w, out_h) = compute_target_dimensions(src_w, src_h, &self.resolution);
            let final_buf = if out_w != src_w || out_h != src_h {
                i420.scale(out_w as i32, out_h as i32)
            } else {
                i420
            };

            let ts = current_timestamp_us();
            let (fy, fu, fv) = final_buf.strides();
            {
                let (py, pu, pv) = final_buf.data();
                // Push local preview at up to 30 fps when WebView2 preview socket is connected
                let send_preview = self
                    .last_preview_at
                    .map(|p| now.duration_since(p) >= Duration::from_millis(30))
                    .unwrap_or(true);
                if send_preview {
                    self.preview_server.push_i420(
                        LOCAL_SCREEN_TRACK_KEY,
                        out_w,
                        out_h,
                        ts,
                        py,
                        fy,
                        pu,
                        fu,
                        pv,
                        fv,
                    );
                    self.last_preview_at = Some(now);
                }

                let mut cache = self.cached_frame.lock();
                *cache = Some(CachedI420 {
                    width: out_w,
                    height: out_h,
                    y: py.to_vec(),
                    u: pu.to_vec(),
                    v: pv.to_vec(),
                    stride_y: fy,
                    stride_u: fu,
                    stride_v: fv,
                    captured_at: now,
                });
            }

            self.actual_width.store(out_w, Ordering::Relaxed);
            self.actual_height.store(out_h, Ordering::Relaxed);

            let video_frame = VideoFrame {
                rotation: VideoRotation::VideoRotation0,
                timestamp_us: ts,
                frame_metadata: None,
                buffer: final_buf,
            };
            self.video_source.capture_frame(&video_frame);
            self.last_sent_at = Some(now);
            Ok(())
        }

        fn on_closed(&mut self) -> Result<(), Self::Error> {
            if !self.stop_flag.swap(true, Ordering::SeqCst) {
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

    fn open_loopback_backend(mode: LoopbackMode, fmt: &WaveFormat) -> Result<LoopbackBackend, String> {
        let own_pid = std::process::id();
        match mode {
            LoopbackMode::AppOnly(pid) if pid > 0 && pid != own_pid => {
                open_process_loopback(pid, true, fmt)
                    .or_else(|_| open_process_loopback(own_pid, false, fmt))
                    .or_else(|_| open_default_render_loopback(fmt))
            }
            _ => open_process_loopback(own_pid, false, fmt)
                .or_else(|_| open_default_render_loopback(fmt)),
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
        ) -> Result<Self, String> {
            let stop_flag = Arc::new(AtomicBool::new(false));
            let t_stop = stop_flag.clone();
            let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), String>>(1);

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
                    let backend = match open_loopback_backend(mode, &fmt) {
                        Ok(b) => b,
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
                    let _ = ready_tx.send(Ok(()));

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
                                pcm_buf.clear();
                                for _ in 0..FRAME_TOTAL_SAMPLES {
                                    let b0 = raw_bytes.pop_front().unwrap_or(0);
                                    let b1 = raw_bytes.pop_front().unwrap_or(0);
                                    let b2 = raw_bytes.pop_front().unwrap_or(0);
                                    let b3 = raw_bytes.pop_front().unwrap_or(0);
                                    pcm_buf.push(f32_to_i16(f32::from_le_bytes([b0, b1, b2, b3])));
                                }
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

            ready_rx
                .recv()
                .map_err(|_| "Screen audio worker exited unexpectedly".to_string())??;

            Ok(Self {
                stop_flag,
                thread: Some(thread),
            })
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
        video_pub_sid: TrackSid,
        audio_pub_sid: Option<TrackSid>,
        stop_flag: Arc<AtomicBool>,
        control: Option<CaptureControl<WgcHandler, String>>,
        keepalive_thread: Option<JoinHandle<()>>,
        loopback: Option<LoopbackCapture>,
        preview_server: LocalVideoFrameServer,
    }

    impl ActiveScreenShare {
        pub async fn start(
            room: &Room,
            req: NativeScreenShareRequest,
            preview_server: LocalVideoFrameServer,
            on_closed: Arc<dyn Fn() + Send + Sync>,
        ) -> Result<Self, String> {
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

            // IMPORTANT: NativeVideoSource::new MUST be created on a Tokio async task because
            // libwebrtc spawns an internal frame dispatch task on the active Tokio runtime.
            let video_source = NativeVideoSource::new(
                VideoResolution {
                    width: target_w,
                    height: target_h,
                },
                true,
            );
            let video_track = LocalVideoTrack::create_video_track(
                "siq-screen-video",
                RtcVideoSource::Native(video_source.clone()),
            );

            let pub_opts = build_video_publish_options(&req, target_h);
            let video_pub = room
                .local_participant()
                .publish_track(LocalTrack::Video(video_track), pub_opts)
                .await
                .map_err(|e| format!("Failed to publish screen video: {e}"))?;

            let stop_flag = Arc::new(AtomicBool::new(false));
            let cached_frame: Arc<Mutex<Option<CachedI420>>> = Arc::new(Mutex::new(None));
            let actual_width = Arc::new(AtomicU32::new(target_w));
            let actual_height = Arc::new(AtomicU32::new(target_h));

            let fps = req.fps.clamp(5, 60);
            let min_interval = MinimumUpdateIntervalSettings::Custom(Duration::from_millis(
                (1000 / fps as u64).saturating_sub(2).max(1),
            ));
            let desired_border = if req.hide_border {
                DrawBorderSettings::WithoutBorder
            } else {
                DrawBorderSettings::Default
            };

            let start_capture = |draw_border: DrawBorderSettings| -> Result<CaptureControl<WgcHandler, String>, String> {
                let flags = HandlerFlags {
                    resolution: req.resolution.clone(),
                    fps,
                    video_source: video_source.clone(),
                    preview_server: preview_server.clone(),
                    on_closed: on_closed.clone(),
                    stop_flag: stop_flag.clone(),
                    cached_frame: cached_frame.clone(),
                    actual_width: actual_width.clone(),
                    actual_height: actual_height.clone(),
                };
                match req.source_kind {
                    CaptureSourceKind::Monitor => {
                        let monitor = Monitor::from_raw_hmonitor(raw_handle as *mut c_void);
                        let settings = Settings::new(
                            monitor,
                            CursorCaptureSettings::WithCursor,
                            draw_border,
                            SecondaryWindowSettings::Default,
                            min_interval,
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
                            min_interval,
                            DirtyRegionSettings::Default,
                            ColorFormat::Bgra8,
                            flags,
                        );
                        WgcHandler::start_free_threaded(settings)
                            .map_err(|e| format!("Window capture failed: {e}"))
                    }
                }
            };

            let control = match start_capture(desired_border) {
                Ok(ctrl) => ctrl,
                Err(_) if req.hide_border => match start_capture(DrawBorderSettings::Default) {
                    Ok(ctrl) => ctrl,
                    Err(err) => {
                        let _ = room
                            .local_participant()
                            .unpublish_track(&video_pub.sid())
                            .await;
                        return Err(err);
                    }
                },
                Err(err) => {
                    let _ = room
                        .local_participant()
                        .unpublish_track(&video_pub.sid())
                        .await;
                    return Err(err);
                }
            };

            // Static-screen 1 Hz keepalive (keeps remote viewers and local preview crisp)
            let ka_stop = stop_flag.clone();
            let ka_cache = cached_frame.clone();
            let ka_source = video_source.clone();
            let ka_preview = preview_server.clone();
            let keepalive_thread = thread::Builder::new()
                .name("siq-wgc-keepalive".to_string())
                .spawn(move || {
                    while !ka_stop.load(Ordering::Relaxed) {
                        thread::sleep(Duration::from_millis(250));
                        if ka_stop.load(Ordering::Relaxed) {
                            break;
                        }
                        let maybe_buf = {
                            let guard = ka_cache.lock();
                            guard.as_ref().and_then(|cached| {
                                if cached.captured_at.elapsed() < Duration::from_millis(900) {
                                    return None;
                                }
                                let mut buf = I420Buffer::with_strides(
                                    cached.width,
                                    cached.height,
                                    cached.stride_y,
                                    cached.stride_u,
                                    cached.stride_v,
                                );
                                let (dy, du, dv) = buf.data_mut();
                                if dy.len() == cached.y.len()
                                    && du.len() == cached.u.len()
                                    && dv.len() == cached.v.len()
                                {
                                    dy.copy_from_slice(&cached.y);
                                    du.copy_from_slice(&cached.u);
                                    dv.copy_from_slice(&cached.v);
                                    Some((
                                        buf,
                                        cached.width,
                                        cached.height,
                                        cached.stride_y,
                                        cached.stride_u,
                                        cached.stride_v,
                                    ))
                                } else {
                                    None
                                }
                            })
                        };
                        if let Some((buf, w, h, sy, su, sv)) = maybe_buf {
                            let ts = current_timestamp_us();
                            {
                                let (py, pu, pv) = buf.data();
                                ka_preview.push_i420(
                                    LOCAL_SCREEN_TRACK_KEY,
                                    w,
                                    h,
                                    ts,
                                    py,
                                    sy,
                                    pu,
                                    su,
                                    pv,
                                    sv,
                                );
                            }
                            let frame = VideoFrame {
                                rotation: VideoRotation::VideoRotation0,
                                timestamp_us: ts,
                                frame_metadata: None,
                                buffer: buf,
                            };
                            ka_source.capture_frame(&frame);
                            if let Some(cached) = ka_cache.lock().as_mut() {
                                cached.captured_at = Instant::now();
                            }
                        }
                    }
                })
                .ok();

            let mut audio_pub_sid = None;
            let mut loopback = None;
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
                    if let Ok(cap) = LoopbackCapture::start(lb_mode, audio_source.clone(), rt_handle)
                    {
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
                        if let Ok(apub) = room
                            .local_participant()
                            .publish_track(LocalTrack::Audio(audio_track), audio_opts)
                            .await
                        {
                            audio_pub_sid = Some(apub.sid());
                            loopback = Some(cap);
                        }
                    }
                }
            }

            Ok(Self {
                video_pub_sid: video_pub.sid(),
                audio_pub_sid,
                stop_flag,
                control: Some(control),
                keepalive_thread,
                loopback,
                preview_server,
            })
        }

        pub async fn stop(mut self, room: &Room) {
            self.stop_capture_only();
            let _ = room
                .local_participant()
                .unpublish_track(&self.video_pub_sid)
                .await;
            if let Some(ref asid) = self.audio_pub_sid {
                let _ = room.local_participant().unpublish_track(asid).await;
            }
        }

        pub fn stop_capture_only(&mut self) {
            self.stop_flag.store(true, Ordering::SeqCst);
            if let Some(mut lb) = self.loopback.take() {
                lb.stop();
            }
            if let Some(ctrl) = self.control.take() {
                let _ = ctrl.stop();
            }
            if let Some(h) = self.keepalive_thread.take() {
                let _ = h.join();
            }
            self.preview_server.remove_track(LOCAL_SCREEN_TRACK_KEY);
        }
    }

    impl Drop for ActiveScreenShare {
        fn drop(&mut self) {
            self.stop_capture_only();
        }
    }
}

#[cfg(windows)]
pub use imp::{ActiveScreenShare, LOCAL_SCREEN_TRACK_KEY};
#[cfg(all(test, windows))]
pub use imp::compute_target_dimensions;
