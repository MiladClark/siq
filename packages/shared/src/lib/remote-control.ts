"use client";

import { useEffect, useState } from "react";

export interface RcStatus {
  active: boolean;
  session: string | null;
  controllerId: string | null;
  controllerName: string | null;
  hasTarget: boolean;
}

export interface RemoteControlBridge {
  isNative: boolean;
  status(): Promise<RcStatus>;
  grant(controllerId: string, controllerName: string, session: string): Promise<RcStatus>;
  revoke(session: string): Promise<RcStatus>;
  onRevoked(handler: (session: string) => void): () => void;
}

export interface RcDataEvent {
  type: "siq-rc";
  action: "request" | "accept" | "deny" | "stop" | "input" | "heartbeat" | "alive";
  sender?: string;
  target: string;
  session: string;
  reason?: string;
  op?: "move" | "mdown" | "mup" | "wheel" | "kdown" | "kup" | "release_all";
  x?: number;
  y?: number;
  btn?: number;
  dx?: number;
  dy?: number;
  vk?: number;
  ext?: boolean;
}

export function validRcSession(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
}

const ALLOW_KEY = "siq.rc.allow-requests";
let rcBridge: RemoteControlBridge | null = null;

export function registerRemoteControlBridge(next: RemoteControlBridge | null): void {
  rcBridge = next;
}

export function getRemoteControlBridge(): RemoteControlBridge | null {
  return rcBridge;
}

export function isNativeRemoteControlHost(): boolean {
  return Boolean(rcBridge?.isNative);
}

export function readRcAllowRequests(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(ALLOW_KEY) !== "false";
  } catch {
    return true;
  }
}

