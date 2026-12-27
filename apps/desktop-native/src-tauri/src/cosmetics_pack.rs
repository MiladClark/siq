//! On-demand cache for the `cosmetics-pack` plugin (avatar decorations & profile effects).
//!
//! Files are NEVER bundled inside the desktop installer (~66 MB saved). Instead, they are
//! fetched from the server only when requested and stored inside
//! `<app_data_dir>/plugins/cosmetics-pack/cache/`, so uninstalling the plugin deletes
//! every cached file cleanly.

use std::fs;
use std::path::PathBuf;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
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

fn is_installed(cache: &std::path::Path) -> bool {
  cache.parent()
    .and_then(|dir| fs::read(dir.join("manifest.json")).ok())
    .and_then(|raw| serde_json::from_slice::<crate::plugins::InstalledPluginInfo>(&raw).ok())
    .is_some_and(|info| info.id == "cosmetics-pack")
}

fn validate_rel_path(raw: &str) -> Result<(String, String), String> {
  let trimmed = raw
    .trim()
    .trim_start_matches('/')
    .trim_start_matches("cosmetics/");
  let parts: Vec<&str> = trimmed.split('/').collect();
  if parts.len() != 2 {
    return Err("Invalid cosmetics asset path.".into());
  }
  let category = parts[0];
  let file = parts[1];
  if category != "avatar-decorations" && category != "profile-effects" {
    return Err("Invalid cosmetics category.".into());
  }
  let valid_file = !file.is_empty()
    && file.len() <= 128
    && !file.contains("..")
    && file
      .chars()
      .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
  if !valid_file {
    return Err("Invalid cosmetics file name.".into());
  }
  Ok((category.to_string(), file.to_string()))
}

fn mime_for_file(file: &str) -> &'static str {
  let lower = file.to_ascii_lowercase();
  if lower.ends_with(".webp") {
    "image/webp"
  } else if lower.ends_with(".png") {
    "image/png"
  } else if lower.ends_with(".gif") {
    "image/gif"
  } else if lower.ends_with(".svg") {
    "image/svg+xml"
  } else {
    "application/octet-stream"
  }
}

#[tauri::command]
pub async fn desktop_get_cosmetic_asset(
  app: AppHandle,
  origin: String,
  asset_path: String,
) -> Result<Option<String>, String> {
  let (category, file) = validate_rel_path(&asset_path)?;
  let root = cache_dir(&app)?;
  if !is_installed(&root) {
    return Ok(None);
  }
  let local = root.join(&category).join(&file);

  if local.exists() {
    if let Ok(bytes) = fs::read(&local) {
      if !bytes.is_empty() {
        let mime = mime_for_file(&file);
        return Ok(Some(format!("data:{mime};base64,{}", BASE64.encode(&bytes))));
      }
    }
  }

  let parsed_origin = url::Url::parse(origin.trim()).map_err(|_| "Invalid server origin.")?;
  let is_local = matches!(parsed_origin.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
  if parsed_origin.scheme() != "https" && !(parsed_origin.scheme() == "http" && is_local) {
    return Err("Cosmetics server origin must use HTTPS.".into());
  }

  let remote = parsed_origin
    .join(&format!("/api/plugins/cosmetics-pack/assets/{category}/{file}"))
    .map_err(|_| "Invalid cosmetics asset URL.")?;

  let client = reqwest::Client::builder()
    .timeout(std::time::Duration::from_secs(12))
    .user_agent("siqord-cosmetics-pack/1.0")
    .build()
    .map_err(|e| format!("HTTP client error: {e}"))?;

  let Ok(resp) = client.get(remote).send().await else {
    return Ok(None);
  };
  if !resp.status().is_success() {
    return Ok(None);
  }
  let Ok(bytes) = resp.bytes().await else {
    return Ok(None);
  };
  // Guardrail: max 4 MB per animated decoration/effect.
  if !is_installed(&root) || bytes.is_empty() || bytes.len() > 4 * 1024 * 1024 {
    return Ok(None);
  }

  if let Some(parent) = local.parent() {
    let _ = fs::create_dir_all(parent);
  }
  let _ = fs::write(&local, &bytes);

  let mime = mime_for_file(&file);
  Ok(Some(format!("data:{mime};base64,{}", BASE64.encode(&bytes))))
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
