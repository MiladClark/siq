//! Hardware H.264 encoder for screen share (Windows Media Foundation).
//!
//! The libwebrtc build bundled with the LiveKit Rust SDK has CPU-only encoders on Windows
//! (OpenH264 / libvpx). Encoding 1080p60 in software eats several cores and starves the game
//! being shared. Every modern GPU (NVENC / AMD AMF / Intel QuickSync) exposes a hardware H.264
//! encoder as an asynchronous Media Foundation Transform, so we drive that directly and hand the
//! finished Annex-B access units to LiveKit through the SDK's `PreEncoded` pass-through backend.
//!
//! One instance must be created and used on a single thread.
#![cfg(windows)]

use std::time::{Duration, Instant};

use windows::core::{Interface, GUID};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_MULTITHREADED};

/// One encoded access unit in Annex-B format (start-code delimited, SPS/PPS prepended on keyframes).
pub struct EncodedUnit {
    pub data: Vec<u8>,
    pub is_key: bool,
    pub timestamp_us: i64,
}

pub struct HwH264Encoder {
    transform: IMFTransform,
    events: IMFMediaEventGenerator,
    codec_api: Option<ICodecAPI>,
    width: u32,
    height: u32,
    fps: u32,
    bitrate_bps: u32,
    need_input: u32,
    provides_samples: bool,
    out_buf_size: u32,
    sequence_header: Vec<u8>,
    adapter_name: String,
    started: bool,
}

// The encoder is created on its owning thread and never shared.
unsafe impl Send for HwH264Encoder {}

const ENCODE_POLL: Duration = Duration::from_millis(1);

fn err<E: std::fmt::Display>(what: &str) -> impl FnOnce(E) -> String + '_ {
    move |e| format!("{what}: {e}")
}

fn pack_u64(hi: u32, lo: u32) -> u64 {
    ((hi as u64) << 32) | lo as u64
}

impl HwH264Encoder {
    /// Creates and starts a hardware encoder. Returns `Err` when no hardware H.264 encoder is
    /// available so the caller can fall back to the software path.
    pub fn new(width: u32, height: u32, fps: u32, bitrate_bps: u32) -> Result<Self, String> {
        let width = width & !1;
        let height = height & !1;
        if width < 64 || height < 64 {
            return Err("Frame too small for hardware encoding".into());
        }
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET).map_err(err("MFStartup"))?;

