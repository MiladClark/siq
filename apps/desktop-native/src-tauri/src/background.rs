//! Native Rust background presence, notification, poke & incoming-call daemon.
//!
//! Runs inside the Rust host whenever the main window is hidden & suspended in the
//! system tray (when idle / not in a voice call), preserving real-time message/mention/DM
//! notifications, pokes, friend requests, and incoming DM call rings via `ui_sounds`
//! and Windows toast notifications while WebView2 stays suspended at 0% CPU.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Manager};
use tokio::sync::Notify;

#[cfg(windows)]
use crate::notify;
use crate::{session, ui_sounds};

const DEFAULT_API_ORIGIN: &str = match option_env!("SIQ_API_ORIGIN") {
  Some(v) if !v.is_empty() => v,
  _ => "https://involved.ir",
};

const MAX_SEEN_IDS: usize = 250;

#[derive(Default)]
struct BoundedSet {
  set: HashSet<String>,
  order: VecDeque<String>,
}

impl BoundedSet {
  fn insert_if_new(&mut self, id: String) -> bool {
    if self.set.contains(&id) {
      return false;
    }
    self.set.insert(id.clone());
    self.order.push_back(id);
    while self.order.len() > MAX_SEEN_IDS {
      if let Some(oldest) = self.order.pop_front() {
        self.set.remove(&oldest);
      }
    }
    true
  }

  fn seed(&mut self, ids: impl IntoIterator<Item = String>) {
    for id in ids {
      self.insert_if_new(id);
    }
  }
}

#[derive(Clone)]
pub struct BackgroundState {
  inner: Arc<BackgroundInner>,
}

impl Default for BackgroundState {
  fn default() -> Self {
    Self {
      inner: Arc::new(BackgroundInner {
        window_open: AtomicBool::new(true),
        wakeup: Notify::new(),
        last_server_time: Mutex::new(None),
        presence_status: Mutex::new(String::new()),
        known_friends: Mutex::new(None),
        seen_notifications: Mutex::new(BoundedSet::default()),
        seen_pokes: Mutex::new(BoundedSet::default()),
        seen_calls: Mutex::new(BoundedSet::default()),
      }),
    }
  }
}

struct BackgroundInner {
  window_open: AtomicBool,
  wakeup: Notify,
  last_server_time: Mutex<Option<String>>,
  presence_status: Mutex<String>,
  known_friends: Mutex<Option<HashMap<String, String>>>,
  seen_notifications: Mutex<BoundedSet>,
  seen_pokes: Mutex<BoundedSet>,
  seen_calls: Mutex<BoundedSet>,
}

impl BackgroundState {
  pub fn set_window_open(&self, open: bool) {
    self.inner.window_open.store(open, Ordering::SeqCst);
    if !open {
      self.inner.wakeup.notify_one();
    }
  }

