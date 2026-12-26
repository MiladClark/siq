import type { AppHotkeys } from "./hotkeys";
import type { NoiseEngineMeta } from "./noise-engines";
import type { NoiseCancellationMode } from "./noise-processor";
import type { ScreenShareConfig, VoiceQualityProfile } from "./preferences";
import type { VoiceNetworkStats } from "./types";
import type { SiqAiEngine, SiqAudioTelemetry, SiqDspConfig } from "./siq-audio-worklet";

export interface NativeSiqTierMeta {
  id: SiqAiEngine;
  label: string;
  spec: string;
  tech: string;
  desc: string;
}

export interface NativeVideoTrackHandle {
  readonly kind: "video";
  readonly sid: string;
  readonly mediaStreamTrack: MediaStreamTrack;
  attach(element?: HTMLMediaElement): HTMLMediaElement;
  detach(element?: HTMLMediaElement): HTMLMediaElement[];
}

export interface NativeDeviceInfo {
  deviceId: string;
  label: string;
  kind: "audioinput" | "audiooutput" | "videoinput";
  groupId: string;
}

export type NativeConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "signalReconnecting";

export interface NativeParticipantState {
  identity: string;
  name: string;
  metadata: string;
  attributes: Record<string, string>;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  isDeafened: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  hasMicAudio: boolean;
  hasScreenAudio: boolean;
  cameraTrackKey: string | null;
  screenTrackKey: string | null;
}

export interface NativeRoomSnapshot {
  connectionState: NativeConnectionState;
  participants: NativeParticipantState[];
  isMuted: boolean;
  isDeafened: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
}

export interface NativeNetworkSample {
  screenSend?: VoiceNetworkStats["screenSend"];
  pingMs: number | null;
  hasIcePing: boolean;
  packetLossPct: number | null;
  transport: string | null;
}

export interface NativeEngineAudioConfig {
  noiseMode: NoiseCancellationMode;
  echoCancellation: boolean;
  autoGainControl: boolean;
  inputGainPct: number;
  outputVolumePct: number;
  siqDsp: SiqDspConfig;
  voiceQuality: VoiceQualityProfile;
  dtxEnabled: boolean;
  packetLossRecovery: boolean;
}

export interface NativeJoinParams extends NativeEngineAudioConfig {
  url: string;
  token: string;
  roomName: string;
  audioInputId: string;
  audioOutputId: string;
  videoInputId: string;
  startMuted: boolean;
  deafened: boolean;
  startWithVideo: boolean;
  userVolumes: Record<string, number>;
}

export interface NativeMicTestStartParams {
  deviceId: string;
  outputDeviceId: string;
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseMode: NoiseCancellationMode;
  inputGainPct: number;
  siqDsp: SiqDspConfig;
  hearMyself: boolean;
  rawBypass: boolean;
}

export interface NativeMicTestUpdateParams {
  inputGainPct?: number;
  siqDsp?: SiqDspConfig;
  hearMyself?: boolean;
  rawBypass?: boolean;
}

export interface NativeMicTestSample {
  telemetry: SiqAudioTelemetry;
  waveform: number[];
}

export type NativePeerEventKind =
  | "peer-join"
  | "peer-leave"
  | "stream-start"
  | "stream-stop"
  | "disconnected";

export interface NativeVoiceEventHandlers {
  onSnapshot: (snapshot: NativeRoomSnapshot) => void;
  onSpeakers: (identities: string[]) => void;
  onPeerEvent: (event: NativePeerEventKind) => void;
  onData: (payloadJson: string) => void;
  onStats: (stats: NativeNetworkSample) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

export type NativeCaptureSourceKind = "monitor" | "window";

export interface NativeCaptureSource {
  id: string;
  kind: NativeCaptureSourceKind;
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

export type NativeScreenAudioMode = "app" | "system" | "none";

export interface NativeScreenShareTarget {
  sourceKind: NativeCaptureSourceKind;
  sourceHandle: string;
  sourcePid?: number | null;
  audioMode?: NativeScreenAudioMode;
  hideBorder?: boolean;
}

export interface NativeVoiceBridge {
  /** Native-supported noise engines shown in Settings (omits web-only/inactive engines). */
  readonly noiseEngines?: readonly NoiseEngineMeta[];
  /** Native SIQ AI tier descriptions shown inside the SIQ AI Studio Console. */
  readonly siqAiTiers?: readonly NativeSiqTierMeta[];
  /** Whether the native engine exposes near-field distant-voice rejection tuning. */
  readonly supportsFarFieldRejection?: boolean;
  enumerateDevices(): Promise<NativeDeviceInfo[]>;
  listScreenSources(): Promise<NativeCaptureSourcesSnapshot>;
  joinRoom(params: NativeJoinParams): Promise<{ connectMs: number }>;
  leaveRoom(): Promise<void>;
  setMicMuted(muted: boolean): Promise<void>;
  setDeafened(deafened: boolean): Promise<void>;
  setAudioInput(deviceId: string): Promise<boolean>;
  setAudioOutput(deviceId: string): Promise<boolean>;
  setVideoInput(deviceId: string): Promise<boolean>;
  updateAudioConfig(config: NativeEngineAudioConfig): Promise<void>;
  setUserVolumes(volumes: Record<string, number>, outputVolumePct: number): Promise<void>;
  setWatchTargets(watchIdentity: string | null): Promise<void>;
  startScreenShare(
    config: ScreenShareConfig,
    target: NativeScreenShareTarget
  ): Promise<boolean>;
  stopScreenShare(): Promise<void>;
  setCameraEnabled(enabled: boolean, deviceId?: string): Promise<boolean>;
  getVideoTrack(trackKey: string): NativeVideoTrackHandle | null;
  releaseAllVideoTracks(): void;
  subscribeEvents(handlers: NativeVoiceEventHandlers): Promise<() => void>;
  startMicTest(params: NativeMicTestStartParams): Promise<void>;
  updateMicTest(params: NativeMicTestUpdateParams): Promise<void>;
  stopMicTest(): Promise<void>;
  subscribeMicTest(onSample: (sample: NativeMicTestSample) => void): Promise<() => void>;
  publishData(payload: string, reliable: boolean, destination?: string): Promise<void>;
  playSoundboardPcm16(pcmBytes: Uint8Array, gain: number): Promise<void>;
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
    onToggleCamera?: () => void;
    onToggleScreenShare?: () => void;
    onDisconnectVoice?: () => void;
  }): Promise<() => void>;
  /** Registers system-wide global hotkeys on the Windows desktop client. */
  syncHotkeys?: (hotkeys: AppHotkeys) => Promise<{ failed: string[] }>;
  /** Registers per-sound global Soundboard hotkeys on the Windows desktop client. */
  syncSoundboardHotkeys?: (bindings: Record<string, string>) => Promise<{ failed: string[] }>;
  /** Subscribes to global Soundboard hotkey triggers emitted by desktop Rust. */
  subscribeSoundboardHotkey?: (handler: (soundId: string) => void) => Promise<() => void>;
  /** Reveals and focuses the main desktop window (e.g. when a global hotkey opens a picker). */
  revealWindow?: () => Promise<void>;
  /** Subscribes to native OS window focus changes on desktop. */
  subscribeWindowFocus?: (handler: (focused: boolean) => void) => Promise<() => void>;
  /** Present on Windows desktop when the native Rust media engine replaces WebView2 WebRTC/WASM. */
  nativeEngine?: NativeVoiceBridge;
}
