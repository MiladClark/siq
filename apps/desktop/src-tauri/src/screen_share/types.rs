use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CaptureSourceKind {
    Monitor,
    Window,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreenAudioMode {
    App,
    SystemExcludeSelf,
    None,
}

impl Default for ScreenAudioMode {
    fn default() -> Self {
        Self::None
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSource {
    pub id: String,
    pub kind: CaptureSourceKind,
    pub handle: String,
    pub title: String,
    pub subtitle: String,
    pub process_name: Option<String>,
    pub pid: Option<u32>,
    pub width: u32,
    pub height: u32,
    pub refresh_rate_hz: Option<u32>,
    pub is_primary: bool,
    pub thumbnail_data_url: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSourcesSnapshot {
    pub monitors: Vec<CaptureSource>,
    pub windows: Vec<CaptureSource>,
    pub supports_per_app_audio: bool,
    pub supports_borderless_capture: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartNativeScreenShareRequest {
    pub livekit_url: String,
    pub token: String,
    pub source_kind: CaptureSourceKind,
    pub source_handle: String,
    pub source_label: String,
    pub resolution: String,
    pub fps: u32,
    pub mode: String,
    pub codec: String,
    pub bitrate_mbps: u32,
    pub audio_mode: ScreenAudioMode,
    pub audio_pid: Option<u32>,
    #[serde(default = "default_true")]
    pub capture_cursor: bool,
    #[serde(default = "default_true")]
    pub hide_border: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNativeScreenShareRequest {
    pub source_kind: CaptureSourceKind,
    pub source_handle: String,
    pub source_label: String,
    pub resolution: String,
    pub fps: u32,
    pub mode: String,
    pub codec: String,
    pub bitrate_mbps: u32,
    pub audio_mode: ScreenAudioMode,
    pub audio_pid: Option<u32>,
    #[serde(default = "default_true")]
    pub capture_cursor: bool,
    #[serde(default = "default_true")]
    pub hide_border: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeScreenShareStatus {
    pub active: bool,
    pub source_kind: Option<CaptureSourceKind>,
    pub source_handle: Option<String>,
    pub source_label: Option<String>,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub codec: Option<String>,
    pub audio_mode: ScreenAudioMode,
    pub audio_active: bool,
    pub audio_label: Option<String>,
    pub reason: Option<String>,
}

impl Default for NativeScreenShareStatus {
    fn default() -> Self {
        Self {
            active: false,
            source_kind: None,
            source_handle: None,
            source_label: None,
            width: 0,
            height: 0,
            fps: 0,
            codec: None,
            audio_mode: ScreenAudioMode::None,
            audio_active: false,
            audio_label: None,
            reason: None,
        }
    }
}

pub fn parse_raw_handle(handle: &str) -> Result<usize, String> {
    handle
        .trim()
        .parse::<usize>()
        .map_err(|_| format!("Invalid capture handle: {handle}"))
}

pub fn resolution_cap(resolution: &str) -> (u32, u32) {
    match resolution {
        "720p" => (1280, 720),
        "1080p" => (1920, 1080),
        "1440p" => (2560, 1440),
        _ => (3840, 2160),
    }
}

/// Computes even-aligned target dimensions preserving aspect ratio without upscaling.
pub fn compute_target_dimensions(src_w: u32, src_h: u32, resolution: &str) -> (u32, u32) {
    let sw = src_w.max(16);
    let sh = src_h.max(16);
    let (max_w, max_h) = resolution_cap(resolution);

    let scale = f64::min(1.0, f64::min(max_w as f64 / sw as f64, max_h as f64 / sh as f64));
    let raw_w = ((sw as f64 * scale).round() as u32).max(16);
    let raw_h = ((sh as f64 * scale).round() as u32).max(16);

    let even_w = (raw_w & !1).max(16);
    let even_h = (raw_h & !1).max(16);
    (even_w, even_h)
}

#[cfg(test)]
mod tests {
    use super::{compute_target_dimensions, parse_raw_handle};

    #[test]
    fn target_dimensions_preserve_aspect_and_stay_even() {
        assert_eq!(compute_target_dimensions(2560, 1440, "1080p"), (1920, 1080));
        assert_eq!(compute_target_dimensions(1920, 1080, "720p"), (1280, 720));
        // Never upscales smaller windows
        assert_eq!(compute_target_dimensions(1281, 721, "1080p"), (1280, 720));
        // Ultrawide capped by width
        assert_eq!(compute_target_dimensions(3440, 1440, "1080p"), (1920, 804));
        // Native source keeps 4K cap
        assert_eq!(compute_target_dimensions(2560, 1440, "source"), (2560, 1440));
    }

    #[test]
    fn parse_handle_validates_digits() {
        assert_eq!(parse_raw_handle("123456"), Ok(123456));
        assert!(parse_raw_handle("not-a-handle").is_err());
    }
}
