//! AnyDesk-style Remote Control input injection for Windows (`SendInput`).
//!
//! Security & safety model:
//! - Disabled by default. Only executes input when the host explicitly calls `desktop_rc_grant`
//!   for a specific LiveKit participant identity AND a local screen share is active.
//! - Sender identity is stamped directly inside `engine.rs` from LiveKit's authenticated
//!   `RoomEvent::DataReceived` participant — client JSON can never spoof the sender.
//! - Tracks every held mouse button and virtual key so revoking control, stopping screen
//!   share, disconnecting voice, or missing heartbeats for 15s automatically releases all
//!   held inputs (no stuck keys or dragged mouse buttons).
//! - Coordinates are strictly normalized (0.0..=1.0) against the shared monitor or window
//!   bounds and converted to virtual-desktop absolute units (0..=65535).

use std::collections::{HashMap, HashSet};
const REQUEST_TTL: Duration = Duration::from_secs(25);
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

const HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_WHEEL_DELTA: i32 = 1200;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SharedTarget {
    Monitor(usize),
    Window(usize),
}

#[derive(Debug, Clone)]
struct ActiveSession {
    id: String,
    controller_id: String,
    controller_name: String,
    last_activity: Instant,
    pressed_buttons: HashSet<u8>,
    pressed_vks: HashSet<(u16, bool)>,
}

#[derive(Default)]
struct RcState {
    pending: HashMap<String, (String, Instant)>,
    target: Option<SharedTarget>,
    session: Option<ActiveSession>,
    app: Option<AppHandle>,
}

static STATE: OnceLock<Mutex<RcState>> = OnceLock::new();

fn state() -> &'static Mutex<RcState> {
    STATE.get_or_init(|| Mutex::new(RcState::default()))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RcStatus {
    pub session: Option<String>,
    pub active: bool,
    pub controller_id: Option<String>,
    pub controller_name: Option<String>,
    pub has_target: bool,
}

pub fn init_app_handle(app: AppHandle) {
    if let Ok(mut g) = state().lock() {
        g.app = Some(app);
    }
}

pub fn valid_session_id(id: &str) -> bool {
    id.len() == 36 && id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
}

impl RcState {
    fn status(&self) -> RcStatus {
        RcStatus {
            active: self.session.is_some(),
            controller_id: self.session.as_ref().map(|s| s.controller_id.clone()),
            controller_name: self.session.as_ref().map(|s| s.controller_name.clone()),
            session: self.session.as_ref().map(|s| s.id.clone()),
            has_target: self.target.is_some(),
        }
    }

    // Serialize key release with input delivery. Nothing queued before Stop can run afterwards.
    fn revoke(&mut self) {
        if let Some(s) = self.session.take() {
            release_inputs(&s.pressed_buttons, &s.pressed_vks);
            if let Some(app) = &self.app {
                let _ = app.emit("siq://rc-revoked", s.id);
            }
        }
    }

    fn expire(&mut self) {
        if self
            .session
            .as_ref()
            .is_some_and(|s| s.last_activity.elapsed() >= HEARTBEAT_TIMEOUT)
        {
            self.revoke();
        }
    }

    fn matches(&self, peer: &str, id: &str) -> bool {
        self.session
            .as_ref()
            .is_some_and(|s| s.controller_id == peer && s.id == id)
    }
}

pub fn set_shared_target(target: Option<SharedTarget>) {
    if let Ok(mut g) = state().lock() {
        g.pending.clear();
        g.revoke();
        g.target = target;
    }
}

pub fn revoke_all() {
    if let Ok(mut g) = state().lock() {
        g.pending.clear();
        g.revoke();
    }
}

pub fn retain_viewers(keep: impl Fn(&str) -> bool) {
    if let Ok(mut g) = state().lock() {
        g.pending.retain(|peer, _| keep(peer));
        if g.session.as_ref().is_some_and(|s| !keep(&s.controller_id)) {
            g.revoke();
        }
    }
}

pub fn peer_left(peer: &str) {
    retain_viewers(|id| id != peer);
}

