"use client";

import type { NoiseEngineMeta } from "@siq/shared/lib/noise-engines";
import type {
  NativeCaptureSourcesSnapshot,
  NativeDeviceInfo,
  NativeEngineAudioConfig,
  NativeJoinParams,
  NativeMicTestSample,
  NativeMicTestStartParams,
  NativeMicTestUpdateParams,
  NativeNetworkSample,
  NativePeerEventKind,
  NativeRoomSnapshot,
  NativeScreenShareTarget,
  NativeSiqTierMeta,
  NativeVideoTrackHandle,
  NativeVoiceBridge,
  NativeVoiceEventHandlers,
} from "@siq/shared/lib/voice-controls";

const NATIVE_NOISE_ENGINES: readonly NoiseEngineMeta[] = [
  {
    id: "siq",
    name: "SIQ AI",
    badge: "Recommended",
    tech: "Native DeepFilterNet 3 (48 kHz) + Neural VAD Gate + Studio Polish",
    desc: "Blocks mechanical keyboards, claps, impacts, fans, and distant voices while polishing your voice in native Rust.",
    cpu: "medium",
    latencyMs: 40,
  },
  {
    id: "dfn3",
    name: "DeepFilterNet 3",
    badge: "Full-band AI",
    tech: "Native DeepFilterNet 3 (48 kHz) + Neural Anti-Transient Gate",
    desc: "Full-band neural noise removal plus anti-keyboard and distant-voice gating, without EQ or compression.",
    cpu: "medium",
    latencyMs: 40,
  },
  {
    id: "rnnoise-gate",
    name: "RNNoise v0.2 + Gate",
    badge: "Fast AI",
    tech: "Native Xiph RNNoise v0.2 (48 kHz AVX2) + Neural Anti-Transient Gate",
    desc: "Ultra-fast upgraded neural denoiser (~0.5 ms/frame) with anti-click and distant-voice isolation.",
    cpu: "very low",
    latencyMs: 30,
  },
  {
    id: "rnnoise",
    name: "RNNoise v0.2",
    badge: "Classic AI",
    tech: "Native Xiph RNNoise v0.2 (48 kHz AVX2), no gate",
    desc: "Continuous full-band neural noise suppression with lowest delay and zero gating.",
    cpu: "very low",
    latencyMs: 10,
  },
  {
    id: "gate",
    name: "Neural Voice Gate",
    badge: "Neural VAD",
    tech: "RNNoise v0.2 Neural Speech VAD + Near-Field Lock, untouched voice",
    desc: "Keeps your mic completely raw when you speak and dead-silent on keyboards, claps, and distant chatter.",
    cpu: "very low",
    latencyMs: 30,
  },
  {
    id: "standard",
    name: "Standard",
    badge: "Built-in",
    tech: "Native WebRTC APM noise suppression",
    desc: "Lightweight built-in noise suppression for quiet environments.",
    cpu: "very low",
    latencyMs: 10,
  },
  {
    id: "off",
    name: "Off",
    badge: "Raw mic",
    tech: "Direct WASAPI passthrough",
    desc: "Your microphone untouched. For studio mics and music.",
    cpu: "none",
    latencyMs: 0,
  },
];

const NATIVE_SIQ_AI_TIERS: readonly NativeSiqTierMeta[] = [
  {
    id: "ultra",
    label: "Ultra",
    spec: "~40 ms",
    tech: "Native DeepFilterNet 3 · 48 kHz full-band + RNNoise v0.2 Neural VAD",
    desc: "Best keyboard, clap & fan removal",
  },
  {
    id: "fast",
    label: "Fast",
    spec: "~30 ms",
    tech: "Native Xiph RNNoise v0.2 · 48 kHz AVX2 + Neural VAD Gate",
    desc: "Ultra-low CPU (~0.5 ms/frame)",
  },
  {
    id: "pure",
    label: "Low latency",
    spec: "~30 ms",
    tech: "Native WebRTC NS2 + Spectral DSP + Neural VAD Gate",
    desc: "Lightest fallback DSP",
  },
];

interface VideoStreamInfo {
  port: number;
  token: string;
}

type TrackGeneratorCtor = new (init: { kind: "video" }) => MediaStreamTrack & {
  writable: WritableStream<VideoFrame>;
};

/**
 * Lightweight LiveKit `Track`-compatible wrapper fed by native Rust I420 video frames
 * over a loopback binary WebSocket. Uses WebCodecs `MediaStreamTrackGenerator` +
 * `VideoFrame` (GPU YUV→RGB in Chromium compositor) so every existing `<video>` consumer
 * (VoiceStage, StreamPreviewPopover, DmConversationView, PiP, Fullscreen, Zoom/Pan)
 * works identically with zero UI changes.
 */
