use crate::voice::types::NativeDeviceInfo;

#[cfg(windows)]
pub fn list_all_devices() -> Vec<NativeDeviceInfo> {
    let mut devices = Vec::new();
    collect_wasapi_devices(&mut devices);
    collect_video_devices(&mut devices);
    devices
}

#[cfg(not(windows))]
pub fn list_all_devices() -> Vec<NativeDeviceInfo> {
    Vec::new()
}

#[cfg(windows)]
fn collect_wasapi_devices(out: &mut Vec<NativeDeviceInfo>) {
    use wasapi::{initialize_mta, DeviceEnumerator, Direction};

    let _ = initialize_mta();
    let Ok(enumerator) = DeviceEnumerator::new() else {
        return;
    };

    for (dir, kind) in [
        (Direction::Capture, "audioinput"),
        (Direction::Render, "audiooutput"),
    ] {
        let default_id = enumerator
            .get_default_device(dir)
            .ok()
            .and_then(|d| d.get_id().ok());

        if let Ok(collection) = enumerator.get_device_collection(dir) {
            let count = collection.get_nbr_devices().unwrap_or(0);
            let mut entries: Vec<(bool, NativeDeviceInfo)> = Vec::new();
            for i in 0..count {
                let Ok(dev) = collection.get_device_at_index(i) else {
                    continue;
                };
                let Ok(id) = dev.get_id() else {
                    continue;
                };
                let label = dev
                    .get_friendlyname()
                    .unwrap_or_else(|_| format!("Audio Device {}", i + 1));
                let is_default = default_id.as_deref() == Some(id.as_str());
                entries.push((
                    is_default,
                    NativeDeviceInfo {
                        device_id: id,
                        label,
                        kind: kind.to_string(),
                        group_id: String::new(),
                    },
                ));
            }
            // Keep default device first for predictable picker UX
            entries.sort_by_key(|(is_default, _)| !*is_default);
            for (_, item) in entries {
                out.push(item);
            }
        }
    }
}

#[cfg(windows)]
fn collect_video_devices(out: &mut Vec<NativeDeviceInfo>) {
    use windows::Win32::Media::MediaFoundation::{
        IMFActivate, IMFAttributes, MFCreateAttributes, MFEnumDeviceSources, MFShutdown, MFStartup,
        MFSTARTUP_NOSOCKET, MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME,
        MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID,
        MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK, MF_VERSION,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_MULTITHREADED};
    use windows::core::PWSTR;

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        if MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET).is_err() {
            return;
        }

        let mut attrs: Option<IMFAttributes> = None;
        if MFCreateAttributes(&mut attrs, 1).is_ok() {
            if let Some(attrs) = attrs {
                if attrs
                    .SetGUID(
                        &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE,
                        &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID,
                    )
                    .is_ok()
                {
                    let mut devices_ptr: *mut Option<IMFActivate> = std::ptr::null_mut();
                    let mut count: u32 = 0;
                    if MFEnumDeviceSources(&attrs, &mut devices_ptr, &mut count).is_ok()
                        && !devices_ptr.is_null()
                    {
                        let slice = std::slice::from_raw_parts(devices_ptr, count as usize);
                        for (idx, activate_opt) in slice.iter().enumerate() {
                            let Some(activate) = activate_opt else {
                                continue;
                            };
                            let label = read_mf_string(activate, &MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME)
                                .unwrap_or_else(|| format!("Camera {}", idx + 1));
                            let sym = read_mf_string(
                                activate,
                                &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK,
                            )
                            .unwrap_or_else(|| format!("cam-{idx}"));
                            out.push(NativeDeviceInfo {
                                device_id: sym,
                                label,
                                kind: "videoinput".to_string(),
                                group_id: String::new(),
                            });
                        }
                        // Drop COM pointers before freeing the CoTaskMem array
                        for activate_opt in std::slice::from_raw_parts_mut(devices_ptr, count as usize) {
                            let _ = activate_opt.take();
                        }
                        CoTaskMemFree(Some(devices_ptr.cast()));
                    }
                }
            }
        }

        let _ = MFShutdown();
    }

    unsafe fn read_mf_string(
        activate: &IMFActivate,
        key: &windows::core::GUID,
    ) -> Option<String> {
        let mut ptr = PWSTR::null();
        let mut len: u32 = 0;
        activate.GetAllocatedString(key, &mut ptr, &mut len).ok()?;
        if ptr.is_null() {
            return None;
        }
        let s = ptr.to_string().ok();
        CoTaskMemFree(Some(ptr.0.cast()));
        s
    }
}
