use std::collections::HashMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{
  menu::{Menu, MenuItem, PredefinedMenuItem},
  tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
  AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

mod background;
mod cosmetics_pack;
mod downloads;
mod game_activity;
mod memory;
#[cfg(windows)]
mod notify;
mod plugins;
mod remote_control;
mod session;
#[cfg(windows)]
mod share_bar;
mod startup;
mod ui_sounds;
mod updater;
#[cfg(windows)]
mod voice;

const TRAY_ID: &str = "siq-tray";
static IN_VOICE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[derive(Default)]
struct HotkeyRegistry {
  bindings: Mutex<HashMap<Shortcut, String>>,
  soundboard_bindings: Mutex<HashMap<Shortcut, String>>,
  voice_entries: Mutex<Vec<(String, String, String)>>,
  soundboard_entries: Mutex<HashMap<String, String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopHotkeysPayload {
  #[serde(default)]
  toggle_mute: String,
  #[serde(default)]
  toggle_deafen: String,
  #[serde(default)]
  toggle_camera: String,
  #[serde(default)]
  toggle_screen_share: String,
  #[serde(default)]
  disconnect_voice: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopHotkeysSyncResult {
  failed: Vec<String>,
}

fn parse_key_code(token: &str) -> Option<Code> {
  let t = token.trim();
  if t.len() == 1 {
    let ch = t.chars().next()?;
    return match ch.to_ascii_uppercase() {
      'A' => Some(Code::KeyA),
      'B' => Some(Code::KeyB),
      'C' => Some(Code::KeyC),
      'D' => Some(Code::KeyD),
      'E' => Some(Code::KeyE),
      'F' => Some(Code::KeyF),
      'G' => Some(Code::KeyG),
      'H' => Some(Code::KeyH),
      'I' => Some(Code::KeyI),
      'J' => Some(Code::KeyJ),
      'K' => Some(Code::KeyK),
      'L' => Some(Code::KeyL),
      'M' => Some(Code::KeyM),
      'N' => Some(Code::KeyN),
      'O' => Some(Code::KeyO),
      'P' => Some(Code::KeyP),
      'Q' => Some(Code::KeyQ),
      'R' => Some(Code::KeyR),
      'S' => Some(Code::KeyS),
      'T' => Some(Code::KeyT),
      'U' => Some(Code::KeyU),
      'V' => Some(Code::KeyV),
      'W' => Some(Code::KeyW),
      'X' => Some(Code::KeyX),
      'Y' => Some(Code::KeyY),
      'Z' => Some(Code::KeyZ),
      '0' => Some(Code::Digit0),
      '1' => Some(Code::Digit1),
      '2' => Some(Code::Digit2),
      '3' => Some(Code::Digit3),
      '4' => Some(Code::Digit4),
      '5' => Some(Code::Digit5),
      '6' => Some(Code::Digit6),
      '7' => Some(Code::Digit7),
      '8' => Some(Code::Digit8),
      '9' => Some(Code::Digit9),
      '`' => Some(Code::Backquote),
      '-' => Some(Code::Minus),
      '=' => Some(Code::Equal),
      '[' => Some(Code::BracketLeft),
      ']' => Some(Code::BracketRight),
      '\\' => Some(Code::Backslash),
      ';' => Some(Code::Semicolon),
      '\'' => Some(Code::Quote),
      ',' => Some(Code::Comma),
      '.' => Some(Code::Period),
      '/' => Some(Code::Slash),
      _ => None,
    };
  }
  match t.to_ascii_lowercase().as_str() {
    "f1" => Some(Code::F1),
    "f2" => Some(Code::F2),
    "f3" => Some(Code::F3),
    "f4" => Some(Code::F4),
    "f5" => Some(Code::F5),
    "f6" => Some(Code::F6),
    "f7" => Some(Code::F7),
    "f8" => Some(Code::F8),
    "f9" => Some(Code::F9),
    "f10" => Some(Code::F10),
    "f11" => Some(Code::F11),
    "f12" => Some(Code::F12),
    "space" => Some(Code::Space),
    "tab" => Some(Code::Tab),
    "enter" => Some(Code::Enter),
    "backspace" => Some(Code::Backspace),
    "insert" => Some(Code::Insert),
    "delete" => Some(Code::Delete),
    "home" => Some(Code::Home),
    "end" => Some(Code::End),
    "pageup" => Some(Code::PageUp),
    "pagedown" => Some(Code::PageDown),
    "up" => Some(Code::ArrowUp),
    "down" => Some(Code::ArrowDown),
    "left" => Some(Code::ArrowLeft),
    "right" => Some(Code::ArrowRight),
    "num0" => Some(Code::Numpad0),
    "num1" => Some(Code::Numpad1),
    "num2" => Some(Code::Numpad2),
    "num3" => Some(Code::Numpad3),
    "num4" => Some(Code::Numpad4),
    "num5" => Some(Code::Numpad5),
    "num6" => Some(Code::Numpad6),
    "num7" => Some(Code::Numpad7),
    "num8" => Some(Code::Numpad8),
    "num9" => Some(Code::Numpad9),
    "numadd" => Some(Code::NumpadAdd),
    "numsub" => Some(Code::NumpadSubtract),
    "nummul" => Some(Code::NumpadMultiply),
    "numdiv" => Some(Code::NumpadDivide),
    "numdec" => Some(Code::NumpadDecimal),
    _ => None,
  }
}

fn parse_shortcut_combo(combo: &str) -> Option<Shortcut> {
  let clean = combo.trim();
  if clean.is_empty() {
    return None;
  }
  let mut mods = Modifiers::empty();
  let mut key: Option<Code> = None;
  for part in clean.split('+').map(str::trim).filter(|s| !s.is_empty()) {
    match part.to_ascii_lowercase().as_str() {
      "ctrl" | "control" => mods |= Modifiers::CONTROL,
      "shift" => mods |= Modifiers::SHIFT,
      "alt" | "option" => mods |= Modifiers::ALT,
      "super" | "meta" | "win" | "cmd" => mods |= Modifiers::SUPER,
      other => {
        if key.is_some() {
          return None;
        }
        key = parse_key_code(other);
      }
    }
  }
  let code = key?;
  let mod_opt = if mods.is_empty() { None } else { Some(mods) };
  Some(Shortcut::new(mod_opt, code))
}

fn rebuild_global_hotkeys(app: &AppHandle, registry: &HotkeyRegistry) -> (Vec<String>, Vec<String>) {
  let gs = app.global_shortcut();
  let _ = gs.unregister_all();

  let voice_list = registry
    .voice_entries
    .lock()
    .map(|g| g.clone())
    .unwrap_or_default();
  let sb_map = registry
    .soundboard_entries
    .lock()
    .map(|g| g.clone())
    .unwrap_or_default();

  let mut next_voice: HashMap<Shortcut, String> = HashMap::new();
  let mut next_sb: HashMap<Shortcut, String> = HashMap::new();
  let mut failed_voice: Vec<String> = Vec::new();
  let mut failed_sb: Vec<String> = Vec::new();

  for (action_id, event_name, combo) in voice_list {
    let trimmed = combo.trim();
    if trimmed.is_empty() {
      continue;
    }
    match parse_shortcut_combo(trimmed) {
      Some(shortcut) => {
        if next_voice.contains_key(&shortcut) {
          failed_voice.push(action_id);
          continue;
        }
        if gs.register(shortcut).is_ok() {
          next_voice.insert(shortcut, event_name);
        } else {
          failed_voice.push(action_id);
        }
      }
      None => failed_voice.push(action_id),
    }
  }

  for (sound_id, combo) in sb_map {
    let trimmed = combo.trim();
    if trimmed.is_empty() {
      continue;
    }
    match parse_shortcut_combo(trimmed) {
      Some(shortcut) => {
        if next_voice.contains_key(&shortcut) || next_sb.contains_key(&shortcut) {
          failed_sb.push(sound_id);
          continue;
        }
        if gs.register(shortcut).is_ok() {
          next_sb.insert(shortcut, sound_id);
        } else {
          failed_sb.push(sound_id);
        }
      }
      None => failed_sb.push(sound_id),
    }
  }

  if let Ok(mut guard) = registry.bindings.lock() {
    *guard = next_voice;
  }
  if let Ok(mut guard) = registry.soundboard_bindings.lock() {
    *guard = next_sb;
  }
  (failed_voice, failed_sb)
}

fn apply_hotkeys(
  app: &AppHandle,
  registry: &HotkeyRegistry,
  entries: &[(&str, &str, &str)],
) -> Vec<String> {
  if let Ok(mut guard) = registry.voice_entries.lock() {
    *guard = entries
      .iter()
      .map(|&(a, e, c)| (a.to_string(), e.to_string(), c.to_string()))
      .collect();
  }
  rebuild_global_hotkeys(app, registry).0
}

#[tauri::command]
fn desktop_set_soundboard_hotkeys(
  app: AppHandle,
  registry: State<'_, HotkeyRegistry>,
  bindings: HashMap<String, String>,
) -> DesktopHotkeysSyncResult {
  if let Ok(mut guard) = registry.soundboard_entries.lock() {
    *guard = bindings;
  }
  let (_, failed) = rebuild_global_hotkeys(&app, &registry);
  DesktopHotkeysSyncResult { failed }
}

fn build_tray_menu(
  app: &AppHandle,
  mute_combo: &str,
  deafen_combo: &str,
) -> tauri::Result<Menu<tauri::Wry>> {
  let mute_label = if mute_combo.trim().is_empty() {
    "Toggle Mic Mute".to_string()
  } else {
    format!("Toggle Mic Mute ({})", mute_combo.trim())
  };
  let deafen_label = if deafen_combo.trim().is_empty() {
    "Toggle Deafen".to_string()
  } else {
    format!("Toggle Deafen ({})", deafen_combo.trim())
  };
  let show_item = MenuItem::with_id(app, "show", "Open siqord", true, None::<&str>)?;
  let mute_item = MenuItem::with_id(app, "mute", &mute_label, true, None::<&str>)?;
  let deafen_item = MenuItem::with_id(app, "deafen", &deafen_label, true, None::<&str>)?;
  let sep = PredefinedMenuItem::separator(app)?;
  let quit_item = MenuItem::with_id(app, "quit", "Quit siqord", true, None::<&str>)?;
  Menu::with_items(app, &[&show_item, &mute_item, &deafen_item, &sep, &quit_item])
}

#[tauri::command]
fn desktop_set_hotkeys(
  app: AppHandle,
  registry: State<'_, HotkeyRegistry>,
  hotkeys: DesktopHotkeysPayload,
) -> DesktopHotkeysSyncResult {
  let entries = [
    ("toggleMute", "siq://toggle-mute", hotkeys.toggle_mute.as_str()),
    ("toggleDeafen", "siq://toggle-deafen", hotkeys.toggle_deafen.as_str()),
    ("toggleCamera", "siq://toggle-camera", hotkeys.toggle_camera.as_str()),
    (
      "toggleScreenShare",
      "siq://toggle-screen-share",
      hotkeys.toggle_screen_share.as_str(),
    ),
    (
      "disconnectVoice",
      "siq://disconnect-voice",
      hotkeys.disconnect_voice.as_str(),
    ),
  ];
  let failed = apply_hotkeys(&app, &registry, &entries);
  if let Some(tray) = app.tray_by_id(TRAY_ID) {
    if let Ok(menu) = build_tray_menu(&app, &hotkeys.toggle_mute, &hotkeys.toggle_deafen) {
      let _ = tray.set_menu(Some(menu));
    }
  }
  DesktopHotkeysSyncResult { failed }
}

pub fn reveal_main_window(app: &AppHandle) {
  ui_sounds::desktop_set_ringtone("none".to_string(), 0.0);
  if let Some(bg) = app.try_state::<background::BackgroundState>() {
    bg.set_window_open(true);
  }
  if let Some(window) = app.get_webview_window("main") {
    memory::resume_webview(&window);
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
  }
}

#[tauri::command]
fn desktop_sync_voice_state(
  app: AppHandle,
  in_voice: bool,
  muted: bool,
  deafened: bool,
  channel_name: Option<String>,
) {
  let was_in_voice = IN_VOICE.swap(in_voice, std::sync::atomic::Ordering::AcqRel);
  if was_in_voice && !in_voice {
    std::thread::Builder::new()
      .name("siq-voice-exit-trim".to_string())
      .spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(900));
        memory::trim_app_working_sets(true);
      })
      .ok();
  }
  let channel = channel_name
    .as_deref()
    .filter(|s| !s.trim().is_empty())
    .unwrap_or("Voice");

  let tooltip = if !in_voice {
    "siqord — Private Voice & Chat".to_string()
  } else if deafened {
    format!("siqord — {channel} (Deafened)")
  } else if muted {
    format!("siqord — {channel} (Muted)")
  } else {
    format!("siqord — {channel} (Voice Connected)")
  };

  if let Some(tray) = app.tray_by_id(TRAY_ID) {
    let _ = tray.set_tooltip(Some(&tooltip));
  }

  if let Some(window) = app.get_webview_window("main") {
    let win_title = if in_voice {
      format!("siqord — {channel}")
    } else {
      "siqord".to_string()
    };
    let _ = window.set_title(&win_title);
  }
}

