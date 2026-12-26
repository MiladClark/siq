#[cfg(windows)]
mod imp {
    use std::collections::{HashMap, HashSet};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use futures_util::StreamExt;
    use livekit::options::{AudioEncoding, TrackPublishOptions};
    use livekit::prelude::*;
    use livekit::track::VideoQuality;
    use livekit::webrtc::audio_source::native::NativeAudioSource;
    use livekit::webrtc::audio_source::AudioSourceOptions;
    use livekit::webrtc::audio_stream::native::NativeAudioStream;
    use livekit::webrtc::prelude::{RtcAudioSource, VideoBuffer};
    use livekit::webrtc::stats::{IceCandidateType, IceServerTransportProtocol, RtcStats};
    use livekit::webrtc::video_stream::native::NativeVideoStream;
    use parking_lot::Mutex as SyncMutex;
    use tauri::{AppHandle, Emitter};
    use tokio::sync::{Mutex, Notify};
    use tokio::task::JoinHandle;

    use crate::voice::audio_io::{NativeAudioPlayback, NativeMicCapture};
    use crate::voice::camera::{ActiveCamera, LOCAL_CAMERA_TRACK_KEY};
    use crate::voice::dsp::SAMPLE_RATE;
    use crate::voice::screen_share::ActiveScreenShare;
    use crate::voice::types::{
        NativeEngineAudioConfig, NativeJoinRequest, NativeJoinResponse, NativeMicTestStartRequest,
        NativeMicTestUpdateRequest, NativeNetworkSample, NativeParticipantState,
        NativeRoomSnapshot, NativeScreenShareRequest, ScreenSendStats, VideoStreamInfo,
    };
    use crate::voice::video_stream::LocalVideoFrameServer;

    const EV_STATE: &str = "siq://native-voice-state";
    const EV_SPEAKERS: &str = "siq://native-voice-speakers";
    const EV_PEER: &str = "siq://native-voice-peer-event";
    const EV_DATA: &str = "siq://native-voice-data";
    const EV_STATS: &str = "siq://native-voice-stats";
    const EV_NOTICE: &str = "siq://native-voice-notice";
    const EV_ERROR: &str = "siq://native-voice-error";
    const EV_MIC_TEST: &str = "siq://native-voice-mic-test";

    fn audio_publish_options(cfg: &NativeEngineAudioConfig) -> TrackPublishOptions {
        let max_bitrate = match cfg.voice_quality.as_str() {
            "low-bandwidth" => 32_000,
            "studio" => 96_000,
            _ => 64_000,
        };
        let dtx = if cfg.voice_quality == "studio" {
            false
        } else {
            cfg.dtx_enabled
        };
        TrackPublishOptions {
            source: TrackSource::Microphone,
            dtx,
            red: cfg.packet_loss_recovery,
            audio_encoding: Some(AudioEncoding { max_bitrate }),
            ..Default::default()
        }
    }

    fn remote_video_key(identity: &str, source: TrackSource) -> String {
        match source {
            TrackSource::Screenshare => format!("remote:{identity}:screen"),
            _ => format!("remote:{identity}:camera"),
        }
    }

    fn remote_audio_key(identity: &str, source: TrackSource) -> String {
        match source {
            TrackSource::ScreenshareAudio => format!("remote:{identity}:screen-audio"),
            _ => format!("remote:{identity}:mic"),
        }
    }

