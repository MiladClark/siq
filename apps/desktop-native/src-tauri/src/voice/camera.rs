#[cfg(windows)]
mod imp {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tokio::sync::oneshot;

    use livekit::options::{TrackPublishOptions, VideoCodec, VideoEncoderBackend, VideoEncoding};
    use livekit::prelude::*;
    use livekit::webrtc::native::yuv_helper;
    use livekit::webrtc::prelude::{RtcVideoSource, VideoResolution};
    use livekit::webrtc::video_frame::{I420Buffer, VideoFrame, VideoRotation};
    use livekit::webrtc::video_source::native::NativeVideoSource;
    use windows::core::PWSTR;
    use windows::Win32::Media::MediaFoundation::{
        IMFActivate, IMFAttributes, IMFMediaSource, IMFMediaType, IMFSample, MFCreateAttributes,
        MFCreateMediaType, MFCreateSourceReaderFromMediaSource, MFEnumDeviceSources, MFShutdown,
        MFStartup, MFMediaType_Video, MFSTARTUP_NOSOCKET, MFVideoFormat_NV12, MFVideoFormat_RGB32,
        MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID,
        MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK, MF_MT_FRAME_SIZE,
        MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE, MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING,
        MF_SOURCE_READER_FIRST_VIDEO_STREAM, MF_VERSION,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_MULTITHREADED};

    use crate::voice::video_stream::LocalVideoFrameServer;

    pub const LOCAL_CAMERA_TRACK_KEY: &str = "local:camera";