#[tauri::command]
fn desktop_prepare_sign_in() -> Result<(), String> {
  #[cfg(windows)]
  {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    // Register on demand so portable builds and in-place updates target the
    // running executable. No admin privileges or Google credentials required.
    let register = || -> std::io::Result<()> {
      let exe = std::env::current_exe()?;
      let (protocol, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(r"Software\Classes\siqord-login")?;
      protocol.set_value("", &"URL:siqord sign-in")?;
      protocol.set_value("URL Protocol", &"")?;
      let (command, _) = protocol.create_subkey(r"shell\open\command")?;
      command.set_value("", &format!(r#""{}" "%1""#, exe.display()))
    };
    register().map_err(|_| "Could not register the siqord sign-in link.".to_owned())?;
  }
  Ok(())
}

#[tauri::command]
fn desktop_reveal_window(app: AppHandle) {
  reveal_main_window(&app);
}

#[tauri::command]
fn desktop_trim_memory() {
  memory::trim_app_working_sets(true);
}

#[tauri::command]
fn desktop_hide_to_tray(app: AppHandle, bg: State<'_, background::BackgroundState>) {
  if let Some(window) = app.get_webview_window("main") {
    let _ = window.hide();
    memory::trim_app_working_sets(true);
    // Keep WebView2 awake during an active call or update download so hotkeys & progress continue smoothly;
    // when idle in the tray, formally suspend WebView2 and hand presence/notification polling to Rust.
    if !IN_VOICE.load(std::sync::atomic::Ordering::Acquire) && !updater::is_active() {
      memory::suspend_webview(&window);
      bg.set_window_open(false);
    }
  }
}

#[tauri::command]
fn desktop_load_preferences(app: AppHandle) -> Result<Option<String>, String> {
  let dir = app
    .path()
    .app_config_dir()
    .map_err(|e| format!("Failed to resolve app config dir: {e}"))?;
  let path = dir.join("preferences.json");
  match std::fs::read_to_string(&path) {
    Ok(content) => Ok(Some(content)),
    Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(err) => Err(format!("Failed to read preferences.json: {err}")),
  }
}

#[tauri::command]
fn desktop_save_preferences(app: AppHandle, json: Option<String>) -> Result<(), String> {
  let dir = app
    .path()
    .app_config_dir()
    .map_err(|e| format!("Failed to resolve app config dir: {e}"))?;
  let path = dir.join("preferences.json");
  if let Some(content) = json {
    if content.len() > 256 * 1024 {
      return Err("Preferences payload exceeds 256 KB limit.".into());
    }
    std::fs::create_dir_all(&dir)
      .map_err(|e| format!("Failed to create app config dir: {e}"))?;
    let tmp = dir.join("preferences.json.tmp");
    std::fs::write(&tmp, content.as_bytes())
      .map_err(|e| format!("Failed to write temp preferences: {e}"))?;
    if let Err(err) = std::fs::rename(&tmp, &path) {
      // On Windows, fallback to direct overwrite if destination cannot be atomically replaced
      std::fs::write(&path, content.as_bytes())
        .map_err(|e| format!("Failed to save preferences.json ({err}; {e})"))?;
      let _ = std::fs::remove_file(&tmp);
    }
  } else if path.exists() {
    let _ = std::fs::remove_file(&path);
  }
  Ok(())
}

#[tauri::command]
async fn desktop_quit(app: AppHandle) {
  #[cfg(windows)]
  if let Some(engine) = app.try_state::<voice::engine::NativeVoiceEngine>() {
    engine.shutdown().await;
  }
  app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // Record unexpected Rust panics to a temp log file so release builds (without a console)
  // still leave an actionable diagnostic trace.
  let prev_hook = std::panic::take_hook();
  std::panic::set_hook(Box::new(move |info| {
    let loc = info
      .location()
      .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
      .unwrap_or_else(|| "unknown".to_string());
    let msg = if let Some(s) = info.payload().downcast_ref::<&str>() {
      (*s).to_string()
    } else if let Some(s) = info.payload().downcast_ref::<String>() {
      s.clone()
    } else {
      "non-string panic payload".to_string()
    };
    let line = format!("[siq-desktop-native panic] at {loc}: {msg}\n");
    let log_path = std::env::temp_dir().join("siq-desktop-native-panic.log");
    let _ = std::fs::OpenOptions::new()
      .create(true)
      .append(true)
      .open(log_path)
      .and_then(|mut f| std::io::Write::write_all(&mut f, line.as_bytes()));
    prev_hook(info);
  }));

  #[cfg(windows)]
  let _capture_runtime = voice::screen_share::capture_runtime();
  let builder = tauri::Builder::default()
    .manage(HotkeyRegistry::default())
    .manage(background::BackgroundState::default());
  #[cfg(windows)]
  let builder = builder.manage(voice::engine::NativeVoiceEngine::default());

  builder
    .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
      if let Some(link) = args.get(1).filter(|s| s.starts_with("siqord-login://sign-in/") && s.len() <= 128) {
        let _ = app.emit("siq://sign-in", link);
      }
      reveal_main_window(app);
    }))
    .plugin(tauri_plugin_opener::init())
    .plugin(
      tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, shortcut, event| {
          if event.state() != ShortcutState::Pressed {
            return;
          }
          if let Some(registry) = app.try_state::<HotkeyRegistry>() {
            let event_name = registry
              .bindings
              .lock()
              .ok()
              .and_then(|map| map.get(shortcut).cloned());
            if let Some(ev) = event_name {
              let _ = app.emit(&ev, ());
            } else if let Some(sound_id) = registry
              .soundboard_bindings
              .lock()
              .ok()
              .and_then(|map| map.get(shortcut).cloned())
            {
              let _ = app.emit("siq://soundboard-play", sound_id);
            }
          }
        })
        .build(),
    )
    .setup(move |app| {
      updater::cleanup_previous_binary(app.handle());

      // Ensure native DeepFilterNet 3 DLL & RNNoise v0.2 weights exist (auto-fetching once for
      // standalone portable .exe installs) and prewarm them off the UI thread.
      #[cfg(windows)]
      voice::models::ensure_models_background();
      remote_control::init_app_handle(app.handle().clone());

      // siq shows its own LIVE state and Stop control; WebView2's bar would only duplicate it
      #[cfg(windows)]
      if let Some(window) = app.get_webview_window("main") {
        memory::configure_webview_low_memory(&window);
        share_bar::hide_on_capture(&window, "tauri.localhost".into());
      }
      memory::schedule_startup_trim();

      // Register default global voice shortcuts safely (frontend syncs custom bindings on load)
      if let Some(registry) = app.try_state::<HotkeyRegistry>() {
        let defaults = [
          ("toggleMute", "siq://toggle-mute", "Ctrl+Shift+M"),
          ("toggleDeafen", "siq://toggle-deafen", "Ctrl+Shift+D"),
          ("toggleCamera", "siq://toggle-camera", "Alt+Shift+C"),
          ("toggleScreenShare", "siq://toggle-screen-share", "Alt+Shift+S"),
          ("disconnectVoice", "siq://disconnect-voice", "Alt+Shift+L"),
        ];
        let _ = apply_hotkeys(app.handle(), &registry, &defaults);
      }

      let tray_menu = build_tray_menu(app.handle(), "Ctrl+Shift+M", "Ctrl+Shift+D")?;

      let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&tray_menu)
        .show_menu_on_left_click(false)
        .tooltip("siqord — Private Voice & Chat")
        .on_menu_event(|app, event| match event.id.as_ref() {
          "show" => reveal_main_window(app),
          "mute" => {
            let _ = app.emit("siq://toggle-mute", ());
          }
          "deafen" => {
            let _ = app.emit("siq://toggle-deafen", ());
          }
          "quit" => {
            let app_c = app.clone();
            tauri::async_runtime::spawn(async move {
              #[cfg(windows)]
              if let Some(engine) = app_c.try_state::<voice::engine::NativeVoiceEngine>() {
                engine.shutdown().await;
              }
              app_c.exit(0);
            });
          }
          _ => {}
        })
        .on_tray_icon_event(|tray, event| {
          if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
          } = event
          {
            reveal_main_window(tray.app_handle());
          }
        });

      if let Some(icon) = app.default_window_icon().cloned() {
        tray_builder = tray_builder.icon(icon);
      }

      let _ = tray_builder.build(app)?;
      background::start_watcher(app.handle().clone());
      Ok(())
    })
    .on_window_event(|window, event| {
      if window.label() == "main" {
        match event {
          WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = window.emit("siq://close-requested", ());
          }
          WindowEvent::Focused(_) | WindowEvent::Resized(_) => {
            let visible = !window.is_minimized().unwrap_or(false)
              && window.is_visible().unwrap_or(true);
            #[cfg(windows)]
            if let Some(engine) = window
              .app_handle()
              .try_state::<voice::engine::NativeVoiceEngine>()
            {
              engine.set_preview_visible(visible);
            }
            if let WindowEvent::Focused(focused) = event {
              if !*focused && !visible {
                memory::trim_app_working_sets(false);
              }
              let _ = window.emit("siq://window-focus", *focused);
            }
          }
          _ => {}
        }
      }
    })
    .invoke_handler(tauri::generate_handler![
      desktop_sync_voice_state,
      desktop_set_hotkeys,
      desktop_set_soundboard_hotkeys,
      startup::desktop_get_launch_on_startup,
      startup::desktop_set_launch_on_startup,
      downloads::desktop_save_download,
      #[cfg(windows)]
      notify::desktop_notify,
      #[cfg(windows)]
      notify::desktop_take_pending_route,
      background::desktop_sync_presence_context,
      plugins::desktop_list_plugins,
      plugins::desktop_install_plugin,
      plugins::desktop_uninstall_plugin,
      game_activity::desktop_detect_game,
      game_activity::desktop_get_game_icon,
      game_activity::desktop_clear_game_icons,
      cosmetics_pack::desktop_get_cosmetic_asset,
      cosmetics_pack::desktop_clear_cosmetic_cache,
      remote_control::desktop_rc_status,
      remote_control::desktop_rc_grant,
      remote_control::desktop_rc_revoke,
      session::desktop_load_session,
      session::desktop_save_session,
      updater::desktop_check_updates,
      updater::desktop_fetch_update,
      updater::desktop_get_update_state,
      updater::desktop_start_update,
      updater::desktop_pause_update,
      updater::desktop_resume_update,
      updater::desktop_cancel_update,
      updater::desktop_install_update,
      #[cfg(windows)]
      voice::native_voice_list_devices,
      #[cfg(windows)]
      voice::native_voice_list_screen_sources,
      #[cfg(windows)]
      voice::native_voice_video_stream_info,
      #[cfg(windows)]
      voice::native_voice_join,
      #[cfg(windows)]
      voice::native_voice_leave,
      #[cfg(windows)]
      voice::native_voice_set_muted,
      #[cfg(windows)]
      voice::native_voice_set_deafened,
      #[cfg(windows)]
      voice::native_voice_set_audio_input,
      #[cfg(windows)]
      voice::native_voice_set_audio_output,
      #[cfg(windows)]
      voice::native_voice_set_video_input,
      #[cfg(windows)]
      voice::native_voice_update_audio_config,
      #[cfg(windows)]
      voice::native_voice_set_volumes,
      #[cfg(windows)]
      voice::native_voice_publish_data,
      #[cfg(windows)]
      voice::native_voice_play_soundboard,
      #[cfg(windows)]
      voice::native_voice_set_watch_targets,
      #[cfg(windows)]
      voice::native_voice_start_screen_share,
      #[cfg(windows)]
      voice::native_voice_stop_screen_share,
      #[cfg(windows)]
      voice::native_voice_set_camera,
      #[cfg(windows)]
      voice::native_voice_start_mic_test,
      #[cfg(windows)]
      voice::native_voice_update_mic_test,
      #[cfg(windows)]
      voice::native_voice_stop_mic_test,
      desktop_reveal_window,
      desktop_hide_to_tray,
      desktop_trim_memory,
      ui_sounds::desktop_play_sound,
      ui_sounds::desktop_set_ringtone,
      desktop_load_preferences,
      desktop_save_preferences,
      desktop_prepare_sign_in,
      desktop_quit
    ])
    .run(tauri::generate_context!())
    .expect("error while running siq desktop application");
}
