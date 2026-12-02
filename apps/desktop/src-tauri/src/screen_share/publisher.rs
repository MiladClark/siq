#[cfg(windows)]
mod imp {
    use std::sync::Arc;

    use livekit::options::{
        AudioEncoding, DegradationPreference, TrackPublishOptions, VideoCodec, VideoEncoderBackend,
        VideoEncoding, VideoPreset,
    };
    use livekit::prelude::*;
    use livekit::webrtc::audio_source::native::NativeAudioSource;
    use livekit::webrtc::audio_source::AudioSourceOptions;
    use livekit::webrtc::prelude::{RtcAudioSource, RtcVideoSource, VideoResolution};
    use livekit::webrtc::video_source::native::NativeVideoSource;
    use tauri::{AppHandle, Emitter};
    use tokio::sync::Mutex;

    use super::super::audio::{NativeAudioCapture, AUDIO_CHANNELS, AUDIO_SAMPLE_RATE};
    use super::super::sources::resolve_source_dimensions;
    use super::super::types::{
        compute_target_dimensions, parse_raw_handle, CaptureSourceKind, NativeScreenShareStatus,
        ScreenAudioMode, StartNativeScreenShareRequest, UpdateNativeScreenShareRequest,
    };
    use super::super::video::{NativeVideoCapture, VideoCaptureConfig};

    pub const NATIVE_SCREEN_SHARE_EVENT: &str = "siq://native-screen-share-state";

    struct ActiveVideo {
        source: NativeVideoSource,
        publication: LocalTrackPublication,
        capture: NativeVideoCapture,
        width: u32,
        height: u32,
        fps: u32,
        codec: String,
        mode: String,
        bitrate_mbps: u32,
    }

    struct ActiveAudio {
        source: NativeAudioSource,
        publication: LocalTrackPublication,
        capture: NativeAudioCapture,
        mode: ScreenAudioMode,
        pid: Option<u32>,
    }

    struct ActiveSession {
        session_id: u64,
        room: Arc<Room>,
        source_kind: CaptureSourceKind,
        source_handle: String,
        source_label: String,
        video: ActiveVideo,
        audio: Option<ActiveAudio>,
    }

    pub struct NativeScreenShareManager {
        inner: Arc<Mutex<Option<ActiveSession>>>,
        next_session_id: Arc<std::sync::atomic::AtomicU64>,
    }

    impl Default for NativeScreenShareManager {
        fn default() -> Self {
            Self {
                inner: Arc::new(Mutex::new(None)),
                next_session_id: Arc::new(std::sync::atomic::AtomicU64::new(1)),
            }
        }
    }

    fn resolve_video_codec(codec: &str, mode: &str) -> (VideoCodec, &'static str) {
        // Match SIQ web behavior: detail/sharp-text uses H.264 instead of VP9 SVC
        if mode == "detail" && codec.eq_ignore_ascii_case("vp9") {
            return (VideoCodec::H264, "h264");
        }
        match codec.to_ascii_lowercase().as_str() {
            "h264" => (VideoCodec::H264, "h264"),
            "vp8" => (VideoCodec::VP8, "vp8"),
            "vp9" => (VideoCodec::VP9, "vp9"),
            _ => (VideoCodec::H264, "h264"),
        }
    }

