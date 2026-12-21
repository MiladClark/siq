#![windows_subsystem = "windows"]

use std::io::{BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use tauri::{Manager, WebviewWindowBuilder};

const STUDIO: &str = "http://127.0.0.1:4189";

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let window = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .on_navigation(|url| {
                    matches!(url.origin().ascii_serialization().as_str(),
                        STUDIO | "https://tauri.localhost" | "http://tauri.localhost")
                })
                .build()?;
            let resources = app.path().resource_dir()?;
            // Node's entrypoint resolver expects a normal Windows working directory.
            let dir = resources.to_string_lossy();
            let client = std::path::Path::new(dir.strip_prefix(r"\\?\").unwrap_or(&dir)).join("client");
            let studio = std::fs::read_to_string(client.join("studio-root.txt"))?;
            let logs = app.path().app_log_dir()?;
            std::fs::create_dir_all(&logs)?;
            let logfile = std::fs::File::create(logs.join("startup.log"))?;
            std::thread::spawn(move || {
                let launch = Command::new(r"C:\Program Files\nodejs\node.exe")
                    .arg("service.mjs").arg("--desktop").arg(studio)
                    .current_dir(&client)
                    .env_remove("NODE_OPTIONS")
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(logfile)
                    .creation_flags(0x08000000)
                    .spawn();
                if let Ok(mut service) = launch {
                    // Closing this process also closes the service stdin pipe.
                    let _lifetime = service.stdin.take();
                    let ready = format!("Studio {STUDIO}");
                    let output = BufReader::new(service.stdout.take().unwrap());
                    for line in output.lines().map_while(Result::ok) {
                        if line.trim() == ready {
                            if window.navigate(STUDIO.parse().unwrap()).is_err() { break; }
                        }
                    }
                    let _ = service.kill();
                    let _ = service.wait();
                }
                let _ = window.eval("document.getElementById('status').textContent='Studio could not start. Check the local workspace and port 4189.'");
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Siqord Studio failed to launch");
}