class NativeVideoTrack {
  readonly kind = "video";
  readonly sid: string;
  readonly mediaStreamTrack: MediaStreamTrack;

  private readonly stream: MediaStream;
  private readonly attached = new Set<HTMLMediaElement>();
  private readonly writer: WritableStreamDefaultWriter<VideoFrame> | null = null;
  private readonly fallbackCanvas: HTMLCanvasElement | null = null;
  private readonly fallbackCtx: CanvasRenderingContext2D | null = null;
  private fallbackImageData: ImageData | null = null;
  private lastFrame: { bytes: Uint8Array; width: number; height: number; timestampUs: number } | null =
    null;
  private pendingFrame: { bytes: Uint8Array; width: number; height: number; timestampUs: number } | null =
    null;
  // Reusable backing stores so caching / coalescing frames never allocates a full I420 frame
  // (~3 MB at 1080p, ~12 MB at 4K) on every incoming packet. Safe to overwrite in place because
  // `new VideoFrame(buffer, ...)` copies the pixels synchronously.
  private lastBuffer: Uint8Array | null = null;
  private pendingBuffer: Uint8Array | null = null;
  private busy = false;
  private closed = false;
  private readonly onAttachmentChange?: () => void;

  constructor(trackKey: string, onAttachmentChange?: () => void) {
    this.sid = trackKey;
    this.onAttachmentChange = onAttachmentChange;

    const GeneratorCtor = (
      typeof window !== "undefined"
        ? (window as unknown as { MediaStreamTrackGenerator?: TrackGeneratorCtor })
            .MediaStreamTrackGenerator
        : undefined
    );

    if (GeneratorCtor && typeof VideoFrame !== "undefined") {
      const gen = new GeneratorCtor({ kind: "video" });
      this.mediaStreamTrack = gen;
      this.stream = new MediaStream([gen]);
      this.writer = gen.writable.getWriter();
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = 2;
      canvas.height = 2;
      this.fallbackCanvas = canvas;
      this.fallbackCtx = canvas.getContext("2d");
      this.stream = canvas.captureStream(30);
      this.mediaStreamTrack = this.stream.getVideoTracks()[0];
    }
  }

  pushI420(bytes: Uint8Array, width: number, height: number, timestampUs: number): void {
    if (this.closed || width < 2 || height < 2) return;
    const expectedLen = width * height + 2 * (width >> 1) * (height >> 1);
    if (bytes.byteLength < expectedLen) return;

    // Cache the latest frame so any newly attached <video> renders immediately on frame 0
    // even if the shared screen/window is completely static.
    const slice = bytes.subarray(0, expectedLen);
    if (this.attached.size === 0) {
      this.lastBuffer = NativeVideoTrack.copyIntoReusable(this.lastBuffer, slice);
      this.lastFrame = { bytes: this.lastBuffer, width, height, timestampUs };
      return;
    }

    if (this.busy) {
      // Coalesce latest frame instead of silently dropping while WebCodecs writer finishes
      this.pendingBuffer = NativeVideoTrack.copyIntoReusable(this.pendingBuffer, slice);
      this.pendingFrame = { bytes: this.pendingBuffer, width, height, timestampUs };
      return;
    }
    this.writeI420(slice, width, height, timestampUs);
  }

  private static copyIntoReusable(target: Uint8Array | null, src: Uint8Array): Uint8Array {
    const out = target && target.byteLength === src.byteLength ? target : new Uint8Array(src.byteLength);
    out.set(src);
    return out;
  }