pub fn remember_request(peer: &str, id: &str) {
    if let Ok(mut g) = state().lock() {
        g.expire();
        if g.target.is_some() && g.session.is_none() && valid_session_id(id) {
            g.pending.retain(|_, (_, at)| at.elapsed() < REQUEST_TTL);
            g.pending
                .entry(peer.to_owned())
                .or_insert_with(|| (id.to_owned(), Instant::now()));
        }
    }
}

pub fn stop_session(peer: &str, id: &str) {
    if let Ok(mut g) = state().lock() {
        if g.pending
            .get(peer)
            .is_some_and(|(pending, _)| pending == id)
        {
            g.pending.remove(peer);
        }
        if g.matches(peer, id) {
            g.revoke();
        }
    }
}

pub fn touch_heartbeat(peer: &str, id: &str) {
    if let Ok(mut g) = state().lock() {
        g.expire();
        if let Some(s) = g
            .session
            .as_mut()
            .filter(|s| s.controller_id == peer && s.id == id)
        {
            s.last_activity = Instant::now();
        }
    }
}

#[tauri::command]
pub fn desktop_rc_status() -> Result<RcStatus, String> {
    let mut g = state().lock().map_err(|_| "Control unavailable")?;
    g.expire();
    Ok(g.status())
}

#[tauri::command]
pub fn desktop_rc_grant(
    controller_id: String,
    controller_name: String,
    session: String,
) -> Result<RcStatus, String> {
    let mut g = state().lock().map_err(|_| "Control unavailable")?;
    g.expire();
    if g.target.is_none()
        || g.session.is_some()
        || !g
            .pending
            .get(&controller_id)
            .is_some_and(|(id, at)| *id == session && at.elapsed() < REQUEST_TTL)
    {
        return Err("Request expired or stream busy".into());
    }
    g.pending.clear();
    g.session = Some(ActiveSession {
        id: session.clone(),
        controller_id,
        controller_name: controller_name.chars().take(64).collect(),
        last_activity: Instant::now(),
        pressed_buttons: HashSet::new(),
        pressed_vks: HashSet::new(),
    });
    // Clear any stale Escape toggle bit from before this control session began.
    #[cfg(windows)]
    unsafe {
        let _ = windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(0x1b);
    }
    // This guard is independent of timers in WebView2 (which may be suspended).
    if std::thread::Builder::new()
        .name("siq-control-guard".into())
        .spawn(move || loop {
            std::thread::sleep(Duration::from_millis(20));
            let Ok(mut g) = state().lock() else {
                break;
            };
            if g.session.as_ref().is_none_or(|s| s.id != session) {
                break;
            }
            g.expire();
            #[cfg(windows)]
            {
                let esc =
                    unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(0x1b) };
                // Check both high bit (currently held) and low bit (tapped since last poll)
                // so even a single fast Esc press immediately kicks out the controller.
                if esc < 0
                    || (esc & 1) != 0
                    || g.target.is_none_or(|t| win::target_rect(t).is_none())
                {
                    g.revoke();
                }
            }
        })
        .is_err()
    {
        g.revoke();
        return Err("Cannot start emergency stop".into());
    }
    Ok(g.status())
}

#[tauri::command]
pub fn desktop_rc_revoke(session: String) -> Result<RcStatus, String> {
    let mut g = state().lock().map_err(|_| "Control unavailable")?;
    g.pending.retain(|_, (id, _)| id != &session);
    if g.session.as_ref().is_some_and(|s| s.id == session) {
        g.revoke();
    }
    Ok(g.status())
}

