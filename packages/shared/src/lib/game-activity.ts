"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import type { GameActivity } from "./types";

export interface DetectedGameInfo {
  gameId: string;
  gameName: string;
  iconVersion?: number;
}

export interface GameActivityBridge {
  isNative: boolean;
  detect(): Promise<DetectedGameInfo | null>;
  getIcon(gameId: string): Promise<string | null>;
  clearIcons(): Promise<{ removedCount: number; removedBytes: number }>;
}

const ENABLED_KEY = "siq.game-activity.enabled";
const SCAN_INTERVAL_MS = 8000;
const memoryIconCache = new Map<string, string>();
let bridge: GameActivityBridge | null = null;

export function registerGameActivityBridge(next: GameActivityBridge | null): void {
  bridge = next;
}

export function clearGameActivityIconMemoryCache(): void {
  memoryIconCache.clear();
}

export async function clearGameActivityIconCache(): Promise<{
  removedCount: number;
  removedBytes: number;
}> {
  memoryIconCache.clear();
  if (!bridge) return { removedCount: 0, removedBytes: 0 };
  try {
    return await bridge.clearIcons();
  } catch {
    return { removedCount: 0, removedBytes: 0 };
  }
}

export function readGameActivityEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(ENABLED_KEY) !== "false";
  } catch {
    return true;
  }
}

export function writeGameActivityEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ENABLED_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

export function formatElapsedGameTime(startedAt: string, nowMs = Date.now()): string {
  const startMs = Date.parse(startedAt);
  if (Number.isNaN(startMs)) return "";
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${secs}s`;
}

/**
 * Loads a game icon lazily:
 * - On desktop: asks Rust to serve from `<app_data_dir>/plugins/game-activity/icons/`
 *   or download once on demand and cache it inside the plugin folder.
 * - On web/mobile: returns the lightweight immutable server icon URL directly.
 */
export function useGameActivityIcon(gameId?: string | null): string | null {
  const [src, setSrc] = useState<string | null>(() => {
    if (!gameId) return null;
    const cached = memoryIconCache.get(gameId);
    if (cached) return cached;
    return bridge ? null : `/api/plugins/game-activity/icons/${encodeURIComponent(gameId)}`;
  });

  useEffect(() => {
    if (!gameId) {
      setSrc(null);
      return;
    }
    const cached = memoryIconCache.get(gameId);
    if (cached) {
      setSrc(cached);
      return;
    }
    if (!bridge) {
      const url = `/api/plugins/game-activity/icons/${encodeURIComponent(gameId)}`;
      memoryIconCache.set(gameId, url);
      setSrc(url);
      return;
    }
    let cancelled = false;
    void bridge
      .getIcon(gameId)
      .then((dataUrl) => {
        if (cancelled) return;
        if (dataUrl) {
          memoryIconCache.set(gameId, dataUrl);
          setSrc(dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  return src;
}

/**
 * Scans running games strictly on the desktop host when the `game-activity` plugin
 * is installed and enabled. Posts updates to `/api/presence/activity` ONLY when the
 * active game changes (started, switched, or closed).
 */
export function useGameActivityScanner(
  active: boolean,
  onChange?: (activity: GameActivity | null) => void
) {
  const lastReportedId = useRef<string | null>(null);
  const currentActivityRef = useRef<GameActivity | null>(null);

  const report = useCallback(
    async (activity: GameActivity | null) => {
      currentActivityRef.current = activity;
      onChange?.(activity);
      try {
        await apiFetch("/api/presence/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ activity }),
        });
      } catch {
        // best-effort presence update
      }
    },
    [onChange]
  );

  useEffect(() => {
    if (!active || !bridge) {
      if (lastReportedId.current !== null) {
        lastReportedId.current = null;
        void report(null);
      }
      return;
    }

    let cancelled = false;
    const scan = async () => {
      if (cancelled || !bridge) return;
      try {
        const detected = await bridge.detect();
        if (cancelled) return;
        const nextId = detected?.gameId ?? null;
        if (nextId === lastReportedId.current) return;
        lastReportedId.current = nextId;
        if (detected) {
          void bridge.getIcon(detected.gameId).catch(() => null);
          await report({
            gameId: detected.gameId,
            gameName: detected.gameName,
            startedAt: new Date().toISOString(),
            iconVersion: detected.iconVersion ?? 1,
          });
        } else {
          await report(null);
        }
      } catch {
        // ignore transient scanner errors
      }
    };

    void scan();
    const timer = window.setInterval(() => void scan(), SCAN_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [active, report]);
}
