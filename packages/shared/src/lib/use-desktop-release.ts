"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client-api";

interface DesktopRelease {
  version: string;
  sizeBytes: number;
  prerelease: boolean;
}

// Labels refresh in open tabs. The unversioned download URL always resolves
// on the server, even when this tab was suspended during a release.
export const latestSetup = "/api/desktop/download?format=installer";

export function useDesktopRelease(enabled = true) {
  const [release, setRelease] = useState<DesktopRelease | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const res = await apiFetch("/api/desktop/latest", { cache: "no-store", signal: controller.signal });
        if (!res.ok) return;
        const data = await res.json();
        if (!controller.signal.aborted && typeof data?.version === "string") setRelease(data);
      } catch { /* The installer link works independently of its label. */ }
      finally { pending = false; }
    }
    void refresh();
    const interval = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      controller.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [enabled]);
  return release;
}