pub fn handle_incoming_input(sender_id: &str, msg: &serde_json::Value) {
    let Ok(mut g) = state().lock() else { return };
    g.expire();
    let Some(id) = msg["session"].as_str() else {
        return;
    };
    if !g.matches(sender_id, id) {
        return;
    }
    let Some(target) = g.target else { return };
    let Some(s) = g.session.as_mut() else { return };
    let Some(op) = msg["op"].as_str() else { return };
    let pos = || -> Option<(f64, f64)> {
        let (x, y) = (msg["x"].as_f64()?, msg["y"].as_f64()?);
        ((0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y)).then_some((x, y))
    };
    let sent = match op {
        "release_all" => {
            release_inputs(&s.pressed_buttons, &s.pressed_vks);
            s.pressed_buttons.clear();
            s.pressed_vks.clear();
            true
        }
        "move" => {
            let Some((x, y)) = pos() else { return };
            inject_mouse_move(target, x, y)
        }
        "mdown" | "mup" => {
            let Some((x, y)) = pos() else { return };
            let Some(btn) = msg["btn"].as_u64().filter(|v| *v <= 2).map(|v| v as u8) else {
                return;
            };
            let down = op == "mdown";
            if down == s.pressed_buttons.contains(&btn) {
                return;
            }
            if down {
                s.pressed_buttons.insert(btn);
            }
            let ok = inject_mouse_button(target, x, y, btn, down);
            if ok && !down {
                s.pressed_buttons.remove(&btn);
            }
            ok
        }
        "wheel" => {
            let delta = |key: &str| {
                msg[key]
                    .as_i64()
                    .unwrap_or_default()
                    .clamp(-i64::from(MAX_WHEEL_DELTA), i64::from(MAX_WHEEL_DELTA))
                    as i32
            };
            let (dx, dy) = (delta("dx"), delta("dy"));
            if dx == 0 && dy == 0 {
                return;
            }
            win::wheel_allowed(target) && inject_wheel(dx, dy)
        }
        "kdown" | "kup" => {
            let Some(vk) = msg["vk"]
                .as_u64()
                .filter(|v| (1..=254).contains(v))
                .map(|v| v as u16)
            else {
                return;
            };
            if vk == 0x1b {
                g.revoke();
                return;
            }
            let ext = msg["ext"].as_bool().unwrap_or(false) || is_extended_vk(vk);
            let down = op == "kdown";
            if !down && !s.pressed_vks.contains(&(vk, ext)) {
                return;
            }
            if down {
                s.pressed_vks.insert((vk, ext));
            }
            let ok = win::keyboard_allowed(target) && inject_key(vk, ext, down);
            if ok && !down {
                s.pressed_vks.remove(&(vk, ext));
            }
            ok
        }
        _ => return,
    };
    if !sent {
        g.revoke();
    }
}