    fn connection_state_str(state: ConnectionState) -> &'static str {
        match state {
            ConnectionState::Connected => "connected",
            ConnectionState::Reconnecting => "reconnecting",
            ConnectionState::Disconnected => "disconnected",
        }
    }

    // Only examine the screen sender. Room-wide counters can belong to the camera.
    fn screen_send_stats(track_key: String, stats: &[RtcStats]) -> Option<ScreenSendStats> {
        let layer = stats.iter().filter_map(|stat| match stat {
            RtcStats::OutboundRtp(rtp) if rtp.stream.kind == "video"
                && rtp.outbound.frame_width > 0 && rtp.outbound.frame_height > 0
                && rtp.outbound.frames_sent > 0 => Some(&rtp.outbound),
            _ => None,
        }).max_by_key(|s| (s.frames_per_second > 0.0, s.frame_height, s.frame_width))?;
        Some(ScreenSendStats {
            track_key,
            width: layer.frame_width,
            height: layer.frame_height,
            fps: layer.frames_per_second.round() as u32,
        })
    }

    #[test]
    fn screen_sender_reports_only_active_output() {
        use livekit::webrtc::stats::OutboundRtpStats;
        let layer = |height: u32, fps: f64| {
            let mut rtp = OutboundRtpStats::default();
            rtp.stream.kind = "video".into();
            rtp.outbound.frame_width = height * 16 / 9;
            rtp.outbound.frame_height = height;
            rtp.outbound.frames_per_second = fps;
            rtp.outbound.frames_sent = 100;
            RtcStats::OutboundRtp(rtp)
        };
        assert!(screen_send_stats("old".into(), &[]).is_none());
        let stats = screen_send_stats("new".into(), &[layer(360, 15.0), layer(1080, 59.94)]).unwrap();
        assert_eq!((stats.width, stats.height, stats.fps), (1920, 1080, 60));
        assert_eq!(stats.track_key, "new");
        let low = screen_send_stats("low".into(), &[layer(360, 15.0), layer(1080, 0.0)]).unwrap();
        assert_eq!(low.height, 360);
    }

    // Opt-in local regression test. Publish only the dedicated animated test
    // window, never a monitor, microphone, or system audio.
    #[tokio::test(flavor = "multi_thread", worker_threads = 3)]
    #[ignore = "requires a loopback LiveKit server and the SIQ capture test window"]
    async fn loopback_live_quality_switch() {
        let _capture_runtime = crate::voice::screen_share::capture_runtime().unwrap();
        use crate::voice::{sources::enumerate_sources, types::CaptureSourceKind};
        let env = |name| std::env::var(name).expect("missing loopback fixture");
        let name = env("SIQ_QA_TITLE");
        assert!(name.starts_with("Siqord capture test "));
        let window = enumerate_sources().unwrap().windows.into_iter()
            .find(|w| w.title == name && w.pid == Some(env("SIQ_QA_PID").parse().unwrap()))
            .expect("isolated test window");
        let url = "ws://127.0.0.1:17880";
        let options = || {
            let mut opts = RoomOptions::default();
            opts.join_retries = 0;
            opts.auto_subscribe = false;
            opts.adaptive_stream = false;
            opts.dynacast = true;
            opts
        };
        let (publisher, _events) = Room::connect(url, &env("SIQ_QA_PUBLISH"), options()).await.unwrap();
        let (viewer, mut events) = Room::connect(url, &env("SIQ_QA_VIEW"), options()).await.unwrap();
        let server = LocalVideoFrameServer::start(&tokio::runtime::Handle::current()).unwrap();
        let mut last_key = String::new();
        for (resolution, fps, codec, mode) in [
            ("720p", 30, "h264", "motion"),
            ("1080p", 60, "h264", "motion"),
            ("720p", 15, "vp8", "detail"),
            ("1080p", 60, "h264", "motion"),
            ("1080p", 30, "h264", "detail"),
        ] {
            let req = NativeScreenShareRequest {
                source_kind: CaptureSourceKind::Window,
                source_handle: window.handle.clone(), source_pid: window.pid,
                resolution: resolution.into(), fps, mode: mode.into(), codec: codec.into(),
                bitrate_mbps: 8, share_audio: false, audio_mode: None, hide_border: true,
            };
            let (share, _) = ActiveScreenShare::start(
                &publisher, req, server.clone(), Arc::new(AtomicBool::new(false)), Arc::new(|| {}),
            ).await.unwrap();
            assert_ne!(last_key, share.preview_key);
            last_key = share.preview_key.clone();
            let track = tokio::time::timeout(Duration::from_secs(10), async {
                loop {
                    match events.recv().await.unwrap() {
                        RoomEvent::TrackPublished { publication, participant }
                            if publication.source() == TrackSource::Screenshare => {
                            assert!(!publication.is_subscribed());
                            NativeVoiceEngine::apply_subscriptions(&viewer, Some(&participant.identity().0));
                        }
                        RoomEvent::TrackSubscribed { track: RemoteTrack::Video(video), .. } => break video,
                        _ => {}
                    }
                }
            }).await.expect("viewer subscription");
            let mut frames = NativeVideoStream::new(track.rtc_track());
            let mut next = async || tokio::time::timeout(Duration::from_secs(6), frames.next())
                .await.expect("no video received").expect("track ended early");
            for _ in 0..fps { next().await; }
            let start = Instant::now();
            let mut count = 0;
            let mut last = start;
            let mut gap = Duration::ZERO;
            let mut dimensions = (0, 0);
            while start.elapsed() < Duration::from_secs(3) {
                let frame = next().await;
                let now = Instant::now();
                gap = gap.max(now - last);
                last = now;
                dimensions = (frame.buffer.width(), frame.buffer.height());
                count += 1;
            }
            let measured = count as f64 / start.elapsed().as_secs_f64();
            let stats = share.video_track.get_stats().await.unwrap();
            let sent = screen_send_stats(last_key.clone(), &stats);
            println!("target {resolution} {fps} {codec}, sender {sent:?}, viewer {dimensions:?} {measured:.1} fps, longest gap {gap:?}");
            let sent = sent.expect("missing sender stats");
            assert_eq!(dimensions, (sent.width, sent.height));
            assert_eq!(dimensions.1, if resolution == "720p" {720} else {1080});
            assert!(measured >= fps as f64 * 0.9);
            assert!(gap < Duration::from_millis(500), "playback stalled");
            share.stop(&publisher).await;
            assert!(publisher.local_participant().track_publications().is_empty());
        }
        viewer.close().await.unwrap();
        publisher.close().await.unwrap();
    }

    fn summarize_stats(stats: &[RtcStats]) -> NativeNetworkSample {
        let mut pairs: HashMap<&str, &livekit::webrtc::stats::CandidatePairStats> = HashMap::new();
        let mut local_cands: HashMap<&str, &livekit::webrtc::stats::LocalCandidateStats> =
            HashMap::new();
        let mut remote_cands: HashMap<&str, &livekit::webrtc::stats::RemoteCandidateStats> =
            HashMap::new();
        let mut remote_inbound: HashMap<&str, &livekit::webrtc::stats::RemoteInboundRtpStats> =
            HashMap::new();

        for st in stats {
            match st {
                RtcStats::CandidatePair(cp) => {
                    pairs.insert(cp.rtc.id.as_str(), cp);
                }
                RtcStats::LocalCandidate(lc) => {
                    local_cands.insert(lc.rtc.id.as_str(), lc);
                }
                RtcStats::RemoteCandidate(rc) => {
                    remote_cands.insert(rc.rtc.id.as_str(), rc);
                }
                RtcStats::RemoteInboundRtp(ri) => {
                    remote_inbound.insert(ri.rtc.id.as_str(), ri);
                }
                _ => {}
            }
        }

        let mut selected_ping_ms: Option<u64> = None;
        let mut transport: Option<String> = None;

        for st in stats {
            if let RtcStats::Transport(tr) = st {
                let pair_id = tr.transport.selected_candidate_pair_id.as_str();
                if pair_id.is_empty() {
                    continue;
                }
                if let Some(cp) = pairs.get(pair_id) {
                    let local = local_cands.get(cp.candidate_pair.local_candidate_id.as_str());
                    let remote = remote_cands.get(cp.candidate_pair.remote_candidate_id.as_str());
                    let is_relay = local
                        .and_then(|l| l.local_candidate.candidate_type)
                        == Some(IceCandidateType::Relay)
                        || remote.and_then(|r| r.remote_candidate.candidate_type)
                            == Some(IceCandidateType::Relay);
                    let proto_label = if is_relay {
                        match local.and_then(|l| l.local_candidate.relay_protocol) {
                            Some(IceServerTransportProtocol::Udp) => Some("TURN/UDP".to_string()),
                            Some(IceServerTransportProtocol::Tcp) => Some("TURN/TCP".to_string()),
                            Some(IceServerTransportProtocol::Tls) => Some("TURN/TLS".to_string()),
                            None => Some("TURN".to_string()),
                        }
                    } else {
                        let proto = local
                            .map(|l| l.local_candidate.protocol.as_str())
                            .filter(|s| !s.is_empty())
                            .or_else(|| {
                                remote
                                    .map(|r| r.remote_candidate.protocol.as_str())
                                    .filter(|s| !s.is_empty())
                            });
                        proto.map(|p| p.to_ascii_uppercase())
                    };
                    if transport.is_none() {
                        transport = proto_label;
                    }
                    let rtt = cp.candidate_pair.current_round_trip_time;
                    if selected_ping_ms.is_none() && rtt.is_finite() && rtt > 0.0 {
                        selected_ping_ms = Some((rtt * 1000.0).round() as u64);
                    }
                }
            }
        }

        let mut audio_ping_ms: Option<u64> = None;
        let mut packets_sent: u64 = 0;
        let mut packets_lost: u64 = 0;

        for st in stats {
            if let RtcStats::OutboundRtp(ob) = st {
                if ob.stream.kind != "audio" || ob.outbound.remote_id.is_empty() {
                    continue;
                }
                if let Some(ri) = remote_inbound.get(ob.outbound.remote_id.as_str()) {
                    let rtt = ri.remote_inbound.round_trip_time;
                    if audio_ping_ms.is_none() && rtt.is_finite() && rtt > 0.0 {
                        audio_ping_ms = Some((rtt * 1000.0).round() as u64);
                    }
                    packets_sent = packets_sent.saturating_add(ob.sent.packets_sent);
                    if ri.received.packets_lost > 0 {
                        packets_lost = packets_lost.saturating_add(ri.received.packets_lost as u64);
                    }
                }
            }
        }

        NativeNetworkSample {
            screen_send: None,
            ping_ms: selected_ping_ms.or(audio_ping_ms),
            has_ice_ping: selected_ping_ms.is_some(),
            packet_loss_pct: if packets_sent > 0 {
                Some(((packets_lost as f64 / packets_sent as f64) * 100.0).min(100.0))
            } else {
                None
            },
            transport,
        }
    }

    struct ActiveCall {
        gen: u64,
        room: Arc<Room>,
        mic_source: NativeAudioSource,
        mic_pub: Option<LocalTrackPublication>,
        mic_capture: NativeMicCapture,
        audio_config: NativeEngineAudioConfig,
        audio_input_id: String,
        video_input_id: String,
        muted: bool,
        deafened: bool,
        watch_identity: Option<String>,
        screen_share: Option<ActiveScreenShare>,
        screen_share_updating: bool,
        camera: Option<ActiveCamera>,
        latest_speakers: Arc<SyncMutex<HashSet<String>>>,
        server_speakers: Arc<SyncMutex<HashSet<String>>>,
        signaled_speakers: Arc<SyncMutex<HashMap<String, Instant>>>,
        reconnecting_since: Option<Instant>,
        remote_tasks: HashMap<String, JoinHandle<()>>,
        bg_tasks: Vec<JoinHandle<()>>,
    }

    struct ActiveMicTest {
        capture: NativeMicCapture,
        config: NativeEngineAudioConfig,
        bypassed: bool,
        hear_myself: bool,
    }

    pub struct NativeVoiceEngine {
        screen_operation: Mutex<()>,
        call: Arc<Mutex<Option<ActiveCall>>>,
        mic_test: Arc<Mutex<Option<ActiveMicTest>>>,
        playback: Arc<SyncMutex<Option<NativeAudioPlayback>>>,
        output_device_id: Arc<SyncMutex<String>>,
        video_server: Arc<SyncMutex<Option<LocalVideoFrameServer>>>,
        preview_visible: Arc<AtomicBool>,
        speaker_notify: Arc<Notify>,
        next_gen: Arc<AtomicU64>,
    }

    impl Default for NativeVoiceEngine {
        fn default() -> Self {
            Self {
                screen_operation: Mutex::new(()),
                call: Arc::new(Mutex::new(None)),
                mic_test: Arc::new(Mutex::new(None)),
                playback: Arc::new(SyncMutex::new(None)),
                output_device_id: Arc::new(SyncMutex::new(String::new())),
                video_server: Arc::new(SyncMutex::new(None)),
                preview_visible: Arc::new(AtomicBool::new(true)),
                speaker_notify: Arc::new(Notify::new()),
                next_gen: Arc::new(AtomicU64::new(1)),
            }
        }
    }

    impl NativeVoiceEngine {
        pub fn set_preview_visible(&self, visible: bool) {
            if self.preview_visible.swap(visible, Ordering::AcqRel) == visible {
                return;
            }
            let visibility = self.preview_visible.clone();
            let call_arc = self.call.clone();
            tauri::async_runtime::spawn(async move {
                let guard = call_arc.lock().await;
                if let Some(ref active) = *guard {
                    if let Some(ref sc) = active.screen_share {
                        let local_id = active.room.local_participant().identity().0;
                        sc.set_local_preview_enabled(visibility.load(Ordering::Acquire) && active.watch_identity.as_ref() == Some(&local_id));
                    }
                }
            });
        }

        async fn sync_local_attributes(
            room: &Room,
            deafened: bool,
            watch_identity: Option<&str>,
        ) {
            let local_id = room.local_participant().identity().0;
            let watching_remote = watch_identity
                .filter(|id| !id.is_empty() && *id != local_id.as_str())
                .unwrap_or("");
            let mut attrs = HashMap::new();
            attrs.insert(
                "deafened".to_string(),
                if deafened { "1" } else { "0" }.to_string(),
            );
            attrs.insert("watchingStream".to_string(), watching_remote.to_string());
            let _ = room.local_participant().set_attributes(attrs).await;
        }

        pub fn ensure_video_server(&self) -> Result<LocalVideoFrameServer, String> {
            let mut guard = self.video_server.lock();
            if let Some(ref srv) = *guard {
                return Ok(srv.clone());
            }
            let handle = tokio::runtime::Handle::try_current()
                .map_err(|e| format!("Async runtime unavailable for video stream server: {e}"))?;
            let srv = LocalVideoFrameServer::start(&handle)?;
            *guard = Some(srv.clone());
            Ok(srv)
        }

        pub fn video_stream_info(&self) -> Result<VideoStreamInfo, String> {
            Ok(self.ensure_video_server()?.info())
        }

        fn ensure_playback(&self, device_id: &str) {
            let mut dev_guard = self.output_device_id.lock();
            if !device_id.is_empty() {
                *dev_guard = device_id.to_string();
            }
            let target = dev_guard.clone();
            drop(dev_guard);

            let mut pb = self.playback.lock();
            if let Some(ref existing) = *pb {
                if !device_id.is_empty() {
                    existing.set_device(target);
                }
            } else {
                *pb = Some(NativeAudioPlayback::start(
                    target,
                    self.speaker_notify.clone(),
                ));
            }
        }

        fn maybe_stop_playback_if_idle(&self, has_call: bool, has_mic_test: bool) {
            if !has_call && !has_mic_test {
                if let Some(mut pb) = self.playback.lock().take() {
                    pb.stop();
                }
            }
        }

        fn build_snapshot(call: &ActiveCall) -> NativeRoomSnapshot {
            let speakers = call.latest_speakers.lock().clone();
            let room = &call.room;
            let local = room.local_participant();
            let local_id = local.identity().0;

            let local_sharing = call.screen_share.is_some() || call.screen_share_updating;
            let mut participants = Vec::new();
            participants.push(NativeParticipantState {
                identity: local_id.clone(),
                name: local.name(),
                metadata: local.metadata(),
                attributes: local.attributes(),
                is_local: true,
                is_speaking: speakers.contains(&local_id) && !call.muted,
                is_muted: call.muted,
                is_deafened: call.deafened,
                is_camera_on: call.camera.is_some(),
                is_screen_sharing: local_sharing,
                has_mic_audio: false,
                has_screen_audio: false,
                camera_track_key: call
                    .camera
                    .as_ref()
                    .map(|_| LOCAL_CAMERA_TRACK_KEY.to_string()),
                screen_track_key: call.screen_share.as_ref().map(|sc| sc.preview_key.clone()),
            });

            for (_, rp) in room.remote_participants() {
                let id = rp.identity().0;
                let attrs = rp.attributes();
                let mut is_muted = true;
                let mut is_camera_on = false;
                let mut is_screen_sharing = false;
                let mut has_mic_audio = false;
                let mut has_screen_audio = false;
                let mut camera_track_key = None;
                let mut screen_track_key = None;

                for (_, pub_) in rp.track_publications() {
                    match pub_.source() {
                        TrackSource::Microphone => {
                            if !pub_.is_muted() {
                                is_muted = false;
                            }
                            if pub_.is_subscribed() {
                                has_mic_audio = true;
                            }
                        }
                        TrackSource::Camera => {
                            if !pub_.is_muted() && pub_.is_subscribed() {
                                is_camera_on = true;
                                camera_track_key = Some(remote_video_key(&id, TrackSource::Camera));
                            }
                        }
                        TrackSource::Screenshare => {
                            if !pub_.is_muted() {
                                is_screen_sharing = true;
                                if pub_.is_subscribed() {
                                    screen_track_key =
                                        Some(remote_video_key(&id, TrackSource::Screenshare));
                                }
                            }
                        }
                        TrackSource::ScreenshareAudio => {
                            if !pub_.is_muted() && pub_.is_subscribed() {
                                has_screen_audio = true;
                            }
                        }
                        _ => {}
                    }
                }

                participants.push(NativeParticipantState {
                    identity: id.clone(),
                    name: rp.name(),
                    metadata: rp.metadata(),
                    is_deafened: attrs.get("deafened").map(|v| v == "1").unwrap_or(false),
                    attributes: attrs,
                    is_local: false,
                    is_speaking: speakers.contains(&id) && !is_muted,
                    is_muted,
                    is_camera_on,
                    is_screen_sharing,
                    has_mic_audio,
                    has_screen_audio,
                    camera_track_key,
                    screen_track_key,
                });
            }

            NativeRoomSnapshot {
                connection_state: connection_state_str(room.connection_state()).to_string(),
                participants,
                is_muted: call.muted,
                is_deafened: call.deafened,
                is_camera_on: call.camera.is_some(),
                is_screen_sharing: call.screen_share.is_some() || call.screen_share_updating,
            }
        }

        fn apply_subscriptions(
            room: &Room,
            watch_identity: Option<&str>,
        ) {
            if room.connection_state() != ConnectionState::Connected {
                return;
            }

            let mut peers: Vec<_> = room.remote_participants().into_values().collect();
            // Always release the previous screen subscriptions before switching.
            peers.sort_by_key(|rp| Some(rp.identity().0.as_str()) == watch_identity);
            for rp in peers {
                let id = rp.identity().0;
                for (_, pub_) in rp.track_publications() {
                    let is_screen_video = pub_.source() == TrackSource::Screenshare;
                    let is_screen_audio = pub_.source() == TrackSource::ScreenshareAudio;
                    let is_screen = is_screen_video || is_screen_audio;

                    if is_screen {
                        // Screen audio and video both require an explicit Watch action.
                        if watch_identity == Some(id.as_str()) {
                            if !pub_.is_desired() {
                                pub_.set_subscribed(true);
                            }
                            if is_screen_video && pub_.simulcasted() {
                                pub_.set_video_quality(VideoQuality::High);
                            }
                        } else if pub_.is_subscribed() || pub_.is_desired() {
                            pub_.set_subscribed(false);
                        }
                    } else if !pub_.is_desired() {
                        pub_.set_subscribed(true);
                    }
                }
            }
        }

        async fn publish_mic_with_retry(
            room: &Room,
            mic_source: &NativeAudioSource,
            audio_config: &NativeEngineAudioConfig,
        ) -> Result<LocalTrackPublication, String> {
            let mut last_err = String::from("Failed to publish microphone track");
            for attempt in 0..3u8 {
                let mic_track = LocalAudioTrack::create_audio_track(
                    "siq-mic",
                    RtcAudioSource::Native(mic_source.clone()),
                );
                match room
                    .local_participant()
                    .publish_track(
                        LocalTrack::Audio(mic_track),
                        audio_publish_options(audio_config),
                    )
                    .await
                {
                    Ok(pub_) => return Ok(pub_),
                    Err(err) => {
                        last_err = format!("Microphone publish failed: {err}");
                        if attempt < 2 {
                            tokio::time::sleep(Duration::from_millis(350 * (attempt as u64 + 1)))
                                .await;
                        }
                    }
                }
            }
            Err(last_err)
        }

        fn spawn_remote_track_task(
            active: &mut ActiveCall,
            id: String,
            source: TrackSource,
            track: RemoteTrack,
            pb_arc: &Arc<SyncMutex<Option<NativeAudioPlayback>>>,
            vs_clone: &LocalVideoFrameServer,
        ) {
            // A late subscription event can arrive after switching or dismissing a stream.
            if matches!(source, TrackSource::Screenshare | TrackSource::ScreenshareAudio)
                && active.watch_identity.as_ref() != Some(&id)
            {
                return;
            }
            match track {
                RemoteTrack::Audio(audio_track) => {
                    let key = remote_audio_key(&id, source);
                    let is_screen_audio = source == TrackSource::ScreenshareAudio;
                    if let Some(old) = active.remote_tasks.remove(&key) {
                        old.abort();
                    }
                    let pb_reader = pb_arc.clone();
                    let key_c = key.clone();
                    let id_c = id;
                    let handle = tokio::spawn(async move {
                        let mut stream = NativeAudioStream::new(
                            audio_track.rtc_track(),
                            SAMPLE_RATE as i32,
                            2,
                        );
                        while let Some(frame) = stream.next().await {
                            if let Some(ref pb) = *pb_reader.lock() {
                                pb.push_remote_frame(
                                    &key_c,
                                    &id_c,
                                    is_screen_audio,
                                    &frame.data,
                                    frame.num_channels,
                                );
                            }
                        }
                    });
                    active.remote_tasks.insert(key, handle);
                }
                RemoteTrack::Video(video_track) => {
                    let key = remote_video_key(&id, source);
                    if let Some(old) = active.remote_tasks.remove(&key) {
                        old.abort();
                    }
                    let vs_reader = vs_clone.clone();
                    let key_c = key.clone();
                    let handle = tokio::spawn(async move {
                        let mut stream = NativeVideoStream::new(video_track.rtc_track());
                        while let Some(frame) = stream.next().await {
                            if !vs_reader.has_clients() {
                                continue;
                            }
                            let i420 = frame.buffer.to_i420();
                            let w = i420.width();
                            let h = i420.height();
                            let (sy, su, sv) = i420.strides();
                            let (dy, du, dv) = i420.data();
                            vs_reader.push_i420(
                                &key_c,
                                w,
                                h,
                                frame.timestamp_us,
                                dy,
                                sy,
                                du,
                                su,
                                dv,
                                sv,
                            );
                        }
                    });
                    active.remote_tasks.insert(key, handle);
                }
            }
        }

        fn ensure_remote_track_tasks(
            active: &mut ActiveCall,
            pb_arc: &Arc<SyncMutex<Option<NativeAudioPlayback>>>,
            vs_clone: &LocalVideoFrameServer,
        ) {
            let mut to_spawn: Vec<(String, TrackSource, RemoteTrack)> = Vec::new();
            for rp in active.room.remote_participants().values() {
                let id = rp.identity().0;
                for pub_ in rp.track_publications().values() {
                    if let Some(track) = pub_.track() {
                        let source = pub_.source();
                        let key = match &track {
                            RemoteTrack::Audio(_) => remote_audio_key(&id, source),
                            RemoteTrack::Video(_) => remote_video_key(&id, source),
                        };
                        let needs_spawn = match active.remote_tasks.get(&key) {
                            Some(h) => h.is_finished(),
                            None => true,
                        };
                        if needs_spawn {
                            to_spawn.push((id.clone(), source, track));
                        }
                    }
                }
            }
            for (id, source, track) in to_spawn {
                Self::spawn_remote_track_task(active, id, source, track, pb_arc, vs_clone);
            }
        }

        fn teardown_active_call(
            active: &mut ActiveCall,
            pb_arc: &Arc<SyncMutex<Option<NativeAudioPlayback>>>,
            vs_clone: &LocalVideoFrameServer,
        ) {
            if let Some(mut sc) = active.screen_share.take() {
                sc.stop_capture_only();
            }
            if let Some(mut cam) = active.camera.take() {
                cam.stop_capture_only();
            }
            active.mic_capture.stop();
            for (_, h) in active.remote_tasks.drain() {
                h.abort();
            }
            for h in active.bg_tasks.drain(..) {
                h.abort();
            }
            if let Some(ref pb) = *pb_arc.lock() {
                pb.clear_tracks();
            }
            vs_clone.clear_all();
        }

        pub async fn join(
            &self,
            app: AppHandle,
            req: NativeJoinRequest,
        ) -> Result<NativeJoinResponse, String> {
            // Stop any existing call cleanly first
            self.leave_internal(false, None).await;

            let gen = self.next_gen.fetch_add(1, Ordering::SeqCst);
            let video_server = self.ensure_video_server()?;
            video_server.clear_all();

            self.ensure_playback(&req.audio_output_id);
            if let Some(ref pb) = *self.playback.lock() {
                pb.clear_tracks();
                pb.set_deafened(req.deafened);
                pb.set_volumes(req.user_volumes.clone(), req.output_volume_pct);
            }

            let started = Instant::now();
            let mut room_opts = RoomOptions::default();
            room_opts.auto_subscribe = false;
            room_opts.adaptive_stream = false;
            room_opts.dynacast = true;

            let (room, mut events) = tokio::time::timeout(
                Duration::from_secs(12),
                Room::connect(&req.url, &req.token, room_opts),
            )
            .await
            .map_err(|_| "Voice connection timed out. Check your internet connection.".to_string())?
            .map_err(|e| format!("Could not connect to voice server: {e}"))?;
            let connect_ms = started.elapsed().as_millis() as u64;
            let room = Arc::new(room);

            // Sync initial deafened & watchingStream attributes
            Self::sync_local_attributes(&room, req.deafened, None).await;

            let audio_config = req.to_audio_config();

            // Create and publish native microphone audio source with retry
            let mic_source = NativeAudioSource::new(
                AudioSourceOptions {
                    echo_cancellation: false,
                    noise_suppression: false,
                    auto_gain_control: false,
                },
                SAMPLE_RATE,
                1,
                0,
            );
            let mic_pub = match Self::publish_mic_with_retry(&room, &mic_source, &audio_config).await
            {
                Ok(p) => Some(p),
                Err(err) => {
                    let _ = app.emit(EV_NOTICE, err);
                    None
                }
            };
            if req.start_muted {
                if let Some(ref p) = mic_pub {
                    p.mute();
                }
            }

            let mic_capture = NativeMicCapture::start(
                req.audio_input_id.clone(),
                audio_config.clone(),
                req.start_muted,
                false,
                false,
                Some(mic_source.clone()),
                tokio::runtime::Handle::current(),
                self.playback.clone(),
                None,
                Some(self.speaker_notify.clone()),
            );

            // Optionally start camera immediately (e.g. DM video call)
            let camera = if req.start_with_video {
                ActiveCamera::start(&room, req.video_input_id.clone(), video_server.clone())
                    .await
                    .ok()
            } else {
                None
            };

            Self::apply_subscriptions(&room, None);

            let latest_speakers = Arc::new(SyncMutex::new(HashSet::new()));
            let server_speakers = Arc::new(SyncMutex::new(HashSet::new()));
            let signaled_speakers = Arc::new(SyncMutex::new(HashMap::new()));

            // CRITICAL FIX: Store ActiveCall BEFORE spawning background tasks so early
            // RoomEvent::TrackSubscribed events on populated channels never race with None.
            let mut active_call = ActiveCall {
                gen,
                room: room.clone(),
                mic_source,
                mic_pub,
                mic_capture,
                audio_config,
                audio_input_id: req.audio_input_id,
                video_input_id: req.video_input_id,
                muted: req.start_muted,
                deafened: req.deafened,
                watch_identity: None,
                screen_share: None,
                screen_share_updating: false,
                camera,
                latest_speakers: latest_speakers.clone(),
                server_speakers: server_speakers.clone(),
                signaled_speakers: signaled_speakers.clone(),
                reconnecting_since: None,
                remote_tasks: HashMap::new(),
                bg_tasks: Vec::new(),
            };

            Self::ensure_remote_track_tasks(&mut active_call, &self.playback, &video_server);
            let initial_snap = Self::build_snapshot(&active_call);
            *self.call.lock().await = Some(active_call);
            let _ = app.emit(EV_STATE, initial_snap);

            // Background task 1: LiveKit room event loop
            let call_arc = self.call.clone();
            let pb_arc = self.playback.clone();
            let vs_clone = video_server.clone();
            let app_ev = app.clone();
            let spk_notify_ev = self.speaker_notify.clone();
            let event_task = tokio::spawn(async move {
                while let Some(ev) = events.recv().await {
                    let mut guard = call_arc.lock().await;
                    let Some(active) = guard.as_mut() else {
                        break;
                    };
                    if active.gen != gen {
                        break;
                    }

                    match ev {
                        RoomEvent::ConnectionStateChanged(st) => {
                            match st {
                                ConnectionState::Connected => {
                                    active.reconnecting_since = None;
                                    Self::apply_subscriptions(
                                        &active.room,
                                        active.watch_identity.as_deref(),
                                    );
                                    Self::ensure_remote_track_tasks(active, &pb_arc, &vs_clone);
                                }
                                ConnectionState::Reconnecting => {
                                    crate::remote_control::revoke_all();
                                    active.reconnecting_since.get_or_insert_with(Instant::now);
                                }
                                ConnectionState::Disconnected => {
                                    crate::remote_control::revoke_all();
                                    active.reconnecting_since = None;
                                }
                            }
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::Reconnecting => {
                            crate::remote_control::revoke_all();
                            active.reconnecting_since.get_or_insert_with(Instant::now);
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::Reconnected => {
                            active.reconnecting_since = None;
                            if active.screen_share.is_none() && !active.screen_share_updating {
                                Self::unpublish_all_local_screen_tracks(&active.room).await;
                            }
                            Self::apply_subscriptions(
                                &active.room,
                                active.watch_identity.as_deref(),
                            );
                            Self::ensure_remote_track_tasks(active, &pb_arc, &vs_clone);
                            if active.mic_pub.is_none() {
                                if let Ok(p) = Self::publish_mic_with_retry(
                                    &active.room,
                                    &active.mic_source,
                                    &active.audio_config,
                                )
                                .await
                                {
                                    if active.muted {
                                        p.mute();
                                    }
                                    active.mic_pub = Some(p);
                                }
                            }
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::ActiveSpeakersChanged { speakers } => {
                            let set: HashSet<String> = speakers
                                .into_iter()
                                .map(|p| p.identity().0)
                                .collect();
                            *active.server_speakers.lock() = set;
                            spk_notify_ev.notify_one();
                        }
                        RoomEvent::ParticipantConnected(_) => {
                            Self::apply_subscriptions(
                                &active.room,
                                active.watch_identity.as_deref(),
                            );
                            Self::ensure_remote_track_tasks(active, &pb_arc, &vs_clone);
                            let _ = app_ev.emit(EV_PEER, "peer-join");
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::ParticipantDisconnected(rp) => {
                            crate::remote_control::peer_left(&rp.identity().0);
                            let id = rp.identity().0;
                            if active.watch_identity.as_ref() == Some(&id) {
                                active.watch_identity = None;
                            }
                            active.server_speakers.lock().remove(&id);
                            active.signaled_speakers.lock().remove(&id);
                            let keys: Vec<String> = active
                                .remote_tasks
                                .keys()
                                .filter(|k| k.starts_with(&format!("remote:{id}:")))
                                .cloned()
                                .collect();
                            for k in keys {
                                if let Some(h) = active.remote_tasks.remove(&k) {
                                    h.abort();
                                }
                                if let Some(ref pb) = *pb_arc.lock() {
                                    pb.remove_track(&k);
                                }
                                vs_clone.remove_track(&k);
                            }
                            spk_notify_ev.notify_one();
                            let _ = app_ev.emit(EV_PEER, "peer-leave");
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::TrackPublished { publication, .. } => {
                            Self::apply_subscriptions(
                                &active.room,
                                active.watch_identity.as_deref(),
                            );
                            if publication.source() == TrackSource::Screenshare {
                                let _ = app_ev.emit(EV_PEER, "stream-start");
                            }
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::TrackUnpublished { publication, participant } => {
                            if publication.source() == TrackSource::Screenshare {
                                if active.watch_identity.as_ref() == Some(&participant.identity().0) {
                                    active.watch_identity = None;
                                    Self::apply_subscriptions(&active.room, None);
                                }
                                let _ = app_ev.emit(EV_PEER, "stream-stop");
                            }
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::TrackMuted { .. }
                        | RoomEvent::TrackUnmuted { .. }
                        | RoomEvent::ParticipantAttributesChanged { .. }
                        | RoomEvent::ParticipantMetadataChanged { .. }
                        | RoomEvent::LocalTrackPublished { .. }
                        | RoomEvent::LocalTrackUnpublished { .. } => {
                            let host = active.room.local_participant().identity().0;
                            crate::remote_control::retain_viewers(|id| active.room.remote_participants().values().any(|p| p.identity().0 == id && p.attributes().get("watchingStream") == Some(&host)));
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::TrackSubscribed {
                            track,
                            publication,
                            participant,
                        } => {
                            let id = participant.identity().0;
                            let source = publication.source();
                            Self::spawn_remote_track_task(
                                active,
                                id,
                                source,
                                track,
                                &pb_arc,
                                &vs_clone,
                            );
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::TrackUnsubscribed {
                            track,
                            publication,
                            participant,
                        } => {
                            let id = participant.identity().0;
                            let source = publication.source();
                            let is_video = matches!(track, RemoteTrack::Video(_));
                            let key = match track {
                                RemoteTrack::Audio(_) => remote_audio_key(&id, source),
                                RemoteTrack::Video(_) => remote_video_key(&id, source),
                            };
                            if let Some(h) = active.remote_tasks.remove(&key) {
                                h.abort();
                            }
                            if is_video {
                                vs_clone.remove_track(&key);
                            } else if let Some(ref pb) = *pb_arc.lock() {
                                pb.remove_track(&key);
                            }
                            let snap = Self::build_snapshot(active);
                            let _ = app_ev.emit(EV_STATE, snap);
                        }
                        RoomEvent::DataReceived {
                            payload,
                            participant,
                            ..
                        } => {
                            if let Ok(text) = String::from_utf8(payload.as_ref().clone()) {
                                if let Ok(mut v) = serde_json::from_str::<serde_json::Value>(&text) {
                                    if v.get("type").and_then(|t| t.as_str()) == Some("siq-rc") {
                                        if let Some(rp) = participant {
                                            let sender_id = rp.identity().0;
                                            let host = active.room.local_participant().identity().0;
                                            if v["target"].as_str() != Some(host.as_str()) { continue; }
                                            let Some(session) = v["session"].as_str().filter(|id| crate::remote_control::valid_session_id(id)) else { continue; };
                                            let action = v["action"].as_str();
                                            if matches!(action, Some("request" | "input" | "heartbeat")) {
                                                if active.screen_share.as_ref().is_none_or(|s| s.is_closed())
                                                    || rp.attributes().get("watchingStream") != Some(&host) {
                                                    continue;
                                                }
                                                if action == Some("input") {
                                                    crate::remote_control::handle_incoming_input(&sender_id, &v);
                                                    continue;
                                                }
                                                if action == Some("heartbeat") {
                                                    crate::remote_control::touch_heartbeat(&sender_id, session);
                                                    continue;
                                                }
                                                crate::remote_control::remember_request(&sender_id, session);
                                            } else if action == Some("stop") {
                                                crate::remote_control::stop_session(&sender_id, session);
                                            }
                                            v["sender"] = serde_json::Value::String(sender_id);
                                            let _ = app_ev.emit(EV_DATA, v.to_string());
                                        }
                                        continue;
                                    }
                                    if v.get("type").and_then(|t| t.as_str()) == Some("siq-reaction") {
                                        if let Some(rp) = participant {
                                            v["sender"] = serde_json::Value::String(rp.identity().0);
                                            let _ = app_ev.emit(EV_DATA, v.to_string());
                                        }
                                        continue;
                                    }
                                    if v.get("type").and_then(|t| t.as_str())
                                        == Some("siq-speaking")
                                    {
                                        if let Some(rp) = participant {
                                            let pid = rp.identity().0;
                                            let is_spk = v
                                                .get("speaking")
                                                .and_then(|b| b.as_bool())
                                                .unwrap_or(false);
                                            let mut sig = active.signaled_speakers.lock();
                                            if is_spk {
                                                sig.insert(pid, Instant::now());
                                            } else {
                                                sig.remove(&pid);
                                            }
                                            drop(sig);
                                            spk_notify_ev.notify_one();
                                        }
                                        continue;
                                    }
                                }
                                let _ = app_ev.emit(EV_DATA, text);
                            }
                        }
                        RoomEvent::Disconnected { .. } => {
                            crate::remote_control::set_shared_target(None);
                            Self::teardown_active_call(active, &pb_arc, &vs_clone);
                            *guard = None;
                            drop(guard);
                            let _ = app_ev.emit(EV_STATE, Self::disconnected_snapshot());
                            let _ = app_ev.emit(EV_PEER, "disconnected");
                            break;
                        }
                        _ => {}
                    }
                }
            });

            let spk_store = latest_speakers.clone();

            // Background task 2: Discord-grade event-driven speaker detector + Opcode-5 signaling
            let call_spk = self.call.clone();
            let pb_spk = self.playback.clone();
            let app_spk = app.clone();
            let spk_notify = self.speaker_notify.clone();
            let speaker_task = tokio::spawn(async move {
                let mut prev: HashSet<String> = HashSet::new();
                let mut prev_local_speaking = false;
                let mut last_local_hb = Instant::now();
                loop {
                    let wait_ms = if prev.is_empty() { 200 } else { 25 };
                    tokio::select! {
                        _ = spk_notify.notified() => {}
                        _ = tokio::time::sleep(Duration::from_millis(wait_ms)) => {}
                    }
                    let (next, local_speaking, room_for_sig, local_id) = {
                        let guard = call_spk.lock().await;
                        let Some(active) = guard.as_ref() else {
                            break;
                        };
                        if active.gen != gen {
                            break;
                        }
                        let local_id = active.room.local_participant().identity().0;
                        let local_spk = !active.muted && active.mic_capture.is_speaking();
                        let mut next = HashSet::new();
                        if local_spk {
                            next.insert(local_id.clone());
                        }
                        if let Some(ref pb) = *pb_spk.lock() {
                            for id in pb.speaking_remote_identities() {
                                next.insert(id);
                            }
                        }
                        // Merge LiveKit server ActiveSpeakersChanged (for remote participants)
                        for id in active.server_speakers.lock().iter() {
                            if id != &local_id {
                                next.insert(id.clone());
                            }
                        }
                        // Merge Discord-style siq-speaking DataPacket hints (expire after 1.5s)
                        {
                            let mut sig = active.signaled_speakers.lock();
                            let now = Instant::now();
                            sig.retain(|_, ts| now.duration_since(*ts) <= Duration::from_millis(1500));
                            for id in sig.keys() {
                                if id != &local_id {
                                    next.insert(id.clone());
                                }
                            }
                        }
                        (next, local_spk, active.room.clone(), local_id)
                    };

                    // Broadcast Discord-style siq-speaking signal on change (and 800ms heartbeat while talking)
                    let should_signal = local_speaking != prev_local_speaking
                        || (local_speaking
                            && last_local_hb.elapsed() >= Duration::from_millis(800));
                    if should_signal && room_for_sig.connection_state() == ConnectionState::Connected
                    {
                        prev_local_speaking = local_speaking;
                        last_local_hb = Instant::now();
                        let payload = if local_speaking {
                            br#"{"type":"siq-speaking","speaking":true}"#.to_vec()
                        } else {
                            br#"{"type":"siq-speaking","speaking":false}"#.to_vec()
                        };
                        let _ = room_for_sig
                            .local_participant()
                            .publish_data(DataPacket {
                                payload,
                                reliable: false,
                                ..Default::default()
                            })
                            .await;
                    } else if local_speaking != prev_local_speaking {
                        prev_local_speaking = local_speaking;
                    }
                    let _ = local_id;

                    if next != prev {
                        prev = next.clone();
                        *spk_store.lock() = next.clone();
                        let list: Vec<String> = next.into_iter().collect();
                        let _ = app_spk.emit(EV_SPEAKERS, list);
                    }
                }
            });

            // Background task 3: fast initial (600ms) then 2s WebRTC telemetry + 8s reconnect / liveness watchdog
            let call_stats = self.call.clone();
            let pb_wd = self.playback.clone();
            let vs_wd = video_server.clone();
            let app_stats = app.clone();
            let stats_task = tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(600)).await;
                let mut interval = tokio::time::interval(Duration::from_secs(2));
                let mut last_stats_ok = Instant::now();
                let mut had_healthy_ice = false;
                loop {
                    interval.tick().await;
                    let room_opt = {
                        let mut guard = call_stats.lock().await;
                        let Some(active) = guard.as_mut() else {
                            break;
                        };
                        if active.gen != gen {
                            break;
                        }
                        let st = active.room.connection_state();
                        if st == ConnectionState::Reconnecting {
                            let since = *active
                                .reconnecting_since
                                .get_or_insert_with(Instant::now);
                            if since.elapsed() >= Duration::from_secs(8) {
                                // Server restart or dead internet: emit disconnected immediately before network close.
                                let room_close = active.room.clone();
                                Self::teardown_active_call(active, &pb_wd, &vs_wd);
                                *guard = None;
                                drop(guard);
                                let _ = app_stats.emit(EV_STATE, Self::disconnected_snapshot());
                                let _ = app_stats.emit(
                                    EV_NOTICE,
                                    "Voice connection lost. Rejoin when ready.".to_string(),
                                );
                                let _ = app_stats.emit(EV_PEER, "disconnected");
                                let _ = tokio::time::timeout(
                                    Duration::from_secs(2),
                                    room_close.close(),
                                )
                                .await;
                                break;
                            }
                            None
                        } else if st == ConnectionState::Disconnected {
                            Self::teardown_active_call(active, &pb_wd, &vs_wd);
                            *guard = None;
                            drop(guard);
                            let _ = app_stats.emit(EV_STATE, Self::disconnected_snapshot());
                            let _ = app_stats.emit(EV_PEER, "disconnected");
                            break;
                        } else {
                            active.reconnecting_since = None;
                            let screen = active.screen_share.as_ref()
                                .map(|sc| (sc.preview_key.clone(), sc.video_track.clone()));
                            Some((active.room.clone(), screen))
                        }
                    };
                    let Some((room_ref, screen)) = room_opt else {
                        continue;
                    };
                    let (room_stats, screen_send) = tokio::join!(
                        tokio::time::timeout(Duration::from_secs(3), room_ref.get_stats()),
                        async {
                            let (key, track) = screen?;
                            let stats = tokio::time::timeout(Duration::from_millis(700), track.get_stats())
                                .await.ok()?.ok()?;
                            screen_send_stats(key, &stats)
                        }
                    );
                    match room_stats {
                        Ok(Ok(sess_stats)) => {
                            let mut combined = Vec::with_capacity(
                                sess_stats.publisher_stats.len()
                                    + sess_stats.subscriber_stats.len(),
                            );
                            combined.extend(sess_stats.publisher_stats);
                            combined.extend(sess_stats.subscriber_stats);
                            let mut summary = summarize_stats(&combined);
                            summary.screen_send = screen_send;
                            if summary.has_ice_ping {
                                had_healthy_ice = true;
                                last_stats_ok = Instant::now();
                            } else if !had_healthy_ice {
                                last_stats_ok = Instant::now();
                            }
                            let _ = app_stats.emit(EV_STATS, summary);
                        }
                        _ => {}
                    }
                    // If an established ICE connection stops producing RTT/stats for >= 10s,
                    // treat the link as silently dead (e.g. unplugged cable / dropped Wi-Fi).
                    if had_healthy_ice && last_stats_ok.elapsed() >= Duration::from_secs(10) {
                        let room_close = {
                            let mut guard = call_stats.lock().await;
                            let Some(active) = guard.as_mut() else {
                                break;
                            };
                            if active.gen != gen {
                                break;
                            }
                            let rc = active.room.clone();
                            Self::teardown_active_call(active, &pb_wd, &vs_wd);
                            *guard = None;
                            rc
                        };
                        let _ = app_stats.emit(EV_STATE, Self::disconnected_snapshot());
                        let _ = app_stats.emit(
                            EV_NOTICE,
                            "Voice connection lost. Rejoin when ready.".to_string(),
                        );
                        let _ = app_stats.emit(EV_PEER, "disconnected");
                        let _ = tokio::time::timeout(Duration::from_secs(2), room_close.close())
                            .await;
                        break;
                    }
                }
            });

            if let Some(active) = self.call.lock().await.as_mut() {
                if active.gen == gen {
                    active.bg_tasks = vec![event_task, speaker_task, stats_task];
                } else {
                    event_task.abort();
                    speaker_task.abort();
                    stats_task.abort();
                }
            }

            Ok(NativeJoinResponse { connect_ms })
        }

        fn disconnected_snapshot() -> NativeRoomSnapshot {
            NativeRoomSnapshot {
                connection_state: "disconnected".to_string(),
                participants: Vec::new(),
                is_muted: false,
                is_deafened: false,
                is_camera_on: false,
                is_screen_sharing: false,
            }
        }

        async fn leave_internal(&self, emit_disconnected: bool, app: Option<&AppHandle>) {
            let removed = self.call.lock().await.take();
            if emit_disconnected {
                if let Some(a) = app {
                    let _ = a.emit(EV_STATE, Self::disconnected_snapshot());
                }
            }
            if let Some(mut active) = removed {
                if let Some(sc) = active.screen_share.take() {
                    let _ = tokio::time::timeout(
                        Duration::from_secs(2),
                        sc.stop(&active.room),
                    )
                    .await;
                } else {
                    let _ = tokio::time::timeout(
                        Duration::from_millis(800),
                        Self::unpublish_all_local_screen_tracks(&active.room),
                    )
                    .await;
                }
                if let Some(cam) = active.camera.take() {
                    let _ = tokio::time::timeout(
                        Duration::from_secs(1),
                        cam.stop(&active.room),
                    )
                    .await;
                }
                active.mic_capture.stop();
                for (_, h) in active.remote_tasks.drain() {
                    h.abort();
                }
                for h in active.bg_tasks.drain(..) {
                    h.abort();
                }
                let _ = tokio::time::timeout(Duration::from_secs(2), active.room.close()).await;
            }
            if let Some(ref pb) = *self.playback.lock() {
                pb.clear_tracks();
            }
            if let Some(ref vs) = *self.video_server.lock() {
                vs.clear_all();
            }
            let has_mic_test = self.mic_test.lock().await.is_some();
            self.maybe_stop_playback_if_idle(false, has_mic_test);
        }

        pub async fn leave(&self, app: AppHandle) {
            self.leave_internal(true, Some(&app)).await;
        }

        pub async fn set_muted(&self, app: AppHandle, muted: bool) {
            let mut guard = self.call.lock().await;
            let Some(active) = guard.as_mut() else {
                return;
            };
            active.muted = muted;
            active.mic_capture.set_muted(muted);
            if let Some(ref pub_) = active.mic_pub {
                if muted {
                    pub_.mute();
                } else {
                    pub_.unmute();
                }
            }
            let snap = Self::build_snapshot(active);
            let _ = app.emit(EV_STATE, snap);
        }

        pub async fn set_deafened(&self, app: AppHandle, deafened: bool) {
            let mut guard = self.call.lock().await;
            let Some(active) = guard.as_mut() else {
                return;
            };
            active.deafened = deafened;
            if let Some(ref pb) = *self.playback.lock() {
                pb.set_deafened(deafened);
            }
            let room = active.room.clone();
            let watch_id = active.watch_identity.clone();
            let snap = Self::build_snapshot(active);
            drop(guard);

            Self::sync_local_attributes(&room, deafened, watch_id.as_deref()).await;
            let _ = app.emit(EV_STATE, snap);
        }

        pub async fn set_audio_input(&self, device_id: String) -> bool {
            let mut guard = self.call.lock().await;
            if let Some(active) = guard.as_mut() {
                active.audio_input_id = device_id.clone();
                active.mic_capture.set_device(device_id);
            }
            true
        }

        pub async fn set_audio_output(&self, device_id: String) -> bool {
            *self.output_device_id.lock() = device_id.clone();
            if let Some(ref pb) = *self.playback.lock() {
                pb.set_device(device_id);
            }
            true
        }

        pub async fn set_video_input(&self, app: AppHandle, device_id: String) -> bool {
            let mut guard = self.call.lock().await;
            let Some(active) = guard.as_mut() else {
                return true;
            };
            active.video_input_id = device_id.clone();
            if let Some(old_cam) = active.camera.take() {
                old_cam.stop(&active.room).await;
                if let Ok(vs) = self.ensure_video_server() {
                    if let Ok(new_cam) = ActiveCamera::start(&active.room, device_id, vs).await {
                        active.camera = Some(new_cam);
                    }
                }
                let snap = Self::build_snapshot(active);
                let _ = app.emit(EV_STATE, snap);
            }
            true
        }

        pub async fn update_audio_config(&self, config: NativeEngineAudioConfig) {
            let mut guard = self.call.lock().await;
            let Some(active) = guard.as_mut() else {
                return;
            };
            let network_changed = active.audio_config.voice_quality != config.voice_quality
                || active.audio_config.dtx_enabled != config.dtx_enabled
                || active.audio_config.packet_loss_recovery != config.packet_loss_recovery;

            active.audio_config = config.clone();
            active.mic_capture.update_config(config.clone());

            if network_changed {
                if let Some(old_pub) = active.mic_pub.take() {
                    let _ = active
                        .room
                        .local_participant()
                        .unpublish_track(&old_pub.sid())
                        .await;
                }
                let track = LocalAudioTrack::create_audio_track(
                    "siq-mic",
                    RtcAudioSource::Native(active.mic_source.clone()),
                );
                if let Ok(new_pub) = active
                    .room
                    .local_participant()
                    .publish_track(LocalTrack::Audio(track), audio_publish_options(&config))
                    .await
                {
                    if active.muted {
                        new_pub.mute();
                    }
                    active.mic_pub = Some(new_pub);
                }
            }
        }

        pub async fn publish_data(&self, payload: String, reliable: bool, destination: Option<String>) -> Result<(), String> {
            let room = {
                let guard = self.call.lock().await;
                let Some(active) = guard.as_ref() else {
                    return Err("Not connected to voice.".to_string());
                };
                active.room.clone()
            };
            room.local_participant()
                .publish_data(DataPacket {
                    destination_identities: destination.into_iter().map(ParticipantIdentity).collect(),
                    payload: payload.into_bytes(),
                    reliable,
                    ..Default::default()
                })
                .await
                .map_err(|e| format!("Failed to publish data: {e}"))
        }

        pub fn play_soundboard_pcm16_24k(&self, bytes: &[u8], gain: f32) {
            if let Some(ref pb) = *self.playback.lock() {
                pb.push_soundboard_pcm16_24k(bytes, gain);
            }
        }

        pub async fn set_volumes(&self, volumes: HashMap<String, f32>, output_volume_pct: f32) {
            if let Some(ref pb) = *self.playback.lock() {
                pb.set_volumes(volumes, output_volume_pct);
            }
        }

        pub async fn set_watch_targets(
            &self,
            watch_identity: Option<String>,
        ) {
            let attr_sync = {
                let mut guard = self.call.lock().await;
                let Some(active) = guard.as_mut() else {
                    return;
                };
                let watch_changed = active.watch_identity != watch_identity;
                active.watch_identity = watch_identity;
                if watch_changed {
                    if let Some(sc) = active.screen_share.as_ref() {
                        let local_id = active.room.local_participant().identity().0;
                        sc.set_local_preview_enabled(
                            self.preview_visible.load(Ordering::Acquire) && active.watch_identity.as_ref() == Some(&local_id),
                        );
                    }
                }
                Self::apply_subscriptions(
                    &active.room,
                    active.watch_identity.as_deref(),
                );

                // Immediately stop decoding & free buffers for any remote screen tracks no longer watched
                let watch_ref = active.watch_identity.as_deref();
                let stale_keys: Vec<String> = active
                    .remote_tasks
                    .keys()
                    .filter(|k| {
                        if let Some(id) = k.strip_prefix("remote:").and_then(|s| s.strip_suffix(":screen")) {
                            watch_ref != Some(id)
                        } else if let Some(id) = k
                            .strip_prefix("remote:")
                            .and_then(|s| s.strip_suffix(":screen-audio"))
                        {
                            watch_ref != Some(id)
                        } else {
                            false
                        }
                    })
                    .cloned()
                    .collect();

                for key in stale_keys {
                    if let Some(handle) = active.remote_tasks.remove(&key) {
                        handle.abort();
                    }
                    if key.ends_with(":screen") {
                        if let Some(ref vs) = *self.video_server.lock() {
                            vs.remove_track(&key);
                        }
                    } else if let Some(ref pb) = *self.playback.lock() {
                        pb.remove_track(&key);
                    }
                }

                // A quick A → B → A can reuse a track before another subscribe event fires.
                if active.watch_identity.is_some() {
                    if let Some(ref vs) = *self.video_server.lock() {
                        Self::ensure_remote_track_tasks(active, &self.playback, vs);
                    }
                }

                // A stream-end event may already have cleared the target. Clear the viewer attribute too.
                if watch_changed || active.watch_identity.is_none() {
                    Some((
                        active.room.clone(),
                        active.deafened,
                        active.watch_identity.clone(),
                    ))
                } else {
                    None
                }
            };

            if let Some((room, deafened, watch_id)) = attr_sync {
                Self::sync_local_attributes(&room, deafened, watch_id.as_deref()).await;
            }
        }

        /// Sweeps any orphaned local Screenshare / ScreenshareAudio publications from the
        /// LiveKit room so a stuck LIVE badge can never survive a stop, timeout, or reconnect.
        async fn unpublish_all_local_screen_tracks(room: &Room) -> bool {
            let local = room.local_participant();
            let sids: Vec<TrackSid> = local
                .track_publications()
                .into_values()
                .filter(|pub_| {
                    matches!(
                        pub_.source(),
                        TrackSource::Screenshare | TrackSource::ScreenshareAudio
                    )
                })
                .map(|pub_| pub_.sid())
                .collect();
            if sids.is_empty() {
                return false;
            }
            for sid in sids {
                if local.unpublish_track(&sid).await.is_err() {
                    tokio::time::sleep(Duration::from_millis(120)).await;
                    let _ = local.unpublish_track(&sid).await;
                }
            }
            true
        }

        pub async fn start_screen_share(
            &self,
            app: AppHandle,
            req: NativeScreenShareRequest,
        ) -> Result<bool, String> {
            let _operation = self.screen_operation.try_lock()
                .map_err(|_| "A screen share change is already in progress.".to_string())?;
            let (room, gen) = {
                let guard = self.call.lock().await;
                let Some(active) = guard.as_ref() else {
                    return Ok(false);
                };
                (active.room.clone(), active.gen)
            };

            let video_server = self.ensure_video_server()?;
            let call_close = self.call.clone();
            let app_close = app.clone();
            let on_closed: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
                let c = call_close.clone();
                let a = app_close.clone();
                tauri::async_runtime::spawn(async move {
                    let mut guard = c.lock().await;
                    if let Some(active) = guard.as_mut().filter(|x| x.gen == gen) {
                        // A delayed close from the old capture must not stop its replacement.
                        if !active.screen_share.as_ref().is_some_and(|sc| sc.is_closed()) {
                            return;
                        }
                        if let Some(sc) = active.screen_share.take() {
                            sc.stop(&active.room).await;
                            let _ = a.emit(EV_PEER, "stream-stop");
                            let snap = Self::build_snapshot(active);
                            let _ = a.emit(EV_STATE, snap);
                        }
                    }
                });
            });

            // Stop any previously active screen share cleanly before publishing the new track
            // while holding `screen_share_updating = true` so the UI never flashes disconnected
            // or exits fullscreen during an in-place quality / source update.
            let (prev_share, had_prev) = {
                let mut guard = self.call.lock().await;
                if let Some(active) = guard.as_mut().filter(|x| x.gen == gen) {
                    let prev = active.screen_share.take();
                    let had_prev = prev.is_some();
                    if had_prev {
                        active.screen_share_updating = true;
                        // Keep the stage and fullscreen, but release the old video generator now.
                        let _ = app.emit(EV_STATE, Self::build_snapshot(active));
                    }
                    (prev, had_prev)
                } else {
                    return Ok(false);
                }
            };
            if let Some(prev) = prev_share {
                prev.stop(&room).await;
            }
            Self::unpublish_all_local_screen_tracks(&room).await;

            let (new_share, audio_notice) = match ActiveScreenShare::start(
                &room,
                req,
                video_server,
                Arc::new(AtomicBool::new(false)),
                on_closed,
            )
            .await
            {
                Ok(res) => res,
                Err(err) => {
                    let mut guard = self.call.lock().await;
                    if let Some(active) = guard.as_mut().filter(|x| x.gen == gen) {
                        active.screen_share_updating = false;
                        let snap = Self::build_snapshot(active);
                        let _ = app.emit(EV_STATE, snap);
                    }
                    return Err(err);
                }
            };

            if let Some(notice) = audio_notice {
                let _ = app.emit(EV_NOTICE, notice);
            }

            let mut guard = self.call.lock().await;
            let Some(active) = guard.as_mut().filter(|x| x.gen == gen) else {
                new_share.stop(&room).await;
                return Ok(false);
            };

            if new_share.is_closed() {
                active.screen_share_updating = false;
                let _ = app.emit(EV_STATE, Self::build_snapshot(active));
                drop(guard);
                new_share.stop(&room).await;
                return Err("The selected capture source closed while starting.".to_string());
            }
            let local_id = active.room.local_participant().identity().0;
            new_share.set_local_preview_enabled(
                self.preview_visible.load(Ordering::Acquire) && active.watch_identity.as_ref() == Some(&local_id),
            );
            if let Some(prev) = active.screen_share.replace(new_share) {
                prev.stop(&active.room).await;
            }
            active.screen_share_updating = false;
            if !had_prev {
                let _ = app.emit(EV_PEER, "stream-start");
            }
            let snap = Self::build_snapshot(active);
            let _ = app.emit(EV_STATE, snap);
            Ok(true)
        }

        pub async fn stop_screen_share(&self, app: AppHandle) {
            let _operation = self.screen_operation.lock().await;
            let mut guard = self.call.lock().await;
            let Some(active) = guard.as_mut() else {
                return;
            };
            let had_active = if let Some(sc) = active.screen_share.take() {
                sc.stop(&active.room).await;
                true
            } else {
                false
            };
            let swept = Self::unpublish_all_local_screen_tracks(&active.room).await;
            if had_active || swept {
                let _ = app.emit(EV_PEER, "stream-stop");
                let snap = Self::build_snapshot(active);
                let _ = app.emit(EV_STATE, snap);
            }
        }

        pub async fn set_camera(
            &self,
            app: AppHandle,
            enabled: bool,
            device_id: String,
        ) -> Result<bool, String> {
            let mut guard = self.call.lock().await;
            let Some(active) = guard.as_mut() else {
                return Ok(false);
            };
            if !device_id.is_empty() {
                active.video_input_id = device_id;
            }
            if !enabled {
                if let Some(cam) = active.camera.take() {
                    cam.stop(&active.room).await;
                }
                let snap = Self::build_snapshot(active);
                let _ = app.emit(EV_STATE, snap);
                return Ok(true);
            }
            if active.camera.is_some() {
                return Ok(true);
            }
            let vs = self.ensure_video_server()?;
            let cam = ActiveCamera::start(&active.room, active.video_input_id.clone(), vs).await?;
            active.camera = Some(cam);
            let snap = Self::build_snapshot(active);
            let _ = app.emit(EV_STATE, snap);
            Ok(true)
        }

        pub async fn start_mic_test(
            &self,
            app: AppHandle,
            req: NativeMicTestStartRequest,
        ) -> Result<(), String> {
            self.stop_mic_test().await;

            self.ensure_playback(&req.output_device_id);
            if let Some(ref pb) = *self.playback.lock() {
                pb.set_sidetone_enabled(req.hear_myself);
            }

            let config = NativeEngineAudioConfig {
                noise_mode: req.noise_mode,
                echo_cancellation: req.echo_cancellation,
                auto_gain_control: req.auto_gain_control,
                input_gain_pct: req.input_gain_pct,
                output_volume_pct: 100.0,
                siq_dsp: req.siq_dsp,
                voice_quality: "balanced".to_string(),
                dtx_enabled: true,
                packet_loss_recovery: true,
            };

            let app_cb = app.clone();
            let cb = Arc::new(move |sample| {
                let _ = app_cb.emit(EV_MIC_TEST, sample);
            });

            let capture = NativeMicCapture::start(
                req.device_id,
                config.clone(),
                false,
                req.raw_bypass,
                req.hear_myself,
                None,
                tokio::runtime::Handle::current(),
                self.playback.clone(),
                Some(cb),
                None,
            );

            *self.mic_test.lock().await = Some(ActiveMicTest {
                capture,
                config,
                bypassed: req.raw_bypass,
                hear_myself: req.hear_myself,
            });
            let _ = EV_NOTICE;
            let _ = EV_ERROR;
            Ok(())
        }

        pub async fn update_mic_test(&self, req: NativeMicTestUpdateRequest) {
            let mut guard = self.mic_test.lock().await;
            let Some(test) = guard.as_mut() else {
                return;
            };
            let mut cfg_dirty = false;
            if let Some(gain) = req.input_gain_pct {
                test.config.input_gain_pct = gain;
                test.config.siq_dsp.input_gain_pct = gain;
                cfg_dirty = true;
            }
            if let Some(dsp) = req.siq_dsp {
                test.config.siq_dsp = dsp;
                cfg_dirty = true;
            }
            if cfg_dirty {
                test.capture.update_config(test.config.clone());
            }
            if let Some(byp) = req.raw_bypass {
                test.bypassed = byp;
                test.capture.set_bypassed(byp);
            }
            if let Some(hear) = req.hear_myself {
                test.hear_myself = hear;
                test.capture.set_sidetone(hear);
                if let Some(ref pb) = *self.playback.lock() {
                    pb.set_sidetone_enabled(hear);
                }
            }
        }

        pub async fn stop_mic_test(&self) {
            let removed = self.mic_test.lock().await.take();
            if let Some(mut test) = removed {
                test.capture.stop();
            }
            if let Some(ref pb) = *self.playback.lock() {
                pb.set_sidetone_enabled(false);
            }
            let has_call = self.call.lock().await.is_some();
            self.maybe_stop_playback_if_idle(has_call, false);
        }

        pub async fn shutdown(&self) {
            self.stop_mic_test().await;
            self.leave_internal(false, None).await;
            if let Some(mut pb) = self.playback.lock().take() {
                pb.stop();
            }
        }
    }
}

#[cfg(windows)]
pub use imp::NativeVoiceEngine;
