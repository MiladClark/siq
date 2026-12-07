use tauri::{
  menu::{Menu, MenuItem, PredefinedMenuItem},
  tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
  AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
mod downloads;
#[cfg(windows)]
mod notify;
mod session;
#[cfg(windows)]
mod share_bar;
mod updater;
#[cfg(windows)]
mod voice;

const TRAY_ID: &str = "siq-tray";

fn reveal_main_window(app: &AppHandle) {
  if let Some(window) = app.get_webview_window("main") {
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

  let mute_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyM);
  let deafen_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyD);

  let builder = tauri::Builder::default();
  #[cfg(windows)]
  let builder = builder.manage(voice::engine::NativeVoiceEngine::default());

  builder
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      reveal_main_window(app);
    }))
    .plugin(tauri_plugin_opener::init())
    .plugin(
      tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, shortcut, event| {
          if event.state() != ShortcutState::Pressed {
            return;
          }
          if shortcut == &mute_shortcut {
            let _ = app.emit("siq://toggle-mute", ());
          } else if shortcut == &deafen_shortcut {
            let _ = app.emit("siq://toggle-deafen", ());
          }
        })
        .build(),
    )
    .setup(move |app| {
      updater::cleanup_previous_binary(app.handle());

      // Warm up native DeepFilterNet 3 DLL + RNNoise v0.2 weights off the UI thread so first voice join / mic test is instant
      #[cfg(windows)]
      std::thread::Builder::new()
        .name("siq-ai-prewarm".to_string())
        .spawn(voice::dsp::prewarm_native_ai_models)
        .ok();

      // siq shows its own LIVE state and Stop control; WebView2's bar would only duplicate it
      #[cfg(windows)]
      if let Some(window) = app.get_webview_window("main") {
        share_bar::hide_on_capture(&window, "tauri.localhost".into());
      }

      // Register global gaming voice shortcuts safely (don't crash if another app holds them)
      let gs = app.global_shortcut();
      let _ = gs.register(mute_shortcut);
      let _ = gs.register(deafen_shortcut);

      // Build Windows System Tray menu
      let show_item = MenuItem::with_id(app, "show", "Open siqord", true, None::<&str>)?;
      let mute_item = MenuItem::with_id(
        app,
        "mute",
        "Toggle Mic Mute (Ctrl+Shift+M)",
        true,
        None::<&str>,
      )?;
      let deafen_item = MenuItem::with_id(
        app,
        "deafen",
        "Toggle Deafen (Ctrl+Shift+D)",
        true,
        None::<&str>,
      )?;
      let sep = PredefinedMenuItem::separator(app)?;
      let quit_item = MenuItem::with_id(app, "quit", "Quit siqord", true, None::<&str>)?;

      let tray_menu = Menu::with_items(app, &[&show_item, &mute_item, &deafen_item, &sep, &quit_item])?;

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
      Ok(())
    })
    .on_window_event(|window, event| {
      if window.label() == "main" {
        if let WindowEvent::CloseRequested { api, .. } = event {
          api.prevent_close();
          let _ = window.emit("siq://close-requested", ());
        }
      }
    })
    .invoke_handler(tauri::generate_handler![
      desktop_sync_voice_state,
      downloads::desktop_save_download,
      #[cfg(windows)]
      notify::desktop_notify,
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
      desktop_quit
    ])
    .run(tauri::generate_context!())
    .expect("error while running siq desktop application");
}