export function writeRcAllowRequests(allowed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ALLOW_KEY, allowed ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

export function useRcAllowRequests(): [boolean, (next: boolean) => void] {
  const [allowed, setAllowed] = useState(true);
  useEffect(() => {
    setAllowed(readRcAllowRequests());
  }, []);
  const update = (next: boolean) => {
    setAllowed(next);
    writeRcAllowRequests(next);
  };
  return [allowed, update];
}

/**
 * Maps a pointer position in viewport pixels to normalized `[0..1]` video frame
 * coordinates, accurately accounting for CSS zoom/pan transforms (`getBoundingClientRect`)
 * and `object-contain` letterboxing or `object-cover` cropping.
 */
export function mapClientPointToVideo(
  clientX: number,
  clientY: number,
  videoEl: HTMLVideoElement | null,
  fit: "contain" | "cover"
): { x: number; y: number } | null {
  if (!videoEl) return null;
  const rect = videoEl.getBoundingClientRect();
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (rect.width <= 0 || rect.height <= 0 || vw <= 0 || vh <= 0) return null;

  const videoAspect = vw / vh;
  const boxAspect = rect.width / rect.height;

  let renderW = rect.width;
  let renderH = rect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (fit === "contain") {
    if (boxAspect > videoAspect) {
      renderH = rect.height;
      renderW = renderH * videoAspect;
      offsetX = (rect.width - renderW) / 2;
    } else {
      renderW = rect.width;
      renderH = renderW / videoAspect;
      offsetY = (rect.height - renderH) / 2;
    }
    const localX = clientX - rect.left - offsetX;
    const localY = clientY - rect.top - offsetY;
    if (localX < 0 || localY < 0 || localX > renderW || localY > renderH) {
      return null;
    }
    return {
      x: Math.min(1, Math.max(0, Number((localX / renderW).toFixed(4)))),
      y: Math.min(1, Math.max(0, Number((localY / renderH).toFixed(4)))),
    };
  }

  // `object-cover`: video fills box and overflows symmetrically along one axis.
  if (boxAspect > videoAspect) {
    renderW = rect.width;
    renderH = renderW / videoAspect;
    offsetY = (rect.height - renderH) / 2;
  } else {
    renderH = rect.height;
    renderW = renderH * videoAspect;
    offsetX = (rect.width - renderW) / 2;
  }
  const localX = clientX - rect.left - offsetX;
  const localY = clientY - rect.top - offsetY;
  return {
    x: Math.min(1, Math.max(0, Number((localX / renderW).toFixed(4)))),
    y: Math.min(1, Math.max(0, Number((localY / renderH).toFixed(4)))),
  };
}

/**
 * Layout-independent physical key (`KeyboardEvent.code`) → Win32 Virtual-Key code.
 * Using `code` ensures shortcuts like Ctrl+C / Alt+Tab / WASD work even when the
 * viewer is typing on a Persian keyboard layout.
 */
export function domKeyToWin32Vk(e: KeyboardEvent): { vk: number; ext: boolean } | null {
  const code = e.code;
  if (!code) return null;

  if (code.startsWith("Key") && code.length === 4) {
    const ch = code.charCodeAt(3);
    if (ch >= 65 && ch <= 90) return { vk: ch, ext: false };
  }
  if (code.startsWith("Digit") && code.length === 6) {
    const ch = code.charCodeAt(5);
    if (ch >= 48 && ch <= 57) return { vk: ch, ext: false };
  }
  if (code.startsWith("F") && code.length <= 3) {
    const n = Number(code.slice(1));
    if (Number.isInteger(n) && n >= 1 && n <= 12) {
      return { vk: 0x6f + n, ext: false };
    }
  }
  if (code.startsWith("Numpad") && code.length === 7) {
    const ch = code.charCodeAt(6);
    if (ch >= 48 && ch <= 57) return { vk: 0x60 + (ch - 48), ext: false };
  }

  switch (code) {
    case "Backspace": return { vk: 0x08, ext: false };
    case "Tab": return { vk: 0x09, ext: false };
    case "Enter": return { vk: 0x0d, ext: false };
    case "NumpadEnter": return { vk: 0x0d, ext: true };
    case "ShiftLeft": return { vk: 0xa0, ext: false };
    case "ShiftRight": return { vk: 0xa1, ext: true };
    case "ControlLeft": return { vk: 0xa2, ext: false };
    case "ControlRight": return { vk: 0xa3, ext: true };
    case "AltLeft": return { vk: 0xa4, ext: false };
    case "AltRight": return { vk: 0xa5, ext: true };
    case "Pause": return { vk: 0x13, ext: false };
    case "CapsLock": return { vk: 0x14, ext: false };
    case "Escape": return { vk: 0x1b, ext: false };
    case "Space": return { vk: 0x20, ext: false };
    case "PageUp": return { vk: 0x21, ext: true };
    case "PageDown": return { vk: 0x22, ext: true };
    case "End": return { vk: 0x23, ext: true };
    case "Home": return { vk: 0x24, ext: true };
    case "ArrowLeft": return { vk: 0x25, ext: true };
    case "ArrowUp": return { vk: 0x26, ext: true };
    case "ArrowRight": return { vk: 0x27, ext: true };
    case "ArrowDown": return { vk: 0x28, ext: true };
    case "Insert": return { vk: 0x2d, ext: true };
    case "Delete": return { vk: 0x2e, ext: true };
    case "MetaLeft": return { vk: 0x5b, ext: true };
    case "MetaRight": return { vk: 0x5c, ext: true };
    case "ContextMenu": return { vk: 0x5d, ext: true };
    case "NumpadMultiply": return { vk: 0x6a, ext: false };
    case "NumpadAdd": return { vk: 0x6b, ext: false };
    case "NumpadSubtract": return { vk: 0x6d, ext: false };
    case "NumpadDecimal": return { vk: 0x6e, ext: false };
    case "NumpadDivide": return { vk: 0x6f, ext: true };
    case "NumLock": return { vk: 0x90, ext: true };
    case "ScrollLock": return { vk: 0x91, ext: false };
    case "Semicolon": return { vk: 0xba, ext: false };
    case "Equal": return { vk: 0xbb, ext: false };
    case "Comma": return { vk: 0xbc, ext: false };
    case "Minus": return { vk: 0xbd, ext: false };
    case "Period": return { vk: 0xbe, ext: false };
    case "Slash": return { vk: 0xbf, ext: false };
    case "Backquote": return { vk: 0xc0, ext: false };
    case "BracketLeft": return { vk: 0xdb, ext: false };
    case "Backslash": return { vk: 0xdc, ext: false };
    case "BracketRight": return { vk: 0xdd, ext: false };
    case "Quote": return { vk: 0xde, ext: false };
    default: return null;
  }
}

export function normalizeWheelDelta(e: WheelEvent): { dx: number; dy: number } {
  const scale = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 120 : 1;
  // Win32 WHEEL_DELTA is 120 per notch; positive = scroll up.
  const dy = Math.round(Math.max(-1200, Math.min(1200, -e.deltaY * scale * 1.2)));
  const dx = Math.round(Math.max(-1200, Math.min(1200, e.deltaX * scale * 1.2)));
  return { dx, dy };
}
