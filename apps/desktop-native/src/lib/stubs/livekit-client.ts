/**
 * Minimal desktop-only stub for `livekit-client`.
 *
 * The Windows desktop app runs voice, video, screen share, and data channels
 * inside the native Rust LiveKit engine (`apps/desktop-native/src-tauri/src/voice`).
 * Aliasing `livekit-client` to this module in `next.config.ts` (when
 * `SIQ_ANDROID !== "1"`) keeps the WebView2 bundle free of the ~560 KB browser
 * WebRTC SDK while leaving `apps/web` and `apps/android` untouched.
 */

export const ConnectionState = {
  Disconnected: "disconnected",
  Connecting: "connecting",
  Connected: "connected",
  Reconnecting: "reconnecting",
  SignalReconnecting: "signalReconnecting",
} as const;

export type ConnectionState = (typeof ConnectionState)[keyof typeof ConnectionState];

export const VideoQuality = {
  LOW: 0,
  MEDIUM: 1,
  HIGH: 2,
  0: "LOW",
  1: "MEDIUM",
  2: "HIGH",
} as const;

export type VideoQuality = 0 | 1 | 2;

export const RoomEvent = {
  ConnectionStateChanged: "connectionStateChanged",
  DataReceived: "dataReceived",
  Disconnected: "disconnected",
  LocalTrackPublished: "localTrackPublished",
  LocalTrackUnpublished: "localTrackUnpublished",
  ParticipantAttributesChanged: "participantAttributesChanged",
  ParticipantConnected: "participantConnected",
  ParticipantDisconnected: "participantDisconnected",
  TrackMuted: "trackMuted",
  TrackPublished: "trackPublished",
  TrackSubscribed: "trackSubscribed",
  TrackUnmuted: "trackUnmuted",
  TrackUnpublished: "trackUnpublished",
  TrackUnsubscribed: "trackUnsubscribed",
} as const;

export const Track = {
  Kind: {
    Audio: "audio",
    Video: "video",
    Unknown: "unknown",
  },
  Source: {
    Camera: "camera",
    Microphone: "microphone",
    ScreenShare: "screen_share",
    ScreenShareAudio: "screen_share_audio",
    Unknown: "unknown",
  },
} as const;

export const ScreenSharePresets = {
  h360fps3: { resolution: { width: 640, height: 360, frameRate: 3 } },
  h360fps15: { resolution: { width: 640, height: 360, frameRate: 15 } },
  h720fps5: { resolution: { width: 1280, height: 720, frameRate: 5 } },
  h720fps15: { resolution: { width: 1280, height: 720, frameRate: 15 } },
  h720fps30: { resolution: { width: 1280, height: 720, frameRate: 30 } },
  h1080fps15: { resolution: { width: 1920, height: 1080, frameRate: 15 } },
  h1080fps30: { resolution: { width: 1920, height: 1080, frameRate: 30 } },
  original: { resolution: { width: 0, height: 0, frameRate: 30 } },
} as const;

export const VideoPresets = {
  h90: { resolution: { width: 160, height: 90, frameRate: 15 } },
  h180: { resolution: { width: 320, height: 180, frameRate: 15 } },
  h216: { resolution: { width: 384, height: 216, frameRate: 15 } },
  h360: { resolution: { width: 640, height: 360, frameRate: 20 } },
  h540: { resolution: { width: 960, height: 540, frameRate: 25 } },
  h720: { resolution: { width: 1280, height: 720, frameRate: 30 } },
  h1080: { resolution: { width: 1920, height: 1080, frameRate: 30 } },
  h1440: { resolution: { width: 2560, height: 1440, frameRate: 30 } },
  h2160: { resolution: { width: 3840, height: 2160, frameRate: 30 } },
} as const;

class StubTrack {
  mediaStreamTrack?: MediaStreamTrack;
  source?: string;
  constructor(track?: MediaStreamTrack) {
    this.mediaStreamTrack = track;
  }
  stop(): void {}
  attach(el?: HTMLMediaElement): HTMLMediaElement {
    return el ?? document.createElement("video");
  }
  detach(): HTMLMediaElement[] {
    return [];
  }
}

export class LocalTrack extends StubTrack {}
export class LocalAudioTrack extends StubTrack {}
export class LocalVideoTrack extends StubTrack {}
export class RemoteAudioTrack extends StubTrack {}
export class RemoteTrackPublication {}
export class Participant {}
export class LocalParticipant extends Participant {}
export class RemoteParticipant extends Participant {}

export class Room {
  state: ConnectionState = ConnectionState.Disconnected;
  on(): this {
    return this;
  }
  off(): this {
    return this;
  }
  async connect(): Promise<void> {
    throw new Error("WebRTC Room is unavailable when running on the native Rust voice engine.");
  }
  async disconnect(): Promise<void> {}
}
