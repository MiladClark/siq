#[cfg(windows)]
mod imp {
    use std::ffi::{c_char, c_ulong, c_void, CStr};
    use std::path::PathBuf;
    use std::sync::OnceLock;

    use libloading::{Library, Symbol};

    use crate::voice::dsp::{FRAME_SAMPLES, SAMPLE_RATE};

    #[link(name = "winmm")]
    extern "system" {
        fn timeBeginPeriod(u_period: u32) -> u32;
        fn timeEndPeriod(u_period: u32) -> u32;
    }

    /// Raises Windows system timer resolution to 1 ms while DeepFilterNet 3 is active.
    /// `deep_filter_ladspa.dll` polls its worker queue using `sleep(2 ms)`; without
    /// `timeBeginPeriod(1)`, Windows' default 15.6 ms timer tick causes 15-31 ms stalls
    /// and false underruns on every 10 ms frame!
    struct HighResTimerGuard;
    impl HighResTimerGuard {
        fn acquire() -> Self {
            unsafe {
                timeBeginPeriod(1);
            }
            Self
        }
    }
    impl Drop for HighResTimerGuard {
        fn drop(&mut self) {
            unsafe {
                timeEndPeriod(1);
            }
        }
    }

    const LADSPA_PORT_INPUT: i32 = 0x1;
    const LADSPA_PORT_OUTPUT: i32 = 0x2;
    const LADSPA_PORT_CONTROL: i32 = 0x4;
    const LADSPA_PORT_AUDIO: i32 = 0x8;

    #[repr(C)]
    struct LadspaPortRangeHint {
        hint_descriptor: i32,
        lower_bound: f32,
        upper_bound: f32,
    }

    #[repr(C)]
    struct LadspaDescriptor {
        unique_id: c_ulong,
        label: *const c_char,
        properties: i32,
        name: *const c_char,
        maker: *const c_char,
        copyright: *const c_char,
        port_count: c_ulong,
        port_descriptors: *const i32,
        port_names: *const *const c_char,
        port_range_hints: *const LadspaPortRangeHint,
        implementation_data: *mut c_void,
        instantiate: Option<
            unsafe extern "C" fn(
                descriptor: *const LadspaDescriptor,
                sample_rate: c_ulong,
            ) -> *mut c_void,
        >,
        connect_port: Option<
            unsafe extern "C" fn(instance: *mut c_void, port: c_ulong, data_location: *mut f32),
        >,
        activate: Option<unsafe extern "C" fn(instance: *mut c_void)>,
        run: Option<unsafe extern "C" fn(instance: *mut c_void, sample_count: c_ulong)>,
        run_adding: Option<unsafe extern "C" fn(instance: *mut c_void, sample_count: c_ulong)>,
        set_run_adding_gain: Option<unsafe extern "C" fn(instance: *mut c_void, gain: f32)>,
        deactivate: Option<unsafe extern "C" fn(instance: *mut c_void)>,
        cleanup: Option<unsafe extern "C" fn(instance: *mut c_void)>,
    }

    type LadspaDescriptorFn = unsafe extern "C" fn(index: c_ulong) -> *const LadspaDescriptor;

    struct LoadedDf3Lib {
        _lib: Library,
        desc: *const LadspaDescriptor,
        audio_in_port: c_ulong,
        audio_out_port: c_ulong,
        atten_lim_port: Option<c_ulong>,
        pf_beta_port: Option<c_ulong>,
        min_thresh_port: Option<c_ulong>,
        max_erb_thresh_port: Option<c_ulong>,
        max_df_thresh_port: Option<c_ulong>,
        min_buf_port: Option<c_ulong>,
    }

    unsafe impl Send for LoadedDf3Lib {}
    unsafe impl Sync for LoadedDf3Lib {}

    static DF3_LIB: OnceLock<Result<LoadedDf3Lib, String>> = OnceLock::new();

