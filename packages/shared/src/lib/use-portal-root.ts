"use client";

import { useEffect, useState } from "react";

/**
 * Returns the active Fullscreen top-layer container when an element is in OS/browser
 * fullscreen, otherwise `document.body`. Portalling dialogs/popovers into this root
 * guarantees they stay visible above fullscreen streams instead of rendering behind them.
 */
export function usePortalRoot(): HTMLElement | null {
  const [root, setRoot] = useState<HTMLElement | null>(() => {
    if (typeof document === "undefined") return null;
    return (document.fullscreenElement as HTMLElement | null) ?? document.body;
  });

  useEffect(() => {
    if (typeof document === "undefined") return;
    const sync = () => {
      setRoot((document.fullscreenElement as HTMLElement | null) ?? document.body);
    };
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  return root;
}
