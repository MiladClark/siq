"use client";

import { ensurePlaybackRunning, getPlaybackContext } from "@siq/shared/lib/audio-playback";
import { isMobileWeb } from "@siq/shared/lib/mobile";

export interface PwaVoiceCallState {
  inVoice: boolean;
  channelName: string | null;
  channelId: string | null;
  muted: boolean;
  deafened: boolean;
}

export interface PwaVoiceActionHandlers {
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onDisconnect: () => void;
  onResume: () => void;
}

function isWeb() {
  return typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window || "__TAURI__" in window);
}

let registration: Promise<ServiceWorkerRegistration | null> | undefined;

export function registerPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isWeb() || window.SiqAndroid || !window.isSecureContext || !("serviceWorker" in navigator)) {
    return Promise.resolve(null);
  }
  registration ??= navigator.serviceWorker.register("/sw.js", {
    scope: "/", updateViaCache: "none",
  }).catch(() => {
    registration = undefined;
    return null;
  });
  return registration;
}

type AudioSession = { type: string };
const actions = ["togglemicrophone", "hangup", "stop"] as const;

class PwaVoiceSessionManager {
  private handlers: PwaVoiceActionHandlers | null = null;
  private state: PwaVoiceCallState | null = null;
  private startedAt = 0;
  private revision = 0;
  private notifications = true;
  private askedForControls = false;
  private audioSession?: AudioSession;
  private previousType = "auto";
  private context: AudioContext | null = null;

  attachHandlers(handlers: PwaVoiceActionHandlers): () => void {
    if (!isWeb()) return () => {};
    this.handlers = handlers;
    if (window.SiqAndroid) window.addEventListener("siq:call-action", this.androidAction);
    void registerPwaServiceWorker();
    navigator.serviceWorker?.addEventListener("message", this.handleMessage);
    navigator.serviceWorker?.addEventListener("controllerchange", this.refreshNotification);
    document.addEventListener("visibilitychange", this.resume);
    window.addEventListener("pageshow", this.resume);
    window.addEventListener("pagehide", this.pageHide);
    return () => {
      window.removeEventListener("siq:call-action", this.androidAction);
      navigator.serviceWorker?.removeEventListener("message", this.handleMessage);
      navigator.serviceWorker?.removeEventListener("controllerchange", this.refreshNotification);
      document.removeEventListener("visibilitychange", this.resume);
      window.removeEventListener("pageshow", this.resume);
      window.removeEventListener("pagehide", this.pageHide);
      this.handlers = null;
      this.end();
    };
  }

  setNotifications(enabled: boolean) {
    this.notifications = enabled;
    this.refreshNotification();
  }

  // Called synchronously from the join gesture, before token and microphone awaits.
  requestControls() {
    if (window.SiqAndroid || this.askedForControls || !this.notifications || !isMobileWeb() || typeof Notification === "undefined" ||
        Notification.permission !== "default" || navigator.userActivation?.isActive === false) return;
    try {
      this.askedForControls = true;
      void Notification.requestPermission().then(this.refreshNotification).catch(() => {});
    } catch { /* Permission API unavailable in this browsing mode. */ }
  }

  private androidAction = (event: Event) => {
    const { action, revision } = (event as CustomEvent).detail;
    if (this.state && revision === this.revision) this.performAction(action);
  };

  private handleMessage = (event: MessageEvent) => {
    const data = event.data;
    if (data?.type !== "SIQ_VOICE_ACTION" || !this.state ||
        data.startedAt !== this.startedAt || data.revision !== this.revision) return;
    this.performAction(data.action);
  };

  private performAction(action: string) {
    if (action === "toggle-mute") this.handlers?.onToggleMute();
    if (action === "toggle-deafen") this.handlers?.onToggleDeafen();
    if (action === "disconnect") this.handlers?.onDisconnect();
  }

  private resume = () => {
    if (!this.state || document.visibilityState !== "visible") return;
    ensurePlaybackRunning();
    this.handlers?.onResume();
    this.updateMediaSession(this.state);
    this.refreshNotification();
  };

  private resumePlayback = () => {
    if (this.state && this.context?.state !== "running") ensurePlaybackRunning();
  };

  private pageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) this.end();
  };

  private updateMediaSession(state: PwaVoiceCallState | null) {
    const media = navigator.mediaSession;
    if (!media) return;
    try {
      media.playbackState = state ? "playing" : "none";
      if (typeof MediaMetadata !== "undefined") {
        const status = state?.deafened ? "Deafened" : state?.muted ? "Mic muted" : "Voice connected";
        media.metadata = state ? new MediaMetadata({
          title: state.channelName || "Voice",
          artist: `siqord · ${status}`,
          artwork: [{ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }],
        }) : null;
      }
    } catch { /* Metadata and call actions have different browser support. */ }
    try {
      void media.setMicrophoneActive?.(Boolean(state && !state.muted && !state.deafened))
        ?.catch(() => {});
    } catch { /* Optional conferencing API. */ }
    for (const name of actions) {
      // A system playback interruption must never toggle a user's microphone.
      const handler = name === "togglemicrophone"
        ? () => this.handlers?.onToggleMute()
        : () => this.handlers?.onDisconnect();
      try {
        media.setActionHandler(name as MediaSessionAction, state ? handler : null);
      } catch { /* Unsupported actions throw independently. */ }
    }
  }

  refreshNotification = () => {
    if (this.state) this.send(this.state);
  };

  private send(state: PwaVoiceCallState | null) {
    if (window.SiqAndroid) {
      window.SiqAndroid.syncCall(!!state, !!state?.muted, !!state?.deafened, ++this.revision);
      return;
    }
    if (!("serviceWorker" in navigator)) return;
    const visible = state && this.notifications && typeof Notification !== "undefined" &&
      Notification.permission === "granted";
    const revision = ++this.revision;
    const data = {
      type: "SIQ_VOICE_CALL_UPDATE", inVoice: Boolean(visible), startedAt: this.startedAt,
      revision, channelName: state?.channelName, muted: state?.muted, deafened: state?.deafened,
    };
    const controller = navigator.serviceWorker.controller;
    if (controller) {
      controller.postMessage(data);
      return;
    }
    // First visit: registration may still be installing when the call starts.
    void registerPwaServiceWorker().then(async (reg) => {
      if (!reg) return;
      const worker = reg.active ?? (await navigator.serviceWorker.ready).active;
      if (revision === this.revision) worker?.postMessage(data);
    }).catch(() => {});
  }

  private end() {
    if (!this.state) return;
    this.state = null;
    this.context?.removeEventListener("statechange", this.resumePlayback);
    this.context = null;
    this.updateMediaSession(null);
    this.send(null);
    try {
      if (this.audioSession?.type === "play-and-record") this.audioSession.type = this.previousType;
    } catch { /* WebKit can reject a change during interruption. */ }
    this.audioSession = undefined;
  }

  syncState(next: PwaVoiceCallState) {
    if (!isWeb()) return;
    if (!next.inVoice) return this.end();
    if (this.state?.channelId !== next.channelId) {
      this.end();
      this.startedAt = Date.now();
      this.context = getPlaybackContext();
      this.context?.addEventListener("statechange", this.resumePlayback);
      try {
        this.audioSession = (navigator as Navigator & { audioSession?: AudioSession }).audioSession;
        if (this.audioSession) {
          this.previousType = this.audioSession.type;
          this.audioSession.type = "play-and-record";
        }
      } catch { /* Use the platform's default WebRTC session. */ }
    }
    this.state = next;
    this.updateMediaSession(next);
    this.send(next);
  }
}

export const pwaVoiceSession = new PwaVoiceSessionManager();
