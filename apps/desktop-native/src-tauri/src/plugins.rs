//! Native desktop plugin manager.
//!
//! Downloads verified plugin bundles from the configured Siqord server into
//! `<app_data_dir>/plugins/<plugin_id>/` and deletes the entire plugin directory
//! cleanly on uninstall.

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPluginInfo {
  pub id: String,
  pub name: String,
  pub version: String,
  pub installed_at: String,
  pub size_bytes: u64,
  pub install_dir: String,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub kind: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub runtime: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallPluginResult {
  pub ok: bool,
  pub removed_dir: Option<String>,
}

fn validate_plugin_id(id: &str) -> Result<String, String> {
  let trimmed = id.trim();
  let valid_len = (2..=48).contains(&trimmed.len());
  let valid_chars = trimmed
    .chars()
    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
  if !valid_len || !valid_chars || trimmed.starts_with('-') || trimmed.ends_with('-') {
    return Err("Invalid plugin id.".into());
  }
  Ok(trimmed.to_string())
}

fn plugins_root(app: &AppHandle) -> Result<PathBuf, String> {
  let base = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("Could not resolve app data directory: {e}"))?;
  Ok(base.join("plugins"))
}

fn dir_size_bytes(path: &PathBuf) -> u64 {
  let mut total = 0u64;
  if let Ok(entries) = fs::read_dir(path) {
    for entry in entries.flatten() {
      let p = entry.path();
      if p.is_dir() {
        total = total.saturating_add(dir_size_bytes(&p));
      } else if let Ok(meta) = entry.metadata() {
        total = total.saturating_add(meta.len());
      }
    }
  }
  total
}

fn now_iso_approx() -> String {
  let secs = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_secs())
    .unwrap_or(0);
  secs.to_string()
}

#[tauri::command]
pub fn desktop_list_plugins(app: AppHandle) -> Result<Vec<InstalledPluginInfo>, String> {
  let root = plugins_root(&app)?;
  if !root.exists() {
    return Ok(Vec::new());
  }

  let mut out = Vec::new();
  let entries = fs::read_dir(&root).map_err(|e| format!("Failed reading plugins folder: {e}"))?;
  for entry in entries.flatten() {
    let dir = entry.path();
    if !dir.is_dir() {
      continue;
    }
    let manifest_path = dir.join("manifest.json");
    if !manifest_path.exists() {
      continue;
    }
    let Ok(raw) = fs::read_to_string(&manifest_path) else {
      continue;
    };
    let Ok(mut info) = serde_json::from_str::<InstalledPluginInfo>(&raw) else {
      continue;
    };
    info.size_bytes = dir_size_bytes(&dir);
    info.install_dir = dir.to_string_lossy().to_string();
    out.push(info);
  }
  out.sort_by(|a, b| a.name.cmp(&b.name));
  Ok(out)
}

