"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client-api";

export interface ChannelActivitySummary {
  serverId: string;
  serverName: string;
  gameId: string;
  turnUserId?: string | null;
}

export function useChannelActivities(enabled = true) {
  const [activities, setActivities] = useState<ChannelActivitySummary[]>([]);

  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const res = await apiFetch("/api/games/active", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { activities?: ChannelActivitySummary[] };
      if (request !== sequence.current) return;
      setActivities(Array.isArray(data.activities) ? data.activities : []);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      sequence.current++;
      setActivities([]);
      return;
    }
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 4000);
    const visible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", visible);
    // LiveKit participants can only request a refresh, never inject a widget.
    const sync = () => void refresh();
    window.addEventListener("siq:activity-sync", sync);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.clearInterval(timer);
      window.removeEventListener("siq:activity-sync", sync);
    };
  }, [enabled, refresh]);

  return { activities, refresh };
}
