"use client";

import { useSyncExternalStore } from "react";
import { loadAppPreferences, PREFS_UPDATED_EVENT, type AppPreferences } from "@siq/shared/lib/preferences";
import type { CosmeticAssetRef } from "@siq/shared/lib/types";

export interface CosmeticPresetMeta {
  id: string;
  label: string;
  palette: string;
  previewBg: string;
  asset: CosmeticAssetRef;
}

// Share one media query and preferences listener across all names and avatars.
const animationListeners = new Set<() => void>();
let animationsEnabled = true;
let stopWatchingMotion: (() => void) | undefined;

function subscribeAnimations(listener: () => void) {
  animationListeners.add(listener);
  if (!stopWatchingMotion) {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const sync = (event?: Event) => {
      const prefs = (event as CustomEvent<AppPreferences> | undefined)?.detail ?? loadAppPreferences();
      const next = !prefs.reduceMotion && !media?.matches;
      if (next === animationsEnabled) return;
      animationsEnabled = next;
      for (const notify of animationListeners) notify();
    };
    window.addEventListener(PREFS_UPDATED_EVENT, sync);
    media?.addEventListener("change", sync);
    stopWatchingMotion = () => {
      window.removeEventListener(PREFS_UPDATED_EVENT, sync);
      media?.removeEventListener("change", sync);
    };
    sync();
  }
  return () => {
    animationListeners.delete(listener);
    if (!animationListeners.size) {
      stopWatchingMotion?.();
      stopWatchingMotion = undefined;
    }
  };
}

export function useUiAnimationsEnabled(): boolean {
  return useSyncExternalStore(subscribeAnimations, () => animationsEnabled, () => true);
}

export function getPresetId(ref: CosmeticAssetRef | null | undefined, prefix: string): string | null {
  if (!ref || ref.kind !== "preset" || !ref.url.startsWith(`${prefix}:`)) return null;
  if (ref.id) return ref.id;
  return ref.url.slice(prefix.length + 1);
}

export interface BankCosmeticItem {
  id: string;
  slot: "nameplate" | "avatarDecoration" | "profileEffect";
  label: string;
  url: string;
  staticUrl: string | null;
  palette: string | null;
  sizeBytes: number;
  createdAt: string;
}