  private writeI420(bytes: Uint8Array, width: number, height: number, timestampUs: number): void {
    if (this.writer) {
      let frame: VideoFrame | null = null;
      try {
        frame = new VideoFrame(bytes, {
          format: "I420",
          codedWidth: width,
          codedHeight: height,
          timestamp: timestampUs,
        });
      } catch {
        return;
      }

      this.busy = true;
      const toWrite = frame;
      void this.writer
        .write(toWrite)
        .catch(() => {})
        .finally(() => {
          try {
            toWrite.close();
          } catch {
            // ignore
          }
          this.busy = false;
          if (!this.closed && this.attached.size > 0 && this.pendingFrame) {
            const next = this.pendingFrame;
            this.pendingFrame = null;
            this.writeI420(next.bytes, next.width, next.height, next.timestampUs);
          }
        });
      return;
    }

    // Software fallback when MediaStreamTrackGenerator isn't exposed
    if (this.fallbackCanvas && this.fallbackCtx) {
      if (this.fallbackCanvas.width !== width || this.fallbackCanvas.height !== height) {
        this.fallbackCanvas.width = width;
        this.fallbackCanvas.height = height;
        this.fallbackImageData = this.fallbackCtx.createImageData(width, height);
      }
      const img = this.fallbackImageData;
      if (!img) return;
      const rgba = img.data;
      const ySize = width * height;
      const uvW = width >> 1;
      const uvSize = uvW * (height >> 1);
      const uOff = ySize;
      const vOff = ySize + uvSize;
      for (let row = 0; row < height; row++) {
        const yRow = row * width;
        const uvRow = (row >> 1) * uvW;
        for (let col = 0; col < width; col++) {
          const y = bytes[yRow + col];
          const u = bytes[uOff + uvRow + (col >> 1)] - 128;
          const v = bytes[vOff + uvRow + (col >> 1)] - 128;
          const r = y + ((359 * v) >> 8);
          const g = y - ((88 * u + 183 * v) >> 8);
          const b = y + ((454 * u) >> 8);
          const idx = (yRow + col) << 2;
          rgba[idx] = r < 0 ? 0 : r > 255 ? 255 : r;
          rgba[idx + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
          rgba[idx + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
          rgba[idx + 3] = 255;
        }
      }
      this.fallbackCtx.putImageData(img, 0, 0);
    }
  }

  get hasAttachments(): boolean {
    return !this.closed && this.attached.size > 0;
  }

  attach(element?: HTMLMediaElement): HTMLMediaElement {
    const el = element ?? document.createElement("video");
    el.srcObject = this.stream;
    const wasEmpty = this.attached.size === 0;
    this.attached.add(el);
    void el.play().catch(() => {});
    if (wasEmpty) {
      this.onAttachmentChange?.();
    }
    if (this.lastFrame && !this.busy) {
      const f = this.lastFrame;
      this.lastFrame = null;
      this.writeI420(f.bytes, f.width, f.height, f.timestampUs);
    }
    return el;
  }

  detach(element?: HTMLMediaElement): HTMLMediaElement[] {
    if (element) {
      if (element.srcObject === this.stream) {
        element.srcObject = null;
      }
      this.attached.delete(element);
      if (this.attached.size === 0) {
        this.pendingFrame = null;
        this.pendingBuffer = null;
        this.lastFrame = null;
        this.lastBuffer = null;
        this.onAttachmentChange?.();
      }
      return [element];
    }
    const list = Array.from(this.attached);
    for (const el of list) {
      if (el.srcObject === this.stream) {
        el.srcObject = null;
      }
    }
    this.attached.clear();
    this.pendingFrame = null;
    this.pendingBuffer = null;
    this.lastFrame = null;
    this.lastBuffer = null;
    this.onAttachmentChange?.();
    return list;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.pendingFrame = null;
    this.pendingBuffer = null;
    this.lastFrame = null;
    this.lastBuffer = null;
    this.detach();
    if (this.writer) {
      void this.writer.close().catch(() => {});
    }
    try {
      this.mediaStreamTrack.stop();
    } catch {
      // ignore
    }
  }
}

const textDecoder = new TextDecoder();

class NativeVideoReceiver {
  private tracks = new Map<string, NativeVideoTrack>();
  private ws: WebSocket | null = null;
  private info: VideoStreamInfo | null = null;
  private connecting: Promise<void> | null = null;
  private shouldStayOpen = false;
  private reconnectTimer: number | null = null;
  private visibilityBound = false;

  private ensureVisibilityListener(): void {
    if (this.visibilityBound || typeof document === "undefined") return;
    this.visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      this.syncConnection();
    });
  }