    fn build_video_publish_options(
        codec: VideoCodec,
        mode: &str,
        fps: u32,
        bitrate_mbps: u32,
        height: u32,
    ) -> TrackPublishOptions {
        let clamped_bitrate = (bitrate_mbps.clamp(2, 15) as u64) * 1_000_000;
        let clamped_fps = fps.clamp(15, 60) as f64;
        let degradation = if mode == "detail" {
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
                max_bitrate: clamped_bitrate,
                max_framerate: clamped_fps,
            }),
            simulcast: enable_simulcast,
            simulcast_layers,
            degradation_preference: Some(degradation),
            ..Default::default()
        }
    }

    fn build_audio_publish_options() -> TrackPublishOptions {
        TrackPublishOptions {
            source: TrackSource::ScreenshareAudio,
            dtx: false,
            red: true,
            audio_encoding: Some(AudioEncoding {
                max_bitrate: 128_000,
            }),
            ..Default::default()
        }
    }

    fn session_status(session: &ActiveSession, reason: Option<String>) -> NativeScreenShareStatus {
        let (live_w, live_h) = session.video.capture.current_dimensions();
        NativeScreenShareStatus {
            active: true,
            source_kind: Some(session.source_kind),
            source_handle: Some(session.source_handle.clone()),
            source_label: Some(session.source_label.clone()),
            width: if live_w > 0 { live_w } else { session.video.width },
            height: if live_h > 0 { live_h } else { session.video.height },
            fps: session.video.fps,
            codec: Some(session.video.codec.clone()),
            audio_mode: session
                .audio
                .as_ref()
                .map(|a| a.mode)
                .unwrap_or(ScreenAudioMode::None),
            audio_active: session.audio.is_some(),
            audio_label: session.audio.as_ref().map(|a| a.capture.label.clone()),
            reason,
        }
    }

    fn emit_status(app: &AppHandle, status: &NativeScreenShareStatus) {
        let _ = app.emit(NATIVE_SCREEN_SHARE_EVENT, status);
    }

    async fn teardown_session(mut session: ActiveSession) {
        session.video.capture.stop();
        if let Some(mut audio) = session.audio.take() {
            audio.capture.stop();
            let _ = session
                .room
                .local_participant()
                .unpublish_track(&audio.publication.sid())
                .await;
        }
        let _ = session
            .room
            .local_participant()
            .unpublish_track(&session.video.publication.sid())
            .await;
        let _ = session.room.close().await;
    }

    impl NativeScreenShareManager {
        pub async fn get_status(&self) -> NativeScreenShareStatus {
            let guard = self.inner.lock().await;
            match guard.as_ref() {
                Some(session) => session_status(session, None),
                None => NativeScreenShareStatus::default(),
            }
        }

        pub async fn start(
            &self,
            app: AppHandle,
            req: StartNativeScreenShareRequest,
        ) -> Result<NativeScreenShareStatus, String> {
            let raw_handle = parse_raw_handle(&req.source_handle)?;
            let (src_w, src_h) = resolve_source_dimensions(req.source_kind, raw_handle)?;
            let (target_w, target_h) = compute_target_dimensions(src_w, src_h, &req.resolution);

            // Clean up any previous native screen share first
            self.stop_internal(None, None).await;

            let mut room_options = RoomOptions::default();
            room_options.auto_subscribe = false;
            room_options.dynacast = true;

            let (room, mut room_events) = Room::connect(&req.livekit_url, &req.token, room_options)
                .await
                .map_err(|e| format!("Failed to connect native screen publisher to LiveKit: {e}"))?;
            let room = Arc::new(room);

            let session_id = self
                .next_session_id
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst);

            let video_source = NativeVideoSource::new(
                VideoResolution {
                    width: target_w,
                    height: target_h,
                },
                true, // is_screencast
            );
            let video_track = LocalVideoTrack::create_video_track(
                "siq-native-screen",
                RtcVideoSource::Native(video_source.clone()),
            );

            let (lk_codec, codec_name) = resolve_video_codec(&req.codec, &req.mode);
            let publish_opts = build_video_publish_options(
                lk_codec,
                &req.mode,
                req.fps,
                req.bitrate_mbps,
                target_h,
            );
            let video_pub = match room
                .local_participant()
                .publish_track(LocalTrack::Video(video_track), publish_opts)
                .await
            {
                Ok(pub_track) => pub_track,
                Err(e) => {
                    let _ = room.close().await;
                    return Err(format!("Failed to publish native video track: {e}"));
                }
            };

            let inner_for_close = self.inner.clone();
            let app_for_close = app.clone();
            let rt_handle = tokio::runtime::Handle::current();
            let on_closed: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
                let inner = inner_for_close.clone();
                let app_handle = app_for_close.clone();
                rt_handle.spawn(async move {
                    let removed = {
                        let mut guard = inner.lock().await;
                        if guard.as_ref().is_some_and(|s| s.session_id == session_id) {
                            guard.take()
                        } else {
                            None
                        }
                    };
                    if let Some(session) = removed {
                        teardown_session(session).await;
                        let status = NativeScreenShareStatus {
                            reason: Some("source_closed".to_string()),
                            ..Default::default()
                        };
                        emit_status(&app_handle, &status);
                    }
                });
            });

            let video_capture = match NativeVideoCapture::start(VideoCaptureConfig {
                source_kind: req.source_kind,
                source_handle: raw_handle,
                resolution: req.resolution.clone(),
                fps: req.fps.clamp(15, 60),
                capture_cursor: req.capture_cursor,
                hide_border: req.hide_border,
                video_source: video_source.clone(),
                on_closed,
            }) {
                Ok(cap) => cap,
                Err(err) => {
                    let _ = room
                        .local_participant()
                        .unpublish_track(&video_pub.sid())
                        .await;
                    let _ = room.close().await;
                    return Err(err);
                }
            };

            let active_audio = if req.audio_mode != ScreenAudioMode::None {
                let audio_source = NativeAudioSource::new(
                    AudioSourceOptions {
                        echo_cancellation: false,
                        noise_suppression: false,
                        auto_gain_control: false,
                    },
                    AUDIO_SAMPLE_RATE,
                    AUDIO_CHANNELS,
                    0, // zero-latency fast path with exact 10ms frames
                );
                match NativeAudioCapture::start(
                    req.audio_mode,
                    req.audio_pid,
                    audio_source.clone(),
                    tokio::runtime::Handle::current(),
                ) {
                    Ok(mut audio_cap) => {
                        let audio_track = LocalAudioTrack::create_audio_track(
                            "siq-native-screen-audio",
                            RtcAudioSource::Native(audio_source.clone()),
                        );
                        match room
                            .local_participant()
                            .publish_track(
                                LocalTrack::Audio(audio_track),
                                build_audio_publish_options(),
                            )
                            .await
                        {
                            Ok(audio_pub) => Some(ActiveAudio {
                                source: audio_source,
                                publication: audio_pub,
                                capture: audio_cap,
                                mode: req.audio_mode,
                                pid: req.audio_pid,
                            }),
                            Err(_) => {
                                audio_cap.stop();
                                None
                            }
                        }
                    }
                    Err(_) => None,
                }
            } else {
                None
            };

            let session = ActiveSession {
                session_id,
                room: room.clone(),
                source_kind: req.source_kind,
                source_handle: req.source_handle,
                source_label: req.source_label,
                video: ActiveVideo {
                    source: video_source,
                    publication: video_pub,
                    capture: video_capture,
                    width: target_w,
                    height: target_h,
                    fps: req.fps.clamp(15, 60),
                    codec: codec_name.to_string(),
                    mode: req.mode,
                    bitrate_mbps: req.bitrate_mbps.clamp(2, 15),
                },
                audio: active_audio,
            };

            let status = session_status(&session, None);
            {
                let mut guard = self.inner.lock().await;
                *guard = Some(session);
            }

            // Watch room events for server kick / unexpected disconnect
            let inner_for_events = self.inner.clone();
            let app_for_events = app.clone();
            tokio::spawn(async move {
                while let Some(event) = room_events.recv().await {
                    if let RoomEvent::Disconnected { .. } = event {
                        let removed = {
                            let mut guard = inner_for_events.lock().await;
                            if guard.as_ref().is_some_and(|s| s.session_id == session_id) {
                                guard.take()
                            } else {
                                None
                            }
                        };
                        if let Some(mut session) = removed {
                            session.video.capture.stop();
                            if let Some(mut audio) = session.audio.take() {
                                audio.capture.stop();
                            }
                            let status = NativeScreenShareStatus {
                                reason: Some("disconnected".to_string()),
                                ..Default::default()
                            };
                            emit_status(&app_for_events, &status);
                        }
                        break;
                    }
                }
            });

            emit_status(&app, &status);
            Ok(status)
        }

        pub async fn update(
            &self,
            app: AppHandle,
            req: UpdateNativeScreenShareRequest,
        ) -> Result<NativeScreenShareStatus, String> {
            let raw_handle = parse_raw_handle(&req.source_handle)?;
            let (src_w, src_h) = resolve_source_dimensions(req.source_kind, raw_handle)?;
            let (target_w, target_h) = compute_target_dimensions(src_w, src_h, &req.resolution);

            let mut guard = self.inner.lock().await;
            let Some(session) = guard.as_mut() else {
                return Err("No active native screen share to update.".to_string());
            };

            let (lk_codec, codec_name) = resolve_video_codec(&req.codec, &req.mode);
            let clamped_fps = req.fps.clamp(15, 60);
            let clamped_bitrate = req.bitrate_mbps.clamp(2, 15);

            let needs_video_republish = session.video.codec != codec_name
                || session.video.mode != req.mode
                || session.video.fps != clamped_fps
                || session.video.bitrate_mbps != clamped_bitrate
                || session.video.width != target_w
                || session.video.height != target_h;

            let session_id = session.session_id;
            let inner_for_close = self.inner.clone();
            let app_for_close = app.clone();
            let rt_handle = tokio::runtime::Handle::current();
            let on_closed: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
                let inner = inner_for_close.clone();
                let app_handle = app_for_close.clone();
                rt_handle.spawn(async move {
                    let removed = {
                        let mut guard = inner.lock().await;
                        if guard.as_ref().is_some_and(|s| s.session_id == session_id) {
                            guard.take()
                        } else {
                            None
                        }
                    };
                    if let Some(session) = removed {
                        teardown_session(session).await;
                        let status = NativeScreenShareStatus {
                            reason: Some("source_closed".to_string()),
                            ..Default::default()
                        };
                        emit_status(&app_handle, &status);
                    }
                });
            });

            // Stop previous WGC capture cleanly before switching target or track
            session.video.capture.stop();

            if needs_video_republish {
                let _ = session
                    .room
                    .local_participant()
                    .unpublish_track(&session.video.publication.sid())
                    .await;

                let new_source = NativeVideoSource::new(
                    VideoResolution {
                        width: target_w,
                        height: target_h,
                    },
                    true,
                );
                let new_track = LocalVideoTrack::create_video_track(
                    "siq-native-screen",
                    RtcVideoSource::Native(new_source.clone()),
                );
                let opts = build_video_publish_options(
                    lk_codec,
                    &req.mode,
                    clamped_fps,
                    clamped_bitrate,
                    target_h,
                );
                let new_pub = session
                    .room
                    .local_participant()
                    .publish_track(LocalTrack::Video(new_track), opts)
                    .await
                    .map_err(|e| format!("Failed to republish native video track: {e}"))?;

                let new_capture = NativeVideoCapture::start(VideoCaptureConfig {
                    source_kind: req.source_kind,
                    source_handle: raw_handle,
                    resolution: req.resolution.clone(),
                    fps: clamped_fps,
                    capture_cursor: req.capture_cursor,
                    hide_border: req.hide_border,
                    video_source: new_source.clone(),
                    on_closed,
                })?;

                session.video = ActiveVideo {
                    source: new_source,
                    publication: new_pub,
                    capture: new_capture,
                    width: target_w,
                    height: target_h,
                    fps: clamped_fps,
                    codec: codec_name.to_string(),
                    mode: req.mode,
                    bitrate_mbps: clamped_bitrate,
                };
            } else {
                // Zero-renegotiation hot source swap on the existing NativeVideoSource!
                let new_capture = NativeVideoCapture::start(VideoCaptureConfig {
                    source_kind: req.source_kind,
                    source_handle: raw_handle,
                    resolution: req.resolution.clone(),
                    fps: clamped_fps,
                    capture_cursor: req.capture_cursor,
                    hide_border: req.hide_border,
                    video_source: session.video.source.clone(),
                    on_closed,
                })?;
                session.video.capture = new_capture;
            }

            session.source_kind = req.source_kind;
            session.source_handle = req.source_handle;
            session.source_label = req.source_label;

            // Update audio routing cleanly
            let audio_changed = match session.audio.as_ref() {
                None => req.audio_mode != ScreenAudioMode::None,
                Some(a) => a.mode != req.audio_mode || a.pid != req.audio_pid,
            };

            if audio_changed {
                if req.audio_mode == ScreenAudioMode::None {
                    if let Some(mut old_audio) = session.audio.take() {
                        old_audio.capture.stop();
                        let _ = session
                            .room
                            .local_participant()
                            .unpublish_track(&old_audio.publication.sid())
                            .await;
                    }
                } else if let Some(existing) = session.audio.as_mut() {
                    // Reuse existing published audio track & NativeAudioSource (0ms renegotiation!)
                    existing.capture.stop();
                    match NativeAudioCapture::start(
                        req.audio_mode,
                        req.audio_pid,
                        existing.source.clone(),
                        tokio::runtime::Handle::current(),
                    ) {
                        Ok(new_cap) => {
                            existing.capture = new_cap;
                            existing.mode = req.audio_mode;
                            existing.pid = req.audio_pid;
                        }
                        Err(_) => {
                            if let Some(old_audio) = session.audio.take() {
                                let _ = session
                                    .room
                                    .local_participant()
                                    .unpublish_track(&old_audio.publication.sid())
                                    .await;
                            }
                        }
                    }
                } else {
                    let audio_source = NativeAudioSource::new(
                        AudioSourceOptions {
                            echo_cancellation: false,
                            noise_suppression: false,
                            auto_gain_control: false,
                        },
                        AUDIO_SAMPLE_RATE,
                        AUDIO_CHANNELS,
                        0,
                    );
                    if let Ok(mut audio_cap) = NativeAudioCapture::start(
                        req.audio_mode,
                        req.audio_pid,
                        audio_source.clone(),
                        tokio::runtime::Handle::current(),
                    ) {
                        let audio_track = LocalAudioTrack::create_audio_track(
                            "siq-native-screen-audio",
                            RtcAudioSource::Native(audio_source.clone()),
                        );
                        match session
                            .room
                            .local_participant()
                            .publish_track(
                                LocalTrack::Audio(audio_track),
                                build_audio_publish_options(),
                            )
                            .await
                        {
                            Ok(audio_pub) => {
                                session.audio = Some(ActiveAudio {
                                    source: audio_source,
                                    publication: audio_pub,
                                    capture: audio_cap,
                                    mode: req.audio_mode,
                                    pid: req.audio_pid,
                                });
                            }
                            Err(_) => {
                                audio_cap.stop();
                            }
                        }
                    }
                }
            }

            let status = session_status(session, None);
            emit_status(&app, &status);
            Ok(status)
        }

        pub async fn stop(&self, app: AppHandle) {
            self.stop_internal(Some(app), Some("stopped".to_string())).await;
        }

        pub async fn shutdown(&self) {
            self.stop_internal(None, None).await;
        }

        async fn stop_internal(&self, app: Option<AppHandle>, reason: Option<String>) {
            let removed = {
                let mut guard = self.inner.lock().await;
                guard.take()
            };
            if let Some(session) = removed {
                teardown_session(session).await;
            }
            if let Some(app_handle) = app {
                let status = NativeScreenShareStatus {
                    reason,
                    ..Default::default()
                };
                emit_status(&app_handle, &status);
            }
        }
    }
}

#[cfg(windows)]
pub use imp::NativeScreenShareManager;

#[cfg(not(windows))]
mod stub {
    use tauri::AppHandle;

    use super::super::types::{
        NativeScreenShareStatus, StartNativeScreenShareRequest, UpdateNativeScreenShareRequest,
    };

    #[derive(Default)]
    pub struct NativeScreenShareManager;

    impl NativeScreenShareManager {
        pub async fn get_status(&self) -> NativeScreenShareStatus {
            NativeScreenShareStatus::default()
        }

        pub async fn start(
            &self,
            _app: AppHandle,
            _req: StartNativeScreenShareRequest,
        ) -> Result<NativeScreenShareStatus, String> {
            Err("Native screen sharing is only supported on Windows.".to_string())
        }

        pub async fn update(
            &self,
            _app: AppHandle,
            _req: UpdateNativeScreenShareRequest,
        ) -> Result<NativeScreenShareStatus, String> {
            Err("Native screen sharing is only supported on Windows.".to_string())
        }

        pub async fn stop(&self, _app: AppHandle) {}

        pub async fn shutdown(&self) {}
    }
}

#[cfg(not(windows))]
pub use stub::NativeScreenShareManager;