fn is_extended_vk(vk: u16) -> bool {
    matches!(
        vk,
        0x21..=0x28 // PageUp, PageDown, End, Home, Left, Up, Right, Down
            | 0x2D // Insert
            | 0x2E // Delete
            | 0x5B..=0x5D // LWin, RWin, Apps
            | 0x6F // Divide
            | 0xA3 // RControl
            | 0xA5 // RMenu (Right Alt)
            | 0x90 // NumLock
    )
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::mem::size_of;
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, HMONITOR, MONITORINFO};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS,
        KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_HWHEEL,
        MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
        MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK,
        MOUSEEVENTF_WHEEL, MOUSEINPUT, VIRTUAL_KEY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, GetWindowRect, IsWindow, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN,
        SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    };

    fn matches_window(window: usize, point: windows::Win32::Foundation::POINT) -> bool {
        use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, WindowFromPoint, GA_ROOT};
        unsafe { GetAncestor(WindowFromPoint(point), GA_ROOT).0 as usize == window }
    }

    pub fn keyboard_allowed(target: SharedTarget) -> bool {
        use windows::Win32::Graphics::Gdi::{MonitorFromWindow, MONITOR_DEFAULTTONULL};
        use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
        unsafe {
            let hwnd = GetForegroundWindow();
            match target {
                SharedTarget::Monitor(handle) => {
                    MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL).0 as usize == handle
                }
                SharedTarget::Window(handle) => hwnd.0 as usize == handle,
            }
        }
    }

    pub fn wheel_allowed(target: SharedTarget) -> bool {
        use windows::Win32::Graphics::Gdi::{MonitorFromPoint, MONITOR_DEFAULTTONULL};
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut point = windows::Win32::Foundation::POINT::default();
        unsafe {
            if GetCursorPos(&mut point).is_err() || !keyboard_allowed(target) {
                return false;
            }
            match target {
                SharedTarget::Window(hwnd) => matches_window(hwnd, point),
                SharedTarget::Monitor(handle) => {
                    MonitorFromPoint(point, MONITOR_DEFAULTTONULL).0 as usize == handle
                }
            }
        }
    }

    pub fn target_rect(target: SharedTarget) -> Option<RECT> {
        unsafe {
            match target {
                SharedTarget::Monitor(handle) => {
                    let hmon = HMONITOR(handle as *mut core::ffi::c_void);
                    let mut info = MONITORINFO {
                        cbSize: size_of::<MONITORINFO>() as u32,
                        ..Default::default()
                    };
                    if GetMonitorInfoW(hmon, &mut info).as_bool() {
                        Some(info.rcMonitor)
                    } else {
                        None
                    }
                }
                SharedTarget::Window(handle) => {
                    let hwnd = HWND(handle as *mut core::ffi::c_void);
                    if !IsWindow(Some(hwnd)).as_bool() {
                        return None;
                    }
                    let mut rect = RECT::default();
                    if GetWindowRect(hwnd, &mut rect).is_ok()
                        && rect.right > rect.left
                        && rect.bottom > rect.top
                    {
                        Some(rect)
                    } else {
                        None
                    }
                }
            }
        }
    }

    fn normalized_virtual_coords(target: SharedTarget, nx: f64, ny: f64) -> Option<(i32, i32)> {
        let rect = target_rect(target)?;
        let w = (rect.right - rect.left).max(1) as f64;
        let h = (rect.bottom - rect.top).max(1) as f64;
        let screen_x = rect.left as f64 + nx.clamp(0.0, 1.0) * (w - 1.0);
        let screen_y = rect.top as f64 + ny.clamp(0.0, 1.0) * (h - 1.0);
        if let SharedTarget::Window(handle) = target {
            let point = windows::Win32::Foundation::POINT {
                x: screen_x.round() as i32,
                y: screen_y.round() as i32,
            };
            if !matches_window(handle, point) {
                return None;
            }
        }

        unsafe {
            let vx = GetSystemMetrics(SM_XVIRTUALSCREEN) as f64;
            let vy = GetSystemMetrics(SM_YVIRTUALSCREEN) as f64;
            let vw = (GetSystemMetrics(SM_CXVIRTUALSCREEN) - 1).max(1) as f64;
            let vh = (GetSystemMetrics(SM_CYVIRTUALSCREEN) - 1).max(1) as f64;
            let abs_x = (((screen_x - vx) * 65535.0) / vw)
                .round()
                .clamp(0.0, 65535.0) as i32;
            let abs_y = (((screen_y - vy) * 65535.0) / vh)
                .round()
                .clamp(0.0, 65535.0) as i32;
            Some((abs_x, abs_y))
        }
    }

    fn send_inputs(inputs: &[INPUT]) -> bool {
        inputs.is_empty()
            || unsafe { SendInput(inputs, size_of::<INPUT>() as i32) as usize == inputs.len() }
    }

    fn mouse_input(
        dx: i32,
        dy: i32,
        mouse_data: u32,
        flags: windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS,
    ) -> INPUT {
        INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx,
                    dy,
                    mouseData: mouse_data,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    pub fn inject_mouse_move(target: SharedTarget, nx: f64, ny: f64) -> bool {
        let Some((ax, ay)) = normalized_virtual_coords(target, nx, ny) else {
            return false;
        };
        let input = mouse_input(
            ax,
            ay,
            0,
            MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
        );
        send_inputs(&[input])
    }

    pub fn inject_mouse_button(
        target: SharedTarget,
        nx: f64,
        ny: f64,
        btn: u8,
        down: bool,
    ) -> bool {
        let Some((ax, ay)) = normalized_virtual_coords(target, nx, ny) else {
            return false;
        };
        let move_in = mouse_input(
            ax,
            ay,
            0,
            MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
        );
        let flag = match (btn, down) {
            (0, true) => MOUSEEVENTF_LEFTDOWN,
            (0, false) => MOUSEEVENTF_LEFTUP,
            (1, true) => MOUSEEVENTF_MIDDLEDOWN,
            (1, false) => MOUSEEVENTF_MIDDLEUP,
            (2, true) => MOUSEEVENTF_RIGHTDOWN,
            (2, false) => MOUSEEVENTF_RIGHTUP,
            _ => return false,
        };
        let btn_in = mouse_input(
            ax,
            ay,
            0,
            flag | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
        );
        send_inputs(&[move_in, btn_in])
    }

    pub fn inject_wheel(dx: i32, dy: i32) -> bool {
        let mut inputs = Vec::with_capacity(2);
        if dy != 0 {
            inputs.push(mouse_input(0, 0, dy as u32, MOUSEEVENTF_WHEEL));
        }
        if dx != 0 {
            inputs.push(mouse_input(0, 0, dx as u32, MOUSEEVENTF_HWHEEL));
        }
        send_inputs(&inputs)
    }

    pub fn inject_key(vk: u16, ext: bool, down: bool) -> bool {
        let mut flags = KEYBD_EVENT_FLAGS(0);
        if ext {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        if !down {
            flags |= KEYEVENTF_KEYUP;
        }
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(vk),
                    wScan: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        send_inputs(&[input])
    }

    pub fn release_inputs(btns: &HashSet<u8>, vks: &HashSet<(u16, bool)>) {
        let mut inputs = Vec::with_capacity(btns.len() + vks.len());
        for &btn in btns {
            let flag = match btn {
                0 => MOUSEEVENTF_LEFTUP,
                1 => MOUSEEVENTF_MIDDLEUP,
                2 => MOUSEEVENTF_RIGHTUP,
                _ => continue,
            };
            inputs.push(mouse_input(0, 0, 0, flag));
        }
        for &(vk, ext) in vks {
            let mut flags = KEYEVENTF_KEYUP;
            if ext {
                flags |= KEYEVENTF_EXTENDEDKEY;
            }
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(vk),
                        wScan: 0,
                        dwFlags: flags,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
        }
        send_inputs(&inputs);
    }
}

use win::{inject_key, inject_mouse_button, inject_mouse_move, inject_wheel, release_inputs};

#[cfg(not(windows))]
mod win {
    use super::*;
    pub fn keyboard_allowed(_: SharedTarget) -> bool {
        false
    }
    pub fn wheel_allowed(_: SharedTarget) -> bool {
        false
    }
    pub fn inject_mouse_move(_: SharedTarget, _: f64, _: f64) -> bool {
        false
    }
    pub fn inject_mouse_button(_: SharedTarget, _: f64, _: f64, _: u8, _: bool) -> bool {
        false
    }
    pub fn inject_key(_: u16, _: bool, _: bool) -> bool {
        false
    }
    pub fn inject_wheel(_: i32, _: i32) -> bool {
        false
    }
    pub fn release_inputs(_: &HashSet<u8>, _: &HashSet<(u16, bool)>) {}
}

#[cfg(test)]
mod tests {
    use super::*;
    const ID: &str = "f19e3c67-9c6d-42ac-b187-28f0e255d305";
    fn fixture() -> RcState {
        RcState {
            session: Some(ActiveSession {
                id: ID.into(),
                controller_id: "viewer".into(),
                controller_name: "Viewer".into(),
                last_activity: Instant::now(),
                pressed_buttons: HashSet::new(),
                pressed_vks: HashSet::new(),
            }),
            ..Default::default()
        }
    }
    #[test]
    fn only_matching_viewer_and_request_have_control() {
        let g = fixture();
        assert!(g.matches("viewer", ID));
        assert!(!g.matches("observer", ID));
        assert!(!g.matches("viewer", "old-session"));
    }
    #[test]
    fn expiry_removes_the_controller_without_new_input() {
        let mut g = fixture();
        g.expire();
        assert!(g.status().active);
        g.session.as_mut().unwrap().last_activity = Instant::now() - HEARTBEAT_TIMEOUT;
        g.expire();
        assert!(!g.status().active);
        assert!(g.status().session.is_none());
    }
    #[test]
    fn stop_and_leave_invalidate_pending_grants() {
        set_shared_target(Some(SharedTarget::Monitor(1)));
        remember_request("viewer", ID);
        stop_session("viewer", ID);
        assert!(desktop_rc_grant("viewer".into(), "Viewer".into(), ID.into()).is_err());
        remember_request("viewer", ID);
        peer_left("viewer");
        assert!(desktop_rc_grant("viewer".into(), "Viewer".into(), ID.into()).is_err());
        remember_request("viewer", ID);
        set_shared_target(None);
        assert!(desktop_rc_grant("viewer".into(), "Viewer".into(), ID.into()).is_err());
    }
}