            let (transform, adapter_name) = match Self::create_transform() {
                Ok(v) => v,
                Err(e) => {
                    let _ = MFShutdown();
                    return Err(e);
                }
            };
            match Self::configure(transform, adapter_name, width, height, fps, bitrate_bps) {
                Ok(enc) => Ok(enc),
                Err(e) => {
                    let _ = MFShutdown();
                    Err(e)
                }
            }
        }
    }

    unsafe fn create_transform() -> Result<(IMFTransform, String), String> {
        let input = MFT_REGISTER_TYPE_INFO {
            guidMajorType: MFMediaType_Video,
            guidSubtype: MFVideoFormat_NV12,
        };
        let output = MFT_REGISTER_TYPE_INFO {
            guidMajorType: MFMediaType_Video,
            guidSubtype: MFVideoFormat_H264,
        };
        let mut activates: *mut Option<IMFActivate> = std::ptr::null_mut();
        let mut count: u32 = 0;
        MFTEnumEx(
            MFT_CATEGORY_VIDEO_ENCODER,
            MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER,
            Some(&input),
            Some(&output),
            &mut activates,
            &mut count,
        )
        .map_err(err("MFTEnumEx"))?;
        if activates.is_null() || count == 0 {
            return Err("No hardware H.264 encoder found".into());
        }

        let mut result: Result<(IMFTransform, String), String> =
            Err("No hardware H.264 encoder could be activated".into());
        for i in 0..count as usize {
            let slot = &mut *activates.add(i);
            if let Some(act) = slot.take() {
                if result.is_err() {
                    let name = Self::friendly_name(&act);
                    match act.ActivateObject::<IMFTransform>() {
                        Ok(t) => result = Ok((t, name)),
                        Err(e) => result = Err(format!("ActivateObject({name}): {e}")),
                    }
                }
            }
        }
        CoTaskMemFree(Some(activates as *const _));
        result
    }

    unsafe fn friendly_name(act: &IMFActivate) -> String {
        let mut buf = [0u16; 256];
        let mut len = 0u32;
        if act
            .GetString(&MFT_FRIENDLY_NAME_Attribute, &mut buf, Some(&mut len))
            .is_ok()
        {
            return String::from_utf16_lossy(&buf[..(len as usize).min(buf.len())]);
        }
        "hardware encoder".to_string()
    }

    unsafe fn configure(
        transform: IMFTransform,
        adapter_name: String,
        width: u32,
        height: u32,
        fps: u32,
        bitrate_bps: u32,
    ) -> Result<Self, String> {
        // Hardware MFTs are asynchronous and must be unlocked before use.
        let attrs = transform.GetAttributes().map_err(err("GetAttributes"))?;
        let is_async = attrs.GetUINT32(&MF_TRANSFORM_ASYNC).unwrap_or(0) != 0;
        if !is_async {
            return Err("Encoder is not an asynchronous hardware MFT".into());
        }
        attrs
            .SetUINT32(&MF_TRANSFORM_ASYNC_UNLOCK, 1)
            .map_err(err("MF_TRANSFORM_ASYNC_UNLOCK"))?;
        let _ = attrs.SetUINT32(&MF_LOW_LATENCY, 1);

        let events: IMFMediaEventGenerator = transform.cast().map_err(err("IMFMediaEventGenerator"))?;
        let codec_api: Option<ICodecAPI> = transform.cast().ok();

        // Rate control must be configured before the media types are negotiated.
        if let Some(api) = &codec_api {
            let set_u32 = |key: &GUID, v: u32| {
                let _ = api.SetValue(key, &VARIANT::from(v));
            };
            // 0 = CBR: predictable bitrate that WebRTC bandwidth estimation can steer.
            set_u32(&CODECAPI_AVEncCommonRateControlMode, 0);
            set_u32(&CODECAPI_AVEncCommonMeanBitRate, bitrate_bps);
            set_u32(&CODECAPI_AVEncCommonLowLatency, 1);
            set_u32(&CODECAPI_AVEncCommonRealTime, 1);
            set_u32(&CODECAPI_AVLowLatencyMode, 1);
            set_u32(&CODECAPI_AVEncMPVDefaultBPictureCount, 0);
            // Keyframes only on request (new viewer / packet loss) plus a safety net every ~8 s.
            set_u32(&CODECAPI_AVEncMPVGOPSize, fps.max(1) * 8);
        }

        let out_type = MFCreateMediaType().map_err(err("MFCreateMediaType(out)"))?;
        out_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(err("out major"))?;
        out_type.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264).map_err(err("out subtype"))?;
        out_type.SetUINT32(&MF_MT_AVG_BITRATE, bitrate_bps).map_err(err("out bitrate"))?;
        out_type
            .SetUINT64(&MF_MT_FRAME_SIZE, pack_u64(width, height))
            .map_err(err("out size"))?;
        out_type
            .SetUINT64(&MF_MT_FRAME_RATE, pack_u64(fps, 1))
            .map_err(err("out fps"))?;
        out_type
            .SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pack_u64(1, 1))
            .map_err(err("out par"))?;
        out_type
            .SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)
            .map_err(err("out interlace"))?;
        // Constrained-baseline-compatible: every phone / browser / libwebrtc decoder accepts it.
        out_type
            .SetUINT32(&MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_Base.0 as u32)
            .map_err(err("out profile"))?;
        transform.SetOutputType(0, &out_type, 0).map_err(err("SetOutputType"))?;

        let in_type = MFCreateMediaType().map_err(err("MFCreateMediaType(in)"))?;
        in_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(err("in major"))?;
        in_type.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12).map_err(err("in subtype"))?;
        in_type
            .SetUINT64(&MF_MT_FRAME_SIZE, pack_u64(width, height))
            .map_err(err("in size"))?;
        in_type
            .SetUINT64(&MF_MT_FRAME_RATE, pack_u64(fps, 1))
            .map_err(err("in fps"))?;
        in_type
            .SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pack_u64(1, 1))
            .map_err(err("in par"))?;
        in_type
            .SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)
            .map_err(err("in interlace"))?;
        transform.SetInputType(0, &in_type, 0).map_err(err("SetInputType"))?;

        let info = transform.GetOutputStreamInfo(0).map_err(err("GetOutputStreamInfo"))?;
        let provides_samples = (info.dwFlags
            & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0 as u32
                | MFT_OUTPUT_STREAM_CAN_PROVIDE_SAMPLES.0 as u32))
            != 0;
        let out_buf_size = info.cbSize.max(width * height);

        transform
            .ProcessMessage(MFT_MESSAGE_COMMAND_FLUSH, 0)
            .map_err(err("FLUSH"))?;
        transform
            .ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)
            .map_err(err("BEGIN_STREAMING"))?;
        transform
            .ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0)
            .map_err(err("START_OF_STREAM"))?;

        Ok(Self {
            transform,
            events,
            codec_api,
            width,
            height,
            fps,
            bitrate_bps,
            need_input: 0,
            provides_samples,
            out_buf_size,
            sequence_header: Vec::new(),
            adapter_name,
            started: true,
        })
    }

    pub fn width(&self) -> u32 {
        self.width
    }
    pub fn height(&self) -> u32 {
        self.height
    }
    pub fn name(&self) -> &str {
        &self.adapter_name
    }
    #[allow(dead_code)]
    pub fn fps(&self) -> u32 {
        self.fps
    }

    /// Changes the target bitrate on the fly (driven by WebRTC bandwidth estimation).
    pub fn set_bitrate(&mut self, bps: u32) {
        let bps = bps.max(300_000);
        if bps == self.bitrate_bps {
            return;
        }
        self.bitrate_bps = bps;
        if let Some(api) = &self.codec_api {
            unsafe {
                let _ = api.SetValue(&CODECAPI_AVEncCommonMeanBitRate, &VARIANT::from(bps));
            }
        }
    }

    /// Asks the encoder to emit an IDR frame with SPS/PPS next.
    pub fn force_keyframe(&mut self) {
        if let Some(api) = &self.codec_api {
            unsafe {
                let _ = api.SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &VARIANT::from(1u32));
            }
        }
    }

    /// Encodes one tightly packed NV12 frame (`width*height*3/2` bytes). Returns every access
    /// unit that became available (usually exactly one with low-latency hardware encoders).
    pub fn encode(&mut self, nv12: &[u8], timestamp_us: i64) -> Result<Vec<EncodedUnit>, String> {
        let expected = (self.width * self.height * 3 / 2) as usize;
        if nv12.len() < expected {
            return Err("NV12 buffer too small".into());
        }
        let mut out = Vec::new();
        unsafe {
            // Wait (briefly) until the MFT asks for input.
            let deadline = Instant::now() + Duration::from_millis(200);
            while self.need_input == 0 {
                self.pump_events(&mut out)?;
                if self.need_input > 0 {
                    break;
                }
                if Instant::now() > deadline {
                    return Err("Hardware encoder stalled (no input request)".into());
                }
                std::thread::sleep(ENCODE_POLL);
            }

            let buffer = MFCreateMemoryBuffer(expected as u32).map_err(err("MFCreateMemoryBuffer"))?;
            let mut ptr: *mut u8 = std::ptr::null_mut();
            buffer.Lock(&mut ptr, None, None).map_err(err("Lock"))?;
            std::ptr::copy_nonoverlapping(nv12.as_ptr(), ptr, expected);
            buffer.Unlock().map_err(err("Unlock"))?;
            buffer.SetCurrentLength(expected as u32).map_err(err("SetCurrentLength"))?;

            let sample = MFCreateSample().map_err(err("MFCreateSample"))?;
            sample.AddBuffer(&buffer).map_err(err("AddBuffer"))?;
            sample
                .SetSampleTime(timestamp_us.saturating_mul(10))
                .map_err(err("SetSampleTime"))?;
            sample
                .SetSampleDuration(10_000_000i64 / self.fps.max(1) as i64)
                .map_err(err("SetSampleDuration"))?;
            self.transform.ProcessInput(0, &sample, 0).map_err(err("ProcessInput"))?;
            self.need_input -= 1;

            // Collect the output for this frame; hardware encoders answer within a few ms.
            let deadline = Instant::now() + Duration::from_millis(40);
            loop {
                self.pump_events(&mut out)?;
                if !out.is_empty() || Instant::now() > deadline {
                    break;
                }
                std::thread::sleep(ENCODE_POLL);
            }
        }
        Ok(out)
    }

    unsafe fn pump_events(&mut self, out: &mut Vec<EncodedUnit>) -> Result<(), String> {
        loop {
            let event = match self.events.GetEvent(MF_EVENT_FLAG_NO_WAIT) {
                Ok(e) => e,
                Err(_) => return Ok(()), // MF_E_NO_EVENTS_AVAILABLE
            };
            let kind = event.GetType().map_err(err("GetType"))?;
            if kind == METransformNeedInput.0 as u32 {
                self.need_input += 1;
            } else if kind == METransformHaveOutput.0 as u32 {
                if let Some(unit) = self.read_output()? {
                    out.push(unit);
                }
            } else if kind == METransformDrainComplete.0 as u32 {
                // nothing to do
            }
        }
    }

    unsafe fn read_output(&mut self) -> Result<Option<EncodedUnit>, String> {
        let mut buffers = [MFT_OUTPUT_DATA_BUFFER::default()];
        let mut own_sample: Option<IMFSample> = None;
        if !self.provides_samples {
            let s = MFCreateSample().map_err(err("MFCreateSample(out)"))?;
            let b = MFCreateMemoryBuffer(self.out_buf_size).map_err(err("MFCreateMemoryBuffer(out)"))?;
            s.AddBuffer(&b).map_err(err("AddBuffer(out)"))?;
            buffers[0].pSample = std::mem::ManuallyDrop::new(Some(s.clone()));
            own_sample = Some(s);
        }
        let mut status = 0u32;
        let res = self.transform.ProcessOutput(0, &mut buffers, &mut status);
        let sample = match res {
            Ok(()) => {
                let taken = std::mem::ManuallyDrop::take(&mut buffers[0].pSample);
                taken.or(own_sample)
            }
            Err(e) => {
                // Free whatever we handed over and treat "needs more input" as a non-error.
                let _ = std::mem::ManuallyDrop::take(&mut buffers[0].pSample);
                let _ = std::mem::ManuallyDrop::take(&mut buffers[0].pEvents);
                if e.code() == MF_E_TRANSFORM_NEED_MORE_INPUT {
                    return Ok(None);
                }
                if e.code() == MF_E_TRANSFORM_STREAM_CHANGE {
                    return Ok(None);
                }
                return Err(format!("ProcessOutput: {e}"));
            }
        };
        let _ = std::mem::ManuallyDrop::take(&mut buffers[0].pEvents);
        let Some(sample) = sample else {
            return Ok(None);
        };

        let ts_us = sample.GetSampleTime().unwrap_or(0) / 10;
        let media = sample.ConvertToContiguousBuffer().map_err(err("ConvertToContiguousBuffer"))?;
        let mut p: *mut u8 = std::ptr::null_mut();
        let mut len = 0u32;
        media.Lock(&mut p, None, Some(&mut len)).map_err(err("Lock(out)"))?;
        let mut data = std::slice::from_raw_parts(p, len as usize).to_vec();
        let _ = media.Unlock();
        if data.is_empty() {
            return Ok(None);
        }

        let (has_idr, has_sps) = scan_nals(&data);
        if has_sps && self.sequence_header.is_empty() {
            self.sequence_header = extract_parameter_sets(&data);
        }
        if has_idr && !has_sps && !self.sequence_header.is_empty() {
            let mut with = self.sequence_header.clone();
            with.extend_from_slice(&data);
            data = with;
        }
        Ok(Some(EncodedUnit {
            data,
            is_key: has_idr,
            timestamp_us: ts_us,
        }))
    }
}

