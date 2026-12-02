mod audio;
mod publisher;
mod sources;
mod types;
mod video;

use tauri::{AppHandle, State};

pub use publisher::NativeScreenShareManager;
pub use types::{
    CaptureSourcesSnapshot, NativeScreenShareStatus, StartNativeScreenShareRequest,
    UpdateNativeScreenShareRequest,
};

#[tauri::command]
pub async fn desktop_list_capture_sources() -> Result<CaptureSourcesSnapshot, String> {
    tokio::task::spawn_blocking(sources::enumerate_sources)
        .await
        .map_err(|e| format!("Capture source enumeration worker failed: {e}"))?
}

#[tauri::command]
pub async fn desktop_start_native_screen_share(
    app: AppHandle,
    manager: State<'_, NativeScreenShareManager>,
    request: StartNativeScreenShareRequest,
) -> Result<NativeScreenShareStatus, String> {
    manager.start(app, request).await
}

#[tauri::command]
pub async fn desktop_update_native_screen_share(
    app: AppHandle,
    manager: State<'_, NativeScreenShareManager>,
    request: UpdateNativeScreenShareRequest,
) -> Result<NativeScreenShareStatus, String> {
    manager.update(app, request).await
}

#[tauri::command]
pub async fn desktop_stop_native_screen_share(
    app: AppHandle,
    manager: State<'_, NativeScreenShareManager>,
) -> Result<(), String> {
    manager.stop(app).await;
    Ok(())
}

#[tauri::command]
pub async fn desktop_get_native_screen_share_status(
    manager: State<'_, NativeScreenShareManager>,
) -> Result<NativeScreenShareStatus, String> {
    Ok(manager.get_status().await)
}
