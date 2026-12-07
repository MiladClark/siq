use std::collections::HashMap;
use std::sync::Arc;

use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use rand::RngCore;
use tokio::net::TcpListener;
use tokio::sync::Notify;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::Message;

use crate::voice::types::VideoStreamInfo;

struct LatestFrames {
    /// Latest packed binary packet per track key (overwritten on every new frame so lag never accumulates)
    pending: HashMap<String, Vec<u8>>,
}

/// Loopback-only (`127.0.0.1:0`) binary WebSocket server that streams raw packed I420 frames
/// from Rust's native LiveKit / WGC / Camera pipelines directly into WebView2's WebCodecs
/// `VideoFrame` decoder with zero Base64 overhead and latest-frame drop semantics.
#[derive(Clone)]
pub struct LocalVideoFrameServer {
    port: u16,
    token: String,
    state: Arc<Mutex<LatestFrames>>,
    notify: Arc<Notify>,
    has_clients: Arc<std::sync::atomic::AtomicUsize>,
}

impl LocalVideoFrameServer {
    pub fn start(runtime: &tokio::runtime::Handle) -> Result<Self, String> {
        let std_listener = std::net::TcpListener::bind("127.0.0.1:0")
            .map_err(|e| format!("Failed to bind local video stream server: {e}"))?;
        std_listener
            .set_nonblocking(true)
            .map_err(|e| format!("Failed to set video listener non-blocking: {e}"))?;
        let port = std_listener
            .local_addr()
            .map_err(|e| format!("Failed to read video server addr: {e}"))?
            .port();

        let mut raw_token = [0u8; 24];
        rand::rng().fill_bytes(&mut raw_token);
        let token = raw_token.iter().map(|b| format!("{b:02x}")).collect::<String>();

        let state = Arc::new(Mutex::new(LatestFrames {
            pending: HashMap::new(),
        }));
        let notify = Arc::new(Notify::new());
        let has_clients = Arc::new(std::sync::atomic::AtomicUsize::new(0));

        let server = Self {
            port,
            token: token.clone(),
            state: state.clone(),
            notify: notify.clone(),
            has_clients: has_clients.clone(),
        };

        runtime.spawn(async move {
            let Ok(listener) = TcpListener::from_std(std_listener) else {
                return;
            };
            loop {
                let Ok((stream, _addr)) = listener.accept().await else {
                    continue;
                };
                let _ = stream.set_nodelay(true);
                let expected = token.clone();
                let st = state.clone();
                let nt = notify.clone();
                let clients = has_clients.clone();
                tokio::spawn(async move {
                    let callback = |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
                        let query = req.uri().query().unwrap_or("");
                        let authorized = query.split('&').any(|pair| {
                            pair.strip_prefix("token=")
                                .map(|val| val == expected)
                                .unwrap_or(false)
                        });
                        if authorized {
                            Ok(resp)
                        } else {
                            let mut err = ErrorResponse::new(Some("Unauthorized".to_string()));
                            *err.status_mut() = tokio_tungstenite::tungstenite::http::StatusCode::FORBIDDEN;
                            Err(err)
                        }
                    };

                    let Ok(ws) = tokio_tungstenite::accept_hdr_async(stream, callback).await else {
                        return;
                    };
                    clients.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    let (mut write, mut read) = ws.split();

                    // Drain incoming frames / close notifications in background
                    let read_task = tokio::spawn(async move {
                        while let Some(Ok(msg)) = read.next().await {
                            if msg.is_close() {
                                break;
                            }
                        }
                    });

                    loop {
                        nt.notified().await;
                        if read_task.is_finished() {
                            break;
                        }
                        let batch: Vec<Vec<u8>> = {
                            let mut guard = st.lock();
                            guard.pending.drain().map(|(_, v)| v).collect()
                        };
                        for packet in batch {
                            if write.send(Message::Binary(packet.into())).await.is_err() {
                                read_task.abort();
                                clients.fetch_sub(1, std::sync::atomic::Ordering::Relaxed);
                                return;
                            }
                        }
                    }

                    read_task.abort();
                    clients.fetch_sub(1, std::sync::atomic::Ordering::Relaxed);
                });
            }
        });

        Ok(server)
    }

    pub fn info(&self) -> VideoStreamInfo {
        VideoStreamInfo {
            port: self.port,
            token: self.token.clone(),
        }
    }

    /// Packs and queues an I420 frame for delivery to WebView2. Drops seamlessly if no UI client is attached.
    #[allow(clippy::too_many_arguments)]
    pub fn push_i420(
        &self,
        track_key: &str,
        width: u32,
        height: u32,
        timestamp_us: i64,
        data_y: &[u8],
        stride_y: u32,
        data_u: &[u8],
        stride_u: u32,
        data_v: &[u8],
        stride_v: u32,
    ) {
        if self.has_clients.load(std::sync::atomic::Ordering::Relaxed) == 0 {
            return;
        }
        let w = (width & !1) as usize;
        let h = (height & !1) as usize;
        if w < 2 || h < 2 {
            return;
        }
        let uv_w = w / 2;
        let uv_h = h / 2;
        let key_bytes = track_key.as_bytes();
        if key_bytes.len() > u16::MAX as usize {
            return;
        }

        let header_len = 2 + key_bytes.len() + 16;
        let payload_len = w * h + 2 * uv_w * uv_h;
        let mut packet = Vec::with_capacity(header_len + payload_len);
        packet.extend_from_slice(&(key_bytes.len() as u16).to_le_bytes());
        packet.extend_from_slice(key_bytes);
        packet.extend_from_slice(&(w as u32).to_le_bytes());
        packet.extend_from_slice(&(h as u32).to_le_bytes());
        packet.extend_from_slice(&(timestamp_us.max(0) as u64).to_le_bytes());

        // Pack Y plane tightly
        let sy = stride_y as usize;
        if sy == w && data_y.len() >= w * h {
            packet.extend_from_slice(&data_y[..w * h]);
        } else {
            for row in 0..h {
                let start = row * sy;
                if start + w <= data_y.len() {
                    packet.extend_from_slice(&data_y[start..start + w]);
                } else {
                    return;
                }
            }
        }
        // Pack U plane tightly
        let su = stride_u as usize;
        if su == uv_w && data_u.len() >= uv_w * uv_h {
            packet.extend_from_slice(&data_u[..uv_w * uv_h]);
        } else {
            for row in 0..uv_h {
                let start = row * su;
                if start + uv_w <= data_u.len() {
                    packet.extend_from_slice(&data_u[start..start + uv_w]);
                } else {
                    return;
                }
            }
        }
        // Pack V plane tightly
        let sv = stride_v as usize;
        if sv == uv_w && data_v.len() >= uv_w * uv_h {
            packet.extend_from_slice(&data_v[..uv_w * uv_h]);
        } else {
            for row in 0..uv_h {
                let start = row * sv;
                if start + uv_w <= data_v.len() {
                    packet.extend_from_slice(&data_v[start..start + uv_w]);
                } else {
                    return;
                }
            }
        }

        {
            let mut guard = self.state.lock();
            guard.pending.insert(track_key.to_string(), packet);
        }
        self.notify.notify_one();
    }

    pub fn remove_track(&self, track_key: &str) {
        self.state.lock().pending.remove(track_key);
    }

    pub fn clear_all(&self) {
        self.state.lock().pending.clear();
    }
}
