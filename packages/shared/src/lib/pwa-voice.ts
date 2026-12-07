"use client";

import { ensurePlaybackRunning } from "@siq/shared/lib/audio-playback";

export interface PwaVoiceCallState {
  inVoice: boolean;
  channelName: string | null;
  muted: boolean;
  deafened: boolean;
}

export interface PwaVoiceActionHandlers {
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onDisconnect: () => void;
}

function isWebPwaContext(): boolean {
  if (typeof window === "undefined") return false;
  return !("__TAURI_INTERNALS__" in window) && !("__TAURI__" in window);
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

/** Registers `/sw.js` once on web/mobile browsers (never inside the Tauri desktop shell). */
export function registerPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isWebPwaContext() || !("serviceWorker" in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => null);
  }
  return swRegistrationPromise;
}

/**
 * Generates a tiny 1-second silent PCM WAV data URL for background audio session keep-alive.
 * Mobile browsers (Android Chrome / iOS Safari) only keep a PWA's WebRTC call active across
 * app switches & screen lock and display MediaSession controls while an <audio> element plays.
 */
let cachedSilentWavUrl: string | null = null;
function getSilentWavUrl(): string {
  if (cachedSilentWavUrl) return cachedSilentWavUrl;
  const sampleRate = 8000;
  const numSamples = sampleRate; // 1 second
  const dataSize = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  // Sample bytes stay zeroed (digital silence)
  const blob = new Blob([buf], { type: "audio/wav" });
  cachedSilentWavUrl = URL.createObjectURL(blob);
  return cachedSilentWavUrl;
}

class PwaVoiceSessionManager {
  private keepAliveAudio: HTMLAudioElement | null = null;
  private wakeLock: { release: () => Promise<void> } | null = null;
  private handlers: PwaVoiceActionHandlers | null = null;
  private state: PwaVoiceCallState = {
    inVoice: false,
    channelName: null,
    muted: false,
    deafened: false,
  };
  private swMessageBound = false;
  private visibilityBound = false;

  attachHandlers(handlers: PwaVoiceActionHandlers): () => void {
    if (!isWebPwaContext()) return () => {};
    this.handlers = handlers;
    void registerPwaServiceWorker();

    if (!this.swMessageBound && "serviceWorker" in navigator) {
      this.swMessageBound = true;
      navigator.serviceWorker.addEventListener("message", this.handleSwMessage);
    }
    if (!this.visibilityBound) {
      this.visibilityBound = true;
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
      window.addEventListener("pagehide", this.handlePageHide);
    }

    return () => {
      this.handlers = null;
    };
  }

  private handleSwMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; action?: string } | null;
    if (!data || data.type !== "SIQ_VOICE_ACTION" || !this.handlers) return;
    if (data.action === "toggle-mute") {
      this.handlers.onToggleMute();
    } else if (data.action === "toggle-deafen") {
      this.handlers.onToggleDeafen();
    } else if (data.action === "disconnect") {
      this.handlers.onDisconnect();
    }
  };

  private handleVisibilityChange = () => {
    if (!this.state.inVoice) return;
    ensurePlaybackRunning();
    if (document.visibilityState === "visible") {
      void this.acquireWakeLock();
      this.ensureKeepAlivePlaying();
    }
  };

  private handlePageHide = () => {
    // Clear persistent notification if the tab is actually closed/unloaded
    if (this.state.inVoice) {
      void this.postToServiceWorker({
        inVoice: false,
        channelName: null,
        muted: false,
        deafened: false,
      });
    }
  };

  private ensureKeepAlivePlaying() {
    if (typeof document === "undefined") return;
    if (!this.keepAliveAudio) {
      const el = document.createElement("audio");
      el.src = getSilentWavUrl();
      el.loop = true;
      el.preload = "auto";
      el.setAttribute("playsinline", "true");
      el.volume = 0.01;
      this.keepAliveAudio = el;
    }
    if (this.keepAliveAudio.paused) {
      void this.keepAliveAudio.play().catch(() => {
        // Autoplay restriction before gesture; next voice tap will resume it
      });
    }
  }

  private stopKeepAlivePlaying() {
    if (this.keepAliveAudio) {
      this.keepAliveAudio.pause();
      this.keepAliveAudio.currentTime = 0;
    }
  }

  private async acquireWakeLock() {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock || this.wakeLock) return;
    try {
      this.wakeLock = await nav.wakeLock.request("screen");
    } catch {
      // Battery saver or unsupported browser
    }
  }

  private async releaseWakeLock() {
    if (!this.wakeLock) return;
    const lock = this.wakeLock;
    this.wakeLock = null;
    try {
      await lock.release();
    } catch {
      // ignore
    }
  }

  private updateMediaSession(next: PwaVoiceCallState) {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    if (!next.inVoice) {
      ms.playbackState = "none";
      ms.metadata = null;
      for (const action of ["play", "pause", "stop"] as const) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          // ignore
        }
      }
      return;
    }

    if (typeof MediaMetadata !== "undefined") {
      const status = next.deafened
        ? "Deafened"
        : next.muted
          ? "Mic Muted"
          : "Voice Connected";
      ms.metadata = new MediaMetadata({
        title: next.channelName || "Voice Channel",
        artist: `siqord · ${status}`,
        album: "siqord",
        artwork: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      });
    }
    ms.playbackState = "playing";

    try {
      ms.setActionHandler("pause", () => this.handlers?.onToggleMute());
      ms.setActionHandler("play", () => this.handlers?.onToggleMute());
      ms.setActionHandler("stop", () => this.handlers?.onDisconnect());
    } catch {
      // ignore unsupported MediaSession actions
    }
  }

  private async postToServiceWorker(next: PwaVoiceCallState) {
    if (!("serviceWorker" in navigator)) return;
    const reg = await registerPwaServiceWorker();
    const worker = reg?.active ?? navigator.serviceWorker.controller;
    if (!worker) return;

    if (next.inVoice && typeof Notification !== "undefined") {
      if (Notification.permission === "default") {
        // Request permission once while joining voice (inside user gesture) so Android
        // displays the persistent Mute / Deafen / Disconnect notification bar controls.
        try {
          await Notification.requestPermission();
        } catch {
          // ignore
        }
      }
      if (Notification.permission !== "granted") return;
    }

    worker.postMessage({
      type: "SIQ_VOICE_CALL_UPDATE",
      inVoice: next.inVoice,
      channelName: next.channelName,
      muted: next.muted,
      deafened: next.deafened,
    });
  }

  syncState(next: PwaVoiceCallState) {
    if (!isWebPwaContext()) return;
    const prevInVoice = this.state.inVoice;
    this.state = next;

    if (next.inVoice) {
      this.ensureKeepAlivePlaying();
      if (!prevInVoice) {
        void this.acquireWakeLock();
      }
    } else if (prevInVoice) {
      this.stopKeepAlivePlaying();
      void this.releaseWakeLock();
    }

    this.updateMediaSession(next);
    void this.postToServiceWorker(next);
  }
}

export const pwaVoiceSession = new PwaVoiceSessionManager();
