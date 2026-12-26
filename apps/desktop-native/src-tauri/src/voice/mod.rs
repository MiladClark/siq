pub mod audio_io;
pub mod camera;
pub mod devices;
pub mod df3;
pub mod dsp;
pub mod engine;
pub mod hw_encoder;
pub mod models;
pub mod rnnoise;
pub mod screen_share;
pub mod sources;
pub mod types;
pub mod video_stream;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use tauri::{AppHandle, State};

// Default 15.6 ms Windows ticks cause stalls in both the DF3 worker and the
// screen sender. Balance every successful request with a release on thread exit.
#[cfg(windows)]
#[link(name = "winmm")]
extern "system" {
    fn timeBeginPeriod(period: u32) -> u32;
    fn timeEndPeriod(period: u32) -> u32;
}

#[cfg(windows)]
struct HighResTimerGuard(bool);
#[cfg(windows)]
impl HighResTimerGuard {
    fn acquire() -> Self {
        Self(unsafe { timeBeginPeriod(1) } == 0)
    }
}
#[cfg(windows)]
impl Drop for HighResTimerGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { timeEndPeriod(1); }
        }
    }
}

use self::engine::NativeVoiceEngine;
use self::types::{
    NativeCaptureSourcesSnapshot, NativeDeviceInfo, NativeEngineAudioConfig, NativeJoinRequest,
    NativeJoinResponse, NativeMicTestStartRequest, NativeMicTestUpdateRequest,
    NativeScreenShareRequest, VideoStreamInfo,
};

#[tauri::command]
pub async fn native_voice_list_devices() -> Vec<NativeDeviceInfo> {
    tokio::task::spawn_blocking(devices::list_all_devices)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn native_voice_list_screen_sources() -> Result<NativeCaptureSourcesSnapshot, String> {
    tokio::task::spawn_blocking(sources::enumerate_sources)
        .await
        .map_err(|e| format!("Failed to enumerate screen sources: {e}"))?
}

#[tauri::command]
pub async fn native_voice_video_stream_info(
    engine: State<'_, NativeVoiceEngine>,
) -> Result<VideoStreamInfo, String> {
    engine.video_stream_info()
}

#[tauri::command]
pub async fn native_voice_join(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
    req: NativeJoinRequest,
) -> Result<NativeJoinResponse, String> {
    engine.join(app, req).await
}

#[tauri::command]
pub async fn native_voice_leave(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
) -> Result<(), String> {
    engine.leave(app).await;
    Ok(())
}

#[tauri::command]
pub async fn native_voice_set_muted(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
    muted: bool,
) -> Result<(), String> {
    engine.set_muted(app, muted).await;
    Ok(())
}

#[tauri::command]
pub async fn native_voice_set_deafened(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
    deafened: bool,
) -> Result<(), String> {
    engine.set_deafened(app, deafened).await;
    Ok(())
}

#[tauri::command]
pub async fn native_voice_set_audio_input(
    engine: State<'_, NativeVoiceEngine>,
    device_id: String,
) -> Result<bool, String> {
    Ok(engine.set_audio_input(device_id).await)
}

#[tauri::command]
pub async fn native_voice_set_audio_output(
    engine: State<'_, NativeVoiceEngine>,
    device_id: String,
) -> Result<bool, String> {
    Ok(engine.set_audio_output(device_id).await)
}

#[tauri::command]
pub async fn native_voice_set_video_input(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
    device_id: String,
) -> Result<bool, String> {
    Ok(engine.set_video_input(app, device_id).await)
}

#[tauri::command]
pub async fn native_voice_update_audio_config(
    engine: State<'_, NativeVoiceEngine>,
    config: NativeEngineAudioConfig,
) -> Result<(), String> {
    engine.update_audio_config(config).await;
    Ok(())
}

#[tauri::command]
pub async fn native_voice_publish_data(
    engine: State<'_, NativeVoiceEngine>,
    payload: String,
    reliable: bool,
    destination: Option<String>,
) -> Result<(), String> {
    engine.publish_data(payload, reliable, destination).await
}

#[tauri::command]
pub fn native_voice_play_soundboard(
    engine: State<'_, NativeVoiceEngine>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw PCM audio bytes.".into());
    };
    let gain = request
        .headers()
        .get("x-siq-gain")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<f32>().ok())
        .unwrap_or(1.0)
        .clamp(0.0, 2.0);
    engine.play_soundboard_pcm16_24k(bytes, gain);
    Ok(())
}

#[tauri::command]
pub async fn native_voice_set_volumes(
    engine: State<'_, NativeVoiceEngine>,
    volumes: HashMap<String, f32>,
    output_volume_pct: f32,
) -> Result<(), String> {
    engine.set_volumes(volumes, output_volume_pct).await;
    Ok(())
}

#[tauri::command]
pub async fn native_voice_set_watch_targets(
    engine: State<'_, NativeVoiceEngine>,
    watch_identity: Option<String>,
) -> Result<(), String> {
    engine.set_watch_targets(watch_identity).await;
    Ok(())
}

#[tauri::command]
pub async fn native_voice_start_screen_share(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
    req: NativeScreenShareRequest,
) -> Result<bool, String> {
    engine.start_screen_share(app, req).await
}

#[tauri::command]
pub async fn native_voice_stop_screen_share(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
) -> Result<(), String> {
    engine.stop_screen_share(app).await;
    Ok(())
}

#[tauri::command]
pub async fn native_voice_set_camera(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
    enabled: bool,
    device_id: String,
) -> Result<bool, String> {
    engine.set_camera(app, enabled, device_id).await
}

#[tauri::command]
pub async fn native_voice_start_mic_test(
    app: AppHandle,
    engine: State<'_, NativeVoiceEngine>,
    req: NativeMicTestStartRequest,
) -> Result<(), String> {
    engine.start_mic_test(app, req).await
}

#[tauri::command]
pub async fn native_voice_update_mic_test(
    engine: State<'_, NativeVoiceEngine>,
    req: NativeMicTestUpdateRequest,
) -> Result<(), String> {
    engine.update_mic_test(req).await;
    Ok(())
}

#[tauri::command]
pub async fn native_voice_stop_mic_test(
    engine: State<'_, NativeVoiceEngine>,
) -> Result<(), String> {
    engine.stop_mic_test().await;
    Ok(())
}