#[tauri::command]
pub async fn desktop_install_plugin(
  app: AppHandle,
  origin: String,
  plugin_id: String,
) -> Result<InstalledPluginInfo, String> {
  let id = validate_plugin_id(&plugin_id)?;
  let parsed_origin = url::Url::parse(origin.trim()).map_err(|_| "Invalid server origin.")?;
  let is_local = matches!(parsed_origin.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
  if parsed_origin.scheme() != "https" && !(parsed_origin.scheme() == "http" && is_local) {
    return Err("Plugin server origin must use HTTPS.".into());
  }

  let bundle_url = parsed_origin
    .join(&format!("/api/plugins/{id}/bundle"))
    .map_err(|_| "Invalid plugin bundle URL.")?;

  let client = reqwest::Client::builder()
    .timeout(std::time::Duration::from_secs(20))
    .user_agent("siqord-desktop-plugins/1.0")
    .build()
    .map_err(|e| format!("HTTP client error: {e}"))?;

  let resp = client
    .get(bundle_url)
    .send()
    .await
    .map_err(|e| format!("Failed downloading plugin bundle: {e}"))?;

  if !resp.status().is_success() {
    return Err(format!("Server returned HTTP {} for plugin '{id}'.", resp.status()));
  }

  let expected_sha = resp
    .headers()
    .get("x-plugin-sha256")
    .and_then(|v| v.to_str().ok())
    .map(|s| s.trim().to_ascii_lowercase());

  let bytes = resp
    .bytes()
    .await
    .map_err(|e| format!("Failed reading plugin bundle bytes: {e}"))?;

  let digest = Sha256::digest(&bytes);
  let actual_sha: String = digest.iter().map(|b| format!("{b:02x}")).collect();
  if let Some(expected) = expected_sha {
    if !expected.is_empty() && expected != actual_sha {
      return Err("Plugin checksum verification failed.".into());
    }
  }

  let parsed: serde_json::Value =
    serde_json::from_slice(&bytes).map_err(|_| "Plugin bundle is not valid JSON.")?;
  let name = parsed
    .get("name")
    .and_then(|v| v.as_str())
    .unwrap_or(&id)
    .to_string();
  let version = parsed
    .get("version")
    .and_then(|v| v.as_str())
    .unwrap_or("1.0.0")
    .to_string();
  let kind = parsed
    .get("kind")
    .and_then(|v| v.as_str())
    .map(|s| s.to_string());
  let runtime = parsed.get("runtime").cloned();

  let root = plugins_root(&app)?;
  fs::create_dir_all(&root).map_err(|e| format!("Could not create plugins folder: {e}"))?;

  let target_dir = root.join(&id);
  let staging_dir = root.join(format!(".staging-{id}"));
  if staging_dir.exists() {
    let _ = fs::remove_dir_all(&staging_dir);
  }
  fs::create_dir_all(&staging_dir).map_err(|e| format!("Could not create staging folder: {e}"))?;

  let bundle_path = staging_dir.join("bundle.json");
  fs::write(&bundle_path, &bytes).map_err(|e| format!("Failed writing plugin bundle: {e}"))?;

  let info = InstalledPluginInfo {
    id: id.clone(),
    name,
    version,
    installed_at: now_iso_approx(),
    size_bytes: bytes.len() as u64,
    install_dir: target_dir.to_string_lossy().to_string(),
    kind,
    runtime,
  };

  let manifest_json = serde_json::to_string_pretty(&info)
    .map_err(|e| format!("Failed serializing plugin manifest: {e}"))?;
  fs::write(staging_dir.join("manifest.json"), manifest_json.as_bytes())
    .map_err(|e| format!("Failed writing plugin manifest: {e}"))?;

  if target_dir.exists() {
    fs::remove_dir_all(&target_dir)
      .map_err(|e| format!("Failed replacing existing plugin folder: {e}"))?;
  }
  fs::rename(&staging_dir, &target_dir)
    .map_err(|e| format!("Failed activating plugin folder: {e}"))?;

  let mut final_info = info;
  final_info.size_bytes = dir_size_bytes(&target_dir);
  Ok(final_info)
}

#[tauri::command]
pub fn desktop_uninstall_plugin(
  app: AppHandle,
  plugin_id: String,
) -> Result<UninstallPluginResult, String> {
  let id = validate_plugin_id(&plugin_id)?;
  let root = plugins_root(&app)?;
  let target_dir = root.join(&id);
  let staging_dir = root.join(format!(".staging-{id}"));

  let mut removed = None;
  if target_dir.exists() {
    fs::remove_dir_all(&target_dir)
      .map_err(|e| format!("Failed deleting plugin directory: {e}"))?;
    removed = Some(target_dir.to_string_lossy().to_string());
  }
  if staging_dir.exists() {
    let _ = fs::remove_dir_all(&staging_dir);
  }

  Ok(UninstallPluginResult {
    ok: true,
    removed_dir: removed,
  })
}
