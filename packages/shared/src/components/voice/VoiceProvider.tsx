"use client";

import { reuseSnapshot } from "../../lib/snapshot";
import { EMPTY_NETWORK_STATS, ScreenSendContext, VoiceStatsContext } from "./VoiceStats";
import { apiFetch } from "@/lib/client-api";
import {
  ConnectionState,
  LocalAudioTrack,
  LocalParticipant,
  LocalVideoTrack,
  Participant,
  RemoteAudioTrack,
  RemoteParticipant,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  VideoQuality,
  type LocalTrack,
} from "livekit-client";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { preconnect } from "react-dom";
import { useSystemNotify } from "@siq/shared/components/ui/NotificationCenter";
import { RemoteAudioPlayer } from "@siq/shared/components/voice/AudioRenderer";
import { voiceControls } from "@/lib/voice-controls";
import { isHotkeyRecordingActive } from "@siq/shared/lib/hotkeys";
import { pwaVoiceSession } from "@siq/shared/lib/pwa-voice";
import { captureAndroidScreen } from "@siq/shared/lib/android-screen";
import type {
  NativeCaptureSourcesSnapshot,
  NativeConnectionState,
  NativeEngineAudioConfig,
  NativeParticipantState,
  NativeRoomSnapshot,
  NativeScreenShareTarget,
  NativeVoiceBridge,
} from "@siq/shared/lib/voice-controls";
import {
  createNoiseProcessor,
  prewarmSiqNeural,
  type LiveConfigurableAudioProcessor,
  type NoiseCancellationMode,
} from "@siq/shared/lib/noise-processor";
import {
  ensurePlaybackRunning,
  getPlaybackContext,
  setPlaybackOutputDevice,
} from "@siq/shared/lib/audio-playback";
import {
  DEFAULT_SCREEN_SHARE_CONFIG,
  DEFAULT_VOICE_AUDIO_SETTINGS,
  loadAppPreferences,
  patchAppPreferences,
  PREFS_UPDATED_EVENT,
  recordSoundboardUse,
  type AppPreferences,
  type ScreenShareConfig,
  type VoiceAudioSettings,
} from "@siq/shared/lib/preferences";
import { playSoundboardClip } from "@siq/shared/lib/soundboard-audio";
import {
  DEFAULT_SIQ_DSP_CONFIG,
  SIQ_DSP_PRESETS,
  type SiqAiEngine,
  type SiqDspConfig,
  type SiqNeuralState,
  type SiqPresetId,
} from "@siq/shared/lib/siq-audio-worklet";
import { playCallDeclinedSound, playSound } from "@siq/shared/lib/sounds";
import {
  pickAvatarColor,
  type ChannelItem,
  type PublicUser,
  type SoundboardPlayEvent,
  type SoundboardSoundItem,
  type VoiceNetworkStats,
  type VoiceParticipantSummary,
} from "@siq/shared/lib/types";
import { summarizeVoiceNetwork } from "@siq/shared/lib/voice-network";

export interface JoinVoiceOptions {
  watchIdentity?: string | null;
  seedOccupants?: VoiceParticipantSummary[];
  currentUser?: PublicUser;
  dmConversationId?: string;
  startWithVideo?: boolean;
}

export interface VoiceParticipantView {
  identity: string;
  name: string;
  username?: string;
  avatarColor: string;
  avatarUrl: string | null;
  role?: "admin" | "member";
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  /** has turned their sound off; shown with a red headphone instead of the mic */
  isDeafened: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  /** Identity of the remote streamer this participant is currently watching, if any */
  watchingStreamIdentity: string | null;
  cameraTrack: Track | null;
  screenTrack: Track | null;
  screenAudioTrack: RemoteAudioTrack | null;
  micAudioTrack: RemoteAudioTrack | null;
}

export type CameraFacingMode = "user" | "environment";

interface MediaDevicesList {
  audioInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
}

type VoiceConnectionHealth =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "unstable"
  | "offline";

interface VoiceContextValue {
  activeChannel: ChannelItem | null;
  connectionState: ConnectionState;
  connectionHealth: VoiceConnectionHealth;
  error: string | null;
  notice: string | null;
  participants: VoiceParticipantView[];
  isMuted: boolean;
  isDeafened: boolean;
  isCameraOn: boolean;
  cameraFacingMode: CameraFacingMode;
  isSwitchingCamera: boolean;
  canSwitchCamera: boolean;
  supportsScreenShare: boolean;
  /** True on desktop-native when the custom in-app Rust source picker replaces OS/browser pickers */
  hasNativeScreenPicker: boolean;
  listNativeScreenSources: () => Promise<NativeCaptureSourcesSnapshot | null>;
  isScreenSharing: boolean;
  /** True while updating quality/source on an already-live stream so fullscreen & stage stay open */
  isUpdatingScreenShare: boolean;
  /** Last selected native screen/window capture target while live (pre-selected in Stream Settings) */
  activeNativeScreenTarget: NativeScreenShareTarget | null;
  screenShareConfig: ScreenShareConfig;
  updateScreenShareConfig: (patch: Partial<ScreenShareConfig>) => void;
  /** `surface` preselects the Screen or Window tab of the picker; `nativeTarget` picks a direct WGC source */
  startScreenShare: (
    override?: Partial<ScreenShareConfig>,
    opts?: { surface?: "monitor" | "window"; nativeTarget?: NativeScreenShareTarget; forceSwitchSource?: boolean }
  ) => Promise<boolean>;
  stopScreenShare: () => Promise<void>;
  noiseMode: NoiseCancellationMode;
  activeNoiseEngine: NoiseCancellationMode;
  activeSiqEngine: SiqAiEngine;
  /** Live DeepFilterNet3 state for SIQ Ultra AI (loading → priming → active, or degraded) */
  siqNeuralState: SiqNeuralState;
  /** Krisp only runs on LiveKit Cloud; false on self-hosted LiveKit servers */
  krispAvailable: boolean;
  /** what the workspace says about its voice server before any call (Krisp needs LiveKit Cloud) */
  setKrispHint: (livekitCloud: boolean) => void;
  setNoiseMode: (mode: NoiseCancellationMode) => Promise<void>;
  echoCancellation: boolean;
  setEchoCancellation: (enabled: boolean) => Promise<void>;
  autoGainControl: boolean;
  setAutoGainControl: (enabled: boolean) => Promise<void>;
  voiceAudio: VoiceAudioSettings;
  updateVoiceAudio: (patch: Partial<VoiceAudioSettings>) => Promise<void>;
  updateSiqDsp: (patch: Partial<SiqDspConfig>) => void;
  applySiqPreset: (presetId: SiqPresetId) => void;
  isPttActive: boolean;
  devices: MediaDevicesList;
  selectedAudioInput: string;
  selectedAudioOutput: string;
  selectedVideoInput: string;
  setAudioInput: (deviceId: string) => Promise<void>;
  setAudioOutput: (deviceId: string) => void;
  setVideoInput: (deviceId: string) => Promise<void>;
  refreshDevices: () => Promise<void>;
  userVolumes: Record<string, number>;
  setUserVolume: (identity: string, volume: number) => void;
  toggleLocalMuteUser: (identity: string) => void;
  kickParticipant: (targetIdentity: string, roomName?: string) => Promise<void>;
  /** Moves someone to another voice channel of the same server (needs Move Members) */
  moveParticipant: (targetIdentity: string, targetChannelId: string, roomName?: string) => Promise<boolean>;
  serverMuteParticipant: (targetIdentity: string, roomName?: string) => Promise<void>;
  watchTargetIdentity: string | null;
  setWatchTargetIdentity: (identity: string | null) => void;
  sendCallReaction: (emoji: string) => Promise<void>;
  publishVoiceData: (payload: string, reliable?: boolean, destination?: string) => Promise<void>;
  joinVoiceChannel: (channel: ChannelItem, options?: JoinVoiceOptions) => Promise<void>;
  leaveVoiceChannel: (options?: { silent?: boolean }) => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleDeafen: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  switchCameraFacingMode: (target?: CameraFacingMode) => Promise<void>;
  enableCameraWithFacing: (facing: CameraFacingMode) => Promise<boolean>;
  /** userId -> currently displaying soundboard pill (auto-clears after ~3.2s) */
  activeSoundboardByUser: Record<string, SoundboardPlayEvent>;
  /** Plays a soundboard clip (broadcasts to channel over DataPacket unless localOnly or outside voice) */
  playSoundboardSound: (
    sound: SoundboardSoundItem,
    opts?: { localOnly?: boolean; currentUser?: { id: string; displayName: string } }
  ) => Promise<boolean>;
  clearError: () => void;
  clearNotice: () => void;
}

const VOLUME_STORAGE_KEY = "siq_user_volumes_v1";

/** Marker indicating remote screen audio is active in the native Rust mixer (lets existing UI show the stream volume slider without creating a browser <audio> player). */
const NATIVE_SCREEN_AUDIO_SENTINEL = {
  mediaStreamTrack: undefined,
} as unknown as RemoteAudioTrack;

function mapNativeConnectionState(state: NativeConnectionState): ConnectionState {
  switch (state) {
    case "connected":
      return ConnectionState.Connected;
    case "connecting":
      return ConnectionState.Connecting;
    case "reconnecting":
      return ConnectionState.Reconnecting;
    case "signalReconnecting":
      return ConnectionState.SignalReconnecting;
    default:
      return ConnectionState.Disconnected;
  }
}

function parseRawMetadata(
  metadata: string,
  identity: string
): {
  username?: string;
  avatarColor: string;
  avatarUrl: string | null;
  role?: "admin" | "member";
} {
  if (metadata) {
    try {
      const parsed = JSON.parse(metadata) as {
        username?: string;
        avatarColor?: string;
        avatarUrl?: string | null;
        role?: "admin" | "member";
      };
      return {
        username: parsed.username,
        avatarColor: parsed.avatarColor || pickAvatarColor(identity),
        avatarUrl: parsed.avatarUrl ?? null,
        role: parsed.role,
      };
    } catch {
      // ignore
    }
  }
  return { avatarColor: pickAvatarColor(identity), avatarUrl: null };
}

function buildNativeParticipantView(
  p: NativeParticipantState,
  native: NativeVoiceBridge,
  activeSpeakerIds: Set<string>
): VoiceParticipantView {
  const meta = parseRawMetadata(p.metadata, p.identity);
  return {
    identity: p.identity,
    name: p.name || meta.username || "Member",
    username: meta.username,
    avatarColor: meta.avatarColor,
    avatarUrl: meta.avatarUrl,
    role: meta.role,
    isLocal: p.isLocal,
    isSpeaking: (p.isSpeaking || activeSpeakerIds.has(p.identity)) && !p.isMuted,
    isMuted: p.isMuted,
    isDeafened: p.isDeafened,
    isCameraOn: p.isCameraOn,
    isScreenSharing: p.isScreenSharing,
    watchingStreamIdentity: p.attributes?.watchingStream || null,
    cameraTrack:
      p.isCameraOn && p.cameraTrackKey
        ? (native.getVideoTrack(p.cameraTrackKey) as unknown as Track | null)
        : null,
    screenTrack:
      p.isScreenSharing && p.screenTrackKey
        ? (native.getVideoTrack(p.screenTrackKey) as unknown as Track | null)
        : null,
    micAudioTrack: null,
    screenAudioTrack: !p.isLocal && p.hasScreenAudio ? NATIVE_SCREEN_AUDIO_SENTINEL : null,
  };
}

const VoiceContext = createContext<VoiceContextValue | null>(null);

function parseParticipantMeta(p: Participant): {
  username?: string;
  avatarColor: string;
  avatarUrl: string | null;
  role?: "admin" | "member";
} {
  if (p.metadata) {
    try {
      const parsed = JSON.parse(p.metadata) as {
        username?: string;
        avatarColor?: string;
        avatarUrl?: string | null;
        role?: "admin" | "member";
      };
      return {
        username: parsed.username,
        avatarColor: parsed.avatarColor || pickAvatarColor(p.identity),
        avatarUrl: parsed.avatarUrl ?? null,
        role: parsed.role,
      };
    } catch {
      // ignore
    }
  }
  return { avatarColor: pickAvatarColor(p.identity), avatarUrl: null };
}

function buildParticipantView(
  p: Participant,
  isLocal: boolean,
  activeSpeakerIds: Set<string>,
  localDeafened = false
): VoiceParticipantView {
  const meta = parseParticipantMeta(p);
  const micPub = p.getTrackPublication(Track.Source.Microphone);
  const camPub = p.getTrackPublication(Track.Source.Camera);
  const screenPub = p.getTrackPublication(Track.Source.ScreenShare);
  const screenAudioPub = p.getTrackPublication(Track.Source.ScreenShareAudio);

  const isMuted = !micPub || micPub.isMuted || !micPub.track;
  const isCameraOn = Boolean(camPub && !camPub.isMuted && camPub.track);
  // For remote participants, screenPub exists as soon as they publish (even before on-demand subscribe)
  const isScreenSharing = Boolean(screenPub && !screenPub.isMuted && (isLocal ? screenPub.track : true));

  return {
    identity: p.identity,
    name: p.name || meta.username || "Member",
    username: meta.username,
    avatarColor: meta.avatarColor,
    avatarUrl: meta.avatarUrl,
    role: meta.role,
    isLocal,
    isSpeaking: activeSpeakerIds.has(p.identity) && !isMuted,
    isMuted,
    isDeafened: isLocal ? localDeafened : p.attributes?.deafened === "1",
    isCameraOn,
    isScreenSharing,
    watchingStreamIdentity: p.attributes?.watchingStream || null,
    cameraTrack: isCameraOn ? (camPub?.track ?? null) : null,
    screenTrack: isScreenSharing ? (screenPub?.track ?? null) : null,
    micAudioTrack:
      !isLocal && micPub?.track?.kind === Track.Kind.Audio
        ? (micPub.track as RemoteAudioTrack)
        : null,
    screenAudioTrack:
      !isLocal && screenAudioPub?.track?.kind === Track.Kind.Audio
        ? (screenAudioPub.track as RemoteAudioTrack)
        : null,
  };
}

async function readLiveKitStats(room: Room) {
  const transports = room.engine?.pcManager;
  const reports = await Promise.allSettled([
    transports?.publisher?.getStats(),
    transports?.subscriber?.getStats(),
  ]);
  return summarizeVoiceNetwork(
    reports.flatMap((result) =>
      result.status === "fulfilled" && result.value ? [result.value] : []
    )
  );
}

function getResolutionDimensions(res: ScreenShareConfig["resolution"]): {
  width: number;
  height: number;
} | undefined {
  switch (res) {
    case "720p":
      return { width: 1280, height: 720 };
    case "1080p":
      return { width: 1920, height: 1080 };
    case "1440p":
      return { width: 2560, height: 1440 };
    case "2160p":
      return { width: 3840, height: 2160 };
    case "source":
      return undefined; // Native screen resolution
  }
}

type MicApplyAction = "attach" | "recapture" | "republish";

function getAudioPublishOptions(voiceAudio: VoiceAudioSettings) {
  const maxBitrate =
    voiceAudio.voiceQuality === "low-bandwidth"
      ? 32_000
      : voiceAudio.voiceQuality === "studio"
        ? 96_000
        : 64_000;
  return {
    audioPreset: { maxBitrate },
    dtx: voiceAudio.voiceQuality === "studio" ? false : voiceAudio.dtxEnabled,
    red: voiceAudio.packetLossRecovery,
  };
}

function receiveCallReaction(channelId?: string, sender?: string, emoji?: string) {
  if (!channelId || !sender || typeof emoji !== "string" || emoji.length > 32) return;
  window.dispatchEvent(new CustomEvent("siq:reaction", { detail: { channelId, sender, emoji } }));
}