  private hasActiveAttachments(): boolean {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return false;
    }
    for (const t of this.tracks.values()) {
      if (t.hasAttachments) return true;
    }
    return false;
  }

  syncConnection(): void {
    this.ensureVisibilityListener();
    if (this.hasActiveAttachments()) {
      void this.ensureConnected();
    } else {
      this.closeSocketOnly();
    }
  }

  private closeSocketOnly(): void {
    this.shouldStayOpen = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  async ensureConnected(): Promise<void> {
    this.ensureVisibilityListener();
    if (!this.hasActiveAttachments()) {
      this.closeSocketOnly();
      return;
    }
    this.shouldStayOpen = true;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      try {
        if (!this.info) {
          const { invoke } = await import("@tauri-apps/api/core");
          this.info = await invoke<VideoStreamInfo>("native_voice_video_stream_info");
        }
        if (!this.shouldStayOpen || !this.info) return;
        const url = `ws://127.0.0.1:${this.info.port}/?token=${encodeURIComponent(this.info.token)}`;
        await new Promise<void>((resolve) => {
          const socket = new WebSocket(url);
          socket.binaryType = "arraybuffer";
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          };

          socket.onopen = () => {
            this.ws = socket;
            finish();
          };
          socket.onmessage = (ev) => {
            if (ev.data instanceof ArrayBuffer) {
              this.handleBinaryFrame(ev.data);
            }
          };
          socket.onerror = () => {
            finish();
          };
          socket.onclose = () => {
            if (this.ws === socket) this.ws = null;
            finish();
            if (this.shouldStayOpen && this.hasActiveAttachments() && this.reconnectTimer === null) {
              this.reconnectTimer = window.setTimeout(() => {
                this.reconnectTimer = null;
                if (this.shouldStayOpen && this.hasActiveAttachments()) {
                  void this.ensureConnected();
                }
              }, 800);
            }
          };
        });
      } catch {
        // video server unavailable; voice still works
      } finally {
        this.connecting = null;
      }
    })();

    return this.connecting;
  }

  private handleBinaryFrame(buf: ArrayBuffer): void {
    if (buf.byteLength < 18) return;
    const view = new DataView(buf);
    const keyLen = view.getUint16(0, true);
    const headerEnd = 2 + keyLen + 16;
    if (buf.byteLength <= headerEnd) return;

    const key = textDecoder.decode(new Uint8Array(buf, 2, keyLen));
    const track = this.tracks.get(key);
    if (!track || !track.hasAttachments) {
      return;
    }

    const metaOff = 2 + keyLen;
    const width = view.getUint32(metaOff, true);
    const height = view.getUint32(metaOff + 4, true);
    const tsLow = view.getUint32(metaOff + 8, true);
    const tsHigh = view.getUint32(metaOff + 12, true);
    const timestampUs = tsHigh * 4294967296 + tsLow;

    track.pushI420(new Uint8Array(buf, headerEnd), width, height, timestampUs);
  }

  getTrack(trackKey: string): NativeVideoTrackHandle | null {
    if (!trackKey) return null;
    let track = this.tracks.get(trackKey);
    if (!track) {
      track = new NativeVideoTrack(trackKey, () => this.syncConnection());
      this.tracks.set(trackKey, track);
    }
    this.syncConnection();
    return track;
  }

  closeUnwatchedScreenTracks(watchIdentity: string | null): void {
    const keepKey = watchIdentity ? `remote:${watchIdentity}:screen` : null;
    this.tracks.forEach((track, key) => {
      if (key.endsWith(":screen") && key !== keepKey) {
        track.close();
        this.tracks.delete(key);
      }
    });
    this.syncConnection();
  }

  pruneTracks(activeKeys: Set<string>): void {
    this.tracks.forEach((track, key) => {
      if (!activeKeys.has(key)) {
        track.close();
        this.tracks.delete(key);
      }
    });
    this.syncConnection();
  }

  releaseAll(): void {
    this.shouldStayOpen = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.tracks.forEach((track) => track.close());
    this.tracks.clear();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

const videoReceiver = new NativeVideoReceiver();
let micTestQueue: Promise<void> = Promise.resolve();

function enqueueMicTest<T>(op: () => Promise<T>): Promise<T> {
  const run = micTestQueue.then(op, op);
  micTestQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function createNativeVoiceBridge(): NativeVoiceBridge {
  return {
    noiseEngines: NATIVE_NOISE_ENGINES,
    siqAiTiers: NATIVE_SIQ_AI_TIERS,
    supportsFarFieldRejection: true,

    async enumerateDevices(): Promise<NativeDeviceInfo[]> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<NativeDeviceInfo[]>("native_voice_list_devices");
    },

    async listScreenSources(): Promise<NativeCaptureSourcesSnapshot> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<NativeCaptureSourcesSnapshot>("native_voice_list_screen_sources");
    },

    async joinRoom(params: NativeJoinParams): Promise<{ connectMs: number }> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<{ connectMs: number }>("native_voice_join", { req: params });
    },

    async leaveRoom(): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      videoReceiver.releaseAll();
      await invoke("native_voice_leave");
    },

    async setMicMuted(muted: boolean): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("native_voice_set_muted", { muted });
    },

    async setDeafened(deafened: boolean): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("native_voice_set_deafened", { deafened });
    },

    async setAudioInput(deviceId: string): Promise<boolean> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<boolean>("native_voice_set_audio_input", { deviceId });
    },

    async setAudioOutput(deviceId: string): Promise<boolean> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<boolean>("native_voice_set_audio_output", { deviceId });
    },

    async setVideoInput(deviceId: string): Promise<boolean> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<boolean>("native_voice_set_video_input", { deviceId });
    },

    async updateAudioConfig(config: NativeEngineAudioConfig): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("native_voice_update_audio_config", { config });
    },

    async setUserVolumes(volumes: Record<string, number>, outputVolumePct: number): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("native_voice_set_volumes", { volumes, outputVolumePct });
    },

    async setWatchTargets(
      watchIdentity: string | null,
      previewIdentity: string | null
    ): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      videoReceiver.closeUnwatchedScreenTracks(watchIdentity);
      await invoke("native_voice_set_watch_targets", { watchIdentity, previewIdentity: null });
      if (!watchIdentity && !previewIdentity) {
        void invoke("desktop_trim_memory").catch(() => {});
      }
    },

    async startScreenShare(config, target: NativeScreenShareTarget): Promise<boolean> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<boolean>("native_voice_start_screen_share", {
        req: {
          sourceKind: target.sourceKind,
          sourceHandle: target.sourceHandle,
          sourcePid: target.sourcePid ?? null,
          resolution: config.resolution,
          fps: config.fps,
          mode: config.mode,
          codec: config.codec,
          bitrateMbps: config.bitrateMbps,
          shareAudio: config.shareAudio,
          audioMode: config.shareAudio ? (target.audioMode ?? "auto") : "none",
          hideBorder: target.hideBorder ?? true,
        },
      });
    },

    async stopScreenShare(): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("native_voice_stop_screen_share");
    },

    async setCameraEnabled(enabled: boolean, deviceId?: string): Promise<boolean> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<boolean>("native_voice_set_camera", {
        enabled,
        deviceId: deviceId ?? "",
      });
    },

    getVideoTrack(trackKey: string): NativeVideoTrackHandle | null {
      return videoReceiver.getTrack(trackKey);
    },

    releaseAllVideoTracks(): void {
      videoReceiver.releaseAll();
    },

    async subscribeEvents(handlers: NativeVoiceEventHandlers): Promise<() => void> {
      const { listen } = await import("@tauri-apps/api/event");
      const unlisteners = await Promise.all([
        listen<NativeRoomSnapshot>("siq://native-voice-state", (e) => {
          const activeKeys = new Set<string>();
          for (const p of e.payload.participants) {
            if (p.cameraTrackKey) activeKeys.add(p.cameraTrackKey);
            if (p.screenTrackKey) activeKeys.add(p.screenTrackKey);
          }
          videoReceiver.pruneTracks(activeKeys);
          handlers.onSnapshot(e.payload);
        }),
        listen<string[]>("siq://native-voice-speakers", (e) => handlers.onSpeakers(e.payload)),
        listen<NativePeerEventKind>("siq://native-voice-peer-event", (e) =>
          handlers.onPeerEvent(e.payload)
        ),
        listen<string>("siq://native-voice-data", (e) => handlers.onData(e.payload)),
        listen<NativeNetworkSample>("siq://native-voice-stats", (e) => handlers.onStats(e.payload)),
        listen<string>("siq://native-voice-notice", (e) => handlers.onNotice(e.payload)),
        listen<string>("siq://native-voice-error", (e) => handlers.onError(e.payload)),
      ]);
      return () => {
        for (const unlisten of unlisteners) unlisten();
      };
    },

    startMicTest(params: NativeMicTestStartParams): Promise<void> {
      return enqueueMicTest(async () => {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("native_voice_start_mic_test", { req: params });
      });
    },

    async updateMicTest(params: NativeMicTestUpdateParams): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("native_voice_update_mic_test", { req: params });
    },

    stopMicTest(): Promise<void> {
      return enqueueMicTest(async () => {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("native_voice_stop_mic_test");
      });
    },

    async subscribeMicTest(onSample: (sample: NativeMicTestSample) => void): Promise<() => void> {
      const { listen } = await import("@tauri-apps/api/event");
      return listen<NativeMicTestSample>("siq://native-voice-mic-test", (e) =>
        onSample(e.payload)
      );
    },

    async publishData(payload: string, reliable: boolean): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("native_voice_publish_data", { payload, reliable });
    },

    async playSoundboardPcm16(pcmBytes: Uint8Array, gain: number): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      const safeGain = Number.isFinite(gain) ? Math.max(0, Math.min(2, gain)) : 1;
      await invoke("native_voice_play_soundboard", pcmBytes, {
        headers: { "x-siq-gain": String(safeGain) },
      });
    },
  };
}
