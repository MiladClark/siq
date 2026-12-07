#[cfg(windows)]
mod imp {
    use std::ffi::{c_float, c_int, c_void};
    use std::path::PathBuf;
    use std::sync::OnceLock;

    use crate::voice::dsp::FRAME_SAMPLES;

    #[repr(C)]
    struct DenoiseState {
        _private: [u8; 0],
    }

    #[repr(C)]
    struct RNNModel {
        _private: [u8; 0],
    }

    extern "C" {
        fn rnnoise_create(model: *mut RNNModel) -> *mut DenoiseState;
        fn rnnoise_destroy(st: *mut DenoiseState);
        fn rnnoise_process_frame(
            st: *mut DenoiseState,
            out: *mut c_float,
            input: *const c_float,
        ) -> c_float;
        fn rnnoise_model_from_buffer(ptr: *const c_void, len: c_int) -> *mut RNNModel;
    }

    struct SharedModel {
        _bytes: Vec<u8>,
        model: *mut RNNModel,
    }

    unsafe impl Send for SharedModel {}
    unsafe impl Sync for SharedModel {}

    static RNNOISE_MODEL: OnceLock<Result<SharedModel, String>> = OnceLock::new();

    fn find_weights_path() -> Option<PathBuf> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("rnnoise_weights.bin"));
                candidates.push(dir.join("resources").join("rnnoise_weights.bin"));
                if let Some(parent) = dir.parent() {
                    candidates.push(parent.join("rnnoise_weights.bin"));
                    candidates.push(parent.join("resources").join("rnnoise_weights.bin"));
                }
            }
        }
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join("rnnoise_weights.bin"),
        );
        candidates.into_iter().find(|p| p.is_file())
    }

    fn get_model() -> Result<*mut RNNModel, String> {
        let res = RNNOISE_MODEL.get_or_init(|| {
            let path = find_weights_path()
                .ok_or_else(|| "rnnoise_weights.bin not found".to_string())?;
            let bytes = std::fs::read(&path)
                .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
            let len: c_int = bytes
                .len()
                .try_into()
                .map_err(|_| "rnnoise_weights.bin too large".to_string())?;
            let model = unsafe { rnnoise_model_from_buffer(bytes.as_ptr().cast(), len) };
            if model.is_null() {
                return Err("rnnoise_model_from_buffer failed to parse weights".to_string());
            }
            Ok(SharedModel {
                _bytes: bytes,
                model,
            })
        });
        res.as_ref().map(|m| m.model).map_err(|e| e.clone())
    }

    /// Native statically-linked Xiph RNNoise v0.2 (2024/2025 3x384 GRU, AVX2/SSE4.1 RTCD).
    /// Processes 480-sample (10 ms @ 48 kHz) frames and returns the exact neural VAD probability.
    pub struct NativeRnnoise {
        state: *mut DenoiseState,
        in_pcm: [f32; FRAME_SAMPLES],
        out_pcm: [f32; FRAME_SAMPLES],
    }

    unsafe impl Send for NativeRnnoise {}

    impl NativeRnnoise {
        pub fn prewarm() {
            let _ = get_model();
        }

        pub fn new() -> Result<Self, String> {
            let model = get_model()?;
            let state = unsafe { rnnoise_create(model) };
            if state.is_null() {
                return Err("rnnoise_create failed".to_string());
            }
            Ok(Self {
                state,
                in_pcm: [0.0; FRAME_SAMPLES],
                out_pcm: [0.0; FRAME_SAMPLES],
            })
        }

        /// Denoises `input` (-1..1) into `output` (-1..1) and returns the RNNoise v0.2
        /// neural human-speech probability in `[0.0, 1.0]`.
        pub fn process_frame(
            &mut self,
            input: &[f64; FRAME_SAMPLES],
            output: &mut [f64; FRAME_SAMPLES],
        ) -> f32 {
            // RNNoise operates in signed 16-bit float range [-32768.0, 32767.0]
            for i in 0..FRAME_SAMPLES {
                let v = input[i];
                self.in_pcm[i] = if v.is_finite() {
                    (v.clamp(-1.0, 1.0) * 32768.0) as f32
                } else {
                    0.0
                };
            }
            let vad = unsafe {
                rnnoise_process_frame(
                    self.state,
                    self.out_pcm.as_mut_ptr(),
                    self.in_pcm.as_ptr(),
                )
            };
            for i in 0..FRAME_SAMPLES {
                let v = self.out_pcm[i];
                output[i] = if v.is_finite() {
                    (v as f64 / 32768.0).clamp(-1.0, 1.0)
                } else {
                    0.0
                };
            }
            if vad.is_finite() {
                vad.clamp(0.0, 1.0)
            } else {
                0.0
            }
        }

        /// Computes only the neural human-speech VAD probability without overwriting caller audio.
        pub fn compute_vad(&mut self, input: &[f64; FRAME_SAMPLES]) -> f32 {
            for i in 0..FRAME_SAMPLES {
                let v = input[i];
                self.in_pcm[i] = if v.is_finite() {
                    (v.clamp(-1.0, 1.0) * 32768.0) as f32
                } else {
                    0.0
                };
            }
            let vad = unsafe {
                rnnoise_process_frame(
                    self.state,
                    self.out_pcm.as_mut_ptr(),
                    self.in_pcm.as_ptr(),
                )
            };
            if vad.is_finite() {
                vad.clamp(0.0, 1.0)
            } else {
                0.0
            }
        }
    }

    impl Drop for NativeRnnoise {
        fn drop(&mut self) {
            if !self.state.is_null() {
                unsafe { rnnoise_destroy(self.state) };
                self.state = std::ptr::null_mut();
            }
        }
    }
}

#[cfg(windows)]
pub use imp::NativeRnnoise;