export function VoiceProvider({
  children,
  onOccupancyChanged,
}: {
  children: ReactNode;
  onOccupancyChanged?: () => void;
}) {
  const notify = useSystemNotify();
  const roomRef = useRef<Room | null>(null);
  const canStreamVideoRef = useRef(true);
  const nativeActiveRef = useRef<boolean>(false);
  const nativeSeenIcePingRef = useRef<boolean>(false);
  const switchingRef = useRef<boolean>(false);
  const joinAttemptIdRef = useRef<number>(0);
  const joinRequestRef = useRef<{ channelId: string; controller: AbortController } | null>(null);
  const roomDisconnectRef = useRef<Promise<void> | null>(null);
  const preDeafenMutedRef = useRef<boolean>(false);
  const preLocalMuteVolumeRef = useRef<Record<string, number>>({});
  const serverHostRef = useRef<string>("");
  const isLiveKitCloudRef = useRef<boolean>(false);
  const [krispAvailable, setKrispAvailable] = useState(false);
  const setKrispHint = useCallback((livekitCloud: boolean) => {
    // the token response decides once a call starts; until then trust the workspace
    if (!roomRef.current) {
      isLiveKitCloudRef.current = livekitCloud;
      setKrispAvailable(livekitCloud);
    }
  }, []);

  const [activeChannel, setActiveChannel] = useState<ChannelItem | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Disconnected
  );
  const [networkOnline, setNetworkOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  const [error, setErrorState] = useState<string | null>(null);
  const [notice, setNoticeState] = useState<string | null>(null);

  const setError = useCallback(
    (msg: string | null) => {
      setErrorState(msg);
      if (msg) {
        notify({ kind: "error", title: "Voice Error", message: msg, source: "Voice" });
      }
    },
    [notify]
  );

  const setNotice = useCallback(
    (msg: string | null) => {
      setNoticeState(msg);
      if (msg) {
        notify({ kind: "warning", title: "Voice Notice", message: msg, source: "Voice" });
      }
    },
    [notify]
  );
  const [participants, setParticipants] = useState<VoiceParticipantView[]>([]);
  const [activeSpeakerIds, setActiveSpeakerIds] = useState<Set<string>>(new Set());
  const [networkStats, setNetworkStats] = useState<VoiceNetworkStats>(EMPTY_NETWORK_STATS);
  const [watchTargetIdentity, setWatchState] = useState<string | null>(null);
  const watchTargetIdentityRef = useRef<string | null>(null);
  // Track events can arrive between an action and the next React render.
  const setWatchTargetIdentity = useCallback((identity: string | null) => {
    watchTargetIdentityRef.current = identity;
    setWatchState(identity);
  }, []);
  const localIdentityRef = useRef<string | null>(null);
  const localIsScreenSharingRef = useRef(false);
  const pendingAutoWatchLocalRef = useRef(false);
  const activeChannelRef = useRef<ChannelItem | null>(null);
  activeChannelRef.current = activeChannel;
  const leaveVoiceChannelRef = useRef<(options?: { silent?: boolean }) => Promise<void>>(
    async () => {}
  );
  const [activeSoundboardByUser, setActiveSoundboardByUser] = useState<
    Record<string, SoundboardPlayEvent>
  >({});
  const soundboardTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const soundboardCooldownRef = useRef(0);
  const localSelfRef = useRef<{ id: string; displayName: string } | null>(null);

  const clearSoundboardBadges = useCallback(() => {
    for (const timer of soundboardTimersRef.current.values()) {
      clearTimeout(timer);
    }
    soundboardTimersRef.current.clear();
    setActiveSoundboardByUser({});
  }, []);

  const triggerSoundboardBadge = useCallback((ev: SoundboardPlayEvent) => {
    if (!ev.byUserId) return;
    setActiveSoundboardByUser((prev) => ({ ...prev, [ev.byUserId]: ev }));
    const prevTimer = soundboardTimersRef.current.get(ev.byUserId);
    if (prevTimer) clearTimeout(prevTimer);
    const timer = setTimeout(() => {
      soundboardTimersRef.current.delete(ev.byUserId);
      setActiveSoundboardByUser((prev) => {
        if (prev[ev.byUserId]?.playedAt !== ev.playedAt) return prev;
        const next = { ...prev };
        delete next[ev.byUserId];
        return next;
      });
    }, 3200);
    soundboardTimersRef.current.set(ev.byUserId, timer);
  }, []);

  const handleIncomingSoundboardRef = useRef<(raw: Partial<SoundboardPlayEvent>) => void>(() => {});
  handleIncomingSoundboardRef.current = (raw) => {
    if (
      typeof raw.soundId !== "string" ||
      typeof raw.url !== "string" ||
      typeof raw.byUserId !== "string" ||
      !raw.url
    ) {
      return;
    }
    if (localSelfRef.current?.id && raw.byUserId === localSelfRef.current.id) {
      return;
    }
    const ev: SoundboardPlayEvent = {
      soundId: raw.soundId,
      serverId: typeof raw.serverId === "string" ? raw.serverId : "",
      name: typeof raw.name === "string" ? raw.name : "Sound",
      emoji: typeof raw.emoji === "string" ? raw.emoji : "🔊",
      url: raw.url,
      volume:
        typeof raw.volume === "number" && Number.isFinite(raw.volume)
          ? Math.max(0, Math.min(150, raw.volume))
          : 100,
      byUserId: raw.byUserId,
      byDisplayName: typeof raw.byDisplayName === "string" ? raw.byDisplayName : "",
      playedAt: typeof raw.playedAt === "number" ? raw.playedAt : Date.now(),
    };
    triggerSoundboardBadge(ev);
    const prefs = loadAppPreferences();
    void playSoundboardClip({
      url: ev.url,
      clipVolumePct: ev.volume,
      localVolumePct: prefs.soundboardVolume,
      localMuted: prefs.soundboardMuted,
      isDeafened: isDeafenedRef.current,
      nativeEngine: voiceControls?.nativeEngine,
    });
  };

  useEffect(() => {
    const localP = participants.find((p) => p.isLocal);
    if (localP) {
      localSelfRef.current = { id: localP.identity, displayName: localP.name };
    }
  }, [participants]);

  useEffect(() => {
    const timers = soundboardTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  // Offline / reconnect / forced-disconnect watchdogs (Discord-style 6-8s grace before dropping cleanly)
  useEffect(() => {
    const inVoice =
      Boolean(activeChannel) ||
      connectionState !== ConnectionState.Disconnected;
    if (!inVoice) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    if (!networkOnline) {
      timer = setTimeout(() => {
        setNotice("Voice disconnected — internet connection lost.");
        void leaveVoiceChannelRef.current();
      }, 6000);
    } else if (
      connectionState === ConnectionState.Reconnecting ||
      connectionState === ConnectionState.SignalReconnecting
    ) {
      timer = setTimeout(() => {
        setNotice("Voice connection lost. Rejoin when ready.");
        void leaveVoiceChannelRef.current();
      }, 8000);
    }

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [activeChannel, connectionState, networkOnline, setNotice]);

  useEffect(() => {
    const onForceDisconnect = (event: Event) => {
      if (!activeChannelRef.current && !nativeActiveRef.current && !roomRef.current) return;
      const detail = (event as CustomEvent<{ reason?: string }>).detail;
      setNotice(detail?.reason || "Voice disconnected — connection to server lost.");
      void leaveVoiceChannelRef.current();
    };
    window.addEventListener("siq:voice-force-disconnect", onForceDisconnect);
    return () => window.removeEventListener("siq:voice-force-disconnect", onForceDisconnect);
  }, [setNotice]);

  const [isMuted, setIsMuted] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const isDeafenedRef = useRef(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<CameraFacingMode>("user");
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
  const switchingCameraRef = useRef(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [supportsScreenShare, setSupportsScreenShare] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isUpdatingScreenShare, setIsUpdatingScreenShare] = useState(false);
  const isUpdatingScreenShareRef = useRef(false);
  const [activeNativeScreenTarget, setActiveNativeScreenTarget] =
    useState<NativeScreenShareTarget | null>(null);

  useEffect(() => {
    setIsTouchDevice(
      typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches
    );
    setSupportsScreenShare(
      Boolean(voiceControls?.nativeEngine || window.SiqAndroid) ||
        (typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getDisplayMedia))
    );
  }, []);

  const [noiseMode, setNoiseModeState] = useState<NoiseCancellationMode>("siq");
  const [activeNoiseEngine, setActiveNoiseEngine] =
    useState<NoiseCancellationMode>("siq");
  const [activeSiqEngine, setActiveSiqEngine] = useState<SiqAiEngine>(
    DEFAULT_SIQ_DSP_CONFIG.aiEngine
  );
  const [siqNeuralState, setSiqNeuralState] = useState<SiqNeuralState>("off");
  const [echoCancellation, setEchoCancellationState] = useState(true);
  const [autoGainControl, setAutoGainControlState] = useState(true);
  const [voiceAudio, setVoiceAudioState] = useState<VoiceAudioSettings>(
    DEFAULT_VOICE_AUDIO_SETTINGS
  );
  const [isPttActive, setIsPttActive] = useState(false);
  const [screenShareConfig, setScreenShareConfig] = useState<ScreenShareConfig>(
    DEFAULT_SCREEN_SHARE_CONFIG
  );

  const activeProcessorRef = useRef<LiveConfigurableAudioProcessor | null>(null);
  /** What the attached processor was built for (mode/engine/gain) — avoids needless rebuilds */
  const attachedSignatureRef = useRef<string>("");
  const lastStatusMessageRef = useRef<string | null>(null);
  const voiceAudioRef = useRef<VoiceAudioSettings>(voiceAudio);
  voiceAudioRef.current = voiceAudio;
  const noiseModeRef = useRef<NoiseCancellationMode>(noiseMode);
  noiseModeRef.current = noiseMode;
  const pttReleaseTimerRef = useRef<number | null>(null);
  const pttHeldRef = useRef<boolean>(false);

  const normalizeNativeNoiseMode = (mode: NoiseCancellationMode): NoiseCancellationMode => {
    if (mode === "krisp") return "siq";
    if (mode === "gtcrn" || mode === "speex") return "rnnoise";
    return mode;
  };

  // Hydrate persisted audio/screen preferences on mount & sync if desktop disk hydration completes after mount
  useEffect(() => {
    let lastVoiceSig = "";
    const applyFromPrefs = (prefs: AppPreferences) => {
      const sig = JSON.stringify({
        n: prefs.noiseMode,
        e: prefs.echoCancellation,
        a: prefs.autoGainControl,
        v: prefs.voiceAudio,
        s: prefs.screenShareConfig,
        i: prefs.selectedAudioInputId,
        o: prefs.selectedAudioOutputId,
        c: prefs.selectedVideoInputId,
      });
      if (sig === lastVoiceSig) return;
      lastVoiceSig = sig;

      const initialMode = voiceControls?.nativeEngine
        ? normalizeNativeNoiseMode(prefs.noiseMode)
        : prefs.noiseMode === "krisp"
          ? "siq"
          : prefs.noiseMode === "speex"
            ? "rnnoise"
            : prefs.noiseMode;
      setNoiseModeState(initialMode);
      setActiveNoiseEngine(initialMode);
      setActiveSiqEngine(prefs.voiceAudio.siqDsp.aiEngine);
      setEchoCancellationState(prefs.echoCancellation);
      setAutoGainControlState(prefs.autoGainControl);
      setVoiceAudioState(prefs.voiceAudio);
      setScreenShareConfig(prefs.screenShareConfig);
      setSelectedAudioInput(prefs.selectedAudioInputId || "");
      setSelectedAudioOutput(prefs.selectedAudioOutputId || "");
      setSelectedVideoInput(prefs.selectedVideoInputId || "");
    };
    applyFromPrefs(loadAppPreferences());
    const onPrefsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<AppPreferences>).detail;
      applyFromPrefs(detail ?? loadAppPreferences());
    };
    window.addEventListener(PREFS_UPDATED_EVENT, onPrefsUpdated);
    return () => window.removeEventListener(PREFS_UPDATED_EVENT, onPrefsUpdated);
  }, []);

  const [devices, setDevices] = useState<MediaDevicesList>({
    audioInputs: [],
    audioOutputs: [],
    videoInputs: [],
  });
  const [selectedAudioInput, setSelectedAudioInput] = useState("");
  const [selectedAudioOutput, setSelectedAudioOutput] = useState("");
  const [selectedVideoInput, setSelectedVideoInput] = useState("");

  const [userVolumes, setUserVolumes] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const saved = window.localStorage.getItem(VOLUME_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as Record<string, number>) : {};
    } catch {
      return {};
    }
  });

  const activeSpeakerIdsRef = useRef<Set<string>>(activeSpeakerIds);
  activeSpeakerIdsRef.current = activeSpeakerIds;

  const publishVoiceData = useCallback(async (payload: string, reliable = true, destination?: string) => {
    const native = voiceControls?.nativeEngine;
    if (native && nativeActiveRef.current) {
      await native.publishData(payload, reliable, destination);
    } else if (roomRef.current) {
      await roomRef.current.localParticipant.publishData(new TextEncoder().encode(payload), {
        destinationIdentities: destination ? [destination] : undefined,
        reliable,
      });
    } else {
      throw new Error("Voice disconnected");
    }
  }, []);

  const sendCallReaction = useCallback(async (emoji: string) => {
    const channelId = activeChannelRef.current?.id;
    if (!channelId) return;
    const payload = JSON.stringify({ type: "siq-reaction", emoji, channelId });
    await publishVoiceData(payload, true);
  }, [publishVoiceData]);

  /** On-demand screen share subscription: always subscribe to Mic & Camera,
   *  and ONLY subscribe to remote ScreenShare video/audio when the user explicitly
   *  chooses to watch that stream. */
  const syncTrackSubscriptions = useCallback(
    (room: Room | null, watchIdentity: string | null) => {
      if (!room || room.state !== ConnectionState.Connected) return;

      // Release the outgoing screen before requesting its replacement, regardless of join order.
      const peers = Array.from(room.remoteParticipants.values());
      peers.sort((a, b) => Number(a.identity === watchIdentity) - Number(b.identity === watchIdentity));
      peers.forEach((rp: RemoteParticipant) => {
        rp.trackPublications.forEach((pub) => {
          const remotePub = pub as RemoteTrackPublication;
          const isScreenVideo = remotePub.source === Track.Source.ScreenShare;
          const isScreenAudio = remotePub.source === Track.Source.ScreenShareAudio;
          const isScreen = isScreenVideo || isScreenAudio;

          if (isScreen) {
            if (watchIdentity === rp.identity) {
              if (!remotePub.isDesired) {
                remotePub.setSubscribed(true);
              }
              if (remotePub.isSubscribed && isScreenVideo) {
                try {
                  remotePub.setVideoQuality(VideoQuality.HIGH);
                } catch {
                  // ignore if track isn't simulcast
                }
              }
            } else if (remotePub.isSubscribed || remotePub.isDesired) {
              remotePub.setSubscribed(false);
            }
          } else {
            if (!remotePub.isDesired) {
              remotePub.setSubscribed(true);
            }
          }
        });
      });
    },
    []
  );

  useEffect(() => {
    if (connectionState === ConnectionState.Connected) {
      const native = voiceControls?.nativeEngine;
      if (native && nativeActiveRef.current) {
        void native.setWatchTargets(watchTargetIdentity);
        return;
      }
      syncTrackSubscriptions(roomRef.current, watchTargetIdentity);
      const room = roomRef.current;
      if (room) {
        const watchingRemote =
          watchTargetIdentity && watchTargetIdentity !== room.localParticipant.identity
            ? watchTargetIdentity
            : "";
        void room.localParticipant
          .setAttributes({ watchingStream: watchingRemote })
          .catch(() => {});
      }
    }
  }, [connectionState, syncTrackSubscriptions, watchTargetIdentity]);

  const syncParticipants = useCallback(() => {
    const room = roomRef.current;
    // Never wipe optimistic/seeded participants while a new room is still connecting.
    if (!room) {
      if (!switchingRef.current) {
        localIdentityRef.current = null;
        localIsScreenSharingRef.current = false;
        pendingAutoWatchLocalRef.current = false;
        setParticipants([]);
      }
      return;
    }
    if (room.state === ConnectionState.Disconnected) {
      if (!switchingRef.current) {
        localIdentityRef.current = null;
        localIsScreenSharingRef.current = false;
        pendingAutoWatchLocalRef.current = false;
        setParticipants([]);
      }
      return;
    }
    if (room.state !== ConnectionState.Connected) {
      return;
    }

    const speakers = activeSpeakerIdsRef.current;
    const liveMap = new Map<string, VoiceParticipantView>();

    const localView = buildParticipantView(
      room.localParticipant,
      true,
      speakers,
      isDeafenedRef.current
    );
    localIdentityRef.current = localView.identity;
    localIsScreenSharingRef.current = localView.isScreenSharing;
    liveMap.set(room.localParticipant.identity, localView);

    room.remoteParticipants.forEach((rp: RemoteParticipant) => {
      liveMap.set(rp.identity, buildParticipantView(rp, false, speakers));
    });

    // Preserve existing visual order so participant cards and sidebar rows never jump
    setParticipants((prev) => {
      const ordered: VoiceParticipantView[] = [];
      const added = new Set<string>();

      for (const item of prev) {
        const fresh = liveMap.get(item.identity);
        if (fresh) {
          ordered.push(fresh);
          added.add(item.identity);
        }
      }

      liveMap.forEach((view, identity) => {
        if (!added.has(identity)) {
          ordered.push(view);
        }
      });

      return ordered;
    });

    if (pendingAutoWatchLocalRef.current && localView.isScreenSharing) {
      setWatchTargetIdentity(localView.identity);
      pendingAutoWatchLocalRef.current = false;
    }

    const local: LocalParticipant = room.localParticipant;
    setIsMuted(!local.isMicrophoneEnabled);
    setIsCameraOn(local.isCameraEnabled);
    setIsScreenSharing(local.isScreenShareEnabled);
  }, [setWatchTargetIdentity]);

  const refreshDevices = useCallback(async () => {
    const native = voiceControls?.nativeEngine;
    if (native) {
      try {
        const list = await native.enumerateDevices();
        const toMediaInfo = (d: (typeof list)[number]): MediaDeviceInfo => ({
          deviceId: d.deviceId,
          label: d.label,
          kind: d.kind,
          groupId: d.groupId,
          toJSON() {
            return { deviceId: d.deviceId, label: d.label, kind: d.kind, groupId: d.groupId };
          },
        });
        const all = list.map(toMediaInfo);
        setDevices({
          audioInputs: all.filter((d) => d.kind === "audioinput"),
          audioOutputs: all.filter((d) => d.kind === "audiooutput"),
          videoInputs: all.filter((d) => d.kind === "videoinput"),
        });
      } catch {
        // ignore
      }
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices({
        audioInputs: all.filter((d) => d.kind === "audioinput"),
        audioOutputs: all.filter((d) => d.kind === "audiooutput"),
        videoInputs: all.filter((d) => d.kind === "videoinput"),
      });
    } catch {
      // ignore
    }
  }, []);

  // Populate native Windows audio/video devices immediately on desktop mount
  useEffect(() => {
    if (voiceControls?.nativeEngine) {
      void refreshDevices();
    }
  }, [refreshDevices]);

  // Keep native Rust WASAPI playback volumes synced live
  useEffect(() => {
    const native = voiceControls?.nativeEngine;
    if (native && nativeActiveRef.current) {
      void native.setUserVolumes(userVolumes, voiceAudio.outputVolumePct);
    }
  }, [userVolumes, voiceAudio.outputVolumePct]);

  // Subscribe once to native Rust engine state, speaking indicators, data packets & network stats
  useEffect(() => {
    const native = voiceControls?.nativeEngine;
    if (!native) return;
    let active = true;
    let cleanup: (() => void) | null = null;

    const applySnapshot = (snap: NativeRoomSnapshot) => {
      if (!active) return;
      const mappedState = mapNativeConnectionState(snap.connectionState);
      if (mappedState === ConnectionState.Disconnected && switchingRef.current) {
        return;
      }
      setConnectionState(mappedState);
      if (mappedState === ConnectionState.Connected) {
        switchingRef.current = false;
      }
      if (mappedState === ConnectionState.Disconnected) {
        localIdentityRef.current = null;
        localIsScreenSharingRef.current = false;
        pendingAutoWatchLocalRef.current = false;
        setParticipants([]);
        setIsMuted(false);
        setIsDeafened(false);
        isDeafenedRef.current = false;
        setIsCameraOn(false);
        setIsScreenSharing(false);
        setActiveNativeScreenTarget(null);
        return;
      }
      const selected = watchTargetIdentityRef.current;
      if (mappedState === ConnectionState.Connected && selected &&
          selected !== localIdentityRef.current && !snap.participants.some(
            p => p.identity === selected && p.isScreenSharing
          )) {
        setWatchTargetIdentity(null);
      }
      const speakers = activeSpeakerIdsRef.current;
      const liveMap = new Map<string, VoiceParticipantView>();
      let localParticipantView: VoiceParticipantView | null = null;
      for (const p of snap.participants) {
        const view = buildNativeParticipantView(p, native, speakers);
        liveMap.set(p.identity, view);
        if (view.isLocal) {
          localParticipantView = view;
        }
      }
      localIdentityRef.current = localParticipantView?.identity ?? null;
      localIsScreenSharingRef.current = Boolean(localParticipantView?.isScreenSharing);
      setParticipants((prev) => {
        const ordered: VoiceParticipantView[] = [];
        const added = new Set<string>();
        for (const item of prev) {
          const fresh = liveMap.get(item.identity);
          if (fresh) {
            ordered.push(fresh);
            added.add(item.identity);
          }
        }
        liveMap.forEach((view, identity) => {
          if (!added.has(identity)) ordered.push(view);
        });
        return ordered;
      });
      if (pendingAutoWatchLocalRef.current && localParticipantView?.isScreenSharing) {
        setWatchTargetIdentity(localParticipantView.identity);
        pendingAutoWatchLocalRef.current = false;
      }
      setIsMuted(snap.isMuted);
      setIsDeafened(snap.isDeafened);
      isDeafenedRef.current = snap.isDeafened;
      setIsCameraOn(snap.isCameraOn);
      setIsScreenSharing(snap.isScreenSharing);
      if (!snap.isScreenSharing) {
        setActiveNativeScreenTarget(null);
      }
    };

    void native
      .subscribeEvents({
        onSnapshot: applySnapshot,
        onSpeakers: (ids) => {
          if (!active) return;
          const nextSet = new Set(ids);
          activeSpeakerIdsRef.current = nextSet;
          setActiveSpeakerIds(nextSet);
          setParticipants((prev) =>
            prev.map((p) => {
              const speaking = nextSet.has(p.identity) && !p.isMuted;
              return p.isSpeaking === speaking ? p : { ...p, isSpeaking: speaking };
            })
          );
        },
        onPeerEvent: (ev) => {
          if (!active) return;
          if (ev === "peer-join") {
            playSound("peer-join");
            onOccupancyChanged?.();
          } else if (ev === "peer-leave") {
            playSound("peer-leave");
            onOccupancyChanged?.();
            setTimeout(() => {
              onOccupancyChanged?.();
            }, 850);
          } else if (ev === "stream-start") {
            playSound("stream-start");
            onOccupancyChanged?.();
          } else if (ev === "stream-stop") {
            playSound("stream-stop");
            onOccupancyChanged?.();
          } else if (ev === "disconnected") {
            if ((nativeActiveRef.current || Boolean(activeChannelRef.current)) && !switchingRef.current) {
              const leftSlug = activeChannelRef.current?.slug ?? null;
              nativeActiveRef.current = false;
              native.releaseAllVideoTracks();
              playSound("leave");
              setActiveChannel(null);
              setConnectionState(ConnectionState.Disconnected);
              setParticipants([]);
              setActiveSpeakerIds(new Set());
              setNetworkStats(EMPTY_NETWORK_STATS);
              setWatchTargetIdentity(null);
              setIsMuted(false);
              setIsDeafened(false);
              isDeafenedRef.current = false;
              setIsCameraOn(false);
              clearSoundboardBadges();
              setIsScreenSharing(false);
              setActiveNativeScreenTarget(null);
              window.dispatchEvent(
                new CustomEvent("siq:voice-self-left", { detail: { slug: leftSlug } })
              );
              onOccupancyChanged?.();
            }
          }
        },
        onData: (payloadJson) => {
          if (!active) return;
          try {
            const msg = JSON.parse(payloadJson) as {
              emoji?: string;
              sender?: string;
              type?: string;
              byDisplayName?: string;
              channelId?: string;
              serverId?: string;
              channelName?: string;
            };
            if (msg.type === "siq-reaction") {
              receiveCallReaction(msg.channelId, msg.sender, msg.emoji);
              return;
            }
            if (msg.type === "siq-rc") {
              window.dispatchEvent(new CustomEvent("siq:rc-event", { detail: msg }));
              return;
            }
            if (msg.type === "siq-music") {
              window.dispatchEvent(new CustomEvent("siq:music-sync", { detail: msg.channelId }));
              return;
            }
            if (msg.type === "siq-activity") {
              window.dispatchEvent(new CustomEvent("siq:activity-sync", { detail: msg }));
              return;
            }
            if (msg.type === "siq-soundboard") {
              handleIncomingSoundboardRef.current(msg as Partial<SoundboardPlayEvent>);
              return;
            }
            if (msg.type === "siq-move" && msg.channelId) {
              window.dispatchEvent(
                new CustomEvent("siq:voice-move", {
                  detail: {
                    channelId: msg.channelId,
                    serverId: msg.serverId ?? null,
                    channelName: msg.channelName ?? "",
                    byDisplayName: msg.byDisplayName ?? "",
                  },
                })
              );
              return;
            }
            if (msg.type === "dm-call-declined") {
              playCallDeclinedSound();
              notify({
                kind: "warning",
                title: "Call Declined",
                message: msg.byDisplayName
                  ? `${msg.byDisplayName} declined your call.`
                  : "The call was declined.",
                source: "Direct Call",
              });
              void leaveVoiceChannelRef.current({ silent: true });
            }
          } catch {
            // ignore non-JSON data packets
          }
        },
        onStats: (sample) => {
          if (!active || !nativeActiveRef.current) return;
          if (sample.hasIcePing) nativeSeenIcePingRef.current = true;
          const effectivePing =
            !nativeSeenIcePingRef.current || sample.hasIcePing ? sample.pingMs : null;
          const timestamp = Date.now();
          const serverHost = serverHostRef.current;
          setNetworkStats((prev) => {
            const history =
              effectivePing === null
                ? prev.history
                : [...prev.history.slice(-39), { timestamp, pingMs: effectivePing }];
            const sum = history.reduce((total, entry) => total + entry.pingMs, 0);
            return {
              ...prev,
              lastPingMs: effectivePing ?? prev.lastPingMs,
              avgPingMs: history.length ? Math.round(sum / history.length) : null,
              packetLossPct: sample.packetLossPct,
              screenSend: reuseSnapshot(prev.screenSend, sample.screenSend),
              history,
              serverHost,
              transport: sample.transport ?? prev.transport,
            };
          });
        },
        onNotice: (msg) => {
          if (active) setNotice(msg);
        },
        onError: (msg) => {
          if (active) setError(msg);
        },
      })
      .then((unlisten) => {
        if (active) cleanup = unlisten;
        else unlisten();
      });

    return () => {
      active = false;
      cleanup?.();
    };
  }, [notify, onOccupancyChanged, setError, setNotice, clearSoundboardBadges, setWatchTargetIdentity]);

  /**
   * Brings the live microphone to the requested processing state.
   *  - "attach":    (re)build the noise processor only when mode/engine/gain needs changed
   *  - "recapture": re-open the mic with new browser constraints (AEC / AGC / WebRTC NS);
   *                 the running processor is kept and just re-binds its source
   *  - "republish": unpublish + publish again (Opus bitrate / DTX / RED changes)
   */
  const applyNoiseProcessorToCurrentMic = useCallback(
    async (
      targetMode: NoiseCancellationMode,
      aec: boolean,
      agc: boolean,
      action: MicApplyAction | boolean = "attach",
      audioOverride?: VoiceAudioSettings
    ) => {
      const mode: MicApplyAction =
        action === true ? "recapture" : action === false ? "attach" : action;
      const currentAudio = audioOverride ?? voiceAudioRef.current;
      const native = voiceControls?.nativeEngine;
      if (native) {
        const effMode: NoiseCancellationMode = normalizeNativeNoiseMode(targetMode);
        setActiveNoiseEngine(effMode);
        setActiveSiqEngine(currentAudio.siqDsp.aiEngine);
        setSiqNeuralState(
          (effMode === "siq" && currentAudio.siqDsp.aiEngine !== "pure") ||
            effMode === "dfn3" ||
            effMode === "rnnoise" ||
            effMode === "rnnoise-gate"
            ? "active"
            : "off"
        );
        if (nativeActiveRef.current) {
          const nativeCfg: NativeEngineAudioConfig = {
            noiseMode: effMode,
            echoCancellation: aec,
            autoGainControl: agc,
            inputGainPct: currentAudio.inputGainPct,
            outputVolumePct: currentAudio.outputVolumePct,
            siqDsp: {
              ...currentAudio.siqDsp,
              inputGainPct: currentAudio.inputGainPct,
              autoLevel: agc,
            },
            voiceQuality: currentAudio.voiceQuality,
            dtxEnabled: currentAudio.dtxEnabled,
            packetLossRecovery: currentAudio.packetLossRecovery,
          };
          await native.updateAudioConfig(nativeCfg).catch(() => {});
        }
        return;
      }

      const room = roomRef.current;
      if (!room || room.state !== ConnectionState.Connected) {
        activeProcessorRef.current = null;
        attachedSignatureRef.current = "";
        setActiveNoiseEngine(targetMode);
        setActiveSiqEngine(currentAudio.siqDsp.aiEngine);
        return;
      }

      const captureOptions = {
        // SIQ levels the voice itself (speech-gated AGC after denoising)
        autoGainControl: agc && targetMode !== "siq",
        echoCancellation: aec,
        noiseSuppression: targetMode === "standard",
        deviceId: selectedAudioInput || undefined,
        channelCount: 1,
      };
      const local = room.localParticipant;

      if (mode === "republish" && local.isMicrophoneEnabled) {
        const existing = local.getTrackPublication(Track.Source.Microphone)?.track;
        activeProcessorRef.current?.setStatusListener?.(null);
        if (existing) {
          await local.unpublishTrack(existing as LocalAudioTrack, true).catch(() => undefined);
        }
        activeProcessorRef.current = null;
        attachedSignatureRef.current = "";
        await local.setMicrophoneEnabled(true, captureOptions, getAudioPublishOptions(currentAudio));
      }

      const micPub = local.getTrackPublication(Track.Source.Microphone);
      const localTrack = micPub?.track as LocalAudioTrack | undefined;
      if (!localTrack) {
        activeProcessorRef.current = null;
        attachedSignatureRef.current = "";
        setActiveNoiseEngine(targetMode);
        return;
      }

      if (mode === "recapture") {
        await localTrack.restartTrack(captureOptions).catch((err) => {
          console.warn("[voice] microphone restart failed:", err);
        });
      }

      const siqConfig: SiqDspConfig = {
        ...currentAudio.siqDsp,
        inputGainPct: currentAudio.inputGainPct,
        autoLevel: agc,
      };
      const usesSiqEngine = targetMode === "siq" || targetMode === "krisp";
      const signature = [
        targetMode,
        usesSiqEngine ? currentAudio.siqDsp.aiEngine : "",
        !usesSiqEngine && currentAudio.inputGainPct !== 100 ? "gain" : "",
        targetMode === "krisp" && currentAudio.inputGainPct !== 100 ? "krisp-gain" : "",
      ].join(":");
      const attachedNow = (localTrack.getProcessor() ?? null) as LiveConfigurableAudioProcessor | null;
      if (signature === attachedSignatureRef.current && attachedNow === activeProcessorRef.current) {
        // Already running the right engine on this track: only refresh live parameters.
        attachedNow?.updateSiqConfig?.(siqConfig);
        return;
      }

      activeProcessorRef.current?.setStatusListener?.(null);
      try {
        await localTrack.stopProcessor();
      } catch {
        // ignore if no previous processor was running
      }
      activeProcessorRef.current = null;
      attachedSignatureRef.current = "";
      lastStatusMessageRef.current = null;
      setSiqNeuralState("off");

      const attach = async (modeToAttach: NoiseCancellationMode) => {
        const result = await createNoiseProcessor(modeToAttach, {
          isLiveKitCloud: isLiveKitCloudRef.current,
          siqConfig,
          inputGainPct: currentAudio.inputGainPct,
        });
        const processor = result.processor;
        if (processor) {
          processor.setStatusListener?.((status) => {
            if (activeProcessorRef.current && activeProcessorRef.current !== processor) return;
            setActiveSiqEngine(status.active);
            setSiqNeuralState(status.neuralState);
            if (status.message && status.message !== lastStatusMessageRef.current) {
              lastStatusMessageRef.current = status.message;
              setNotice(status.message);
            }
          });
          await localTrack.setProcessor(processor);
          activeProcessorRef.current = processor;
          if (processor.activeSiqEngine) setActiveSiqEngine(processor.activeSiqEngine);
        } else {
          activeProcessorRef.current = null;
        }
        attachedSignatureRef.current =
          modeToAttach === targetMode ? signature : `fallback:${modeToAttach}`;
        setActiveNoiseEngine(result.effectiveMode);
        if (result.notice && result.notice !== lastStatusMessageRef.current) {
          lastStatusMessageRef.current = result.notice;
          setNotice(result.notice);
        }
      };

      try {
        await attach(targetMode);
      } catch (err) {
        console.warn(`[noise-processor] ${targetMode} failed:`, err);
        const detail = err instanceof Error ? err.message : "runtime error";
        // If Krisp / GTCRN / RNNoise failed (e.g. CDN unreachable or runtime block),
        // fall back cleanly to our 100% local zero-latency SIQ Cancellation engine first!
        if (targetMode !== "siq" && targetMode !== "standard" && targetMode !== "off") {
          try {
            await attach("siq");
            setNotice(
              `${targetMode.toUpperCase()} unavailable (${detail}); switched to SIQ Cancellation.`
            );
            return;
          } catch (siqErr) {
            console.warn("[noise-processor] SIQ fallback failed:", siqErr);
          }
        }
        activeProcessorRef.current = null;
        setActiveNoiseEngine("standard");
        setNotice(`Audio filter fallback to standard (${detail}).`);
      }
    },
    [selectedAudioInput, setNotice]
  );

  const setNoiseMode = useCallback(
    async (mode: NoiseCancellationMode) => {
      const previousMode = noiseModeRef.current;
      noiseModeRef.current = mode;
      setNoiseModeState(mode);
      patchAppPreferences({ noiseMode: mode });
      setNotice(null);
      if (
        !voiceControls?.nativeEngine &&
        ((mode === "siq" && voiceAudioRef.current.siqDsp.aiEngine === "ultra") || mode === "dfn3")
      ) {
        prewarmSiqNeural(voiceAudioRef.current.siqDsp);
      }
      // Only re-open the microphone when the browser's own WebRTC noise suppression flips
      const browserNsChanged = (previousMode === "standard") !== (mode === "standard");
      await applyNoiseProcessorToCurrentMic(
        mode,
        echoCancellation,
        autoGainControl,
        browserNsChanged ? "recapture" : "attach"
      );
    },
    [applyNoiseProcessorToCurrentMic, autoGainControl, echoCancellation, setNotice]
  );

  const setEchoCancellation = useCallback(
    async (enabled: boolean) => {
      setEchoCancellationState(enabled);
      patchAppPreferences({ echoCancellation: enabled });
      await applyNoiseProcessorToCurrentMic(noiseMode, enabled, autoGainControl, true);
    },
    [applyNoiseProcessorToCurrentMic, autoGainControl, noiseMode]
  );

  const setAutoGainControl = useCallback(
    async (enabled: boolean) => {
      setAutoGainControlState(enabled);
      patchAppPreferences({ autoGainControl: enabled });
      await applyNoiseProcessorToCurrentMic(noiseMode, echoCancellation, enabled, true);
    },
    [applyNoiseProcessorToCurrentMic, echoCancellation, noiseMode]
  );

  const updateVoiceAudio = useCallback(
    async (patch: Partial<VoiceAudioSettings>) => {
      const prev = voiceAudioRef.current;
      const next: VoiceAudioSettings = {
        ...prev,
        ...patch,
        siqDsp: {
          ...prev.siqDsp,
          ...(patch.siqDsp ?? {}),
          inputGainPct: patch.inputGainPct ?? patch.siqDsp?.inputGainPct ?? prev.inputGainPct,
        },
      };
      voiceAudioRef.current = next;
      setVoiceAudioState(next);

      patchAppPreferences({ voiceAudio: next });

      const native = voiceControls?.nativeEngine;
      if (native) {
        if (nativeActiveRef.current) {
          if (patch.inputMode && patch.inputMode !== prev.inputMode) {
            setIsPttActive(false);
            pttHeldRef.current = false;
            if (patch.inputMode === "push-to-talk") {
              await native.setMicMuted(true).catch(() => {});
            } else if (!isDeafened) {
              await native.setMicMuted(false).catch(() => {});
            }
          }
          await applyNoiseProcessorToCurrentMic(
            noiseModeRef.current,
            echoCancellation,
            autoGainControl,
            "attach",
            next
          );
        }
        return;
      }

      // Live hot-update input gain with zero interruption if a processor is already running
      if (patch.inputGainPct !== undefined && patch.inputGainPct !== prev.inputGainPct) {
        const proc = activeProcessorRef.current;
        if (proc?.updateSiqConfig) {
          proc.updateSiqConfig(next.siqDsp);
        } else if (proc?.setInputGainPct) {
          proc.setInputGainPct(next.inputGainPct);
        } else if (
          roomRef.current?.state === ConnectionState.Connected &&
          next.inputGainPct !== 100
        ) {
          void applyNoiseProcessorToCurrentMic(
            noiseModeRef.current,
            echoCancellation,
            autoGainControl,
            false,
            next
          );
        }
      }

      // Live hot-update SIQ DSP parameters
      if (patch.siqDsp && activeProcessorRef.current?.updateSiqConfig) {
        activeProcessorRef.current.updateSiqConfig(next.siqDsp);
      }

      // Handle Push-to-Talk mode switches immediately on active room
      if (patch.inputMode && patch.inputMode !== prev.inputMode) {
        const room = roomRef.current;
        const micPub = room?.localParticipant.getTrackPublication(Track.Source.Microphone);
        const localTrack = micPub?.track as LocalAudioTrack | undefined;
        if (room && room.state === ConnectionState.Connected && localTrack) {
          if (patch.inputMode === "push-to-talk") {
            setIsPttActive(false);
            pttHeldRef.current = false;
            await localTrack.mute().catch(() => {});
            syncParticipants();
          } else {
            setIsPttActive(false);
            pttHeldRef.current = false;
            if (!isDeafened) {
              await localTrack.unmute().catch(() => {});
            }
            syncParticipants();
          }
        }
      }

      // Republish mic only when Opus codec / bitrate / RED / DTX settings change
      const networkChanged =
        (patch.voiceQuality !== undefined && patch.voiceQuality !== prev.voiceQuality) ||
        (patch.packetLossRecovery !== undefined &&
          patch.packetLossRecovery !== prev.packetLossRecovery) ||
        (patch.dtxEnabled !== undefined && patch.dtxEnabled !== prev.dtxEnabled);

      if (networkChanged && roomRef.current?.state === ConnectionState.Connected) {
        await applyNoiseProcessorToCurrentMic(
          noiseModeRef.current,
          echoCancellation,
          autoGainControl,
          "republish",
          next
        );
      }
    },
    [applyNoiseProcessorToCurrentMic, autoGainControl, echoCancellation, isDeafened, syncParticipants]
  );

  const updateSiqDsp = useCallback(
    (patch: Partial<SiqDspConfig>) => {
      const prev = voiceAudioRef.current;
      const nextSiq: SiqDspConfig = {
        ...prev.siqDsp,
        ...patch,
        inputGainPct: patch.inputGainPct ?? prev.inputGainPct,
      };
      const next: VoiceAudioSettings = {
        ...prev,
        inputGainPct: nextSiq.inputGainPct,
        siqDsp: nextSiq,
      };
      voiceAudioRef.current = next;
      setVoiceAudioState(next);

      patchAppPreferences({ voiceAudio: next });

      const engineChanged =
        patch.aiEngine !== undefined && patch.aiEngine !== prev.siqDsp.aiEngine;
      if (voiceControls?.nativeEngine) {
        if (engineChanged) setActiveSiqEngine(nextSiq.aiEngine);
        void applyNoiseProcessorToCurrentMic(
          noiseModeRef.current,
          echoCancellation,
          autoGainControl,
          "attach",
          next
        );
        return;
      }
      if (engineChanged) {
        setActiveSiqEngine(nextSiq.aiEngine);
        if (nextSiq.aiEngine === "ultra") prewarmSiqNeural(nextSiq);
        if (
          roomRef.current?.state === ConnectionState.Connected &&
          noiseModeRef.current === "siq"
        ) {
          void applyNoiseProcessorToCurrentMic(
            "siq",
            echoCancellation,
            autoGainControl,
            false,
            next
          );
          return;
        }
      }

      if (activeProcessorRef.current?.updateSiqConfig) {
        activeProcessorRef.current.updateSiqConfig(nextSiq);
      }
    },
    [applyNoiseProcessorToCurrentMic, autoGainControl, echoCancellation]
  );

  const applySiqPreset = useCallback(
    (presetId: SiqPresetId) => {
      const preset = SIQ_DSP_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      updateSiqDsp(preset.patch);
    },
    [updateSiqDsp]
  );

  // Zero-latency Push-to-Talk keyboard listener (uses LocalAudioTrack.mute/unmute — 0ms SDP lag)
  useEffect(() => {
    if (
      voiceAudio.inputMode !== "push-to-talk" ||
      connectionState !== ConnectionState.Connected
    ) {
      setIsPttActive(false);
      pttHeldRef.current = false;
      if (pttReleaseTimerRef.current !== null) {
        window.clearTimeout(pttReleaseTimerRef.current);
        pttReleaseTimerRef.current = null;
      }
      return;
    }

    const NON_TYPING_KEYS = new Set([
      "AltLeft",
      "AltRight",
      "ControlLeft",
      "ControlRight",
      "CapsLock",
      "ScrollLock",
      "Pause",
      "Backquote",
      "F1",
      "F2",
      "F3",
      "F4",
      "F5",
      "F6",
      "F7",
      "F8",
      "F9",
      "F10",
      "F11",
      "F12",
    ]);

    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    };

    const getLocalMicTrack = (): LocalAudioTrack | undefined => {
      const room = roomRef.current;
      if (!room || room.state !== ConnectionState.Connected) return undefined;
      return room.localParticipant.getTrackPublication(Track.Source.Microphone)
        ?.track as LocalAudioTrack | undefined;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (document.body.dataset.siqRecordingPtt === "true") return;
      const boundCode = voiceAudioRef.current.pttKey;
      if (!boundCode || e.code !== boundCode) return;
      if (!NON_TYPING_KEYS.has(boundCode) && isEditableTarget(e.target)) return;
      if (isDeafened) return;

      if (pttReleaseTimerRef.current !== null) {
        window.clearTimeout(pttReleaseTimerRef.current);
        pttReleaseTimerRef.current = null;
      }

      if (!pttHeldRef.current) {
        pttHeldRef.current = true;
        setIsPttActive(true);
        const native = voiceControls?.nativeEngine;
        if (native && nativeActiveRef.current) {
          void native.setMicMuted(false).catch(() => {});
          return;
        }
        const track = getLocalMicTrack();
        if (track) {
          void track.unmute().then(() => syncParticipants()).catch(() => {});
        }
      }
    };

    const releasePtt = () => {
      if (!pttHeldRef.current) return;
      const delay = Math.max(0, Math.min(600, voiceAudioRef.current.pttReleaseDelayMs));
      if (pttReleaseTimerRef.current !== null) {
        window.clearTimeout(pttReleaseTimerRef.current);
      }
      pttReleaseTimerRef.current = window.setTimeout(() => {
        pttReleaseTimerRef.current = null;
        pttHeldRef.current = false;
        setIsPttActive(false);
        const native = voiceControls?.nativeEngine;
        if (native && nativeActiveRef.current) {
          void native.setMicMuted(true).catch(() => {});
          return;
        }
        const track = getLocalMicTrack();
        if (track) {
          void track.mute().then(() => syncParticipants()).catch(() => {});
        }
      }, delay);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === voiceAudioRef.current.pttKey) {
        releasePtt();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", releasePtt);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", releasePtt);
      if (pttReleaseTimerRef.current !== null) {
        window.clearTimeout(pttReleaseTimerRef.current);
        pttReleaseTimerRef.current = null;
      }
    };
  }, [connectionState, isDeafened, syncParticipants, voiceAudio.inputMode]);

  const updateScreenShareConfig = useCallback((patch: Partial<ScreenShareConfig>) => {
    setScreenShareConfig((prev) => {
      const next = { ...prev, ...patch };
      patchAppPreferences({ screenShareConfig: next });
      return next;
    });
  }, []);

  const setUserVolume = useCallback((identity: string, volume: number) => {
    const clamped = Math.max(0, Math.min(2, Number(volume.toFixed(2))));
    setUserVolumes((prev) => {
      const next = { ...prev, [identity]: clamped };
      try {
        window.localStorage.setItem(VOLUME_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleLocalMuteUser = useCallback(
    (identity: string) => {
      const current = userVolumes[identity] ?? 1;
      if (current > 0) {
        preLocalMuteVolumeRef.current[identity] = current;
        setUserVolume(identity, 0);
        playSound("mute");
      } else {
        const restored = preLocalMuteVolumeRef.current[identity] ?? 1;
        setUserVolume(identity, restored > 0 ? restored : 1);
        playSound("unmute");
      }
    },
    [setUserVolume, userVolumes]
  );

  const kickParticipant = useCallback(
    async (targetIdentity: string, roomName?: string) => {
      const targetRoom = roomName || activeChannel?.slug;
      if (!targetRoom) return;
      try {
        const res = await apiFetch("/api/livekit/moderate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "kick",
            roomName: targetRoom,
            targetIdentity,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error ?? "Failed to kick user.");
        } else {
          playSound("peer-leave");
          onOccupancyChanged?.();
        }
      } catch {
        setError("Network error while kicking user.");
      }
    },
    [activeChannel?.slug, onOccupancyChanged, setError]
  );

  const moveParticipant = useCallback(
    async (targetIdentity: string, targetChannelId: string, roomName?: string) => {
      const targetRoom = roomName || activeChannel?.slug;
      if (!targetRoom) return false;
      try {
        const res = await apiFetch("/api/livekit/moderate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "move", roomName: targetRoom, targetIdentity, targetChannelId }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error ?? "Couldn't move that member.");
          return false;
        }
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("siq:voice-move-optimistic", {
              detail: { targetIdentity, fromSlug: targetRoom, targetChannelId },
            })
          );
        }
        onOccupancyChanged?.();
        // The moved participant disconnects from the old room and joins the target room
        // asynchronously (~300–1500 ms). Poll at staggered intervals so every viewer sees
        // them land in the destination channel live without waiting for the 3s heartbeat.
        for (const delayMs of [450, 1100, 2200]) {
          setTimeout(() => {
            onOccupancyChanged?.();
          }, delayMs);
        }
        return true;
      } catch {
        setError("Network error while moving the member.");
        return false;
      }
    },
    [activeChannel?.slug, onOccupancyChanged, setError]
  );

  const serverMuteParticipant = useCallback(
    async (targetIdentity: string, roomName?: string) => {
      const targetRoom = roomName || activeChannel?.slug;
      if (!targetRoom) return;
      try {
        const res = await apiFetch("/api/livekit/moderate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "mute",
            roomName: targetRoom,
            targetIdentity,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error ?? "Failed to mute user.");
        } else {
          playSound("mute");
        }
      } catch {
        setError("Network error while muting user.");
      }
    },
    [activeChannel?.slug, setError]
  );

  // Instant low-latency Web Audio RMS Voice Activity Detection (~45ms attack, ~140ms release)
  // Eliminates LiveKit's ~500-800ms server-side ActiveSpeakersChanged delay.
  useEffect(() => {
    if (voiceControls?.nativeEngine) return;
    if (connectionState !== ConnectionState.Connected) {
      activeSpeakerIdsRef.current = new Set();
      setActiveSpeakerIds(new Set());
      return;
    }

    // Speaking meters share the playback context (analysers only, no extra output stream)
    const audioCtx: AudioContext | null = getPlaybackContext();
    if (!audioCtx) return;

    interface MeterEntry {
      trackId: string;
      source: MediaStreamAudioSourceNode;
      analyser: AnalyserNode;
      data: Uint8Array<ArrayBuffer>;
      speaking: boolean;
      onsetFrames: number;
      lastLoudAt: number;
    }

    const meters = new Map<string, MeterEntry>();
    const SPEAK_OPEN_THRESHOLD = 0.012;
    const SPEAK_CLOSE_THRESHOLD = 0.0065;
    const ONSET_FRAMES = 2;
    const HOLD_MS = 220;

    const tick = () => {
      const room = roomRef.current;
      if (!room || !audioCtx || room.state !== ConnectionState.Connected) return;

      if (audioCtx.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }

      const activeParticipants: Participant[] = [
        room.localParticipant,
        ...Array.from(room.remoteParticipants.values()),
      ];
      const presentIds = new Set<string>();

      for (const p of activeParticipants) {
        presentIds.add(p.identity);
        const micPub = p.getTrackPublication(Track.Source.Microphone);
        const mediaTrack =
          micPub && !micPub.isMuted ? micPub.track?.mediaStreamTrack : undefined;

        const existing = meters.get(p.identity);
        if (!mediaTrack || mediaTrack.readyState !== "live") {
          if (existing) {
            try {
              existing.source.disconnect();
              existing.analyser.disconnect();
            } catch {
              // ignore
            }
            meters.delete(p.identity);
          }
          continue;
        }

        if (!existing || existing.trackId !== mediaTrack.id) {
          if (existing) {
            try {
              existing.source.disconnect();
              existing.analyser.disconnect();
            } catch {
              // ignore
            }
          }
          try {
            const source = audioCtx.createMediaStreamSource(new MediaStream([mediaTrack]));
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.15;
            source.connect(analyser);
            meters.set(p.identity, {
              trackId: mediaTrack.id,
              source,
              analyser,
              data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
              speaking: false,
              onsetFrames: 0,
              lastLoudAt: 0,
            });
          } catch {
            // ignore track attach error
          }
        }
      }

      // Clean up disconnected participant meters
      meters.forEach((entry, id) => {
        if (!presentIds.has(id)) {
          try {
            entry.source.disconnect();
            entry.analyser.disconnect();
          } catch {
            // ignore
          }
          meters.delete(id);
        }
      });

      const now = performance.now();
      const nextSpeakers = new Set<string>();

      meters.forEach((entry, identity) => {
        entry.analyser.getByteTimeDomainData(entry.data);
        let sumSq = 0;
        for (let i = 0; i < entry.data.length; i++) {
          const norm = (entry.data[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / entry.data.length);
        if (entry.speaking) {
          if (rms >= SPEAK_CLOSE_THRESHOLD) {
            entry.lastLoudAt = now;
          } else if (now - entry.lastLoudAt > HOLD_MS) {
            entry.speaking = false;
            entry.onsetFrames = 0;
          }
        } else if (rms >= SPEAK_OPEN_THRESHOLD * 3) {
          entry.speaking = true;
          entry.onsetFrames = ONSET_FRAMES;
          entry.lastLoudAt = now;
        } else if (rms >= SPEAK_OPEN_THRESHOLD) {
          entry.onsetFrames += 1;
          if (entry.onsetFrames >= ONSET_FRAMES) {
            entry.speaking = true;
            entry.lastLoudAt = now;
          }
        } else {
          entry.onsetFrames = 0;
        }
        if (entry.speaking && now - entry.lastLoudAt <= HOLD_MS) {
          nextSpeakers.add(identity);
        }
      });

      const prev = activeSpeakerIdsRef.current;
      let changed = prev.size !== nextSpeakers.size;
      if (!changed) {
        nextSpeakers.forEach((id) => {
          if (!prev.has(id)) changed = true;
        });
      }

      if (changed) {
        activeSpeakerIdsRef.current = nextSpeakers;
        setActiveSpeakerIds(nextSpeakers);
        syncParticipants();
      }
    };

    const timer = setInterval(tick, 32);

    return () => {
      clearInterval(timer);
      meters.forEach((entry) => {
        try {
          entry.source.disconnect();
          entry.analyser.disconnect();
        } catch {
          // ignore
        }
      });
      meters.clear();
    };
  }, [connectionState, syncParticipants]);

  useEffect(() => {
    const room = roomRef.current;
    if (!room || connectionState !== ConnectionState.Connected) return;

    let cancelled = false;
    let seenIcePing = false;
    let timer: ReturnType<typeof setTimeout>;
    const sample = async () => {
      const { pingMs, hasIcePing, packetLossPct, transport } = await readLiveKitStats(room).catch(
        () => summarizeVoiceNetwork([])
      );
      if (cancelled || roomRef.current !== room || room.state !== ConnectionState.Connected) {
        return;
      }

      if (hasIcePing) seenIcePing = true;
      // Once ICE STUN RTT is established, don't let a transient fallback to noisy RTCP RTT spike the chart
      const effectivePing = !seenIcePing || hasIcePing ? pingMs : null;

      const timestamp = Date.now();
      const serverHost = serverHostRef.current;
      setNetworkStats((prev) => {
        const history =
          effectivePing === null
            ? prev.history
            : [...prev.history.slice(-39), { timestamp, pingMs: effectivePing }];
        const sum = history.reduce((total, entry) => total + entry.pingMs, 0);
        return {
          ...prev,
          lastPingMs: effectivePing ?? prev.lastPingMs,
          avgPingMs: history.length ? Math.round(sum / history.length) : null,
          packetLossPct,
          history,
          serverHost,
          transport: transport ?? prev.transport,
        };
      });
      timer = setTimeout(() => void sample(), 2000);
    };

    void sample();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeChannel?.id, connectionState]);

  const disconnectCurrentRoom = useCallback(() => {
    const native = voiceControls?.nativeEngine;
    if (native) {
      if (!nativeActiveRef.current) return roomDisconnectRef.current;
      nativeActiveRef.current = false;
      const closing = native
        .leaveRoom()
        .catch(() => {})
        .finally(() => {
          if (roomDisconnectRef.current === closing) roomDisconnectRef.current = null;
        });
      roomDisconnectRef.current = closing;
      return closing;
    }
    const room = roomRef.current;
    if (!room) return roomDisconnectRef.current;
    roomRef.current = null;

    const closing = Promise.race([
      room.disconnect(),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]).finally(() => {
      if (roomDisconnectRef.current === closing) roomDisconnectRef.current = null;
    });
    roomDisconnectRef.current = closing;
    return closing;
  }, []);

  const leaveVoiceChannel = useCallback(
    async (options?: { silent?: boolean }) => {
      const leftSlug = activeChannelRef.current?.slug ?? null;
      joinAttemptIdRef.current += 1;
      joinRequestRef.current?.controller.abort();
      joinRequestRef.current = null;
      switchingRef.current = false;
      const hadRoom =
        Boolean(roomRef.current) || nativeActiveRef.current || Boolean(leftSlug);
      const disconnect = disconnectCurrentRoom();
      setActiveChannel(null);
      setConnectionState(ConnectionState.Disconnected);
      setParticipants([]);
      setActiveSpeakerIds(new Set());
      setNetworkStats(EMPTY_NETWORK_STATS);
      setWatchTargetIdentity(null);
      setIsMuted(false);
      setIsDeafened(false);
      isDeafenedRef.current = false;
      setIsCameraOn(false);
      setIsScreenSharing(false);
      setActiveNativeScreenTarget(null);
      clearSoundboardBadges();
      window.dispatchEvent(
        new CustomEvent("siq:voice-self-left", { detail: { slug: leftSlug } })
      );
      await disconnect?.catch(() => {});
      if (hadRoom && !options?.silent) playSound("leave");
      onOccupancyChanged?.();
      setTimeout(() => onOccupancyChanged?.(), 500);
    },
    [disconnectCurrentRoom, onOccupancyChanged, clearSoundboardBadges, setWatchTargetIdentity]
  );

  const playSoundboardSound = useCallback(
    async (
      sound: SoundboardSoundItem,
      opts?: { localOnly?: boolean; currentUser?: { id: string; displayName: string } }
    ): Promise<boolean> => {
      const localOnly = Boolean(opts?.localOnly);
      const native = voiceControls?.nativeEngine;
      const inVoice =
        Boolean(activeChannelRef.current) &&
        ((native && nativeActiveRef.current) || Boolean(roomRef.current));
      const prefs = loadAppPreferences();

      if (localOnly || !inVoice) {
        await playSoundboardClip({
          url: sound.url,
          clipVolumePct: sound.volume,
          localVolumePct: prefs.soundboardVolume > 0 ? prefs.soundboardVolume : 70,
          localMuted: false,
          isDeafened: false,
          forceWebAudio: !inVoice,
          nativeEngine: native,
        });
        return true;
      }

      const now = Date.now();
      if (now - soundboardCooldownRef.current < 1800) {
        return false;
      }
      soundboardCooldownRef.current = now;

      const self = opts?.currentUser ?? localSelfRef.current;
      const ev: SoundboardPlayEvent = {
        soundId: sound.id,
        serverId: sound.serverId,
        name: sound.name,
        emoji: sound.emoji,
        url: sound.url,
        volume: sound.volume,
        byUserId: self?.id ?? "",
        byDisplayName: self?.displayName ?? "",
        playedAt: now,
      };
      if (ev.byUserId) triggerSoundboardBadge(ev);
      recordSoundboardUse(sound.id);

      const wirePayload = JSON.stringify({ type: "siq-soundboard", ...ev });
      if (native && nativeActiveRef.current) {
        void native.publishData(wirePayload, true).catch(() => {});
      } else if (roomRef.current?.localParticipant) {
        const bytes = new TextEncoder().encode(wirePayload);
        void roomRef.current.localParticipant
          .publishData(bytes, { reliable: true })
          .catch(() => {});
      }

      void playSoundboardClip({
        url: sound.url,
        clipVolumePct: sound.volume,
        localVolumePct: prefs.soundboardVolume,
        localMuted: prefs.soundboardMuted,
        isDeafened: isDeafenedRef.current,
        nativeEngine: native,
      });

      void apiFetch(
        `/api/servers/${encodeURIComponent(sound.serverId)}/soundboard/${encodeURIComponent(sound.id)}/play`,
        { method: "POST" }
      ).catch(() => {});
      return true;
    },
    [triggerSoundboardBadge]
  );

  leaveVoiceChannelRef.current = leaveVoiceChannel;

  const joinVoiceChannel = useCallback(
    async (channel: ChannelItem, options?: JoinVoiceOptions) => {
      // Joining another room never carries a previous room's screen subscription.
      if (channel.id !== activeChannelRef.current?.id || options?.watchIdentity !== undefined) {
        setWatchTargetIdentity(options?.watchIdentity ?? null);
      }

      if (joinRequestRef.current?.channelId === channel.id) return;
      if (
        activeChannel?.id === channel.id &&
        ((roomRef.current &&
          (roomRef.current.state === ConnectionState.Connected ||
            roomRef.current.state === ConnectionState.Connecting)) ||
          (nativeActiveRef.current &&
            (connectionState === ConnectionState.Connected ||
              connectionState === ConnectionState.Connecting)))
      ) {
        return;
      }

      const attemptId = ++joinAttemptIdRef.current;
      joinRequestRef.current?.controller.abort();
      const native = voiceControls?.nativeEngine;
      if (!native) {
        pwaVoiceSession.requestControls();
        // Start fetching/compiling the neural model in parallel with token + connect
        if (
          (noiseModeRef.current === "siq" && voiceAudioRef.current.siqDsp.aiEngine === "ultra") ||
          noiseModeRef.current === "dfn3"
        ) {
          prewarmSiqNeural(voiceAudioRef.current.siqDsp);
        }
        ensurePlaybackRunning();
      }
      const request = { channelId: channel.id, controller: new AbortController() };
      joinRequestRef.current = request;
      setError(null);
      setNotice(null);

      // Build optimistic participants list keeping EXISTING people in their exact order first,
      // then appending you cleanly so nobody vanishes or shifts while connecting.
      const optimisticList: VoiceParticipantView[] = [];
      if (options?.seedOccupants) {
        for (const occ of options.seedOccupants) {
          if (options.currentUser && occ.identity === options.currentUser.id) continue;
          if (optimisticList.some((p) => p.identity === occ.identity)) continue;
          optimisticList.push({
            identity: occ.identity,
            name: occ.name,
            username: occ.username,
            avatarColor: occ.avatarColor,
            avatarUrl: occ.avatarUrl ?? null,
            isLocal: false,
            isSpeaking: false,
            isMuted: false,
            isDeafened: false,
            isCameraOn: false,
            isScreenSharing: Boolean(occ.isScreenSharing),
            watchingStreamIdentity: null,
            cameraTrack: null,
            screenTrack: null,
            screenAudioTrack: null,
            micAudioTrack: null,
          });
        }
      }
      if (options?.currentUser) {
        localSelfRef.current = {
          id: options.currentUser.id,
          displayName: options.currentUser.displayName,
        };
        optimisticList.push({
          identity: options.currentUser.id,
          name: options.currentUser.displayName,
          username: options.currentUser.username,
          avatarColor: options.currentUser.avatarColor,
          avatarUrl: options.currentUser.avatarUrl,
          role: options.currentUser.role,
          isLocal: true,
          isSpeaking: false,
          isMuted: false,
          isDeafened: false,
          isCameraOn: false,
          isScreenSharing: false,
          watchingStreamIdentity: null,
          cameraTrack: null,
          screenTrack: null,
          screenAudioTrack: null,
          micAudioTrack: null,
        });
      }

      switchingRef.current = true;
      setActiveChannel(channel);
      setConnectionState(ConnectionState.Connecting);
      setParticipants(optimisticList);
      setNetworkStats(EMPTY_NETWORK_STATS);

      try {
        const url = process.env.NEXT_PUBLIC_LIVEKIT_URL?.trim();
        if (url?.startsWith("wss://")) preconnect(url.replace(/^wss:/, "https:"));

        const tokenStartedAt = performance.now();
        const tokenSignal =
          typeof AbortSignal !== "undefined" && "any" in AbortSignal && "timeout" in AbortSignal
            ? AbortSignal.any([request.controller.signal, AbortSignal.timeout(10_000)])
            : request.controller.signal;
        const tokenRequest = apiFetch("/api/livekit/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: tokenSignal,
          body: JSON.stringify(
            options?.dmConversationId
              ? { dmConversationId: options.dmConversationId }
              : { channelId: channel.id }
          ),
        }).then(async (response) => ({
          response,
          data: await response.json(),
          tokenMs: Math.round(performance.now() - tokenStartedAt),
        }));
        const [{ response, data, tokenMs }] = await Promise.all([
          tokenRequest,
          disconnectCurrentRoom(),
        ]);
        if (attemptId !== joinAttemptIdRef.current) return;
        if (!response.ok) throw new Error(data.error ?? "Could not connect to voice server.");
        canStreamVideoRef.current = data.canStreamVideo !== false;
        const startWithVideo = canStreamVideoRef.current && Boolean(options?.startWithVideo);

        try {
          const parsedUrl = new URL(data.url);
          serverHostRef.current = parsedUrl.host;
          isLiveKitCloudRef.current = parsedUrl.host.endsWith(".livekit.cloud");
        } catch {
          serverHostRef.current = "livekit-edge";
          isLiveKitCloudRef.current = false;
        }
        setKrispAvailable(isLiveKitCloudRef.current);
        if (!isLiveKitCloudRef.current && noiseModeRef.current === "krisp") {
          // Krisp can't run on a self-hosted server: move the saved choice to SIQ AI for good
          noiseModeRef.current = "siq";
          setNoiseModeState("siq");
          patchAppPreferences({ noiseMode: "siq" });
        }

        if (native) {
          nativeSeenIcePingRef.current = false;
          const currentAudio = voiceAudioRef.current;
          const startMuted = isDeafenedRef.current || currentAudio.inputMode === "push-to-talk";
          const { connectMs } = await native.joinRoom({
            url: data.url,
            token: data.token,
            audioInputId: selectedAudioInput || "",
            audioOutputId: selectedAudioOutput || "",
            videoInputId: selectedVideoInput || "",
            noiseMode: noiseModeRef.current,
            echoCancellation,
            autoGainControl,
            inputGainPct: currentAudio.inputGainPct,
            outputVolumePct: currentAudio.outputVolumePct,
            siqDsp: {
              ...currentAudio.siqDsp,
              inputGainPct: currentAudio.inputGainPct,
              autoLevel: autoGainControl,
            },
            voiceQuality: currentAudio.voiceQuality,
            dtxEnabled: currentAudio.dtxEnabled,
            packetLossRecovery: currentAudio.packetLossRecovery,
            startMuted,
            deafened: isDeafenedRef.current,
            startWithVideo,
            userVolumes,
          });
          if (attemptId !== joinAttemptIdRef.current) {
            await native.leaveRoom().catch(() => {});
            return;
          }
          nativeActiveRef.current = true;
          const serverHost = serverHostRef.current;
          setNetworkStats((prev) => ({
            ...prev,
            serverHost,
            joinTiming: { tokenMs, connectMs },
          }));
          setActiveNoiseEngine(noiseModeRef.current);
          setActiveSiqEngine(currentAudio.siqDsp.aiEngine);
          setSiqNeuralState(
            noiseModeRef.current === "siq" && currentAudio.siqDsp.aiEngine === "ultra"
              ? "active"
              : "off"
          );
          switchingRef.current = false;
          playSound("join");
          if (watchTargetIdentityRef.current) {
            void native.setWatchTargets(watchTargetIdentityRef.current);
          }
          await refreshDevices();
          if (attemptId !== joinAttemptIdRef.current) return;
          onOccupancyChanged?.();
          setTimeout(() => onOccupancyChanged?.(), 600);
          return;
        }

        const pubAudioDefaults = getAudioPublishOptions(voiceAudioRef.current);
        const room = new Room({
          // Subscribe to the video layer that matches each tile's real on-screen size
          // (and pause video nobody can see) instead of always pulling full quality.
          adaptiveStream: { pixelDensity: "screen" },
          dynacast: true,
          audioCaptureDefaults: {
            // SIQ levels the voice itself (speech-gated AGC after denoising)
            autoGainControl: autoGainControl && noiseMode !== "siq",
            echoCancellation,
            noiseSuppression: noiseMode === "standard",
            deviceId: selectedAudioInput || undefined,
            channelCount: 1,
          },
          videoCaptureDefaults: {
            resolution: VideoPresets.h720.resolution,
            deviceId: selectedVideoInput || undefined,
          },
          publishDefaults: {
            simulcast: false,
            videoCodec: "vp9",
            screenShareSimulcastLayers: [],
            ...pubAudioDefaults,
          },
        });

        roomRef.current = room;

        const handleRoomUpdate = () => {
          if (roomRef.current !== room) return;
          syncParticipants();
        };

        room
          .on(RoomEvent.ConnectionStateChanged, (state) => {
            if (roomRef.current !== room) return;
            setConnectionState(state);
            if (state === ConnectionState.Connected) {
              switchingRef.current = false;
              syncTrackSubscriptions(room, watchTargetIdentityRef.current);
              syncParticipants();
            }
          })
          .on(RoomEvent.ParticipantConnected, () => {
            if (roomRef.current !== room) return;
            playSound("peer-join");
            syncTrackSubscriptions(room, watchTargetIdentityRef.current);
            syncParticipants();
            onOccupancyChanged?.();
          })
          .on(RoomEvent.ParticipantDisconnected, (peer) => {
            if (roomRef.current !== room) return;
            if (watchTargetIdentityRef.current === peer.identity) setWatchTargetIdentity(null);
            playSound("peer-leave");
            syncParticipants();
            onOccupancyChanged?.();
            setTimeout(() => {
              onOccupancyChanged?.();
            }, 850);
          })
          .on(RoomEvent.TrackPublished, (pub) => {
            if (roomRef.current !== room) return;
            if (pub.source === Track.Source.ScreenShare) {
              playSound("stream-start");
            }
            syncTrackSubscriptions(room, watchTargetIdentityRef.current);
            syncParticipants();
            onOccupancyChanged?.();
          })
          .on(RoomEvent.TrackUnpublished, (pub, peer) => {
            if (roomRef.current !== room) return;
            if (pub.source === Track.Source.ScreenShare) {
              if (watchTargetIdentityRef.current === peer.identity) setWatchTargetIdentity(null);
              playSound("stream-stop");
            }
            syncParticipants();
            onOccupancyChanged?.();
          })
          .on(RoomEvent.TrackSubscribed, (_track, pub, peer) => {
            if (roomRef.current !== room) return;
            // A previous Watch request may finish after a switch or Stop.
            if ((pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio)
                && peer.identity !== watchTargetIdentityRef.current) {
              pub.setSubscribed(false);
              return;
            }
            handleRoomUpdate();
          })
          .on(RoomEvent.TrackUnsubscribed, handleRoomUpdate)
          .on(RoomEvent.TrackMuted, handleRoomUpdate)
          .on(RoomEvent.ParticipantAttributesChanged, handleRoomUpdate)
          .on(RoomEvent.TrackUnmuted, handleRoomUpdate)
          .on(RoomEvent.LocalTrackPublished, () => {
            if (roomRef.current !== room) return;
            syncParticipants();
            onOccupancyChanged?.();
          })
          .on(RoomEvent.LocalTrackUnpublished, (pub) => {
            if (roomRef.current !== room) return;
            if (pub.source === Track.Source.ScreenShare && !isUpdatingScreenShareRef.current) {
              playSound("stream-stop");
            }
            syncParticipants();
            onOccupancyChanged?.();
          })
          .on(RoomEvent.DataReceived, (payload: Uint8Array, sender?: RemoteParticipant) => {
            if (roomRef.current !== room) return;
            try {
              const decoded = new TextDecoder().decode(payload);
              const msg = JSON.parse(decoded) as {
                action?: string;
                target?: string;
                emoji?: string;
                type?: string;
                byDisplayName?: string;
                channelId?: string;
                serverId?: string;
                channelName?: string;
              };
              if (msg.type === "siq-reaction") {
                receiveCallReaction(msg.channelId, sender?.identity, msg.emoji);
                return;
              }
              if (msg.type === "siq-rc") {
                if (!sender || msg.target !== room.localParticipant.identity || msg.action === "input" || msg.action === "heartbeat") return;
                window.dispatchEvent(
                  new CustomEvent("siq:rc-event", {
                    detail: { ...msg, sender: sender?.identity },
                  })
                );
                return;
              }
              if (msg.type === "siq-music") {
                window.dispatchEvent(new CustomEvent("siq:music-sync", { detail: msg.channelId }));
                return;
              }
              if (msg.type === "siq-activity") {
                window.dispatchEvent(new CustomEvent("siq:activity-sync", { detail: msg }));
                return;
              }
              if (msg.type === "siq-soundboard") {
                handleIncomingSoundboardRef.current(msg as Partial<SoundboardPlayEvent>);
                return;
              }
              if (msg.type === "siq-move" && msg.channelId) {
                window.dispatchEvent(
                  new CustomEvent("siq:voice-move", {
                    detail: {
                      channelId: msg.channelId,
                      serverId: msg.serverId ?? null,
                      channelName: msg.channelName ?? "",
                      byDisplayName: msg.byDisplayName ?? "",
                    },
                  })
                );
                return;
              }
              if (msg.type === "dm-call-declined") {
                playCallDeclinedSound();
                notify({
                  kind: "warning",
                  title: "Call Declined",
                  message: msg.byDisplayName
                    ? `${msg.byDisplayName} declined your call.`
                    : "The call was declined.",
                  source: "Direct Call",
                });
                void leaveVoiceChannelRef.current({ silent: true });
              }
            } catch {
              // ignore non-JSON data packets
            }
          })
          .on(RoomEvent.Disconnected, () => {
            if (roomRef.current === room && !switchingRef.current) {
              const leftSlug = activeChannelRef.current?.slug ?? null;
              roomRef.current = null;
              playSound("leave");
              setActiveChannel(null);
              setConnectionState(ConnectionState.Disconnected);
              setParticipants([]);
              setActiveSpeakerIds(new Set());
              setNetworkStats(EMPTY_NETWORK_STATS);
              setWatchTargetIdentity(null);
              setIsMuted(false);
              setIsDeafened(false);
              isDeafenedRef.current = false;
              setIsCameraOn(false);
              clearSoundboardBadges();
              setIsScreenSharing(false);
              window.dispatchEvent(
                new CustomEvent("siq:voice-self-left", { detail: { slug: leftSlug } })
              );
              onOccupancyChanged?.();
            }
          });

        const connectStartedAt = performance.now();
        let connectTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            room.connect(data.url, data.token, { autoSubscribe: false }),
            new Promise<never>((_, reject) => {
              connectTimer = setTimeout(
                () => reject(new Error("Voice connection timed out. Check your internet connection.")),
                12_000
              );
            }),
          ]);
        } finally {
          if (connectTimer) clearTimeout(connectTimer);
        }
        if (attemptId !== joinAttemptIdRef.current) return;
        syncTrackSubscriptions(room, watchTargetIdentityRef.current);
        const connectMs = Math.round(performance.now() - connectStartedAt);
        const serverHost = serverHostRef.current;
        setNetworkStats((prev) => ({
          ...prev,
          serverHost,
          joinTiming: { tokenMs, connectMs },
        }));
        switchingRef.current = false;
        playSound("join");
        syncParticipants();

        try {
          await room.localParticipant.setMicrophoneEnabled(
            true,
            {
              // SIQ levels the voice itself (speech-gated AGC after denoising)
              autoGainControl: autoGainControl && noiseMode !== "siq",
              echoCancellation,
              noiseSuppression: noiseMode === "standard",
              deviceId: selectedAudioInput || undefined,
              channelCount: 1,
            },
            getAudioPublishOptions(voiceAudioRef.current)
          );
          if (attemptId !== joinAttemptIdRef.current) return;
          await applyNoiseProcessorToCurrentMic(
            noiseModeRef.current, // may have just moved from Krisp to SIQ (self-hosted server)
            echoCancellation,
            autoGainControl,
            false
          );
          if (attemptId !== joinAttemptIdRef.current) return;
          if (voiceAudioRef.current.inputMode === "push-to-talk") {
            const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
            const localTrack = micPub?.track as LocalAudioTrack | undefined;
            if (localTrack) {
              await localTrack.mute().catch(() => {});
            }
          }
          if (startWithVideo) {
            await room.localParticipant
              .setCameraEnabled(true, {
                resolution: VideoPresets.h720.resolution,
                deviceId: selectedVideoInput || undefined,
              })
              .catch(() => {});
          }
        } catch {
          if (attemptId === joinAttemptIdRef.current) {
            setError("Microphone permission denied. Connected in listen-only mode.");
          }
        }

        if (attemptId !== joinAttemptIdRef.current) return;
        await refreshDevices();
        if (attemptId !== joinAttemptIdRef.current) return;
        syncParticipants();
        onOccupancyChanged?.();
        setTimeout(() => onOccupancyChanged?.(), 600);
      } catch (err) {
        if (attemptId !== joinAttemptIdRef.current) return;
        request.controller.abort();
        switchingRef.current = false;
        setWatchTargetIdentity(null);
        const msg = err instanceof Error ? err.message : "Failed to join voice channel.";
        setError(msg);
        const disconnect = disconnectCurrentRoom();
        setActiveChannel(null);
        setParticipants([]);
        setConnectionState(ConnectionState.Disconnected);
        setNetworkStats(EMPTY_NETWORK_STATS);
        await disconnect?.catch(() => {});
      } finally {
        if (joinRequestRef.current === request) joinRequestRef.current = null;
      }
    },
    [
      activeChannel?.id,
      applyNoiseProcessorToCurrentMic,
      autoGainControl,
      connectionState,
      disconnectCurrentRoom,
      echoCancellation,
      noiseMode,
      notify,
      onOccupancyChanged,
      refreshDevices,
      selectedAudioInput,
      selectedAudioOutput,
      selectedVideoInput,
      setError,
      setNotice,
      setWatchTargetIdentity,
      clearSoundboardBadges,
      syncParticipants,
      syncTrackSubscriptions,
      userVolumes,
    ]
  );

  const toggleMute = useCallback(async () => {
    const native = voiceControls?.nativeEngine;
    if (native) {
      if (!nativeActiveRef.current) return;
      const nextMuted = !isMuted;
      if (!nextMuted && isDeafened) {
        setIsDeafened(false);
        isDeafenedRef.current = false;
        await native.setDeafened(false).catch(() => {});
      }
      await native.setMicMuted(nextMuted).catch(() => {});
      setIsMuted(nextMuted);
      playSound(nextMuted ? "mute" : "unmute");
      return;
    }
    const room = roomRef.current;
    if (!room) return;
    const nextEnabled = !room.localParticipant.isMicrophoneEnabled;
    if (nextEnabled && isDeafened) {
      setIsDeafened(false);
      isDeafenedRef.current = false;
      void room.localParticipant.setAttributes({ deafened: "0" }).catch(() => {});
    }
    try {
      await room.localParticipant.setMicrophoneEnabled(
        nextEnabled,
        {
          // SIQ levels the voice itself (speech-gated AGC after denoising)
          autoGainControl: autoGainControl && noiseMode !== "siq",
          echoCancellation,
          noiseSuppression: noiseMode === "standard",
          deviceId: selectedAudioInput || undefined,
          channelCount: 1,
        },
        getAudioPublishOptions(voiceAudioRef.current)
      );
      if (nextEnabled) {
        // Keeps the running engine on unmute (no rebuild, no audio gap); attaches only if missing
        await applyNoiseProcessorToCurrentMic(
          noiseMode,
          echoCancellation,
          autoGainControl,
          false
        );
      }
      playSound(nextEnabled ? "unmute" : "mute");
      syncParticipants();
    } catch {
      setError("Could not access microphone.");
    }
  }, [
    applyNoiseProcessorToCurrentMic,
    autoGainControl,
    echoCancellation,
    isDeafened,
    isMuted,
    noiseMode,
    selectedAudioInput,
    setError,
    syncParticipants,
  ]);

  const toggleDeafen = useCallback(async () => {
    const native = voiceControls?.nativeEngine;
    if (native) {
      if (!nativeActiveRef.current) return;
      if (!isDeafened) {
        preDeafenMutedRef.current = isMuted;
        setIsDeafened(true);
        isDeafenedRef.current = true;
        playSound("deafen");
        await native.setDeafened(true).catch(() => {});
        if (!isMuted) {
          setIsMuted(true);
          await native.setMicMuted(true).catch(() => {});
        }
      } else {
        setIsDeafened(false);
        isDeafenedRef.current = false;
        playSound("undeafen");
        await native.setDeafened(false).catch(() => {});
        if (!preDeafenMutedRef.current) {
          setIsMuted(false);
          await native.setMicMuted(false).catch(() => {});
        }
      }
      return;
    }
    const room = roomRef.current;
    if (!room) return;
    const publishDeafened = (value: boolean) =>
      room.localParticipant.setAttributes({ deafened: value ? "1" : "0" }).catch(() => {
        // older servers / tokens without canUpdateOwnMetadata: others just won't see it
      });
    if (!isDeafened) {
      preDeafenMutedRef.current = !room.localParticipant.isMicrophoneEnabled;
      setIsDeafened(true);
      isDeafenedRef.current = true;
      void publishDeafened(true);
      playSound("deafen");
      if (room.localParticipant.isMicrophoneEnabled) {
        await room.localParticipant.setMicrophoneEnabled(false);
      }
    } else {
      setIsDeafened(false);
      isDeafenedRef.current = false;
      void publishDeafened(false);
      playSound("undeafen");
      if (!preDeafenMutedRef.current) {
        await room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
      }
    }
    syncParticipants();
  }, [isDeafened, isMuted, syncParticipants]);

  const toggleCamera = useCallback(async () => {
    if (!canStreamVideoRef.current && !isCameraOn) {
      setError("Your roles don't allow camera video in this server.");
      return;
    }
    const native = voiceControls?.nativeEngine;
    if (native) {
      if (!nativeActiveRef.current) return;
      const nextEnabled = !isCameraOn;
      try {
        const ok = await native.setCameraEnabled(nextEnabled, selectedVideoInput || undefined);
        if (ok) {
          setIsCameraOn(nextEnabled);
          playSound(nextEnabled ? "camera-on" : "camera-off");
          if (nextEnabled) void refreshDevices();
        }
      } catch (err) {
        const msg =
          typeof err === "string" && err.trim()
            ? err.trim()
            : err instanceof Error && err.message
              ? err.message
              : "Could not access webcam.";
        setError(msg);
      }
      return;
    }
    const room = roomRef.current;
    if (!room) return;
    const nextEnabled = !room.localParticipant.isCameraEnabled;
    try {
      await room.localParticipant.setCameraEnabled(nextEnabled, {
        resolution: VideoPresets.h720.resolution,
        ...(selectedVideoInput
          ? { deviceId: selectedVideoInput }
          : { facingMode: cameraFacingMode }),
      });
      if (nextEnabled) {
        const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
        const settings = track?.mediaStreamTrack?.getSettings?.();
        if (settings?.facingMode === "environment" || settings?.facingMode === "user") {
          setCameraFacingMode(settings.facingMode);
        }
        void refreshDevices();
      }
      playSound(nextEnabled ? "camera-on" : "camera-off");
      syncParticipants();
    } catch {
      setError("Could not access webcam.");
    }
  }, [cameraFacingMode, isCameraOn, refreshDevices, selectedVideoInput, setError, syncParticipants]);

  const switchCameraFacingMode = useCallback(
    async (target?: CameraFacingMode) => {
      const nextFacing: CameraFacingMode =
        target ?? (cameraFacingMode === "user" ? "environment" : "user");
      const room = roomRef.current;
      if (!room || !room.localParticipant.isCameraEnabled) {
        setCameraFacingMode(nextFacing);
        return;
      }
      if (switchingCameraRef.current) return;
      switchingCameraRef.current = true;
      setIsSwitchingCamera(true);

      try {
        const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        const videoTrack = camPub?.track as LocalVideoTrack | undefined;
        if (!videoTrack) {
          setCameraFacingMode(nextFacing);
          return;
        }

        const currentDeviceId =
          videoTrack.mediaStreamTrack?.getSettings?.().deviceId ?? selectedVideoInput;
        let switched = false;

        try {
          await videoTrack.restartTrack({
            facingMode: nextFacing,
            resolution: VideoPresets.h720.resolution,
          });
          const afterSettings = videoTrack.mediaStreamTrack?.getSettings?.();
          const sameDevice =
            Boolean(currentDeviceId) && afterSettings?.deviceId === currentDeviceId;

          if (!sameDevice) {
            switched = true;
          }
        } catch {
          // Fall through to explicit deviceId switching
        }

        if (!switched) {
          const allCameras = devices.videoInputs;
          const labelRegex =
            nextFacing === "environment" ? /back|rear|environment/i : /front|user|facetime/i;
          const matchedCamera =
            allCameras.find((d) => labelRegex.test(d.label) && d.deviceId !== currentDeviceId) ??
            allCameras.find((d) => d.deviceId !== currentDeviceId);

          if (matchedCamera) {
            await videoTrack.restartTrack({
              deviceId: { exact: matchedCamera.deviceId },
              resolution: VideoPresets.h720.resolution,
            });
            switched = true;
          }
        }

        if (switched) {
          const settings = videoTrack.mediaStreamTrack?.getSettings?.();
          if (settings?.facingMode === "environment" || settings?.facingMode === "user") {
            setCameraFacingMode(settings.facingMode);
          } else {
            setCameraFacingMode(nextFacing);
          }
          if (settings?.deviceId) {
            setSelectedVideoInput(settings.deviceId);
          }
          syncParticipants();
          void refreshDevices();
        }
      } catch {
        setError("Could not switch camera.");
      } finally {
        switchingCameraRef.current = false;
        setIsSwitchingCamera(false);
      }
    },
    [cameraFacingMode, devices.videoInputs, refreshDevices, selectedVideoInput, setError, syncParticipants]
  );

  const enableCameraWithFacing = useCallback(
    async (facing: CameraFacingMode): Promise<boolean> => {
      if (!canStreamVideoRef.current) {
        setError("Your roles don't allow camera video in this server.");
        return false;
      }
      const native = voiceControls?.nativeEngine;
      if (native) {
        if (!nativeActiveRef.current) return false;
        try {
          const ok = await native.setCameraEnabled(true, selectedVideoInput || undefined);
          if (ok) {
            setIsCameraOn(true);
            playSound("camera-on");
            void refreshDevices();
          }
          return ok;
        } catch {
          setError("Could not start camera.");
          return false;
        }
      }
      const room = roomRef.current;
      if (!room) return false;
      if (room.localParticipant.isCameraEnabled) {
        await switchCameraFacingMode(facing);
        return true;
      }
      try {
        await room.localParticipant.setCameraEnabled(true, {
          facingMode: facing,
          resolution: VideoPresets.h720.resolution,
        });
        const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track as
          | LocalVideoTrack
          | undefined;
        let settings = track?.mediaStreamTrack?.getSettings?.();
        // Re-enabling a muted camera only unmutes it with its old constraints; honour the
        // requested lens (e.g. "Share Rear Camera") by restarting it when it differs.
        if (track && settings?.facingMode && settings.facingMode !== facing) {
          await track
            .restartTrack({ facingMode: facing, resolution: VideoPresets.h720.resolution })
            .catch(() => undefined);
          settings = track.mediaStreamTrack?.getSettings?.();
        }
        setCameraFacingMode(
          settings?.facingMode === "environment" || settings?.facingMode === "user"
            ? settings.facingMode
            : facing
        );
        if (settings?.deviceId) {
          setSelectedVideoInput(settings.deviceId);
        }
        playSound("camera-on");
        syncParticipants();
        void refreshDevices();
        return true;
      } catch {
        setError("Could not start camera.");
        return false;
      }
    },
    [refreshDevices, selectedVideoInput, setError, switchCameraFacingMode, syncParticipants]
  );

  const hasNativeScreenPicker = Boolean(voiceControls?.nativeEngine);

  const listNativeScreenSources = useCallback(async (): Promise<NativeCaptureSourcesSnapshot | null> => {
    const native = voiceControls?.nativeEngine;
    if (!native) return null;
    return native.listScreenSources();
  }, []);

  /** Start or seamlessly update (change quality / source) screen share without dropping voice or fullscreen */
  const startScreenShare = useCallback(
    async (
      override?: Partial<ScreenShareConfig>,
      opts?: { surface?: "monitor" | "window"; nativeTarget?: NativeScreenShareTarget; forceSwitchSource?: boolean }
    ): Promise<boolean> => {
      if (!canStreamVideoRef.current) {
        setError("Your roles don't allow screen sharing in this server.");
        return false;
      }
      const cfg: ScreenShareConfig = { ...screenShareConfig, ...(override ?? {}) };
      if (isUpdatingScreenShareRef.current) return false;
      const wasSharing = localIsScreenSharingRef.current;
      const native = voiceControls?.nativeEngine;
      if (native) {
        if (!nativeActiveRef.current) return false;
        isUpdatingScreenShareRef.current = true;
        if (wasSharing) {
          setIsUpdatingScreenShare(true);
        }
        try {
          let target = opts?.nativeTarget;
          if (!target) {
            const snap = await native.listScreenSources();
            const preferred =
              opts?.surface === "window"
                ? (snap.windows[0] ?? snap.monitors[0])
                : (snap.monitors.find((m) => m.isPrimary) ?? snap.monitors[0] ?? snap.windows[0]);
            if (!preferred) {
              setError("No screen or window available to share.");
              return false;
            }
            target = {
              sourceKind: preferred.kind,
              sourceHandle: preferred.handle,
              sourcePid: preferred.pid,
              audioMode: cfg.shareAudio
                ? preferred.kind === "window"
                  ? "app"
                  : "system"
                : "none",
              hideBorder: true,
            };
          }
          const ok = await native.startScreenShare(cfg, target);
          if (!ok) return false;
          setActiveNativeScreenTarget(target);
          updateScreenShareConfig(cfg);
          if (!wasSharing) {
            if (localIsScreenSharingRef.current && localIdentityRef.current) {
              pendingAutoWatchLocalRef.current = false;
              setWatchTargetIdentity(localIdentityRef.current);
            } else {
              pendingAutoWatchLocalRef.current = true;
            }
          }
          onOccupancyChanged?.();
          return true;
        } catch (err) {
          if (!wasSharing) pendingAutoWatchLocalRef.current = false;
          const msg =
            typeof err === "string" && err.trim()
              ? err.trim()
              : err instanceof Error && err.message
                ? err.message
                : "Could not start screen sharing.";
          setError(msg);
          return false;
        } finally {
          isUpdatingScreenShareRef.current = false;
          setIsUpdatingScreenShare(false);
        }
      }

      const room = roomRef.current;
      if (!room) return false;

      if (window.SiqAndroid) {
        if (wasSharing || isUpdatingScreenShareRef.current) return false;
        isUpdatingScreenShareRef.current = true;
        let track: LocalVideoTrack | undefined;
        try {
          track = await captureAndroidScreen();
          if (roomRef.current !== room) {
            track.stop();
            return false;
          }
          await room.localParticipant.publishTrack(track, {
            source: Track.Source.ScreenShare, simulcast: false, videoCodec: "vp8",
            screenShareEncoding: { maxBitrate: 2_500_000, maxFramerate: 15 },
          });
          playSound("stream-start");
          syncParticipants();
          onOccupancyChanged?.();
          return true;
        } catch (error) {
          track?.stop();
          if (!(error instanceof DOMException && error.name === "NotAllowedError")) {
            setError("Could not start Android screen sharing.");
          }
          return false;
        } finally {
          isUpdatingScreenShareRef.current = false;
        }
      }

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) {
        setError("Screen sharing is not supported in this mobile browser.");
        return false;
      }

      // Fast in-place Web update: if already sharing and only resolution/fps/mode/bitrate changed
      // (same source, audio & codec), update track constraints + RTP sender parameters directly
      // without restarting the stream, exiting fullscreen, or re-opening the OS source picker!
      const existingScreenPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
      const canUpdateInPlace =
        wasSharing &&
        !opts?.forceSwitchSource &&
        Boolean(existingScreenPub?.track) &&
        cfg.shareAudio === screenShareConfig.shareAudio &&
        cfg.codec === screenShareConfig.codec;

      if (canUpdateInPlace && existingScreenPub?.track) {
        isUpdatingScreenShareRef.current = true;
        setIsUpdatingScreenShare(true);
        try {
          const mediaTrack = existingScreenPub.track.mediaStreamTrack;
          if (mediaTrack) {
            const dims = getResolutionDimensions(cfg.resolution);
            const constraints: MediaTrackConstraints = {
              frameRate: { ideal: cfg.fps, max: cfg.fps },
            };
            if (dims) {
              constraints.width = { ideal: dims.width, max: dims.width };
              constraints.height = { ideal: dims.height, max: dims.height };
            }
            if ("contentHint" in mediaTrack) {
              (mediaTrack as MediaStreamTrack & { contentHint: string }).contentHint = cfg.mode;
            }
            await mediaTrack.applyConstraints(constraints);
          }
          const sender = (
            existingScreenPub.track as LocalTrack & { sender?: RTCRtpSender }
          ).sender;
          if (sender && typeof sender.getParameters === "function") {
            const params = sender.getParameters();
            if (params.encodings && params.encodings.length > 0) {
              const targetBitrate = cfg.bitrateMbps * 1_000_000;
              for (const enc of params.encodings) {
                enc.maxBitrate = targetBitrate;
                enc.maxFramerate = cfg.fps;
              }
              params.degradationPreference =
                cfg.mode === "detail" ? "maintain-resolution" : "maintain-framerate";
              await sender.setParameters(params);
            }
          }
          updateScreenShareConfig(cfg);
          syncParticipants();
          return true;
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not apply the new screen share settings.");
          return false;
        } finally {
          isUpdatingScreenShareRef.current = false;
          setIsUpdatingScreenShare(false);
        }
      }

      if (wasSharing) {
        isUpdatingScreenShareRef.current = true;
        setIsUpdatingScreenShare(true);
      }

      try {
        // "Native" keeps the source size (downscaled only above 4K) but still honours the FPS
        const dims = getResolutionDimensions(cfg.resolution) ?? { width: 3840, height: 2160 };
        const resolution = { width: dims.width, height: dims.height, frameRate: cfg.fps };

        // LiveKit forces contentHint="motion" for SVC codecs (VP9/AV1), which would silently
        // defeat the text/detail mode, so detail shares use H.264 (hardware encoders, sharp text).
        const videoCodec = cfg.mode === "detail" && cfg.codec === "vp9" ? "h264" : cfg.codec;
        const supportsLowLayer = videoCodec === "h264" || videoCodec === "vp8";
        // Avoid double-encoding a 360p/15fps simulcast stream in motion/60fps mode so focus or
        // window-size changes never drop viewers down to a low-framerate layer.
        const enableSimulcast = supportsLowLayer && cfg.mode === "detail" && cfg.fps <= 30;

        const publishOpts = {
          // A lower simulcast layer is available for viewers who already chose Watch.
          simulcast: enableSimulcast,
          screenShareSimulcastLayers: enableSimulcast ? [ScreenSharePresets.h360fps15] : [],
          videoCodec,
          degradationPreference:
            cfg.mode === "detail"
              ? ("maintain-resolution" as const)
              : ("maintain-framerate" as const),
          screenShareEncoding: {
            maxBitrate: cfg.bitrateMbps * 1_000_000,
            maxFramerate: cfg.fps,
            priority: "high" as const,
          },
        };

        // Pick the new source FIRST: cancelling the picker must not end an existing stream
        let newTracks: LocalTrack[];
        try {
          newTracks = await room.localParticipant.createScreenTracks({
            audio: cfg.shareAudio,
            resolution,
            contentHint: cfg.mode,
            video: opts?.surface ? { displaySurface: opts.surface } : true,
            selfBrowserSurface: "exclude",
            systemAudio: cfg.shareAudio ? "include" : "exclude",
            suppressLocalAudioPlayback: true,
          });
        } catch (innerErr) {
          if (innerErr instanceof Error && innerErr.name === "NotAllowedError") {
            throw innerErr;
          }
          // Mobile browsers sometimes reject desktop-only displaySurface/audio hints — retry safely
          newTracks = await room.localParticipant.createScreenTracks({
            audio: cfg.shareAudio,
            resolution,
          });
        }
        if (roomRef.current !== room) {
          newTracks.forEach((t) => t.stop());
          return false;
        }

        // Swap: retire the previous share only now that the new source is ready
        for (const source of [Track.Source.ScreenShare, Track.Source.ScreenShareAudio]) {
          const previous = room.localParticipant.getTrackPublication(source)?.track;
          if (previous) {
            await room.localParticipant.unpublishTrack(previous as LocalTrack, true).catch(() => undefined);
          }
        }
        for (const track of newTracks) {
          await room.localParticipant.publishTrack(track, publishOpts);
          if (track.kind === Track.Kind.Video && track.mediaStreamTrack) {
            track.mediaStreamTrack.addEventListener(
              "ended",
              () => {
                if (roomRef.current === room && !isUpdatingScreenShareRef.current) {
                  void stopScreenShareRef.current();
                }
              },
              { once: true }
            );
          }
        }
        updateScreenShareConfig(cfg);

        if (!wasSharing) {
          playSound("stream-start");
          pendingAutoWatchLocalRef.current = true;
        }
        syncParticipants();
        onOccupancyChanged?.();
        return true;
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          return false;
        }
        setError("Could not start screen sharing.");
        return false;
      } finally {
        isUpdatingScreenShareRef.current = false;
        setIsUpdatingScreenShare(false);
      }
    },
    [onOccupancyChanged, screenShareConfig, setError, syncParticipants, updateScreenShareConfig, setWatchTargetIdentity]
  );

  const stopScreenShare = useCallback(async () => {
    pendingAutoWatchLocalRef.current = false;
    setActiveNativeScreenTarget(null);
    const native = voiceControls?.nativeEngine;
    if (native) {
      if (!nativeActiveRef.current) return;
      await native.stopScreenShare().catch(() => {});
      onOccupancyChanged?.();
      return;
    }
    const room = roomRef.current;
    if (!room) return;
    const screenPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    const screenAudioPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio);
    const hadScreen = Boolean(
      room.localParticipant.isScreenShareEnabled || screenPub || screenAudioPub
    );
    if (hadScreen) {
      await room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
      for (const source of [Track.Source.ScreenShare, Track.Source.ScreenShareAudio]) {
        const pub = room.localParticipant.getTrackPublication(source);
        if (pub?.track) {
          await room.localParticipant
            .unpublishTrack(pub.track as LocalTrack, true)
            .catch(() => undefined);
        }
      }
      playSound("stream-stop");
      syncParticipants();
      onOccupancyChanged?.();
    }
  }, [onOccupancyChanged, syncParticipants]);

  const setAudioInput = useCallback(async (deviceId: string) => {
    let previous = "";
    setSelectedAudioInput((p) => {
      previous = p;
      return deviceId;
    });
    const native = voiceControls?.nativeEngine;
    if (native) {
      const ok = await native.setAudioInput(deviceId).catch(() => false);
      if (!ok) {
        setSelectedAudioInput(previous);
        setError("Couldn't switch to that microphone. It may be unplugged or in use by another app.");
      } else {
        patchAppPreferences({ selectedAudioInputId: deviceId });
      }
      return;
    }
    const room = roomRef.current;
    if (room) {
      const ok = await room.switchActiveDevice("audioinput", deviceId).then(() => true, () => false);
      if (!ok) {
        // Keep the picker honest: show the mic that's actually in use
        setSelectedAudioInput(previous);
        setError("Couldn't switch to that microphone. It may be unplugged or in use by another app.");
        return;
      }
    }
    patchAppPreferences({ selectedAudioInputId: deviceId });
  }, [setError]);

  const setAudioOutput = useCallback((deviceId: string) => {
    setSelectedAudioOutput(deviceId);
    patchAppPreferences({ selectedAudioOutputId: deviceId });
    const native = voiceControls?.nativeEngine;
    if (native) {
      void native.setAudioOutput(deviceId);
      return;
    }
    void setPlaybackOutputDevice(deviceId);
  }, []);

  // Route all voice playback (shared context) to the chosen output device
  useEffect(() => {
    const native = voiceControls?.nativeEngine;
    if (native) {
      void native.setAudioOutput(selectedAudioOutput);
      return;
    }
    void setPlaybackOutputDevice(selectedAudioOutput);
  }, [selectedAudioOutput]);

  const setVideoInput = useCallback(async (deviceId: string) => {
    let previous = "";
    setSelectedVideoInput((p) => {
      previous = p;
      return deviceId;
    });
    const native = voiceControls?.nativeEngine;
    if (native) {
      const ok = await native.setVideoInput(deviceId).catch(() => false);
      if (!ok) {
        setSelectedVideoInput(previous);
        setError("Couldn't switch to that camera. It may be unplugged or in use by another app.");
      } else {
        patchAppPreferences({ selectedVideoInputId: deviceId });
      }
      return;
    }
    const room = roomRef.current;
    if (room) {
      const ok = await room.switchActiveDevice("videoinput", deviceId).then(() => true, () => false);
      if (!ok) {
        setSelectedVideoInput(previous);
        setError("Couldn't switch to that camera. It may be unplugged or in use by another app.");
        return;
      }
    }
    patchAppPreferences({ selectedVideoInputId: deviceId });
  }, [setError]);

  useEffect(() => {
    const inVoice =
      Boolean(activeChannel) && connectionState !== ConnectionState.Disconnected;
    const payload = {
      inVoice,
      muted: isMuted,
      deafened: isDeafened,
      channelName: activeChannel?.name ?? null,
    };
    void voiceControls?.syncState(payload);
    pwaVoiceSession.syncState({
      ...payload,
      channelId: activeChannel?.id ?? null,
      inVoice: inVoice && connectionState !== ConnectionState.Connecting,
    });
  }, [activeChannel, connectionState, isDeafened, isMuted]);

  const toggleMuteRef = useRef(toggleMute);
  toggleMuteRef.current = toggleMute;
  const toggleDeafenRef = useRef(toggleDeafen);
  toggleDeafenRef.current = toggleDeafen;
  const toggleCameraRef = useRef(toggleCamera);
  toggleCameraRef.current = toggleCamera;
  const stopScreenShareRef = useRef(stopScreenShare);
  stopScreenShareRef.current = stopScreenShare;

  useEffect(() => {
    return pwaVoiceSession.attachHandlers({
      onResume: () => {
        // LiveKit reacquires interrupted tracks. Resume the optional DSP context
        // separately without ever enabling a muted microphone.
        activeProcessorRef.current?.resumeAudio?.();
        if (roomRef.current && !roomRef.current.canPlaybackAudio) {
          void roomRef.current.startAudio().catch(() => {});
        }
      },
      onToggleMute: () => void toggleMuteRef.current(),
      onToggleDeafen: () => void toggleDeafenRef.current(),
      onDisconnect: () => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("siq:hotkey-disconnect"));
        } else {
          void leaveVoiceChannelRef.current();
        }
      },
    });
  }, []);

  useEffect(() => {
    if (!voiceControls) return;
    let cleanup: (() => void) | null = null;
    let active = true;
    void voiceControls.subscribe({
      onToggleMute: () => {
        if (isHotkeyRecordingActive()) return;
        void toggleMuteRef.current();
      },
      onToggleDeafen: () => {
        if (isHotkeyRecordingActive()) return;
        void toggleDeafenRef.current();
      },
      onToggleCamera: () => {
        if (isHotkeyRecordingActive()) return;
        void toggleCameraRef.current();
      },
      onToggleScreenShare: () => {
        if (isHotkeyRecordingActive()) return;
        if (localIsScreenSharingRef.current) {
          void stopScreenShareRef.current();
        } else if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("siq:hotkey-screen-share"));
        }
      },
      onDisconnectVoice: () => {
        if (isHotkeyRecordingActive()) return;
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("siq:hotkey-disconnect"));
        }
      },
    }).then((unlisten) => {
      if (active) {
        cleanup = unlisten;
      } else {
        unlisten();
      }
    });
    return () => {
      active = false;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    return () => {
      joinAttemptIdRef.current += 1;
      joinRequestRef.current?.controller.abort();
      joinRequestRef.current = null;
      void disconnectCurrentRoom()?.catch(() => {});
    };
  }, [disconnectCurrentRoom]);

  const canSwitchCamera = devices.videoInputs.length > 1 || isTouchDevice;

  const connectionHealth: VoiceConnectionHealth = useMemo(() => {
    if (!activeChannel && connectionState === ConnectionState.Disconnected) {
      return "disconnected";
    }
    if (!networkOnline) return "offline";
    if (
      connectionState === ConnectionState.Reconnecting ||
      connectionState === ConnectionState.SignalReconnecting
    ) {
      return "reconnecting";
    }
    if (connectionState === ConnectionState.Connecting) {
      return "connecting";
    }
    if (connectionState === ConnectionState.Disconnected) {
      return "disconnected";
    }
    if (
      (networkStats.lastPingMs !== null && networkStats.lastPingMs >= 250) ||
      (networkStats.packetLossPct !== null && networkStats.packetLossPct >= 8)
    ) {
      return "unstable";
    }
    return "connected";
  }, [activeChannel, connectionState, networkOnline, networkStats.lastPingMs, networkStats.packetLossPct]);

  const value = useMemo<VoiceContextValue>(
    () => ({
      activeChannel,
      connectionState,
      connectionHealth,
      error,
      notice,
      participants,
      isMuted,
      isDeafened,
      isCameraOn,
      cameraFacingMode,
      isSwitchingCamera,
      canSwitchCamera,
      supportsScreenShare,
      hasNativeScreenPicker,
      listNativeScreenSources,
      isScreenSharing,
      isUpdatingScreenShare,
      activeNativeScreenTarget,
      screenShareConfig,
      updateScreenShareConfig,
      startScreenShare,
      stopScreenShare,
      noiseMode,
      activeNoiseEngine,
      activeSiqEngine,
      siqNeuralState,
      krispAvailable,
      setKrispHint,
      setNoiseMode,
      echoCancellation,
      setEchoCancellation,
      autoGainControl,
      setAutoGainControl,
      voiceAudio,
      updateVoiceAudio,
      updateSiqDsp,
      applySiqPreset,
      isPttActive,
      devices,
      selectedAudioInput,
      selectedAudioOutput,
      selectedVideoInput,
      setAudioInput,
      setAudioOutput,
      setVideoInput,
      refreshDevices,
      userVolumes,
      setUserVolume,
      toggleLocalMuteUser,
      kickParticipant,
      moveParticipant,
      serverMuteParticipant,
      watchTargetIdentity,
      setWatchTargetIdentity,
      sendCallReaction,
      publishVoiceData,
      joinVoiceChannel,
      leaveVoiceChannel,
      toggleMute,
      toggleDeafen,
      toggleCamera,
      switchCameraFacingMode,
      enableCameraWithFacing,
      activeSoundboardByUser,
      playSoundboardSound,
      clearError: () => setError(null),
      clearNotice: () => setNotice(null),
    }),
    [
      activeChannel,
      connectionState,
      connectionHealth,
      error,
      notice,
      participants,
      isMuted,
      isDeafened,
      isCameraOn,
      cameraFacingMode,
      isSwitchingCamera,
      canSwitchCamera,
      supportsScreenShare,
      hasNativeScreenPicker,
      listNativeScreenSources,
      isScreenSharing,
      isUpdatingScreenShare,
      activeNativeScreenTarget,
      screenShareConfig,
      updateScreenShareConfig,
      startScreenShare,
      stopScreenShare,
      noiseMode,
      activeNoiseEngine,
      activeSiqEngine,
      siqNeuralState,
      krispAvailable,
      setKrispHint,
      setNoiseMode,
      echoCancellation,
      setEchoCancellation,
      autoGainControl,
      setAutoGainControl,
      voiceAudio,
      updateVoiceAudio,
      updateSiqDsp,
      applySiqPreset,
      isPttActive,
      devices,
      selectedAudioInput,
      selectedAudioOutput,
      selectedVideoInput,
      setAudioInput,
      setAudioOutput,
      setVideoInput,
      refreshDevices,
      userVolumes,
      setUserVolume,
      toggleLocalMuteUser,
      kickParticipant,
      moveParticipant,
      serverMuteParticipant,
      watchTargetIdentity,
      setWatchTargetIdentity,
      sendCallReaction,
      publishVoiceData,
      joinVoiceChannel,
      leaveVoiceChannel,
      toggleMute,
      toggleDeafen,
      toggleCamera,
      switchCameraFacingMode,
      enableCameraWithFacing,
      activeSoundboardByUser,
      playSoundboardSound,
      setError,
      setNotice,
    ]
  );

  const usingNativeEngine = Boolean(voiceControls?.nativeEngine);

  return (
    <VoiceContext.Provider value={value}>
      <VoiceStatsContext.Provider value={networkStats}>
        <ScreenSendContext.Provider value={networkStats.screenSend}>{children}</ScreenSendContext.Provider>
      </VoiceStatsContext.Provider>
      {!usingNativeEngine && (
        <div className="hidden" aria-hidden="true">
          {participants.map((p) => (
            <div key={p.identity}>
              {p.micAudioTrack && (
                <RemoteAudioPlayer
                  track={p.micAudioTrack}
                  volume={(userVolumes[p.identity] ?? 1) * (voiceAudio.outputVolumePct / 100)}
                  deafened={isDeafened}
                  outputDeviceId={selectedAudioOutput || undefined}
                />
              )}
              {!p.isLocal && p.identity === watchTargetIdentity && p.screenAudioTrack && (
                <RemoteAudioPlayer
                  track={p.screenAudioTrack}
                  volume={
                    (userVolumes[`${p.identity}:screen`] ?? 1) * (voiceAudio.outputVolumePct / 100)
                  }
                  deafened={isDeafened}
                  outputDeviceId={selectedAudioOutput || undefined}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </VoiceContext.Provider>
  );
}

export function useVoice(): VoiceContextValue {
  const ctx = useContext(VoiceContext);
  if (!ctx) {
    throw new Error("useVoice must be used inside VoiceProvider.");
  }
  return ctx;
}