impl Drop for HwH264Encoder {
    fn drop(&mut self) {
        if !self.started {
            return;
        }
        unsafe {
            let _ = self.transform.ProcessMessage(MFT_MESSAGE_NOTIFY_END_OF_STREAM, 0);
            let _ = self.transform.ProcessMessage(MFT_MESSAGE_COMMAND_FLUSH, 0);
            let _ = self.transform.ProcessMessage(MFT_MESSAGE_NOTIFY_END_STREAMING, 0);
            let _ = MFShutdown();
        }
    }
}

/// Returns `(contains IDR slice, contains SPS)` for an Annex-B access unit.
fn scan_nals(data: &[u8]) -> (bool, bool) {
    let mut idr = false;
    let mut sps = false;
    let mut i = 0;
    while i + 3 < data.len() {
        if data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1 {
            match data[i + 3] & 0x1f {
                5 => idr = true,
                7 => sps = true,
                _ => {}
            }
            i += 3;
        } else {
            i += 1;
        }
    }
    (idr, sps)
}

/// Copies the leading SPS + PPS NAL units (with start codes) from an access unit.
fn extract_parameter_sets(data: &[u8]) -> Vec<u8> {
    let mut starts = Vec::new();
    let mut i = 0;
    while i + 3 < data.len() {
        if data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1 {
            let begin = if i > 0 && data[i - 1] == 0 { i - 1 } else { i };
            starts.push((begin, data[i + 3] & 0x1f));
            i += 3;
        } else {
            i += 1;
        }
    }
    let mut out = Vec::new();
    for (idx, (begin, kind)) in starts.iter().enumerate() {
        if *kind == 7 || *kind == 8 {
            let end = starts.get(idx + 1).map(|s| s.0).unwrap_or(data.len());
            out.extend_from_slice(&data[*begin..end]);
        }
    }
    out
}

/// True when a hardware H.264 encoder can be created on this machine.
pub fn hardware_h264_available(width: u32, height: u32, fps: u32) -> bool {
    let w = width.max(640);
    let h = height.max(360);
    std::thread::spawn(move || HwH264Encoder::new(w, h, fps.max(15), 2_000_000).is_ok())
        .join()
        .unwrap_or(false)
}
