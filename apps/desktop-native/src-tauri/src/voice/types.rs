use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDeviceInfo {
    pub device_id: String,
    pub label: String,
    pub kind: String,
    pub group_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSiqDspConfig {
    pub ai_engine: String,
    pub input_gain_pct: f32,
    pub suppression_strength: f32,
    pub auto_gate: bool,
    pub gate_threshold_db: f32,
    pub high_pass_hz: u32,
    pub voice_tone: String,
    pub de_esser: bool,
    pub compressor: bool,
    #[serde(default = "default_true")]
    pub auto_level: bool,
    /// Distant / background human voice rejection strength (0 = Off, 65 = Balanced, 100 = Strict close-mic).
    #[serde(default = "default_far_field_rejection")]
    pub far_field_rejection: f32,
}

fn default_true() -> bool {
    true
}

fn default_far_field_rejection() -> f32 {
    65.0
}

impl Default for NativeSiqDspConfig {
    fn default() -> Self {
        Self {
            ai_engine: "ultra".to_string(),
            input_gain_pct: 100.0,
            suppression_strength: 78.0,
            auto_gate: true,
            gate_threshold_db: -48.0,
            high_pass_hz: 80,
            voice_tone: "clarity".to_string(),
            de_esser: true,
            compressor: true,
            auto_level: true,
            far_field_rejection: default_far_field_rejection(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeEngineAudioConfig {
    pub noise_mode: String,
    pub echo_cancellation: bool,
    pub auto_gain_control: bool,
    pub input_gain_pct: f32,
    pub output_volume_pct: f32,
    pub siq_dsp: NativeSiqDspConfig,
    pub voice_quality: String,
    pub dtx_enabled: bool,
    pub packet_loss_recovery: bool,
}

impl Default for NativeEngineAudioConfig {
    fn default() -> Self {
        Self {
            noise_mode: "siq".to_string(),
            echo_cancellation: true,
            auto_gain_control: true,
            input_gain_pct: 100.0,
            output_volume_pct: 100.0,
            siq_dsp: NativeSiqDspConfig::default(),
            voice_quality: "balanced".to_string(),
            dtx_enabled: true,
            packet_loss_recovery: true,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeJoinRequest {
    pub url: String,
    pub token: String,
    #[allow(dead_code)]
    pub room_name: String,
    #[serde(default)]
    pub audio_input_id: String,
    #[serde(default)]
    pub audio_output_id: String,
    #[serde(default)]
    pub video_input_id: String,
    pub noise_mode: String,
    pub echo_cancellation: bool,
    pub auto_gain_control: bool,
    pub input_gain_pct: f32,
    pub output_volume_pct: f32,
    pub siq_dsp: NativeSiqDspConfig,
    pub voice_quality: String,
    pub dtx_enabled: bool,
    pub packet_loss_recovery: bool,
    #[serde(default)]
    pub start_muted: bool,
    #[serde(default)]
    pub deafened: bool,
    #[serde(default)]
    pub start_with_video: bool,
    #[serde(default)]
    pub user_volumes: HashMap<String, f32>,
}

impl NativeJoinRequest {
    pub fn to_audio_config(&self) -> NativeEngineAudioConfig {
        NativeEngineAudioConfig {
            noise_mode: self.noise_mode.clone(),
            echo_cancellation: self.echo_cancellation,
            auto_gain_control: self.auto_gain_control,
            input_gain_pct: self.input_gain_pct,
            output_volume_pct: self.output_volume_pct,
            siq_dsp: self.siq_dsp.clone(),
            voice_quality: self.voice_quality.clone(),
            dtx_enabled: self.dtx_enabled,
            packet_loss_recovery: self.packet_loss_recovery,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeJoinResponse {
    pub connect_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeParticipantState {
    pub identity: String,
    pub name: String,
    pub metadata: String,
    pub attributes: HashMap<String, String>,
    pub is_local: bool,
    pub is_speaking: bool,
    pub is_muted: bool,
    pub is_deafened: bool,
    pub is_camera_on: bool,
    pub is_screen_sharing: bool,
    pub has_mic_audio: bool,
    pub has_screen_audio: bool,
    pub camera_track_key: Option<String>,
    pub screen_track_key: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRoomSnapshot {
    pub connection_state: String,
    pub participants: Vec<NativeParticipantState>,
    pub is_muted: bool,
    pub is_deafened: bool,
    pub is_camera_on: bool,
    pub is_screen_sharing: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenSendStats {
    pub track_key: String,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeNetworkSample {
    pub screen_send: Option<ScreenSendStats>,
    pub ping_ms: Option<u64>,
    pub has_ice_ping: bool,
    pub packet_loss_pct: Option<f64>,
    pub transport: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CaptureSourceKind {
    Monitor,
    Window,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCaptureSource {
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCaptureSourcesSnapshot {
    pub monitors: Vec<NativeCaptureSource>,
    pub windows: Vec<NativeCaptureSource>,
    pub supports_per_app_audio: bool,
    pub supports_borderless_capture: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeScreenShareRequest {
    pub source_kind: CaptureSourceKind,
    pub source_handle: String,
    #[serde(default)]
    pub source_pid: Option<u32>,
    pub resolution: String,
    pub fps: u32,
    pub mode: String,
    pub codec: String,
    pub bitrate_mbps: u32,
    pub share_audio: bool,
    #[serde(default)]
    pub audio_mode: Option<String>,
    #[serde(default = "default_true")]
    pub hide_border: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTelemetry {
    pub input_db: f32,
    pub output_db: f32,
    pub noise_floor_db: f32,
    pub effective_threshold_db: f32,
    pub gate_open: bool,
    pub gain_reduction_db: f32,
    pub ai_noise_reduction_db: f32,
    pub bypassed: bool,
    pub engine: String,
    pub neural_state: String,
    pub latency_ms: f32,
    pub neural_load_pct: u32,
    pub underruns: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMicTestStartRequest {
    #[serde(default)]
    pub device_id: String,
    #[serde(default)]
    pub output_device_id: String,
    pub echo_cancellation: bool,
    pub auto_gain_control: bool,
    pub noise_mode: String,
    pub input_gain_pct: f32,
    pub siq_dsp: NativeSiqDspConfig,
    pub hear_myself: bool,
    pub raw_bypass: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMicTestUpdateRequest {
    pub input_gain_pct: Option<f32>,
    pub siq_dsp: Option<NativeSiqDspConfig>,
    pub hear_myself: Option<bool>,
    pub raw_bypass: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMicTestSample {
    pub telemetry: NativeTelemetry,
    pub waveform: Vec<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoStreamInfo {
    pub port: u16,
    pub token: String,
}