  pub fn sync_from_frontend(&self, ctx: PresenceContextPayload) {
    if let Some(t) = ctx.server_time.filter(|s| !s.trim().is_empty()) {
      if let Ok(mut guard) = self.inner.last_server_time.lock() {
        *guard = Some(t);
      }
    }
    if let Some(status) = ctx.presence_status.filter(|s| !s.trim().is_empty()) {
      if let Ok(mut guard) = self.inner.presence_status.lock() {
        *guard = status;
      }
    }
    if let Some(friends) = ctx.friends {
      let mut map = HashMap::with_capacity(friends.len());
      for f in friends {
        map.insert(f.friendship_id, f.direction);
      }
      if let Ok(mut guard) = self.inner.known_friends.lock() {
        *guard = Some(map);
      }
    }
    if let Some(ids) = ctx.seen_notification_ids {
      if let Ok(mut guard) = self.inner.seen_notifications.lock() {
        guard.seed(ids);
      }
    }
    if let Some(ids) = ctx.seen_poke_ids {
      if let Ok(mut guard) = self.inner.seen_pokes.lock() {
        guard.seed(ids);
      }
    }
  }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FriendSummary {
  pub friendship_id: String,
  pub direction: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresenceContextPayload {
  pub server_time: Option<String>,
  pub presence_status: Option<String>,
  pub friends: Option<Vec<FriendSummary>>,
  pub seen_notification_ids: Option<Vec<String>>,
  pub seen_poke_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiskPrefsSubset {
  #[serde(default = "default_true")]
  system_notifications: bool,
  #[serde(default = "default_true")]
  allow_pokes: bool,
  #[serde(default = "default_true")]
  sounds_enabled: bool,
  #[serde(default = "default_sound_volume")]
  sound_volume: f32,
}

fn default_true() -> bool {
  true
}

fn default_sound_volume() -> f32 {
  0.65
}

impl Default for DiskPrefsSubset {
  fn default() -> Self {
    Self {
      system_notifications: true,
      allow_pokes: true,
      sounds_enabled: true,
      sound_volume: default_sound_volume(),
    }
  }
}

fn read_disk_prefs(app: &AppHandle) -> DiskPrefsSubset {
  let Ok(dir) = app.path().app_config_dir() else {
    return DiskPrefsSubset::default();
  };
  let Ok(raw) = std::fs::read_to_string(dir.join("preferences.json")) else {
    return DiskPrefsSubset::default();
  };
  serde_json::from_str::<DiskPrefsSubset>(&raw).unwrap_or_default()
}

fn play_effect_if_enabled(prefs: &DiskPrefsSubset, name: &str) {
  if prefs.sounds_enabled && prefs.sound_volume > 0.0 {
    ui_sounds::desktop_play_sound(name.to_string(), prefs.sound_volume);
  }
}

fn start_ringtone_with_timeout(prefs: &DiskPrefsSubset, state: Arc<BackgroundInner>, max_dur: Duration) {
  if !prefs.sounds_enabled || prefs.sound_volume <= 0.0 {
    return;
  }
  ui_sounds::desktop_set_ringtone("incoming".to_string(), prefs.sound_volume);
  tauri::async_runtime::spawn(async move {
    tokio::time::sleep(max_dur).await;
    if !state.window_open.load(Ordering::SeqCst) {
      ui_sounds::desktop_set_ringtone("none".to_string(), 0.0);
    }
  });
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresenceResponse {
  server_time: Option<String>,
  #[serde(default)]
  friends: Vec<PresenceFriend>,
  #[serde(default)]
  incoming_calls: Vec<PresenceCall>,
  #[serde(default)]
  incoming_pokes: Vec<PresencePoke>,
  #[serde(default)]
  recent_notifications: Vec<PresenceNotification>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresenceFriend {
  friendship_id: String,
  direction: String,
  user: PresenceUser,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresenceUser {
  username: String,
  display_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresenceCall {
  dm_conversation_id: String,
  started_at_ms: i64,
  caller: PresenceUser,
  #[serde(default)]
  with_video: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresencePoke {
  id: String,
  server_id: Option<String>,
  channel_id: Option<String>,
  channel_name: Option<String>,
  from_user_id: String,
  from_display_name: String,
  from_username: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresenceNotification {
  id: String,
  #[serde(default)]
  mentioned: bool,
  #[serde(default)]
  channel_id: String,
  dm_conversation_id: Option<String>,
  server_id: Option<String>,
  #[serde(default)]
  channel_name: String,
  author_display_name: String,
  #[serde(default)]
  content: String,
  #[serde(default)]
  has_attachments: bool,
}

pub fn start_watcher(app: AppHandle) {
  let state = app.state::<BackgroundState>().inner().inner.clone();
  let client = reqwest::Client::builder()
    .timeout(Duration::from_secs(12))
    .user_agent("siqord-desktop/0.9")
    .build()
    .unwrap_or_else(|_| reqwest::Client::new());

  tauri::async_runtime::spawn(async move {
    let mut error_streak: u32 = 0;

    loop {
      if state.window_open.load(Ordering::SeqCst) {
        tokio::select! {
          _ = state.wakeup.notified() => {}
          _ = tokio::time::sleep(Duration::from_secs(10)) => {}
        }
        continue;
      }

      let token = session::load_session_token_for_origin(DEFAULT_API_ORIGIN)
        .ok()
        .flatten()
        .filter(|t| !t.trim().is_empty());

      let Some(token) = token else {
        tokio::select! {
          _ = state.wakeup.notified() => {}
          _ = tokio::time::sleep(Duration::from_secs(15)) => {}
        }
        continue;
      };

      let since = state
        .last_server_time
        .lock()
        .ok()
        .and_then(|g| g.clone());

      let mut url = format!("{DEFAULT_API_ORIGIN}/api/presence");
      if let Some(ref since_val) = since {
        if let Ok(mut parsed) = url::Url::parse(&url) {
          parsed.query_pairs_mut().append_pair("since", since_val);
          url = parsed.to_string();
        }
      }

      let resp = client
        .get(&url)
        .header("Authorization", format!("Bearer {token}"))
        .header("X-SIQ-Client", "desktop")
        .header("Cache-Control", "no-store")
        .send()
        .await;

      match resp {
        Ok(r) if r.status().is_success() => {
          error_streak = 0;
          if let Ok(payload) = r.json::<PresenceResponse>().await {
            process_presence_payload(&app, &state, payload);
          }
        }
        Ok(r) if r.status().as_u16() == 401 => {
          // Signed out or expired session; wait quietly until user signs in again
          tokio::select! {
            _ = state.wakeup.notified() => {}
            _ = tokio::time::sleep(Duration::from_secs(30)) => {}
          }
          continue;
        }
        _ => {
          error_streak = (error_streak + 1).min(4);
        }
      }

      let wait_secs = if error_streak > 0 {
        5 * (1u64 << error_streak.min(2))
      } else {
        5
      };

      tokio::select! {
        _ = state.wakeup.notified() => {}
        _ = tokio::time::sleep(Duration::from_secs(wait_secs)) => {}
      }
    }
  });
}

fn process_presence_payload(app: &AppHandle, state: &Arc<BackgroundInner>, payload: PresenceResponse) {
  // If WebView reopened while the HTTP call was in flight, let WebView handle UI & sounds.
  if state.window_open.load(Ordering::SeqCst) {
    return;
  }

  if let Some(t) = payload.server_time {
    if let Ok(mut guard) = state.last_server_time.lock() {
      *guard = Some(t);
    }
  }

  let prefs = read_disk_prefs(app);
  let is_dnd = state
    .presence_status
    .lock()
    .map(|s| s.as_str() == "dnd")
    .unwrap_or(false);

  // 1. Incoming Pokes
  if prefs.allow_pokes {
    let mut fresh_pokes = Vec::new();
    if let Ok(mut seen) = state.seen_pokes.lock() {
      for poke in payload.incoming_pokes {
        if seen.insert_if_new(poke.id.clone()) {
          fresh_pokes.push(poke);
        }
      }
    }
    if !fresh_pokes.is_empty() {
      if !is_dnd {
        play_effect_if_enabled(&prefs, "poke");
      }
      if prefs.system_notifications {
        for poke in fresh_pokes.into_iter().take(2) {
          let where_str = poke
            .channel_name
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|c| format!(" from {c}"))
            .unwrap_or_default();
          let route = match (&poke.channel_id, &poke.server_id) {
            (Some(cid), Some(sid)) if !cid.is_empty() => format!("poke:{sid}:{cid}"),
            _ => format!("poke:dm:{}", poke.from_user_id),
          };
          #[cfg(windows)]
          let _ = notify::show_system_toast(
            app,
            &format!("{} poked you!", poke.from_display_name),
            &format!(
              "Hey! {} (@{}) wants your attention{where_str}.",
              poke.from_display_name, poke.from_username
            ),
            Some(&format!("poke-{}", poke.from_user_id)),
            Some(route),
          );
          #[cfg(not(windows))]
          let _ = (where_str, route);
        }
      }
    }
  }

  // 2. Incoming DM Calls
  let mut fresh_calls = Vec::new();
  if let Ok(mut seen) = state.seen_calls.lock() {
    for call in payload.incoming_calls {
      let key = format!("{}:{}", call.dm_conversation_id, call.started_at_ms);
      if seen.insert_if_new(key) {
        fresh_calls.push(call);
      }
    }
  }
  if !fresh_calls.is_empty() {
    if !is_dnd {
      start_ringtone_with_timeout(&prefs, state.clone(), Duration::from_secs(25));
    }
    if prefs.system_notifications {
      for call in fresh_calls {
        let caller_name = call
          .caller
          .display_name
          .as_deref()
          .filter(|s| !s.is_empty())
          .unwrap_or(&call.caller.username);
        let kind_label = if call.with_video {
          "Incoming video call"
        } else {
          "Incoming voice call"
        };
        #[cfg(windows)]
        let _ = notify::show_system_toast(
          app,
          caller_name,
          kind_label,
          Some(&format!("call-{}", call.dm_conversation_id)),
          Some(format!("dm:{}", call.dm_conversation_id)),
        );
        #[cfg(not(windows))]
        let _ = (caller_name, kind_label);
      }
    }
  }

  // 3. New Messages / Mentions / DMs
  let mut fresh_msgs = Vec::new();
  if let Ok(mut seen) = state.seen_notifications.lock() {
    for msg in payload.recent_notifications {
      let seen_key = if msg.mentioned {
        format!("mention:{}", msg.id)
      } else {
        msg.id.clone()
      };
      if seen.insert_if_new(seen_key) {
        fresh_msgs.push(msg);
      }
    }
  }
  if !fresh_msgs.is_empty() {
    if !is_dnd {
      play_effect_if_enabled(&prefs, "notification");
    }
    if prefs.system_notifications {
      let count = fresh_msgs.len();
      let skip = count.saturating_sub(3);
      for msg in fresh_msgs.into_iter().skip(skip) {
        let is_dm = msg
          .dm_conversation_id
          .as_deref()
          .is_some_and(|s| !s.is_empty());
        let where_str = if is_dm || msg.channel_name.is_empty() {
          String::new()
        } else {
          format!(" · #{}", msg.channel_name)
        };
        let title = if msg.mentioned {
          format!("{} mentioned you{where_str}", msg.author_display_name)
        } else {
          format!("{}{where_str}", msg.author_display_name)
        };
        let body = if !msg.content.trim().is_empty() {
          msg.content.trim().to_string()
        } else if msg.has_attachments {
          "Sent an attachment".to_string()
        } else {
          "New message".to_string()
        };
        let tag = msg
          .dm_conversation_id
          .as_deref()
          .filter(|s| !s.is_empty())
          .unwrap_or(&msg.channel_id);
        let route = if let Some(dm_id) = msg.dm_conversation_id.as_deref().filter(|s| !s.is_empty())
        {
          format!("dm:{dm_id}")
        } else if let Some(srv_id) = msg.server_id.as_deref().filter(|s| !s.is_empty()) {
          format!("channel:{srv_id}:{}", msg.channel_id)
        } else {
          format!("channel::{}", msg.channel_id)
        };
        #[cfg(windows)]
        let _ = notify::show_system_toast(app, &title, &body, Some(tag), Some(route));
        #[cfg(not(windows))]
        let _ = (title, body, tag, route);
      }
    }
  }

  // 4. Friend Requests & Accepted Requests
  let mut friend_alerts: Vec<(String, String, String)> = Vec::new();
  let next_map: HashMap<String, String> = payload
    .friends
    .iter()
    .map(|f| (f.friendship_id.clone(), f.direction.clone()))
    .collect();

  if let Ok(mut guard) = state.known_friends.lock() {
    if let Some(ref prev_map) = *guard {
      for f in &payload.friends {
        let prev = prev_map.get(&f.friendship_id).map(String::as_str);
        let name = f
          .user
          .display_name
          .as_deref()
          .filter(|s| !s.is_empty())
          .unwrap_or(&f.user.username);
        if f.direction == "incoming" && prev != Some("incoming") {
          friend_alerts.push((
            "Friend request".to_string(),
            format!("{name} (@{}) wants to be friends.", f.user.username),
            "friends:pending".to_string(),
          ));
        } else if f.direction == "friend" && prev == Some("outgoing") {
          friend_alerts.push((
            "Request accepted".to_string(),
            format!("{name} accepted your friend request."),
            "friends:online".to_string(),
          ));
        }
      }
    }
    *guard = Some(next_map);
  }

  if !friend_alerts.is_empty() {
    if !is_dnd {
      play_effect_if_enabled(&prefs, "notification");
    }
    if prefs.system_notifications {
      for (title, body, route) in friend_alerts {
        #[cfg(windows)]
        let _ = notify::show_system_toast(app, &title, &body, Some(&route), Some(route.clone()));
        #[cfg(not(windows))]
        let _ = (title, body, route);
      }
    }
  }
}

#[tauri::command]
pub fn desktop_sync_presence_context(
  state: tauri::State<'_, BackgroundState>,
  ctx: PresenceContextPayload,
) {
  state.sync_from_frontend(ctx);
}
