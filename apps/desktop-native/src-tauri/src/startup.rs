#[cfg(windows)]
mod imp {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
        HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_SZ,
    };

    const RUN_KEY_PATH: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const VALUE_NAME: &str = "siqord";

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    pub fn is_enabled() -> bool {
        let subkey = to_wide(RUN_KEY_PATH);
        let value = to_wide(VALUE_NAME);
        let mut hkey = HKEY::default();
        unsafe {
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                Some(0),
                KEY_READ,
                &mut hkey,
            )
            .is_err()
            {
                return false;
            }
            let mut size: u32 = 0;
            let exists = RegQueryValueExW(
                hkey,
                PCWSTR(value.as_ptr()),
                None,
                None,
                None,
                Some(&mut size),
            )
            .is_ok()
                && size > 2;
            let _ = RegCloseKey(hkey);
            exists
        }
    }

    pub fn set_enabled(enabled: bool) -> Result<bool, String> {
        let subkey = to_wide(RUN_KEY_PATH);
        let value = to_wide(VALUE_NAME);
        let mut hkey = HKEY::default();
        unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                Some(0),
                KEY_WRITE,
                &mut hkey,
            )
            .ok()
            .map_err(|e| format!("Could not open Windows startup registry key: {e}"))?;

            let result = if enabled {
                let exe = std::env::current_exe()
                    .map_err(|e| format!("Could not resolve executable path: {e}"))?;
                let cmd = format!("\"{}\"", exe.display());
                let wide = to_wide(&cmd);
                let byte_slice = std::slice::from_raw_parts(
                    wide.as_ptr() as *const u8,
                    wide.len() * std::mem::size_of::<u16>(),
                );
                RegSetValueExW(
                    hkey,
                    PCWSTR(value.as_ptr()),
                    Some(0),
                    REG_SZ,
                    Some(byte_slice),
                )
                .ok()
                .map_err(|e| format!("Could not save Windows startup entry: {e}"))
                .map(|_| true)
            } else {
                // Ignore ERROR_FILE_NOT_FOUND when deleting an already-absent value
                let _ = RegDeleteValueW(hkey, PCWSTR(value.as_ptr()));
                Ok(false)
            };

            let _ = RegCloseKey(hkey);
            result
        }
    }
}

#[tauri::command]
pub fn desktop_get_launch_on_startup() -> bool {
    #[cfg(windows)]
    {
        imp::is_enabled()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[tauri::command]
pub fn desktop_set_launch_on_startup(enabled: bool) -> Result<bool, String> {
    #[cfg(windows)]
    {
        imp::set_enabled(enabled)
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Ok(false)
    }
}
