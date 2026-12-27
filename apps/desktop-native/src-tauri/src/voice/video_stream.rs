use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;

use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use rand::RngCore;
use tokio::net::TcpListener;
use tokio::sync::Notify;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::Message;

use crate::voice::types::VideoStreamInfo;

struct ClientSlot {
    id: u64,
    /// Latest packed binary packet per track key (overwritten on every new frame so lag never accumulates)
    pending: Mutex<HashMap<String, Vec<u8>>>,
    notify: Notify,
}

/// Loopback-only (`127.0.0.1:0`) binary WebSocket server that streams raw packed I420 frames
/// from Rust's native LiveKit / WGC / Camera pipelines directly into WebView2's WebCodecs
/// `VideoFrame` decoder with zero Base64 overhead, buffer pooling, and latest-frame drop semantics.
#[derive(Clone)]
pub struct LocalVideoFrameServer {
    port: u16,
    token: String,
    clients: Arc<Mutex<Vec<Arc<ClientSlot>>>>,
    has_clients: Arc<AtomicUsize>,
    /// At most one spare across all tracks, released after the last viewer exits.
    spare_packet: Arc<Mutex<Option<Vec<u8>>>>,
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

        let clients: Arc<Mutex<Vec<Arc<ClientSlot>>>> = Arc::new(Mutex::new(Vec::new()));
        let has_clients = Arc::new(AtomicUsize::new(0));
        let spare_packet: Arc<Mutex<Option<Vec<u8>>>> = Arc::new(Mutex::new(None));
        let next_client_id = Arc::new(AtomicU64::new(1));

        let server = Self {
            port,
            token: token.clone(),
            clients: clients.clone(),
            has_clients: has_clients.clone(),
            spare_packet: spare_packet.clone(),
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
                let clients_arc = clients.clone();
                let count_arc = has_clients.clone();
                let spare_arc = spare_packet.clone();
                let client_id = next_client_id.fetch_add(1, Ordering::Relaxed);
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

                    let slot = Arc::new(ClientSlot {
                        id: client_id,
                        pending: Mutex::new(HashMap::new()),
                        notify: Notify::new(),
                    });
                    {
                        let mut guard = clients_arc.lock();
                        guard.push(slot.clone());
                        count_arc.store(guard.len(), Ordering::Relaxed);
                    }

                    let (mut write, mut read) = ws.split();

                    // A viewer can leave after the last frame. Do not wait for
                    // another frame to release the slot and recycled buffers.
                    let disconnected = async {
                        while let Some(Ok(msg)) = read.next().await {
                            if msg.is_close() {
                                break;
                            }
                        }
                    };
                    let send_frames = async {
                        loop {
                            slot.notify.notified().await;
                            let batch: Vec<Vec<u8>> = {
                                let mut guard = slot.pending.lock();
                                guard.drain().map(|(_, v)| v).collect()
                            };
                            for packet in batch {
                                if write.send(Message::Binary(packet.into())).await.is_err() {
                                    return;
                                }
                            }
                        }
                    };
                    tokio::select! {
                        _ = disconnected => {},
                        _ = send_frames => {},
                    }

                    let mut guard = clients_arc.lock();
                    guard.retain(|c| c.id != client_id);
                    let remaining = guard.len();
                    count_arc.store(remaining, Ordering::Relaxed);
                    if remaining == 0 {
                        spare_arc.lock().take();
                    }
                });
            }
        });

        Ok(server)
    }

    /// True while at least one WebView is attached; lets callers skip all per-frame work otherwise.
    pub fn has_clients(&self) -> bool {
        self.has_clients.load(Ordering::Relaxed) > 0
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
        let total_len = header_len + payload_len;
        let mut packet = self.spare_packet.lock().take().unwrap_or_default();
        packet.clear();
        packet.reserve_exact(total_len);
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

        let snapshot: Vec<Arc<ClientSlot>> = self.clients.lock().clone();
        if snapshot.is_empty() {
            return;
        }
        // Hand the original allocation to the last viewer. Keep a single
        // spare packet, including when several tracks share the connection.
        let mut viewers = snapshot.into_iter().peekable();
        while let Some(slot) = viewers.next() {
            let next = if viewers.peek().is_some() {
                packet.clone()
            } else {
                std::mem::take(&mut packet)
            };
            let replaced = slot.pending.lock().insert(track_key.to_string(), next);
            if let Some(old) = replaced {
                let mut spare = self.spare_packet.lock();
                if spare.is_none() && self.has_clients() {
                    *spare = Some(old);
                }
            }
            slot.notify.notify_one();
        }
    }

    pub fn remove_track(&self, track_key: &str) {
        let snapshot: Vec<Arc<ClientSlot>> = self.clients.lock().clone();
        for slot in snapshot {
            slot.pending.lock().remove(track_key);
        }
        self.spare_packet.lock().take();
    }

    pub fn clear_all(&self) {
        let snapshot: Vec<Arc<ClientSlot>> = self.clients.lock().clone();
        for slot in snapshot {
            slot.pending.lock().clear();
        }
        self.spare_packet.lock().take();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::time::{timeout, Duration};

    #[tokio::test]
    async fn idle_disconnect_releases_clients_and_buffers() {
        let server = LocalVideoFrameServer::start(&tokio::runtime::Handle::current()).unwrap();
        let info = server.info();
        let url = format!("ws://127.0.0.1:{}/?token={}", info.port, info.token);
        timeout(Duration::from_secs(5), async {
            let (mut first, _) = tokio_tungstenite::connect_async(&url).await.unwrap();
            let (mut second, _) = tokio_tungstenite::connect_async(&url).await.unwrap();
            while server.clients.lock().len() != 2 {
                tokio::task::yield_now().await;
            }
            server.push_i420("test", 2, 2, 42, &[1, 2, 3, 4], 2, &[5], 1, &[6], 1);
            let packet = first.next().await.unwrap().unwrap().into_data();
            assert_eq!(&packet[22..], &[1, 2, 3, 4, 5, 6]);
            assert_eq!(packet, second.next().await.unwrap().unwrap().into_data());
            *server.spare_packet.lock() = Some(vec![0; 256]);
            first.close(None).await.unwrap();
            while server.clients.lock().len() > 1 {
                tokio::task::yield_now().await;
            }
            assert!(server.has_clients());
            second.close(None).await.unwrap();
            while server.has_clients() || server.spare_packet.lock().is_some() {
                tokio::task::yield_now().await;
            }
        })
        .await
        .expect("disconnect must not wait for another video frame");
    }
}
