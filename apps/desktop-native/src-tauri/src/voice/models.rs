#[cfg(windows)]
mod imp {
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::Duration;

    use futures_util::StreamExt;
    use sha2::{Digest, Sha256};
    use tokio::io::AsyncWriteExt;

    use crate::voice::dsp::prewarm_native_ai_models;

    pub const DF3_FILE_NAME: &str = "deep_filter_ladspa.dll";
    pub const DF3_SHA256: &str = "f97e34275eb884b6076a96d261683d2a43c6b2d97ddf9e346bc06f7c8057eb04";
    const DF3_URLS: &[&str] = &[
        "https://github.com/Rikorose/DeepFilterNet/releases/download/v0.5.6/deep_filter_ladspa-0.5.6-x86_64-pc-windows-msvc.dll",
        "https://github.com/MiladClark/siq/releases/latest/download/deep_filter_ladspa.dll",
    ];

    pub const RNNOISE_FILE_NAME: &str = "rnnoise_weights.bin";
    pub const RNNOISE_SHA256: &str = "1b99898350e75656c77d068162fea402afe51eff15dc751989b1e9f53b98bf91";
    const RNNOISE_URLS: &[&str] = &[
        "https://github.com/MiladClark/siq/releases/latest/download/rnnoise_weights.bin",
    ];

    static DOWNLOAD_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

    pub fn cached_models_dir() -> Option<PathBuf> {
        let local = std::env::var_os("LOCALAPPDATA")?;
        Some(PathBuf::from(local).join("app.siq.desktop.native").join("models"))
    }

    pub fn find_model_file(file_name: &str) -> Option<PathBuf> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join(file_name));
                candidates.push(dir.join("resources").join(file_name));
                if let Some(parent) = dir.parent() {
                    candidates.push(parent.join(file_name));
                    candidates.push(parent.join("resources").join(file_name));
                }
            }
        }
        if let Some(cache_dir) = cached_models_dir() {
            candidates.push(cache_dir.join(file_name));
        }
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join(file_name),
        );
        candidates.into_iter().find(|p| p.is_file())
    }

    async fn download_and_verify(urls: &[&str], dst: &Path, expected_sha256: &str) -> bool {
        let Ok(client) = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(180))
            .user_agent("siqord-desktop-native")
            .build()
        else {
            return false;
        };

        let tmp = dst.with_extension("part");
        for &url in urls {
            let Ok(resp) = client.get(url).send().await else {
                continue;
            };
            if !resp.status().is_success() {
                continue;
            }
            let Ok(mut file) = tokio::fs::File::create(&tmp).await else {
                continue;
            };
            let mut hasher = Sha256::new();
            let mut stream = resp.bytes_stream();
            let mut write_ok = true;
            while let Some(chunk) = stream.next().await {
                match chunk {
                    Ok(bytes) => {
                        hasher.update(&bytes);
                        if file.write_all(&bytes).await.is_err() {
                            write_ok = false;
                            break;
                        }
                    }
                    Err(_) => {
                        write_ok = false;
                        break;
                    }
                }
            }
            let _ = file.flush().await;
            drop(file);
            if !write_ok {
                let _ = fs::remove_file(&tmp);
                continue;
            }
            let digest = format!("{:x}", hasher.finalize());
            if digest.eq_ignore_ascii_case(expected_sha256) {
                if fs::rename(&tmp, dst).is_ok() {
                    return true;
                }
            }
            let _ = fs::remove_file(&tmp);
        }
        false
    }

    /// Ensures native DeepFilterNet 3 DLL & RNNoise v0.2 weights exist locally (for
    /// standalone portable .exe / auto-updated installs) and warms them up off the UI thread.
    pub fn ensure_models_background() {
        let have_df3 = find_model_file(DF3_FILE_NAME).is_some();
        let have_rnn = find_model_file(RNNOISE_FILE_NAME).is_some();

        if have_df3 && have_rnn {
            std::thread::Builder::new()
                .name("siq-ai-prewarm".to_string())
                .spawn(prewarm_native_ai_models)
                .ok();
            return;
        }

        if DOWNLOAD_IN_FLIGHT.swap(true, Ordering::AcqRel) {
            return;
        }

        tauri::async_runtime::spawn(async move {
            if let Some(dir) = cached_models_dir() {
                let _ = fs::create_dir_all(&dir);
                if !have_df3 {
                    let _ = download_and_verify(DF3_URLS, &dir.join(DF3_FILE_NAME), DF3_SHA256).await;
                }
                if !have_rnn {
                    let _ = download_and_verify(RNNOISE_URLS, &dir.join(RNNOISE_FILE_NAME), RNNOISE_SHA256).await;
                }
            }
            DOWNLOAD_IN_FLIGHT.store(false, Ordering::Release);
            let _ = tokio::task::spawn_blocking(prewarm_native_ai_models).await;
        });
    }
}

#[cfg(windows)]
pub use imp::{
    ensure_models_background, find_model_file, DF3_FILE_NAME, RNNOISE_FILE_NAME,
};
