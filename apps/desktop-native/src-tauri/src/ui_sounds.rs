//! Lightweight native Windows UI sound & ringtone playback via `winmm::PlaySoundW`.
//!
//! Keeps WebView2 from spawning Chromium audio decoders / `HTMLAudioElement` pools
//! for the 11 short interface cues and call ringtone.

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::sync::Mutex;

    const SND_ASYNC: u32 = 0x0001;
    const SND_NODEFAULT: u32 = 0x0002;
    const SND_MEMORY: u32 = 0x0004;
    const SND_LOOP: u32 = 0x0008;

    #[link(name = "winmm")]
    extern "system" {
        fn PlaySoundW(psz_sound: *const u16, hmod: *mut c_void, fdw_sound: u32) -> i32;
    }

    static JOIN_WAV: &[u8] = include_bytes!("../../../../packages/shared/assets/sounds/join.wav");
    static LEAVE_WAV: &[u8] = include_bytes!("../../../../packages/shared/assets/sounds/leave.wav");
    static MUTE_WAV: &[u8] = include_bytes!("../../../../packages/shared/assets/sounds/mute.wav");
    static UNMUTE_WAV: &[u8] = include_bytes!("../../../../packages/shared/assets/sounds/unmute.wav");
    static DEAFEN_WAV: &[u8] = include_bytes!("../../../../packages/shared/assets/sounds/deafen.wav");
    static STREAM_START_WAV: &[u8] =
        include_bytes!("../../../../packages/shared/assets/sounds/stream-start.wav");
    static STREAM_STOP_WAV: &[u8] =
        include_bytes!("../../../../packages/shared/assets/sounds/stream-stop.wav");
    static NOTIFICATION_WAV: &[u8] =
        include_bytes!("../../../../packages/shared/assets/sounds/notification.wav");
    static MESSAGE_SENT_WAV: &[u8] =
        include_bytes!("../../../../packages/shared/assets/sounds/message-sent.wav");
    static POKE_WAV: &[u8] = include_bytes!("../../../../packages/shared/assets/sounds/poke.wav");
    static RINGTONE_WAV: &[u8] =
        include_bytes!("../../../../packages/shared/assets/sounds/call-ringtone.wav");

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum RingMode {
        None,
        Incoming,
        Outgoing,
    }

    struct SoundState {
        /// Kept alive so `PlaySoundW(SND_MEMORY | SND_ASYNC)` never reads freed bytes.
        current_buf: Vec<u8>,
        ring_mode: RingMode,
    }

    static SOUND_STATE: Mutex<SoundState> = Mutex::new(SoundState {
        current_buf: Vec::new(),
        ring_mode: RingMode::None,
    });

    fn sound_bytes(name: &str) -> Option<(&'static [u8], f32)> {
        match name {
            "join" => Some((JOIN_WAV, 1.0)),
            "peer-join" => Some((JOIN_WAV, 0.8)),
            "leave" => Some((LEAVE_WAV, 1.0)),
            "peer-leave" => Some((LEAVE_WAV, 0.8)),
            "mute" => Some((MUTE_WAV, 1.0)),
            "unmute" | "undeafen" => Some((UNMUTE_WAV, 1.0)),
            "deafen" => Some((DEAFEN_WAV, 1.0)),
            "stream-start" => Some((STREAM_START_WAV, 1.0)),
            "stream-stop" => Some((STREAM_STOP_WAV, 1.0)),
            "notification" => Some((NOTIFICATION_WAV, 1.0)),
            "message-sent" => Some((MESSAGE_SENT_WAV, 0.75)),
            "copy" => Some((MESSAGE_SENT_WAV, 0.6)),
            "call-ringtone" => Some((RINGTONE_WAV, 1.0)),
            "poke" => Some((POKE_WAV, 1.0)),
            _ => None,
        }
    }

    /// Scales a 16-bit PCM WAV buffer in memory by `gain` (0.0..=1.0).
    fn scale_wav_pcm16(raw: &[u8], gain: f32) -> Vec<u8> {
        let g = gain.clamp(0.0, 1.0);
        if raw.len() < 44 || &raw[0..4] != b"RIFF" || &raw[8..12] != b"WAVE" {
            return raw.to_vec();
        }
        if (g - 1.0).abs() < 0.005 {
            return raw.to_vec();
        }
        let mut out = raw.to_vec();
        // Walk RIFF sub-chunks to locate the `data` chunk safely.
        let mut offset = 12usize;
        while offset + 8 <= out.len() {
            let chunk_id = &out[offset..offset + 4];
            let chunk_size = u32::from_le_bytes([
                out[offset + 4],
                out[offset + 5],
                out[offset + 6],
                out[offset + 7],
            ]) as usize;
            let data_start = offset + 8;
            if chunk_id == b"data" {
                let data_end = data_start.saturating_add(chunk_size).min(out.len());
                let mut i = data_start;
                while i + 1 < data_end {
                    let s = i16::from_le_bytes([out[i], out[i + 1]]) as f32;
                    let scaled = (s * g).round().clamp(i16::MIN as f32, i16::MAX as f32) as i16;
                    let bytes = scaled.to_le_bytes();
                    out[i] = bytes[0];
                    out[i + 1] = bytes[1];
                    i += 2;
                }
                break;
            }
            // RIFF chunks are padded to even byte lengths.
            let step = 8usize.saturating_add(chunk_size + (chunk_size & 1));
            if step == 0 {
                break;
            }
            offset = offset.saturating_add(step);
        }
        out
    }

    pub fn desktop_play_sound(name: String, volume: f32) {
        if volume <= 0.0 {
            return;
        }
        let Some((raw, rel_gain)) = sound_bytes(&name) else {
            return;
        };
        let Ok(mut state) = SOUND_STATE.lock() else {
            return;
        };
        // Avoid cutting off an active looping call ringtone with a short click cue.
        if state.ring_mode != RingMode::None {
            return;
        }
        let buf = scale_wav_pcm16(raw, (volume * rel_gain).clamp(0.0, 1.0));
        unsafe {
            PlaySoundW(std::ptr::null(), std::ptr::null_mut(), 0);
        }
        state.current_buf = buf;
        unsafe {
            PlaySoundW(
                state.current_buf.as_ptr().cast(),
                std::ptr::null_mut(),
                SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
            );
        }
    }

    pub fn desktop_set_ringtone(mode: String, volume: f32) {
        let target = match mode.as_str() {
            "incoming" => RingMode::Incoming,
            "outgoing" => RingMode::Outgoing,
            _ => RingMode::None,
        };
        let Ok(mut state) = SOUND_STATE.lock() else {
            return;
        };
        if target == RingMode::None || volume <= 0.0 {
            if state.ring_mode != RingMode::None {
                unsafe {
                    PlaySoundW(std::ptr::null(), std::ptr::null_mut(), 0);
                }
                state.ring_mode = RingMode::None;
                state.current_buf.clear();
            }
            return;
        }
        if state.ring_mode == target {
            return;
        }
        let rel = if target == RingMode::Outgoing { 0.6 } else { 1.0 };
        let buf = scale_wav_pcm16(RINGTONE_WAV, (volume * rel).clamp(0.0, 1.0));
        unsafe {
            PlaySoundW(std::ptr::null(), std::ptr::null_mut(), 0);
        }
        state.current_buf = buf;
        state.ring_mode = target;
        unsafe {
            PlaySoundW(
                state.current_buf.as_ptr().cast(),
                std::ptr::null_mut(),
                SND_MEMORY | SND_ASYNC | SND_LOOP | SND_NODEFAULT,
            );
        }
    }
}

#[tauri::command]
pub fn desktop_play_sound(name: String, volume: f32) {
    #[cfg(windows)]
    imp::desktop_play_sound(name, volume);
    #[cfg(not(windows))]
    let _ = (name, volume);
}

#[tauri::command]
pub fn desktop_set_ringtone(mode: String, volume: f32) {
    #[cfg(windows)]
    imp::desktop_set_ringtone(mode, volume);
    #[cfg(not(windows))]
    let _ = (mode, volume);
}
