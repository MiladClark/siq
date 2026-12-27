//! Clear legacy disk caches when the cosmetics plugin is uninstalled.
//! The renderer now loads visible assets directly through CosmeticImage.

use std::fs;
use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearCosmeticsCacheResult {
  pub removed_count: u64,
  pub removed_bytes: u64,
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let base = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("Could not resolve app data directory: {e}"))?;
  Ok(base.join("plugins").join("cosmetics-pack").join("cache"))
}

#[tauri::command]
pub fn desktop_clear_cosmetic_cache(app: AppHandle) -> Result<ClearCosmeticsCacheResult, String> {
  let root = cache_dir(&app)?;
  if !root.exists() {
    return Ok(ClearCosmeticsCacheResult {
      removed_count: 0,
      removed_bytes: 0,
    });
  }
  let mut removed_count = 0u64;
  let mut removed_bytes = 0u64;
  for category in ["avatar-decorations", "profile-effects"] {
    let dir = root.join(category);
    if let Ok(entries) = fs::read_dir(&dir) {
      for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
          if let Ok(meta) = entry.metadata() {
            removed_bytes = removed_bytes.saturating_add(meta.len());
          }
          if fs::remove_file(&p).is_ok() {
            removed_count += 1;
          }
        }
      }
    }
  }
  Ok(ClearCosmeticsCacheResult {
    removed_count,
    removed_bytes,
  })
}
