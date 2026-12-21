//! Windows memory management helpers for keeping WebView2 + Rust host RAM lean.
//!
//! 1. Enables WebView2's official Low Memory Mode (`COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW`)
//!    so Chromium's browser/renderer/GPU processes aggressively purge unused caches.
//! 2. Trims working sets of the Rust host and its child `msedgewebview2.exe` processes when
//!    minimized or hidden to the system tray (without affecting the live WASAPI voice engine).

#[cfg(windows)]
mod imp {
  use std::collections::HashSet;
  use std::ffi::c_void;
  use std::mem::size_of;
  use std::sync::atomic::{AtomicU64, Ordering};
  use std::time::{Duration, Instant};

  use tauri::WebviewWindow;
  use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_19, ICoreWebView2_3, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
  };
  use webview2_com::TrySuspendCompletedHandler;
  use windows::core::Interface;

  const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
  const PROCESS_SET_QUOTA: u32 = 0x0100;
  const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
  const INVALID_HANDLE_VALUE: *mut c_void = -1isize as *mut c_void;

  #[repr(C)]
  struct ProcessEntry32W {
    dw_size: u32,
    cnt_usage: u32,
    th32_process_id: u32,
    th32_default_heap_id: usize,
    th32_module_id: u32,
    cnt_threads: u32,
    th32_parent_process_id: u32,
    pc_pri_class_base: i32,
    dw_flags: u32,
    sz_exe_file: [u16; 260],
  }

  #[link(name = "kernel32")]
  extern "system" {
    fn GetCurrentProcess() -> *mut c_void;
    fn OpenProcess(desired_access: u32, inherit_handle: i32, process_id: u32) -> *mut c_void;
    fn SetProcessWorkingSetSize(process: *mut c_void, min_size: usize, max_size: usize) -> i32;
    fn CloseHandle(handle: *mut c_void) -> i32;
    fn CreateToolhelp32Snapshot(flags: u32, th32_process_id: u32) -> *mut c_void;
    fn Process32FirstW(snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    fn Process32NextW(snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
  }

  static LAST_TRIM_MS: AtomicU64 = AtomicU64::new(0);
  static EPOCH: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
  static SUSPENDED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

  /// Officially suspends WebView2 while hidden in the system tray (freezes JS timers,
  /// purges compositor/renderer caches, and trims working sets after suspension completes).
  pub fn suspend_webview(window: &WebviewWindow) {
    if SUSPENDED.load(Ordering::Acquire) {
      return;
    }
    let _ = window.with_webview(|webview| unsafe {
      if let Ok(core) = webview.controller().CoreWebView2() {
        if let Ok(core3) = core.cast::<ICoreWebView2_3>() {
          let handler = TrySuspendCompletedHandler::create(Box::new(|hr, succeeded| {
            if hr.is_ok() && succeeded {
              SUSPENDED.store(true, Ordering::Release);
              trim_app_working_sets(true);
            }
            Ok(())
          }));
          let _ = core3.TrySuspend(&handler);
        }
      }
    });
  }

  /// Resumes a suspended WebView2 immediately before showing the main window again.
  pub fn resume_webview(window: &WebviewWindow) {
    if !SUSPENDED.swap(false, Ordering::AcqRel) {
      return;
    }
    let _ = window.with_webview(|webview| unsafe {
      if let Ok(core) = webview.controller().CoreWebView2() {
        if let Ok(core3) = core.cast::<ICoreWebView2_3>() {
          let _ = core3.Resume();
        }
      }
    });
  }

  /// Configures WebView2's official low-memory target level and disables unused Edge chrome features.
  pub fn configure_webview_low_memory(window: &WebviewWindow) {
    let _ = window.with_webview(|webview| unsafe {
      if let Ok(core) = webview.controller().CoreWebView2() {
        if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
          let _ = core19.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW);
        }
        if let Ok(settings) = core.Settings() {
          let _ = settings.SetIsStatusBarEnabled(false);
          let _ = settings.SetAreDefaultContextMenusEnabled(true);
          let _ = settings.SetIsBuiltInErrorPageEnabled(false);
        }
      }
    });
  }

  /// Gently trims the working set of the current host process and all descendant
  /// `msedgewebview2.exe` processes. Rate-limited so rapid focus flips never thrash.
  pub fn trim_app_working_sets(force: bool) {
    let now_ms = EPOCH.get_or_init(Instant::now).elapsed().as_millis() as u64;
    let prev = LAST_TRIM_MS.load(Ordering::Relaxed);
    if !force && now_ms.saturating_sub(prev) < 8_000 {
      return;
    }
    LAST_TRIM_MS.store(now_ms, Ordering::Relaxed);

    std::thread::Builder::new()
      .name("siq-mem-trim".to_string())
      .spawn(|| {
        trim_tree_now();
      })
      .ok();
  }

  fn trim_tree_now() {
    // Paging out WebView2 / the encoder on alt-tab interrupts real-time media.
    if crate::IN_VOICE.load(Ordering::Acquire) {
      return;
    }
    let root_pid = std::process::id();
    unsafe {
      // Trim Rust host working set first
      let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);

      let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
      if snap.is_null() || snap == INVALID_HANDLE_VALUE {
        return;
      }

      let mut pairs: Vec<(u32, u32)> = Vec::with_capacity(256);
      let mut entry = ProcessEntry32W {
        dw_size: size_of::<ProcessEntry32W>() as u32,
        cnt_usage: 0,
        th32_process_id: 0,
        th32_default_heap_id: 0,
        th32_module_id: 0,
        cnt_threads: 0,
        th32_parent_process_id: 0,
        pc_pri_class_base: 0,
        dw_flags: 0,
        sz_exe_file: [0u16; 260],
      };

      if Process32FirstW(snap, &mut entry) != 0 {
        loop {
          pairs.push((entry.th32_process_id, entry.th32_parent_process_id));
          if Process32NextW(snap, &mut entry) == 0 {
            break;
          }
        }
      }
      let _ = CloseHandle(snap);

      // BFS to collect all descendant WebView2 processes (browser -> renderer/gpu/utility)
      let mut tree: HashSet<u32> = HashSet::new();
      tree.insert(root_pid);
      loop {
        let mut added = false;
        for &(pid, ppid) in &pairs {
          if tree.contains(&ppid) && tree.insert(pid) {
            added = true;
          }
        }
        if !added {
          break;
        }
      }
      tree.remove(&root_pid);

      for pid in tree {
        let handle = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if !handle.is_null() {
          let _ = SetProcessWorkingSetSize(handle, usize::MAX, usize::MAX);
          let _ = CloseHandle(handle);
        }
      }
    }
  }

  /// Schedules a one-shot trim shortly after startup so initial Chromium bootstrap buffers are freed.
  pub fn schedule_startup_trim() {
    std::thread::Builder::new()
      .name("siq-startup-trim".to_string())
      .spawn(|| {
        std::thread::sleep(Duration::from_secs(12));
        trim_tree_now();
      })
      .ok();
  }
}

#[cfg(windows)]
pub use imp::{
  configure_webview_low_memory, resume_webview, schedule_startup_trim, suspend_webview,
  trim_app_working_sets,
};

#[cfg(not(windows))]
pub fn configure_webview_low_memory(_window: &tauri::WebviewWindow) {}

#[cfg(not(windows))]
pub fn suspend_webview(_window: &tauri::WebviewWindow) {}

#[cfg(not(windows))]
pub fn resume_webview(_window: &tauri::WebviewWindow) {}

#[cfg(not(windows))]
pub fn trim_app_working_sets(_force: bool) {}

#[cfg(not(windows))]
pub fn schedule_startup_trim() {}