    fn find_df3_dll_path() -> Option<PathBuf> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("deep_filter_ladspa.dll"));
                candidates.push(dir.join("resources").join("deep_filter_ladspa.dll"));
                // Also handle target/release/deps/<test>.exe -> target/release/deep_filter_ladspa.dll
                if let Some(parent) = dir.parent() {
                    candidates.push(parent.join("deep_filter_ladspa.dll"));
                    candidates.push(parent.join("resources").join("deep_filter_ladspa.dll"));
                }
            }
        }
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join("deep_filter_ladspa.dll"),
        );
        candidates.into_iter().find(|p| p.is_file())
    }

    fn get_df3_lib() -> Result<&'static LoadedDf3Lib, String> {
        DF3_LIB
            .get_or_init(|| unsafe {
                let path = find_df3_dll_path()
                    .ok_or_else(|| "deep_filter_ladspa.dll not found".to_string())?;
                let lib = Library::new(&path)
                    .map_err(|e| format!("Failed to load {}: {e}", path.display()))?;
                let desc_fn: Symbol<'_, LadspaDescriptorFn> = lib
                    .get(b"ladspa_descriptor\0")
                    .map_err(|e| format!("ladspa_descriptor symbol missing: {e}"))?;

                // Find the Mono DeepFilterNet3 descriptor (index 0 is Mono, index 1 is Stereo)
                let mut chosen: *const LadspaDescriptor = std::ptr::null();
                for idx in 0..4u32 {
                    let d = desc_fn(idx as c_ulong);
                    if d.is_null() {
                        break;
                    }
                    let label = if !(*d).label.is_null() {
                        CStr::from_ptr((*d).label).to_string_lossy().to_lowercase()
                    } else {
                        String::new()
                    };
                    if label.contains("mono") || chosen.is_null() {
                        chosen = d;
                        if label.contains("mono") {
                            break;
                        }
                    }
                }
                if chosen.is_null() {
                    return Err("deep_filter_ladspa.dll returned no LADSPA descriptors".to_string());
                }

                let d = &*chosen;
                let count = d.port_count as usize;
                let descs = std::slice::from_raw_parts(d.port_descriptors, count);
                let names = std::slice::from_raw_parts(d.port_names, count);

                let mut audio_in = None;
                let mut audio_out = None;
                let mut atten_lim = None;
                let mut pf_beta = None;
                let mut min_thresh = None;
                let mut max_erb_thresh = None;
                let mut max_df_thresh = None;
                let mut min_buf = None;

                for i in 0..count {
                    let pd = descs[i];
                    let name = if !names[i].is_null() {
                        CStr::from_ptr(names[i]).to_string_lossy().to_lowercase()
                    } else {
                        String::new()
                    };
                    let p = i as c_ulong;
                    if (pd & LADSPA_PORT_AUDIO) != 0 {
                        if (pd & LADSPA_PORT_INPUT) != 0 && audio_in.is_none() {
                            audio_in = Some(p);
                        } else if (pd & LADSPA_PORT_OUTPUT) != 0 && audio_out.is_none() {
                            audio_out = Some(p);
                        }
                    } else if (pd & LADSPA_PORT_CONTROL) != 0 && (pd & LADSPA_PORT_INPUT) != 0 {
                        if name.contains("attenuation") {
                            atten_lim = Some(p);
                        } else if name.contains("post filter") || name.contains("beta") {
                            pf_beta = Some(p);
                        } else if name.contains("min processing threshold") {
                            min_thresh = Some(p);
                        } else if name.contains("max erb") {
                            max_erb_thresh = Some(p);
                        } else if name.contains("max df") {
                            max_df_thresh = Some(p);
                        } else if name.contains("min processing buffer") {
                            min_buf = Some(p);
                        }
                    }
                }

                let audio_in_port =
                    audio_in.ok_or_else(|| "DF3 LADSPA audio input port missing".to_string())?;
                let audio_out_port =
                    audio_out.ok_or_else(|| "DF3 LADSPA audio output port missing".to_string())?;

                Ok(LoadedDf3Lib {
                    _lib: lib,
                    desc: chosen,
                    audio_in_port,
                    audio_out_port,
                    atten_lim_port: atten_lim,
                    pf_beta_port: pf_beta,
                    min_thresh_port: min_thresh,
                    max_erb_thresh_port: max_erb_thresh,
                    max_df_thresh_port: max_df_thresh,
                    min_buf_port: min_buf,
                })
            })
            .as_ref()
            .map_err(|e| e.clone())
    }

    /// Native Windows x64 DeepFilterNet 3 processor (48 kHz mono, 480-sample / 10 ms frames).
    /// Runs synchronously on the audio capture thread with zero WASM/IPC overhead.
    pub struct NativeDeepFilter3 {
        lib: &'static LoadedDf3Lib,
        handle: *mut c_void,
        _timer_guard: HighResTimerGuard,
        // Boxed so pointers passed to LADSPA connect_port stay valid even if struct moves!
        atten_lim_db: Box<f32>,
        pf_beta: Box<f32>,
        min_thresh_db: Box<f32>,
        max_erb_thresh_db: Box<f32>,
        max_df_thresh_db: Box<f32>,
        min_buf_frames: Box<f32>,
        in_buf: Box<[f32; FRAME_SAMPLES]>,
        out_buf: Box<[f32; FRAME_SAMPLES]>,
    }

    unsafe impl Send for NativeDeepFilter3 {}

    impl NativeDeepFilter3 {
        pub fn prewarm() {
            let _ = get_df3_lib();
        }

        pub fn new(atten_lim_db: f32, pf_beta: f32) -> Result<Self, String> {
            let lib = get_df3_lib()?;
            let timer_guard = HighResTimerGuard::acquire();
            unsafe {
                let d = &*lib.desc;
                let instantiate = d
                    .instantiate
                    .ok_or_else(|| "DF3 instantiate fn missing".to_string())?;
                let connect_port = d
                    .connect_port
                    .ok_or_else(|| "DF3 connect_port fn missing".to_string())?;

                let handle = instantiate(lib.desc, SAMPLE_RATE as c_ulong);
                if handle.is_null() {
                    return Err("DeepFilterNet 3 instantiate returned null".to_string());
                }

                let mut me = Self {
                    lib,
                    handle,
                    _timer_guard: timer_guard,
                    atten_lim_db: Box::new(atten_lim_db.clamp(0.0, 100.0)),
                    pf_beta: Box::new(pf_beta.clamp(0.0, 0.05)),
                    min_thresh_db: Box::new(-15.0),
                    max_erb_thresh_db: Box::new(35.0),
                    max_df_thresh_db: Box::new(35.0),
                    min_buf_frames: Box::new(1.0),
                    in_buf: Box::new([0.0f32; FRAME_SAMPLES]),
                    out_buf: Box::new([0.0f32; FRAME_SAMPLES]),
                };

                connect_port(me.handle, lib.audio_in_port, me.in_buf.as_mut_ptr());
                connect_port(me.handle, lib.audio_out_port, me.out_buf.as_mut_ptr());
                if let Some(p) = lib.atten_lim_port {
                    connect_port(me.handle, p, me.atten_lim_db.as_mut());
                }
                if let Some(p) = lib.pf_beta_port {
                    connect_port(me.handle, p, me.pf_beta.as_mut());
                }
                if let Some(p) = lib.min_thresh_port {
                    connect_port(me.handle, p, me.min_thresh_db.as_mut());
                }
                if let Some(p) = lib.max_erb_thresh_port {
                    connect_port(me.handle, p, me.max_erb_thresh_db.as_mut());
                }
                if let Some(p) = lib.max_df_thresh_port {
                    connect_port(me.handle, p, me.max_df_thresh_db.as_mut());
                }
                if let Some(p) = lib.min_buf_port {
                    connect_port(me.handle, p, me.min_buf_frames.as_mut());
                }
                if let Some(activate) = d.activate {
                    activate(me.handle);
                }

                Ok(me)
            }
        }

        pub fn set_params(&mut self, atten_lim_db: f32, pf_beta: f32) {
            *self.atten_lim_db = atten_lim_db.clamp(0.0, 100.0);
            *self.pf_beta = pf_beta.clamp(0.0, 0.05);
        }

        pub fn process_frame(&mut self, input: &[f64; FRAME_SAMPLES], output: &mut [f64; FRAME_SAMPLES]) {
            for i in 0..FRAME_SAMPLES {
                let v = input[i];
                self.in_buf[i] = if v.is_finite() { v as f32 } else { 0.0 };
            }
            unsafe {
                let d = &*self.lib.desc;
                if let Some(run) = d.run {
                    run(self.handle, FRAME_SAMPLES as c_ulong);
                }
            }
            for i in 0..FRAME_SAMPLES {
                let v = self.out_buf[i];
                output[i] = if v.is_finite() { v as f64 } else { 0.0 };
            }
        }
    }

    impl Drop for NativeDeepFilter3 {
        fn drop(&mut self) {
            unsafe {
                let d = &*self.lib.desc;
                if let Some(deactivate) = d.deactivate {
                    deactivate(self.handle);
                }
                if let Some(cleanup) = d.cleanup {
                    cleanup(self.handle);
                }
            }
        }
    }
}

#[cfg(windows)]
pub use imp::NativeDeepFilter3;
