"use client";

import type {
  NativeCaptureSourcesSnapshot,
  NativeScreenShareBridge,
  NativeScreenShareStartRequest,
  NativeScreenShareStatus,
  NativeScreenShareUpdateRequest,
  VoiceControls,
} from "@siq/shared/lib/voice-controls";

export function isTauriDesktop(): boolean {
  if (typeof window === "undefined") return false;
  return "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
}

export async function minimizeDesktopWindow(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().minimize();
  } catch {
    // ignore
  }
}

export async function toggleMaximizeDesktopWindow(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return await win.isMaximized();
  } catch {
    return false;
  }
}

export async function isDesktopWindowMaximized(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}

export async function hideDesktopWindow(): Promise<void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().hide();
}

export async function quitDesktopApp(): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("desktop_quit");
}

const syncDesktopVoiceState: VoiceControls["syncState"] = async (payload) => {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("desktop_sync_voice_state", {
      inVoice: payload.inVoice,
      muted: payload.muted,
      deafened: payload.deafened,
      channelName: payload.channelName,
    });
  } catch {
    // ignore if invoked before IPC ready
  }
};

const subscribeDesktopVoiceShortcuts: VoiceControls["subscribe"] = async (handlers) => {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import("@tauri-apps/api/event");
    const unlistenMute = await listen("siq://toggle-mute", () => {
      handlers.onToggleMute();
    });
    const unlistenDeafen = await listen("siq://toggle-deafen", () => {
      handlers.onToggleDeafen();
    });
    return () => {
      unlistenMute();
      unlistenDeafen();
    };
  } catch {
    return () => {};
  }
};

const IDLE_NATIVE_SCREEN_STATUS: NativeScreenShareStatus = {
  active: false,
  sourceKind: null,
  sourceHandle: null,
  sourceLabel: null,
  width: 0,
  height: 0,
  fps: 0,
  codec: null,
  audioMode: "none",
  audioActive: false,
  audioLabel: null,
  reason: null,
};

const nativeScreenShareBridge: NativeScreenShareBridge = {
  isAvailable: () => isTauriDesktop(),
  listSources: async () => {
    if (!isTauriDesktop()) {
      return {
        monitors: [],
        windows: [],
        supportsPerAppAudio: false,
        supportsBorderlessCapture: false,
      };
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<NativeCaptureSourcesSnapshot>("desktop_list_capture_sources");
  },
  start: async (request: NativeScreenShareStartRequest) => {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<NativeScreenShareStatus>("desktop_start_native_screen_share", { request });
  },
  update: async (request: NativeScreenShareUpdateRequest) => {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<NativeScreenShareStatus>("desktop_update_native_screen_share", { request });
  },
  stop: async () => {
    if (!isTauriDesktop()) return;
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("desktop_stop_native_screen_share");
  },
  getStatus: async () => {
    if (!isTauriDesktop()) return IDLE_NATIVE_SCREEN_STATUS;
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<NativeScreenShareStatus>("desktop_get_native_screen_share_status");
  },
  subscribeStatus: async (listener) => {
    if (!isTauriDesktop()) return () => {};
    try {
      const { listen } = await import("@tauri-apps/api/event");
      return await listen<NativeScreenShareStatus>("siq://native-screen-share-state", (event) => {
        listener(event.payload);
      });
    } catch {
      return () => {};
    }
  },
};

export const voiceControls: VoiceControls = {
  syncState: syncDesktopVoiceState,
  subscribe: subscribeDesktopVoiceShortcuts,
  nativeScreenShare: nativeScreenShareBridge,
};
