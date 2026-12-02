import type {
  ScreenCodecOption,
  ScreenFpsOption,
  ScreenModeOption,
  ScreenResolutionOption,
} from "./preferences";

export type NativeCaptureSourceKind = "monitor" | "window";

export type NativeScreenAudioMode = "app" | "system_exclude_self" | "none";

export interface NativeCaptureSource {
  id: string;
  kind: NativeCaptureSourceKind;
  /** Raw Win32 HMONITOR / HWND encoded as decimal string to stay lossless across 64-bit IPC */
  handle: string;
  title: string;
  subtitle: string;
  processName: string | null;
  pid: number | null;
  width: number;
  height: number;
  refreshRateHz: number | null;
  isPrimary: boolean;
  thumbnailDataUrl: string | null;
}

export interface NativeCaptureSourcesSnapshot {
  monitors: NativeCaptureSource[];
  windows: NativeCaptureSource[];
  supportsPerAppAudio: boolean;
  supportsBorderlessCapture: boolean;
}

export interface NativeScreenShareStartRequest {
  livekitUrl: string;
  token: string;
  sourceKind: NativeCaptureSourceKind;
  sourceHandle: string;
  sourceLabel: string;
  resolution: ScreenResolutionOption;
  fps: ScreenFpsOption;
  mode: ScreenModeOption;
  codec: ScreenCodecOption;
  bitrateMbps: number;
  audioMode: NativeScreenAudioMode;
  audioPid: number | null;
  captureCursor: boolean;
  hideBorder: boolean;
}

export interface NativeScreenShareUpdateRequest {
  sourceKind: NativeCaptureSourceKind;
  sourceHandle: string;
  sourceLabel: string;
  resolution: ScreenResolutionOption;
  fps: ScreenFpsOption;
  mode: ScreenModeOption;
  codec: ScreenCodecOption;
  bitrateMbps: number;
  audioMode: NativeScreenAudioMode;
  audioPid: number | null;
  captureCursor: boolean;
  hideBorder: boolean;
}

export interface NativeScreenShareStatus {
  active: boolean;
  sourceKind: NativeCaptureSourceKind | null;
  sourceHandle: string | null;
  sourceLabel: string | null;
  width: number;
  height: number;
  fps: number;
  codec: string | null;
  audioMode: NativeScreenAudioMode;
  audioActive: boolean;
  audioLabel: string | null;
  reason: string | null;
}

export interface NativeScreenShareBridge {
  isAvailable(): boolean;
  listSources(): Promise<NativeCaptureSourcesSnapshot>;
  start(request: NativeScreenShareStartRequest): Promise<NativeScreenShareStatus>;
  update(request: NativeScreenShareUpdateRequest): Promise<NativeScreenShareStatus>;
  stop(): Promise<void>;
  getStatus(): Promise<NativeScreenShareStatus>;
  subscribeStatus(listener: (status: NativeScreenShareStatus) => void): Promise<() => void>;
}

export interface VoiceControls {
  syncState(state: {
    inVoice: boolean;
    muted: boolean;
    deafened: boolean;
    channelName: string | null;
  }): Promise<void>;
  subscribe(handlers: {
    onToggleMute: () => void;
    onToggleDeafen: () => void;
  }): Promise<() => void>;
  nativeScreenShare?: NativeScreenShareBridge;
}
