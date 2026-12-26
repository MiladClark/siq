"use client";

import type { AppHotkeys } from "@siq/shared/lib/hotkeys";
import {
  registerPluginHostBridge,
  type InstalledPluginInfo,
} from "@siq/shared/lib/plugins";
import {
  registerGameActivityBridge,
  type DetectedGameInfo,
} from "@siq/shared/lib/game-activity";
import {
  registerRemoteControlBridge,
  type RcStatus,
} from "@siq/shared/lib/remote-control";
import type { VoiceControls } from "@siq/shared/lib/voice-controls";
import { desktopServerOrigin } from "./client-api";
import { createNativeVoiceBridge } from "./native-voice";

export function isTauriDesktop(): boolean {
  if (typeof window === "undefined") return false;
  return "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
}

export async function minimizeDesktopWindow(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().minimize();
    const { invoke } = await import("@tauri-apps/api/core");
    void invoke("desktop_trim_memory").catch(() => {});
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
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("desktop_hide_to_tray");
  } catch {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().hide();
  }
}

export async function quitDesktopApp(): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("desktop_quit");
}

export async function loadDesktopPreferencesJson(): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const raw = await invoke<string | null>("desktop_load_preferences");
    return typeof raw === "string" ? raw : null;
  } catch {
    return null;
  }
}

export async function saveDesktopPreferencesJson(json: string | null): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("desktop_save_preferences", { json });
  } catch {
    // ignore
  }
}

export async function getLaunchOnStartup(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return Boolean(await invoke<boolean>("desktop_get_launch_on_startup"));
  } catch {
    return false;
  }
}

export async function setLaunchOnStartup(enabled: boolean): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  const { invoke } = await import("@tauri-apps/api/core");
  return Boolean(await invoke<boolean>("desktop_set_launch_on_startup", { enabled }));
}

const syncDesktopHotkeys: NonNullable<VoiceControls["syncHotkeys"]> = async (
  hotkeys: AppHotkeys
) => {
  if (!isTauriDesktop()) return { failed: [] };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const res = await invoke<{ failed?: string[] }>("desktop_set_hotkeys", { hotkeys });
    return { failed: Array.isArray(res?.failed) ? res.failed : [] };
  } catch {
    return { failed: [] };
  }
};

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
    const unlisteners = await Promise.all([
      listen("siq://toggle-mute", () => handlers.onToggleMute()),
      listen("siq://toggle-deafen", () => handlers.onToggleDeafen()),
      listen("siq://toggle-camera", () => handlers.onToggleCamera?.()),
      listen("siq://toggle-screen-share", () => handlers.onToggleScreenShare?.()),
      listen("siq://disconnect-voice", () => handlers.onDisconnectVoice?.()),
    ]);
    return () => {
      for (const unlisten of unlisteners) unlisten();
    };
  } catch {
    return () => {};
  }
};

const revealDesktopWindow: NonNullable<VoiceControls["revealWindow"]> = async () => {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("desktop_reveal_window");
  } catch {
    // ignore
  }
};

const subscribeDesktopWindowFocus: NonNullable<VoiceControls["subscribeWindowFocus"]> = async (
  handler
) => {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<boolean>("siq://window-focus", (event) => {
      handler(Boolean(event.payload));
    });
  } catch {
    return () => {};
  }
};

const syncDesktopSoundboardHotkeys: NonNullable<VoiceControls["syncSoundboardHotkeys"]> = async (
  bindings: Record<string, string>
) => {
  if (!isTauriDesktop()) return { failed: [] };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const res = await invoke<{ failed?: string[] }>("desktop_set_soundboard_hotkeys", { bindings });
    return { failed: Array.isArray(res?.failed) ? res.failed : [] };
  } catch {
    return { failed: [] };
  }
};

const subscribeDesktopSoundboardHotkey: NonNullable<VoiceControls["subscribeSoundboardHotkey"]> =
  async (handler) => {
    if (!isTauriDesktop()) return () => {};
    try {
      const { listen } = await import("@tauri-apps/api/event");
      return await listen<string>("siq://soundboard-play", (event) => {
        if (typeof event.payload === "string" && event.payload.length > 0) {
          handler(event.payload);
        }
      });
    } catch {
      return () => {};
    }
  };

const nativeBridge = createNativeVoiceBridge();

export function installDesktopPluginBridge(): () => void {
  if (!isTauriDesktop()) return () => {};
  registerPluginHostBridge({
    isNative: true,
    listInstalled: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<InstalledPluginInfo[]>("desktop_list_plugins");
    },
    install: async (pluginId: string) => {
      const { invoke } = await import("@tauri-apps/api/core");
      const origin = desktopServerOrigin || window.location.origin;
      return await invoke<InstalledPluginInfo>("desktop_install_plugin", {
        origin,
        pluginId,
      });
    },
    uninstall: async (pluginId: string) => {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("desktop_uninstall_plugin", { pluginId });
    },
    clearCosmeticsCache: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("desktop_clear_cosmetic_cache");
    },
    trimMemory: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("desktop_trim_memory");
    },
  });
  registerGameActivityBridge({
    isNative: true,
    detect: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<DetectedGameInfo | null>("desktop_detect_game");
    },
    getIcon: async (gameId: string) => {
      const { invoke } = await import("@tauri-apps/api/core");
      const origin = desktopServerOrigin || window.location.origin;
      return await invoke<string | null>("desktop_get_game_icon", {
        origin,
        gameId,
      });
    },
    clearIcons: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<{ removedCount: number; removedBytes: number }>(
        "desktop_clear_game_icons"
      );
    },
  });
  registerRemoteControlBridge({
    isNative: true,
    status: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<RcStatus>("desktop_rc_status");
    },
    grant: async (controllerId: string, controllerName: string, session: string) => {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<RcStatus>("desktop_rc_grant", {
        controllerId,
        controllerName, session,
      });
    },
    revoke: async (session: string) => {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<RcStatus>("desktop_rc_revoke", { session });
    },
    onRevoked: (handler: (session: string) => void) => {
      let disposed = false;
      let unlisten: (() => void) | null = null;
      void import("@tauri-apps/api/event").then(({ listen }) =>
        listen<string>("siq://rc-revoked", (event) => {
          handler(String(event.payload ?? ""));
        }).then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
      );
      return () => {
        disposed = true;
        unlisten?.();
      };
    },
  });
  return () => {
    registerPluginHostBridge(null);
    registerGameActivityBridge(null);
    registerRemoteControlBridge(null);
  };
}

export const voiceControls: VoiceControls = {
  syncState: syncDesktopVoiceState,
  subscribe: subscribeDesktopVoiceShortcuts,
  syncHotkeys: syncDesktopHotkeys,
  syncSoundboardHotkeys: syncDesktopSoundboardHotkeys,
  subscribeSoundboardHotkey: subscribeDesktopSoundboardHotkey,
  revealWindow: revealDesktopWindow,
  subscribeWindowFocus: subscribeDesktopWindowFocus,
  get nativeEngine() {
    return isTauriDesktop() ? nativeBridge : undefined;
  },
};
