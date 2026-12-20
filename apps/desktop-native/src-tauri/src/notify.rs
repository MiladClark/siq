//! Native Windows toast notifications.
//!
//! WebView2 has no usable web-notification path for an unpackaged app, so the
//! page asks the native side to show a toast while the window is hidden or not
//! focused. A portable exe has no Start-menu shortcut, so the toast identity
//! (AUMID) is registered under HKCU\Software\Classes\AppUserModelId with the app
//! name and icon, the way unpackaged apps are expected to do it.
//!
//! The toast itself is silent: the page already plays siqord's own sound.
//! Clicking it brings the window back and tells the page which chat to open.

use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};

use tauri::{AppHandle, Emitter, Manager, UserAttentionType};
use windows::core::{HSTRING, PCWSTR};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

const AUMID: &str = "siqord.desktop";
const ICON_PNG: &[u8] = include_bytes!("../icons/128x128.png");
/// toasts stay referenced while they can still be clicked
const KEEP_RECENT: usize = 12;

static REGISTERED: OnceLock<bool> = OnceLock::new();
static RECENT: Mutex<VecDeque<ToastNotification>> = Mutex::new(VecDeque::new());
static PENDING_ROUTE: Mutex<Option<String>> = Mutex::new(None);

fn wide(s: &str) -> Vec<u16> {
  s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn set_value(key: &str, name: &str, value: &str) -> bool {
  let key_w = wide(key);
  let name_w = wide(name);
  let data = wide(value);
  let err = unsafe {
    RegSetKeyValueW(
      HKEY_CURRENT_USER,
      PCWSTR(key_w.as_ptr()),
      PCWSTR(name_w.as_ptr()),
      REG_SZ.0,
      Some(data.as_ptr().cast()),
      (data.len() * 2) as u32,
    )
  };
  err.is_ok()
}

/// Registers the toast identity once per run (cheap, idempotent).
fn ensure_registered(app: &AppHandle) -> bool {
  *REGISTERED.get_or_init(|| {
    let icon = app
      .path()
      .app_local_data_dir()
      .ok()
      .and_then(|dir| {
        std::fs::create_dir_all(&dir).ok()?;
        let path = dir.join("notification-icon.png");
        let current = std::fs::read(&path).ok();
        if current.as_deref() != Some(ICON_PNG) {
          std::fs::write(&path, ICON_PNG).ok()?;
        }
        Some(path.to_string_lossy().into_owned())
      });

    let key = format!("Software\\Classes\\AppUserModelId\\{AUMID}");
    let mut ok = set_value(&key, "DisplayName", "siqord");
    if let Some(icon) = icon {
      ok &= set_value(&key, "IconUri", &icon);
    }
    ok
  })
}

fn escape_xml(text: &str) -> String {
  let mut out = String::with_capacity(text.len());
  for ch in text.chars() {
    match ch {
      '&' => out.push_str("&amp;"),
      '<' => out.push_str("&lt;"),
      '>' => out.push_str("&gt;"),
      '"' => out.push_str("&quot;"),
      '\'' => out.push_str("&apos;"),
      c if (c as u32) < 0x20 && c != '\n' && c != '\t' => out.push(' '),
      c => out.push(c),
    }
  }
  out
}

fn clip(text: &str, max: usize) -> String {
  let clean = text.trim();
  if clean.chars().count() <= max {
    return clean.to_string();
  }
  let mut cut: String = clean.chars().take(max).collect();
  cut.push('…');
  cut
}

fn show_toast(app: &AppHandle, title: &str, body: &str, tag: Option<&str>, route: Option<String>) -> windows::core::Result<()> {
  let xml = format!(
    "<toast><visual><binding template=\"ToastGeneric\"><text hint-maxLines=\"1\">{}</text><text>{}</text></binding></visual><audio silent=\"true\"/></toast>",
    escape_xml(&clip(title, 120)),
    escape_xml(&clip(body, 300)),
  );
  let doc = XmlDocument::new()?;
  doc.LoadXml(&HSTRING::from(xml))?;

  let toast = ToastNotification::CreateToastNotification(&doc)?;
  if let Some(tag) = tag.filter(|t| !t.is_empty()) {
    // a newer toast for the same chat replaces the older one
    let tag: String = tag.chars().take(64).collect();
    toast.SetTag(&HSTRING::from(tag))?;
    toast.SetGroup(&HSTRING::from("siqord"))?;
  }

  let handle = app.clone();
  toast.Activated(&TypedEventHandler::new(move |_, _| {
    let route_val = route.clone().unwrap_or_default();
    if !route_val.is_empty() {
      if let Ok(mut guard) = PENDING_ROUTE.lock() {
        *guard = Some(route_val.clone());
      }
    }
    crate::reveal_main_window(&handle);
    let _ = handle.emit("siq://notification-activated", route_val);
    Ok(())
  }))?;

  ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(AUMID))?.Show(&toast)?;

  if let Ok(mut recent) = RECENT.lock() {
    recent.push_back(toast);
    while recent.len() > KEEP_RECENT {
      recent.pop_front();
    }
  }
  Ok(())
}

pub fn show_system_toast(
  app: &AppHandle,
  title: &str,
  body: &str,
  tag: Option<&str>,
  route: Option<String>,
) -> Result<(), String> {
  if let Some(window) = app.get_webview_window("main") {
    if !window.is_focused().unwrap_or(false) {
      let _ = window.request_user_attention(Some(UserAttentionType::Informational));
    }
  }

  if !ensure_registered(app) {
    return Err("Could not register the notification identity.".into());
  }
  show_toast(app, title, body, tag, route).map_err(|e| e.message().to_string())
}

#[tauri::command]
pub fn desktop_take_pending_route() -> Option<String> {
  PENDING_ROUTE.lock().ok().and_then(|mut guard| guard.take())
}

/// Shows a Windows toast and flashes the taskbar button. The page calls this
/// only while the window is hidden or in the background.
#[tauri::command]
pub fn desktop_notify(
  app: AppHandle,
  title: String,
  body: String,
  tag: Option<String>,
  route: Option<String>,
) -> Result<(), String> {
  show_system_toast(&app, &title, &body, tag.as_deref(), route)
}
