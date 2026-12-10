"use client";

import { useEffect, useState } from "react";
import { voiceControls } from "@/lib/voice-controls";

/**
 * Tracks whether the app window is currently focused and visible.
 * Combines native Tauri focus events (when on desktop) with browser focus/blur/visibility events.
 */
export function useWindowFocused(): boolean {
  const [focused, setFocused] = useState<boolean>(() => {
    if (typeof document === "undefined") return true;
    return !document.hidden && document.hasFocus();
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    const onVisibility = () => {
      setFocused(!document.hidden && document.hasFocus());
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);

    let disposed = false;
    let unlistenNative: (() => void) | null = null;
    if (voiceControls?.subscribeWindowFocus) {
      void voiceControls.subscribeWindowFocus((isFocused) => {
        if (!disposed) setFocused(isFocused);
      }).then((fn) => {
        if (disposed) fn();
        else unlistenNative = fn;
      });
    }

    return () => {
      disposed = true;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      unlistenNative?.();
    };
  }, []);

  return focused;
}
