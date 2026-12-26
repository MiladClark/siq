//! Discord-style local game detection and on-demand thumbnail caching.
//!
//! - Reads the detectable game list from `<app_data_dir>/plugins/game-activity/bundle.json`.
//! - Scans running Windows process names strictly locally (never sent to the server).
//! - Downloads tiny game thumbnails ONLY when a game is detected or displayed, storing
//!   them under `<app_data_dir>/plugins/game-activity/icons/` so uninstalling the plugin
//!   removes all cached images cleanly.

use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GameEntry {
  id: String,
  name: String,
  #[serde(default)]
  executables: Vec<String>,
  #[serde(default = "default_icon_version")]
  icon_version: u32,
}

fn default_icon_version() -> u32 {
  1
}

#[derive(Debug, Clone, Deserialize)]
struct PluginBundle {
  #[serde(default)]
  games: Vec<GameEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedGame {
  pub game_id: String,
  pub game_name: String,
  pub icon_version: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearIconsResult {
  pub removed_count: u64,
  pub removed_bytes: u64,
}

fn validate_game_id(id: &str) -> Result<String, String> {
  let clean = id.trim().to_ascii_lowercase();
  let valid_len = (1..=48).contains(&clean.len());
  let valid_chars = clean
    .chars()
    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
  if !valid_len || !valid_chars || clean.starts_with('-') || clean.ends_with('-') {
    return Err("Invalid game id.".into());
  }
  Ok(clean)
}

fn plugin_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let base = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("Could not resolve app data directory: {e}"))?;
  Ok(base.join("plugins").join("game-activity"))
}

fn icons_dir(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(plugin_dir(app)?.join("icons"))
}

#[cfg(windows)]
fn running_process_names() -> HashSet<String> {
  use windows::Win32::Foundation::CloseHandle;
  use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
  };

  let mut names = HashSet::new();
  unsafe {
    let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
      return names;
    };
    let mut entry = PROCESSENTRY32W::default();
    entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
    if Process32FirstW(snapshot, &mut entry).is_ok() {
      loop {
        let len = entry
          .szExeFile
          .iter()
          .position(|&c| c == 0)
          .unwrap_or(entry.szExeFile.len());
        let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
        if !name.is_empty() {
          names.insert(name);
        }
        if Process32NextW(snapshot, &mut entry).is_err() {
          break;
        }
      }
    }
    let _ = CloseHandle(snapshot);
  }
  names
}

#[cfg(not(windows))]
fn running_process_names() -> HashSet<String> {
  HashSet::new()
}

fn load_catalog(app: &AppHandle) -> Option<Vec<GameEntry>> {
  let path = plugin_dir(app).ok()?.join("bundle.json");
  let raw = fs::read_to_string(path).ok()?;
  let parsed: PluginBundle = serde_json::from_str(&raw).ok()?;
  Some(parsed.games)
}

#[tauri::command]
pub fn desktop_detect_game(app: AppHandle) -> Result<Option<DetectedGame>, String> {
  let Some(games) = load_catalog(&app) else {
    return Ok(None);
  };
  let processes = running_process_names();
  if processes.is_empty() {
    return Ok(None);
  }

  for game in games {
    if game
      .executables
      .iter()
      .any(|exe| processes.contains(&exe.trim().to_ascii_lowercase()))
    {
      return Ok(Some(DetectedGame {
        game_id: game.id,
        game_name: game.name,
        icon_version: game.icon_version,
      }));
    }
  }
  Ok(None)
}

fn bytes_to_data_url(ext: &str, bytes: &[u8]) -> String {
  let mime = match ext {
    "webp" => "image/webp",
    "png" => "image/png",
    _ => "image/svg+xml",
  };
  format!("data:{mime};base64,{}", BASE64.encode(bytes))
}

#[tauri::command]
pub async fn desktop_get_game_icon(
  app: AppHandle,
  origin: String,
  game_id: String,
) -> Result<Option<String>, String> {
  let id = validate_game_id(&game_id)?;
  let dir = icons_dir(&app)?;

  // 1. Serve immediately from local plugin cache if already downloaded.
  for ext in ["webp", "png", "svg"] {
    let candidate = dir.join(format!("{id}.{ext}"));
    if candidate.exists() {
      if let Ok(bytes) = fs::read(&candidate) {
        if !bytes.is_empty() {
          return Ok(Some(bytes_to_data_url(ext, &bytes)));
        }
      }
    }
  }

  // 2. Otherwise download on demand from the Siqord server.
  let parsed_origin = url::Url::parse(origin.trim()).map_err(|_| "Invalid server origin.")?;
  let is_local = matches!(parsed_origin.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
  if parsed_origin.scheme() != "https" && !(parsed_origin.scheme() == "http" && is_local) {
    return Err("Icon server origin must use HTTPS.".into());
  }

  let icon_url = parsed_origin
    .join(&format!("/api/plugins/game-activity/icons/{id}"))
    .map_err(|_| "Invalid icon URL.")?;

  let client = reqwest::Client::builder()
    .timeout(std::time::Duration::from_secs(10))
    .user_agent("siqord-game-activity/1.0")
    .build()
    .map_err(|e| format!("HTTP client error: {e}"))?;

  let Ok(resp) = client.get(icon_url).send().await else {
    return Ok(None);
  };
  if !resp.status().is_success() {
    return Ok(None);
  }

  let content_type = resp
    .headers()
    .get(reqwest::header::CONTENT_TYPE)
    .and_then(|v| v.to_str().ok())
    .unwrap_or("")
    .to_ascii_lowercase();

  let ext = if content_type.contains("webp") {
    "webp"
  } else if content_type.contains("png") {
    "png"
  } else if content_type.contains("svg") {
    "svg"
  } else {
    return Ok(None);
  };

  let Ok(bytes) = resp.bytes().await else {
    return Ok(None);
  };
  // Guardrail: keep thumbnails tiny (<= 256 KB).
  if bytes.is_empty() || bytes.len() > 262_144 {
    return Ok(None);
  }

  let _ = fs::create_dir_all(&dir);
  let target = dir.join(format!("{id}.{ext}"));
  let _ = fs::write(&target, &bytes);

  Ok(Some(bytes_to_data_url(ext, &bytes)))
}

#[tauri::command]
pub fn desktop_clear_game_icons(app: AppHandle) -> Result<ClearIconsResult, String> {
  let dir = icons_dir(&app)?;
  if !dir.exists() {
    return Ok(ClearIconsResult {
      removed_count: 0,
      removed_bytes: 0,
    });
  }
  let mut removed_count = 0u64;
  let mut removed_bytes = 0u64;
  if let Ok(entries) = fs::read_dir(&dir) {
    for entry in entries.flatten() {
      let path = entry.path();
      if path.is_file() {
        if let Ok(meta) = entry.metadata() {
          removed_bytes = removed_bytes.saturating_add(meta.len());
        }
        if fs::remove_file(&path).is_ok() {
          removed_count += 1;
        }
      }
    }
  }
  Ok(ClearIconsResult {
    removed_count,
    removed_bytes,
  })
}
