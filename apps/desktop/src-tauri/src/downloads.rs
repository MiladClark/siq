//! Native file saving.
//!
//! WebView2 inside Tauri drops `<a download href="blob:…">` clicks silently, so
//! attachments never reached the disk. The page now hands the downloaded bytes
//! to this command (raw IPC body, no JSON copy), which writes them into the
//! user's Downloads folder under a free name and shows the file in Explorer.

use std::path::{Path, PathBuf};

use tauri::{ipc::InvokeBody, AppHandle, Manager};

const NAME_HEADER: &str = "x-siq-file-name";
const REVEAL_HEADER: &str = "x-siq-reveal";

fn percent_decode(raw: &str) -> String {
  let bytes = raw.as_bytes();
  let mut out = Vec::with_capacity(bytes.len());
  let mut i = 0;
  while i < bytes.len() {
    if bytes[i] == b'%' && i + 2 < bytes.len() {
      let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
      if let Some(v) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
        out.push(v);
        i += 3;
        continue;
      }
    }
    out.push(bytes[i]);
    i += 1;
  }
  String::from_utf8_lossy(&out).into_owned()
}

/// A Windows-safe file name: no path parts, reserved characters or trailing dots.
fn sanitize_file_name(raw: &str) -> String {
  let base = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
  let cleaned: String = base
    .chars()
    .map(|c| match c {
      '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
      c if c.is_control() => '_',
      c => c,
    })
    .collect();
  let trimmed = cleaned.trim().trim_end_matches(['.', ' ']).to_string();
  let stem = trimmed.split('.').next().unwrap_or("").to_ascii_uppercase();
  let reserved = matches!(
    stem.as_str(),
    "CON" | "PRN" | "AUX" | "NUL" | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7"
      | "COM8" | "COM9" | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8"
      | "LPT9"
  );
  if trimmed.is_empty() || reserved {
    format!("download{}", if trimmed.is_empty() { String::new() } else { format!("-{trimmed}") })
  } else {
    trimmed
  }
}

/// `name.ext`, then `name (1).ext`, `name (2).ext`, … — never overwrites.
fn free_path(dir: &Path, file_name: &str) -> PathBuf {
  let candidate = dir.join(file_name);
  if !candidate.exists() {
    return candidate;
  }
  let (stem, ext) = match file_name.rfind('.') {
    Some(idx) if idx > 0 => (&file_name[..idx], &file_name[idx..]),
    _ => (file_name, ""),
  };
  (1..10_000)
    .map(|n| dir.join(format!("{stem} ({n}){ext}")))
    .find(|p| !p.exists())
    .unwrap_or(candidate)
}

#[tauri::command]
pub async fn desktop_save_download(
  app: AppHandle,
  request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
  let InvokeBody::Raw(bytes) = request.body() else {
    return Err("Expected the file bytes.".into());
  };
  let headers = request.headers();
  let requested = headers
    .get(NAME_HEADER)
    .and_then(|v| v.to_str().ok())
    .map(percent_decode)
    .unwrap_or_else(|| "download".into());
  let reveal = headers
    .get(REVEAL_HEADER)
    .and_then(|v| v.to_str().ok())
    .map(|v| v != "0")
    .unwrap_or(true);

  let dir = app
    .path()
    .download_dir()
    .map_err(|_| "Could not find the Downloads folder.".to_string())?;
  tokio::fs::create_dir_all(&dir)
    .await
    .map_err(|_| "Could not open the Downloads folder.".to_string())?;

  let path = free_path(&dir, &sanitize_file_name(&requested));
  tokio::fs::write(&path, bytes)
    .await
    .map_err(|e| format!("Could not save the file: {e}"))?;

  if reveal {
    let _ = tauri_plugin_opener::reveal_item_in_dir(&path);
  }
  Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn decodes_percent_names() {
    assert_eq!(percent_decode("wav.rar"), "wav.rar");
    assert_eq!(percent_decode("a%20b.txt"), "a b.txt");
    assert_eq!(percent_decode("%D9%81%D8%A7%DB%8C%D9%84.zip"), "فایل.zip");
    assert_eq!(percent_decode("100%"), "100%");
  }

  #[test]
  fn sanitizes_names() {
    assert_eq!(sanitize_file_name("..\\..\\evil.exe"), "evil.exe");
    assert_eq!(sanitize_file_name("a:b?.txt"), "a_b_.txt");
    assert_eq!(sanitize_file_name("CON.txt"), "download-CON.txt");
    assert_eq!(sanitize_file_name("  "), "download");
    assert_eq!(sanitize_file_name("name. "), "name");
  }
}