    fn current_timestamp_us() -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_micros() as i64)
            .unwrap_or(0)
    }

    pub struct ActiveCamera {
        pub_sid: TrackSid,
        stop_flag: Arc<AtomicBool>,
        preview_server: LocalVideoFrameServer,
        thread: Option<JoinHandle<()>>,
    }

    impl ActiveCamera {
        pub async fn start(
            room: &Room,
            device_id: String,
            preview_server: LocalVideoFrameServer,
        ) -> Result<Self, String> {
            let video_source = NativeVideoSource::new(
                VideoResolution {
                    width: 1280,
                    height: 720,
                },
                false,
            );
            let video_track = LocalVideoTrack::create_video_track(
                "siq-camera",
                RtcVideoSource::Native(video_source.clone()),
            );

            let stop_flag = Arc::new(AtomicBool::new(false));
            let t_stop = stop_flag.clone();
            let (ready_tx, ready_rx) = oneshot::channel::<Result<(), String>>();
            let t_source = video_source.clone();
            let t_preview = preview_server.clone();

            let thread = thread::Builder::new()
                .name("siq-mf-camera".to_string())
                .spawn(move || {
                    run_mf_camera_loop(device_id, t_source, t_preview, t_stop, ready_tx);
                })
                .map_err(|e| format!("Failed to spawn camera thread: {e}"))?;

            ready_rx
                .await
                .map_err(|_| "Camera capture worker terminated unexpectedly".to_string())??;

            let pub_opts = TrackPublishOptions {
                source: TrackSource::Camera,
                video_codec: VideoCodec::VP9,
                video_encoder: VideoEncoderBackend::Auto,
                video_encoding: Some(VideoEncoding {
                    max_bitrate: 1_700_000,
                    max_framerate: 30.0,
                }),
                simulcast: false,
                ..Default::default()
            };

            let publication = match room
                .local_participant()
                .publish_track(LocalTrack::Video(video_track), pub_opts)
                .await
            {
                Ok(p) => p,
                Err(e) => {
                    stop_flag.store(true, Ordering::SeqCst);
                    let _ = thread.join();
                    preview_server.remove_track(LOCAL_CAMERA_TRACK_KEY);
                    return Err(format!("Failed to publish camera track: {e}"));
                }
            };

            Ok(Self {
                pub_sid: publication.sid(),
                stop_flag,
                preview_server,
                thread: Some(thread),
            })
        }

        pub async fn stop(mut self, room: &Room) {
            self.stop_capture_only();
            let _ = room.local_participant().unpublish_track(&self.pub_sid).await;
        }

        pub fn stop_capture_only(&mut self) {
            self.stop_flag.store(true, Ordering::SeqCst);
            if let Some(h) = self.thread.take() {
                let _ = h.join();
            }
            self.preview_server.remove_track(LOCAL_CAMERA_TRACK_KEY);
        }
    }

    impl Drop for ActiveCamera {
        fn drop(&mut self) {
            self.stop_capture_only();
        }
    }

    fn run_mf_camera_loop(
        device_id: String,
        video_source: NativeVideoSource,
        preview_server: LocalVideoFrameServer,
        stop_flag: Arc<AtomicBool>,
        ready_tx: oneshot::Sender<Result<(), String>>,
    ) {
        let mut ready_tx = Some(ready_tx);
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            if let Err(e) = MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET) {
                if let Some(tx) = ready_tx.take() {
                    let _ = tx.send(Err(format!("MFStartup failed: {e}")));
                }
                return;
            }

            let res = run_mf_inner(&device_id, &video_source, &preview_server, &stop_flag, &mut ready_tx);
            if let Err(err) = res {
                if let Some(tx) = ready_tx.take() {
                    let _ = tx.send(Err(err));
                }
            }
            let _ = MFShutdown();
        }
    }

    unsafe fn run_mf_inner(
        device_id: &str,
        video_source: &NativeVideoSource,
        preview_server: &LocalVideoFrameServer,
        stop_flag: &AtomicBool,
        ready_tx: &mut Option<oneshot::Sender<Result<(), String>>>,
    ) -> Result<(), String> {
        let mut attrs: Option<IMFAttributes> = None;
        MFCreateAttributes(&mut attrs, 1).map_err(|e| format!("MFCreateAttributes failed: {e}"))?;
        let attrs = attrs.ok_or("No IMFAttributes")?;
        attrs
            .SetGUID(
                &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE,
                &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID,
            )
            .map_err(|e| format!("SetGUID failed: {e}"))?;

        let mut devices_ptr: *mut Option<IMFActivate> = std::ptr::null_mut();
        let mut count: u32 = 0;
        MFEnumDeviceSources(&attrs, &mut devices_ptr, &mut count)
            .map_err(|e| format!("MFEnumDeviceSources failed: {e}"))?;
        if count == 0 || devices_ptr.is_null() {
            return Err("No camera found on this PC.".to_string());
        }

        let slice = std::slice::from_raw_parts_mut(devices_ptr, count as usize);
        let mut chosen: Option<IMFActivate> = None;
        for opt in slice.iter_mut() {
            if let Some(act) = opt.as_ref() {
                if !device_id.is_empty() {
                    let mut ptr = PWSTR::null();
                    let mut len: u32 = 0;
                    if act
                        .GetAllocatedString(
                            &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK,
                            &mut ptr,
                            &mut len,
                        )
                        .is_ok()
                        && !ptr.is_null()
                    {
                        let sym = ptr.to_string().unwrap_or_default();
                        CoTaskMemFree(Some(ptr.0.cast()));
                        if sym == device_id {
                            chosen = opt.take();
                            break;
                        }
                    }
                }
            }
        }
        if chosen.is_none() {
            for opt in slice.iter_mut() {
                if let Some(act) = opt.take() {
                    chosen = Some(act);
                    break;
                }
            }
        }
        for opt in slice.iter_mut() {
            let _ = opt.take();
        }
        CoTaskMemFree(Some(devices_ptr.cast()));

        let activate = chosen.ok_or("Could not activate webcam.")?;
        let media_source: IMFMediaSource = activate
            .ActivateObject()
            .map_err(|e| format!("Camera ActivateObject failed: {e}"))?;

        let mut reader_attrs: Option<IMFAttributes> = None;
        MFCreateAttributes(&mut reader_attrs, 1)
            .map_err(|e| format!("Reader attrs failed: {e}"))?;
        if let Some(ref ra) = reader_attrs {
            let _ = ra.SetUINT32(&MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, 1);
        }

        let reader = MFCreateSourceReaderFromMediaSource(&media_source, reader_attrs.as_ref())
            .map_err(|e| format!("MFCreateSourceReader failed: {e}"))?;

        let stream_idx = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;

        // Ask Media Foundation video processor for NV12 first, then RGB32 fallback
        let mut is_nv12 = false;
        let out_type: IMFMediaType = MFCreateMediaType()
            .map_err(|e| format!("MFCreateMediaType failed: {e}"))?;
        let _ = out_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video);
        let _ = out_type.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12);
        if reader.SetCurrentMediaType(stream_idx, None, &out_type).is_ok() {
            is_nv12 = true;
        } else {
            let _ = out_type.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32);
            reader
                .SetCurrentMediaType(stream_idx, None, &out_type)
                .map_err(|e| format!("Camera format negotiation failed: {e}"))?;
        }

        let active_type = reader
            .GetCurrentMediaType(stream_idx)
            .map_err(|e| format!("GetCurrentMediaType failed: {e}"))?;
        let packed_size = active_type
            .GetUINT64(&MF_MT_FRAME_SIZE)
            .unwrap_or((1280u64 << 32) | 720u64);
        let width = ((packed_size >> 32) as u32 & !1).max(2);
        let height = ((packed_size & 0xFFFF_FFFF) as u32 & !1).max(2);

        if let Some(tx) = ready_tx.take() {
            let _ = tx.send(Ok(()));
        }

        while !stop_flag.load(Ordering::Relaxed) {
            let mut flags: u32 = 0;
            let mut sample_opt: Option<IMFSample> = None;
            if reader
                .ReadSample(
                    stream_idx,
                    0,
                    None,
                    Some(&mut flags),
                    None,
                    Some(&mut sample_opt),
                )
                .is_err()
            {
                thread::sleep(Duration::from_millis(16));
                continue;
            }
            let Some(sample) = sample_opt else {
                thread::sleep(Duration::from_millis(8));
                continue;
            };
            let Ok(buffer) = sample.ConvertToContiguousBuffer() else {
                continue;
            };
            let mut data_ptr: *mut u8 = std::ptr::null_mut();
            let mut cur_len: u32 = 0;
            if buffer.Lock(&mut data_ptr, None, Some(&mut cur_len)).is_err() || data_ptr.is_null() {
                continue;
            }
            let raw = std::slice::from_raw_parts(data_ptr, cur_len as usize);

            let mut i420 = I420Buffer::new(width, height);
            let (sy, su, sv) = i420.strides();
            let converted = if is_nv12 {
                let y_len = (width * height) as usize;
                let uv_len = (width * (height / 2)) as usize;
                if raw.len() >= y_len + uv_len {
                    let (dy, du, dv) = i420.data_mut();
                    yuv_helper::nv12_to_i420(
                        &raw[..y_len],
                        width,
                        &raw[y_len..y_len + uv_len],
                        width,
                        dy,
                        sy,
                        du,
                        su,
                        dv,
                        sv,
                        width as i32,
                        height as i32,
                    );
                    true
                } else {
                    false
                }
            } else {
                let stride = width * 4;
                if raw.len() >= (stride * height) as usize {
                    let (dy, du, dv) = i420.data_mut();
                    yuv_helper::argb_to_i420(
                        raw,
                        stride,
                        dy,
                        sy,
                        du,
                        su,
                        dv,
                        sv,
                        width as i32,
                        height as i32,
                    );
                    true
                } else {
                    false
                }
            };

            let _ = buffer.Unlock();

            if converted {
                let ts_us = current_timestamp_us();
                let (py, pu, pv) = i420.data();
                preview_server.push_i420(
                    LOCAL_CAMERA_TRACK_KEY,
                    width,
                    height,
                    ts_us,
                    py,
                    sy,
                    pu,
                    su,
                    pv,
                    sv,
                );
                let frame = VideoFrame {
                    rotation: VideoRotation::VideoRotation0,
                    timestamp_us: ts_us,
                    frame_metadata: None,
                    buffer: i420,
                };
                video_source.capture_frame(&frame);
            }
        }

        let _ = media_source.Shutdown();
        Ok(())
    }
}

#[cfg(windows)]
pub use imp::{ActiveCamera, LOCAL_CAMERA_TRACK_KEY};
