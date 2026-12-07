//! Hides WebView2's own "<host> is sharing a window · Stop sharing · Hide" bar.
//!
//! WebView2 has no setting for that bar, and `ScreenCaptureStarting` can only
//! allow or cancel a capture. So when a capture starts we watch for the bar's
//! window and hide it. The match is deliberately strict: the window must belong
//! to this WebView2 browser process, be visible, be no taller than a bar, and
//! carry the app's host in its title. If nothing matches (an older runtime, a
//! different title) the bar simply stays — nothing else is touched. siq shows its
//! own LIVE state and Stop control, so the bar is not needed.

use std::sync::{
  atomic::{AtomicU64, Ordering},
  Arc,
};
use std::time::{Duration, Instant};

use tauri::WebviewWindow;
use webview2_com::{Microsoft::Web::WebView2::Win32::ICoreWebView2_27, ScreenCaptureStartingEventHandler};
use windows::core::{Interface, BOOL};
use windows::Win32::Foundation::{HWND, LPARAM, RECT};
use windows::Win32::UI::WindowsAndMessaging::{
  EnumWindows, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
  ShowWindowAsync, SW_HIDE,
};

/// physical pixels; the bar is ~40 px tall at 100 % and stays under this at 300 %
const MAX_BAR_HEIGHT: i32 = 240;
const POLL_EVERY: Duration = Duration::from_millis(150);
/// the source picker stays open in between, so keep looking for a while
const GIVE_UP_AFTER: Duration = Duration::from_secs(120);

struct Search {
  pid: u32,
  host: String,
  found: Vec<HWND>,
}

fn is_share_bar(title: &str, height: i32, host: &str) -> bool {
  !host.is_empty() && height > 0 && height <= MAX_BAR_HEIGHT && title.contains(host)
}

unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> BOOL {
  let search = &mut *(lparam.0 as *mut Search);
  let mut pid = 0u32;
  GetWindowThreadProcessId(hwnd, Some(&mut pid));
  if pid != search.pid || !IsWindowVisible(hwnd).as_bool() {
    return BOOL(1);
  }
  let mut rect = RECT::default();
  if GetWindowRect(hwnd, &mut rect).is_err() {
    return BOOL(1);
  }
  let mut buf = [0u16; 512];
  let len = GetWindowTextW(hwnd, &mut buf);
  if len <= 0 {
    return BOOL(1);
  }
  let title = String::from_utf16_lossy(&buf[..len as usize]);
  if is_share_bar(&title, rect.bottom - rect.top, &search.host) {
    search.found.push(hwnd);
  }
  BOOL(1)
}

fn hide_bars(pid: u32, host: &str) -> bool {
  let mut search = Search { pid, host: host.to_string(), found: Vec::new() };
  unsafe {
    let _ = EnumWindows(Some(visit), LPARAM(&mut search as *mut Search as isize));
    for hwnd in &search.found {
      // async: a busy browser process must never stall this thread
      let _ = ShowWindowAsync(*hwnd, SW_HIDE);
    }
  }
  !search.found.is_empty()
}

/// Registers the watcher on the main window. `host` is the page's host, e.g. `tauri.localhost`.
pub fn hide_on_capture(window: &WebviewWindow, host: String) {
  let generation = Arc::new(AtomicU64::new(0));
  let result = window.with_webview(move |webview| {
    let added = unsafe {
      webview.controller().CoreWebView2().and_then(|core| {
        let mut pid = 0u32;
        core.BrowserProcessId(&mut pid)?;
        let core = core.cast::<ICoreWebView2_27>()?;
        let generation = generation.clone();
        let host = host.clone();
        let handler = ScreenCaptureStartingEventHandler::create(Box::new(move |_, _| {
          let my_gen = generation.fetch_add(1, Ordering::SeqCst) + 1;
          let generation = generation.clone();
          let host = host.clone();
          std::thread::spawn(move || {
            let started = Instant::now();
            let mut hidden_any = false;
            while started.elapsed() < GIVE_UP_AFTER {
              // a newer capture supersedes this watch
              if generation.load(Ordering::SeqCst) != my_gen {
                return;
              }
              if hide_bars(pid, &host) {
                hidden_any = true;
                // the bar can be re-created when the source changes: keep a short tail
                std::thread::sleep(Duration::from_millis(600));
                if !hide_bars(pid, &host) {
                  return;
                }
              }
              std::thread::sleep(POLL_EVERY);
            }
            if !hidden_any {
              eprintln!("[share-bar] no sharing bar found for {host}; it stays visible");
            }
          });
          Ok(())
        }));
        let mut token = 0i64;
        core.add_ScreenCaptureStarting(&handler, &mut token)
      })
    };
    if let Err(err) = added {
      eprintln!("[share-bar] the sharing bar stays: {err}");
    }
  });
  if let Err(err) = result {
    eprintln!("[share-bar] could not reach the webview: {err}");
  }
}

#[cfg(test)]
mod tests {
  use super::is_share_bar;

  #[test]
  fn matches_only_short_windows_with_the_host() {
    assert!(is_share_bar("tauri.localhost is sharing a window.", 40, "tauri.localhost"));
    assert!(is_share_bar("tauri.localhost deelt een venster.", 52, "tauri.localhost"));
    assert!(!is_share_bar("Choose what to share with tauri.localhost", 520, "tauri.localhost"));
    assert!(!is_share_bar("siq — Lounge", 40, "tauri.localhost"));
    assert!(!is_share_bar("anything", 40, ""));
  }
}
