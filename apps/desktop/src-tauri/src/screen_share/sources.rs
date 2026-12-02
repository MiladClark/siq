use super::types::{CaptureSource, CaptureSourceKind, CaptureSourcesSnapshot};

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::path::Path;

    use base64::Engine as _;
    use jpeg_encoder::{ColorType, Encoder};
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
        GetMonitorInfoW, ReleaseDC, SelectObject, SetBrushOrgEx, SetStretchBltMode, StretchBlt,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HALFTONE, HDC, HMONITOR,
        MONITORINFO, SRCCOPY,
    };
    use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
    use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, IsIconic, PW_RENDERFULLCONTENT,
    };
    use windows_capture::monitor::Monitor;
    use windows_capture::window::Window;

    use super::{CaptureSource, CaptureSourceKind, CaptureSourcesSnapshot};

    const THUMB_MAX_W: u32 = 320;
    const THUMB_MAX_H: u32 = 180;
    const MAX_WINDOWS_LISTED: usize = 28;
    const MAX_WINDOW_THUMBNAILS: usize = 18;

    #[repr(C)]
    struct RtlOsVersionInfoW {
        dw_os_version_info_size: u32,
        dw_major_version: u32,
        dw_minor_version: u32,
        dw_build_number: u32,
        dw_platform_id: u32,
        sz_csd_version: [u16; 128],
    }

    pub fn windows_build_number() -> u32 {
        unsafe {
            let ntdll: Vec<u16> = "ntdll.dll\0".encode_utf16().collect();
            let Ok(module) = GetModuleHandleW(PCWSTR(ntdll.as_ptr())) else {
                return 0;
            };
            let Some(proc_fn) = GetProcAddress(module, windows::core::s!("RtlGetVersion")) else {
                return 0;
            };
            let rtl_get_version: unsafe extern "system" fn(*mut RtlOsVersionInfoW) -> i32 =
                std::mem::transmute(proc_fn);
            let mut info = RtlOsVersionInfoW {
                dw_os_version_info_size: size_of::<RtlOsVersionInfoW>() as u32,
                dw_major_version: 0,
                dw_minor_version: 0,
                dw_build_number: 0,
                dw_platform_id: 0,
                sz_csd_version: [0; 128],
            };
            if rtl_get_version(&mut info) == 0 {
                info.dw_build_number
            } else {
                0
            }
        }
    }

    fn fit_thumbnail(src_w: u32, src_h: u32) -> (u32, u32) {
        if src_w == 0 || src_h == 0 {
            return (THUMB_MAX_W, THUMB_MAX_H);
        }
        let scale = f64::min(
            1.0,
            f64::min(
                THUMB_MAX_W as f64 / src_w as f64,
                THUMB_MAX_H as f64 / src_h as f64,
            ),
        );
        let w = ((src_w as f64 * scale).round() as u32).clamp(32, THUMB_MAX_W);
        let h = ((src_h as f64 * scale).round() as u32).clamp(18, THUMB_MAX_H);
        (w, h)
    }

    fn encode_bgra_jpeg_data_url(bgra: &[u8], width: u32, height: u32, quality: u8) -> Option<String> {
        if width == 0 || height == 0 || bgra.len() < (width * height * 4) as usize {
            return None;
        }
        let mut out = Vec::with_capacity(12 * 1024);
        let encoder = Encoder::new(&mut out, quality);
        encoder
            .encode(bgra, width as u16, height as u16, ColorType::Bgra)
            .ok()?;
        let encoded = base64::engine::general_purpose::STANDARD.encode(&out);
        Some(format!("data:image/jpeg;base64,{encoded}"))
    }

    fn capture_dc_region_thumbnail(
        src_dc: HDC,
        src_x: i32,
        src_y: i32,
        src_w: i32,
        src_h: i32,
    ) -> Option<String> {
        if src_w <= 0 || src_h <= 0 {
            return None;
        }
        let (dst_w, dst_h) = fit_thumbnail(src_w as u32, src_h as u32);
        unsafe {
            let mem_dc = CreateCompatibleDC(Some(src_dc));
            if mem_dc.is_invalid() {
                return None;
            }
            let bmp = CreateCompatibleBitmap(src_dc, dst_w as i32, dst_h as i32);
            if bmp.is_invalid() {
                let _ = DeleteDC(mem_dc);
                return None;
            }
            let old = SelectObject(mem_dc, bmp.into());
            let _ = SetStretchBltMode(mem_dc, HALFTONE);
            let _ = SetBrushOrgEx(mem_dc, 0, 0, None);
            let blt_ok = StretchBlt(
                mem_dc,
                0,
                0,
                dst_w as i32,
                dst_h as i32,
                Some(src_dc),
                src_x,
                src_y,
                src_w,
                src_h,
                SRCCOPY,
            )
            .as_bool();

            let mut pixels = vec![0u8; (dst_w * dst_h * 4) as usize];
            let mut dib_ok = false;
            if blt_ok {
                let mut bmi = BITMAPINFO {
                    bmiHeader: BITMAPINFOHEADER {
                        biSize: size_of::<BITMAPINFOHEADER>() as u32,
                        biWidth: dst_w as i32,
                        biHeight: -(dst_h as i32), // Top-down DIB
                        biPlanes: 1,
                        biBitCount: 32,
                        biCompression: BI_RGB.0,
                        ..Default::default()
                    },
                    ..Default::default()
                };
                let lines = GetDIBits(
                    mem_dc,
                    bmp,
                    0,
                    dst_h,
                    Some(pixels.as_mut_ptr() as *mut c_void),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                dib_ok = lines > 0;
            }

            let _ = SelectObject(mem_dc, old);
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(mem_dc);

            if !dib_ok {
                return None;
            }
            encode_bgra_jpeg_data_url(&pixels, dst_w, dst_h, 72)
        }
    }

    fn capture_monitor_thumbnail(hmonitor: HMONITOR) -> Option<String> {
        unsafe {
            let mut mi = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(hmonitor, &mut mi).as_bool() {
                return None;
            }
            let rect = mi.rcMonitor;
            let w = rect.right - rect.left;
            let h = rect.bottom - rect.top;
            let screen_dc = GetDC(None);
            if screen_dc.is_invalid() {
                return None;
            }
            let result = capture_dc_region_thumbnail(screen_dc, rect.left, rect.top, w, h);
            let _ = ReleaseDC(None, screen_dc);
            result
        }
    }

    fn capture_window_thumbnail(hwnd: HWND, rect: RECT) -> Option<String> {
        let w = rect.right - rect.left;
        let h = rect.bottom - rect.top;
        if w < 32 || h < 32 || w > 8192 || h > 8192 {
            return None;
        }
        unsafe {
            let screen_dc = GetDC(None);
            if screen_dc.is_invalid() {
                return None;
            }
            let src_dc = CreateCompatibleDC(Some(screen_dc));
            if src_dc.is_invalid() {
                let _ = ReleaseDC(None, screen_dc);
                return None;
            }
            let src_bmp = CreateCompatibleBitmap(screen_dc, w, h);
            if src_bmp.is_invalid() {
                let _ = DeleteDC(src_dc);
                let _ = ReleaseDC(None, screen_dc);
                return None;
            }
            let old = SelectObject(src_dc, src_bmp.into());
            let printed = PrintWindow(hwnd, src_dc, PRINT_WINDOW_FLAGS(PW_RENDERFULLCONTENT)).as_bool()
                || PrintWindow(hwnd, src_dc, PRINT_WINDOW_FLAGS(0)).as_bool();

            let result = if printed {
                capture_dc_region_thumbnail(src_dc, 0, 0, w, h)
            } else {
                None
            };

            let _ = SelectObject(src_dc, old);
            let _ = DeleteObject(src_bmp.into());
            let _ = DeleteDC(src_dc);
            let _ = ReleaseDC(None, screen_dc);
            result
        }
    }

    fn is_window_cloaked(hwnd: HWND) -> bool {
        let mut cloaked: u32 = 0;
        let ok = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut c_void,
                size_of::<u32>() as u32,
            )
            .is_ok()
        };
        ok && cloaked != 0
    }

    fn window_class_name(hwnd: HWND) -> String {
        let mut buf = [0u16; 128];
        let len = unsafe { GetClassNameW(hwnd, &mut buf) };
        if len <= 0 {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..len as usize])
    }

    fn process_exe_name(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = vec![0u16; 512];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if !ok || len == 0 {
                return None;
            }
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            Path::new(&full)
                .file_name()
                .and_then(|name| name.to_str())
                .map(str::to_owned)
        }
    }

    fn pretty_process_label(exe: &str) -> String {
        let stripped = exe
            .strip_suffix(".exe")
            .or_else(|| exe.strip_suffix(".EXE"))
            .unwrap_or(exe);
        stripped.to_owned()
    }

    fn should_skip_class(class_name: &str) -> bool {
        matches!(
            class_name,
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "Windows.UI.Core.CoreWindow"
                | "XamlExplorerHostIslandWindow"
        )
    }

    pub fn enumerate_sources() -> Result<CaptureSourcesSnapshot, String> {
        let build = windows_build_number();
        let supports_per_app_audio = build == 0 || build >= 20348;
        let supports_borderless_capture = build == 0 || build >= 22000;

        let primary_raw = Monitor::primary().ok().map(|m| m.as_raw_hmonitor() as usize);
        let raw_monitors = Monitor::enumerate().map_err(|e| format!("Failed to list monitors: {e}"))?;

        let mut monitors = Vec::with_capacity(raw_monitors.len());
        for (idx, monitor) in raw_monitors.into_iter().enumerate() {
            let raw_handle = monitor.as_raw_hmonitor() as usize;
            let width = monitor.width().unwrap_or(1920);
            let height = monitor.height().unwrap_or(1080);
            let refresh_rate_hz = monitor.refresh_rate().ok().filter(|r| *r > 0);
            let display_index = monitor.index().unwrap_or(idx + 1);
            let is_primary = primary_raw == Some(raw_handle) || (primary_raw.is_none() && idx == 0);
            let friendly = monitor
                .name()
                .ok()
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty());
            let title = match friendly {
                Some(name) => format!("Display {display_index} · {name}"),
                None => format!("Display {display_index}"),
            };
            let subtitle = match refresh_rate_hz {
                Some(hz) => format!("{width}×{height} · {hz}Hz{}", if is_primary { " · Primary" } else { "" }),
                None => format!("{width}×{height}{}", if is_primary { " · Primary" } else { "" }),
            };
            let thumbnail_data_url = capture_monitor_thumbnail(HMONITOR(monitor.as_raw_hmonitor()));

            monitors.push(CaptureSource {
                id: format!("monitor:{raw_handle}"),
                kind: CaptureSourceKind::Monitor,
                handle: raw_handle.to_string(),
                title,
                subtitle,
                process_name: None,
                pid: None,
                width,
                height,
                refresh_rate_hz,
                is_primary,
                thumbnail_data_url,
            });
        }

        // Put primary monitor first
        monitors.sort_by_key(|m| !m.is_primary);

        let own_pid = std::process::id();
        let raw_windows = Window::enumerate().map_err(|e| format!("Failed to list windows: {e}"))?;
        let mut windows = Vec::new();
        let mut thumbs_taken = 0usize;

        for win in raw_windows {
            if windows.len() >= MAX_WINDOWS_LISTED {
                break;
            }
            let hwnd = HWND(win.as_raw_hwnd());
            if unsafe { IsIconic(hwnd).as_bool() } {
                continue;
            }
            if is_window_cloaked(hwnd) {
                continue;
            }
            let class_name = window_class_name(hwnd);
            if should_skip_class(&class_name) {
                continue;
            }
            let title = match win.title() {
                Ok(t) => t.trim().to_owned(),
                Err(_) => continue,
            };
            if title.is_empty() {
                continue;
            }
            let pid = win.process_id().ok();
            if pid == Some(own_pid) {
                continue;
            }
            let rect = match win.rect() {
                Ok(r) => r,
                Err(_) => continue,
            };
            let width = (rect.right - rect.left).max(0) as u32;
            let height = (rect.bottom - rect.top).max(0) as u32;
            if width < 140 || height < 90 {
                continue;
            }

            let process_name = pid
                .and_then(process_exe_name)
                .or_else(|| win.process_name().ok());

            let subtitle = match process_name.as_deref() {
                Some(exe) => format!("{} · {width}×{height}", pretty_process_label(exe)),
                None => format!("{width}×{height}"),
            };

            let thumbnail_data_url = if thumbs_taken < MAX_WINDOW_THUMBNAILS {
                let thumb = capture_window_thumbnail(hwnd, rect);
                if thumb.is_some() {
                    thumbs_taken += 1;
                }
                thumb
            } else {
                None
            };

            let raw_handle = win.as_raw_hwnd() as usize;
            windows.push(CaptureSource {
                id: format!("window:{raw_handle}"),
                kind: CaptureSourceKind::Window,
                handle: raw_handle.to_string(),
                title,
                subtitle,
                process_name,
                pid,
                width,
                height,
                refresh_rate_hz: None,
                is_primary: false,
                thumbnail_data_url,
            });
        }

        Ok(CaptureSourcesSnapshot {
            monitors,
            windows,
            supports_per_app_audio,
            supports_borderless_capture,
        })
    }

    pub fn resolve_source_dimensions(kind: CaptureSourceKind, handle: usize) -> Result<(u32, u32), String> {
        match kind {
            CaptureSourceKind::Monitor => {
                let monitor = Monitor::from_raw_hmonitor(handle as *mut c_void);
                let w = monitor
                    .width()
                    .map_err(|_| "Selected monitor is no longer available.".to_string())?;
                let h = monitor
                    .height()
                    .map_err(|_| "Selected monitor is no longer available.".to_string())?;
                Ok((w.max(16), h.max(16)))
            }
            CaptureSourceKind::Window => {
                let window = Window::from_raw_hwnd(handle as *mut c_void);
                let rect = window
                    .rect()
                    .map_err(|_| "Selected window is no longer available.".to_string())?;
                let w = (rect.right - rect.left).max(16) as u32;
                let h = (rect.bottom - rect.top).max(16) as u32;
                Ok((w, h))
            }
        }
    }
}

#[cfg(windows)]
pub use imp::{enumerate_sources, resolve_source_dimensions};

#[cfg(all(test, windows))]
mod tests {
    use super::enumerate_sources;

    #[test]
    fn enumerate_sources_returns_valid_snapshot() {
        let snap = enumerate_sources().expect("enumerate_sources should succeed on Windows");
        assert!(
            !snap.monitors.is_empty(),
            "expected at least one display monitor on Windows"
        );
        for mon in &snap.monitors {
            assert!(mon.width > 0 && mon.height > 0);
            assert!(mon.handle.parse::<usize>().is_ok());
            if let Some(ref data_url) = mon.thumbnail_data_url {
                assert!(data_url.starts_with("data:image/jpeg;base64,"));
            }
        }
    }
}

#[cfg(not(windows))]
pub fn enumerate_sources() -> Result<CaptureSourcesSnapshot, String> {
    Err("Native screen capture is supported on Windows desktop.".to_string())
}

#[cfg(not(windows))]
pub fn resolve_source_dimensions(_kind: CaptureSourceKind, _handle: usize) -> Result<(u32, u32), String> {
    Err("Native screen capture is supported on Windows desktop.".to_string())
}
