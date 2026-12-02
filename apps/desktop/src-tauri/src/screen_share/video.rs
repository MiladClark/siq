#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

    use livekit::webrtc::native::yuv_helper;
    use livekit::webrtc::video_frame::{I420Buffer, VideoFrame, VideoRotation};
    use livekit::webrtc::video_source::native::NativeVideoSource;
    use parking_lot::Mutex;
    use windows_capture::capture::{CaptureControl, Context, GraphicsCaptureApiHandler};
    use windows_capture::frame::Frame;
    use windows_capture::graphics_capture_api::InternalCaptureControl;
    use windows_capture::monitor::Monitor;
    use windows_capture::settings::{
        ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
        MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
    };
    use windows_capture::window::Window;

    use crate::screen_share::types::{compute_target_dimensions, CaptureSourceKind};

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

    pub struct VideoCaptureConfig {
        pub source_kind: CaptureSourceKind,
        pub source_handle: usize,
        pub resolution: String,
        pub fps: u32,
        pub capture_cursor: bool,
        pub hide_border: bool,
        pub video_source: NativeVideoSource,
        pub on_closed: Arc<dyn Fn() + Send + Sync>,
    }

    struct HandlerFlags {
        resolution: String,
        fps: u32,
        video_source: NativeVideoSource,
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
        video_source: NativeVideoSource,
        on_closed: Arc<dyn Fn() + Send + Sync>,
        stop_flag: Arc<AtomicBool>,
        cached_frame: Arc<Mutex<Option<CachedI420>>>,
        actual_width: Arc<AtomicU32>,
        actual_height: Arc<AtomicU32>,
    }

    fn current_timestamp_us() -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_micros() as i64)
            .unwrap_or(0)
    }

    impl GraphicsCaptureApiHandler for WgcHandler {
        type Flags = HandlerFlags;
        type Error = String;

        fn new(ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
            let fps = ctx.flags.fps.clamp(5, 60);
            // Subtract ~1.5ms slack so a 60Hz VSync display doesn't miss every other interval
            let nominal_ns = 1_000_000_000u64 / fps as u64;
            let paced_ns = nominal_ns.saturating_sub(1_500_000);
            Ok(Self {
                resolution: ctx.flags.resolution,
                min_frame_interval: Duration::from_nanos(paced_ns),
                last_sent_at: None,
                video_source: ctx.flags.video_source,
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

            // Convert BGRA8 -> I420 using libwebrtc's SIMD libyuv (ARGB in libyuv == BGRA bytes on little-endian)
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

            let (fy, fu, fv) = final_buf.strides();
            {
                let (py, pu, pv) = final_buf.data();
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
                timestamp_us: current_timestamp_us(),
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

    pub struct NativeVideoCapture {
        control: Option<CaptureControl<WgcHandler, String>>,
        stop_flag: Arc<AtomicBool>,
        keepalive_thread: Option<JoinHandle<()>>,
        actual_width: Arc<AtomicU32>,
        actual_height: Arc<AtomicU32>,
    }

    impl NativeVideoCapture {
        pub fn start(cfg: VideoCaptureConfig) -> Result<Self, String> {
            let stop_flag = Arc::new(AtomicBool::new(false));
            let cached_frame: Arc<Mutex<Option<CachedI420>>> = Arc::new(Mutex::new(None));
            let actual_width = Arc::new(AtomicU32::new(0));
            let actual_height = Arc::new(AtomicU32::new(0));

            let cursor = if cfg.capture_cursor {
                CursorCaptureSettings::WithCursor
            } else {
                CursorCaptureSettings::WithoutCursor
            };
            let border = if cfg.hide_border {
                DrawBorderSettings::WithoutBorder
            } else {
                DrawBorderSettings::WithBorder
            };
            let min_interval = MinimumUpdateIntervalSettings::Custom(Duration::from_nanos(
                1_000_000_000u64 / cfg.fps.clamp(5, 60) as u64,
            ));

            let start_with_border = |draw_border: DrawBorderSettings| -> Result<CaptureControl<WgcHandler, String>, String> {
                let flags = HandlerFlags {
                    resolution: cfg.resolution.clone(),
                    fps: cfg.fps,
                    video_source: cfg.video_source.clone(),
                    on_closed: cfg.on_closed.clone(),
                    stop_flag: stop_flag.clone(),
                    cached_frame: cached_frame.clone(),
                    actual_width: actual_width.clone(),
                    actual_height: actual_height.clone(),
                };
                match cfg.source_kind {
                    CaptureSourceKind::Monitor => {
                        let monitor = Monitor::from_raw_hmonitor(cfg.source_handle as *mut c_void);
                        let settings = Settings::new(
                            monitor,
                            cursor,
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
                        let window = Window::from_raw_hwnd(cfg.source_handle as *mut c_void);
                        let settings = Settings::new(
                            window,
                            cursor,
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

            let control = match start_with_border(border) {
                Ok(ctrl) => ctrl,
                Err(_) if cfg.hide_border => start_with_border(DrawBorderSettings::Default)?,
                Err(err) => return Err(err),
            };

            // Static-screen 1 Hz keepalive: when a window/desktop doesn't repaint, re-emit the
            // latest frame every ~900ms so late-joining subscribers render crisp pixels immediately.
            let ka_stop = stop_flag.clone();
            let ka_cache = cached_frame.clone();
            let ka_source = cfg.video_source.clone();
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
                                    Some(buf)
                                } else {
                                    None
                                }
                            })
                        };
                        if let Some(buf) = maybe_buf {
                            let frame = VideoFrame {
                                rotation: VideoRotation::VideoRotation0,
                                timestamp_us: current_timestamp_us(),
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

            Ok(Self {
                control: Some(control),
                stop_flag,
                keepalive_thread,
                actual_width,
                actual_height,
            })
        }

        pub fn current_dimensions(&self) -> (u32, u32) {
            (
                self.actual_width.load(Ordering::Relaxed),
                self.actual_height.load(Ordering::Relaxed),
            )
        }

        pub fn stop(&mut self) {
            self.stop_flag.store(true, Ordering::SeqCst);
            if let Some(ctrl) = self.control.take() {
                let _ = ctrl.stop();
            }
            if let Some(handle) = self.keepalive_thread.take() {
                let _ = handle.join();
            }
        }
    }

    impl Drop for NativeVideoCapture {
        fn drop(&mut self) {
            self.stop();
        }
    }
}

#[cfg(windows)]
pub use imp::{NativeVideoCapture, VideoCaptureConfig};
