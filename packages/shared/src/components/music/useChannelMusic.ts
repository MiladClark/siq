"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import type { ChannelItem } from "../../lib/types";
import {
  position,
  type MusicCommand,
  type MusicSnapshot,
  type MusicSummary,
} from "../../lib/channel-music";
import { connectStream } from "./siqotify/stream";

export type Music = ReturnType<typeof useChannelMusic>;
type Clock = { state: MusicSnapshot; delta: number };
type AudioStatus = "loading" | "ready" | "blocked" | "failed";

export function useChannelMusic(channel: ChannelItem | null, deaf: boolean, output = "") {
  const room = channel?.id;
  const [summaries, setSummaries] = useState<Record<string, MusicSummary>>({});
  const [clock, setClock] = useState<Clock>();
  const latest = useRef<Clock | undefined>(undefined);
  const active = clock?.state.room === room ? clock : undefined;
  const state = active?.state;
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<AudioStatus>("ready");
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(40);
  const [muted, setMuted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const epoch = useRef(0);

  useEffect(() => {
    const saved = localStorage.getItem("siq.music.volume");
    if (saved && Number(saved) >= 0 && Number(saved) <= 100) setVolume(Number(saved));
    setMuted(localStorage.getItem("siq.music.muted") === "true");
  }, []);
  function changeVolume(v: number) {
    localStorage.setItem("siq.music.volume", String(v));
    setVolume(v);
    if (v > 0) mute(false);
  }
  function mute(value: boolean) {
    localStorage.setItem("siq.music.muted", String(value));
    setMuted(value);
  }

  const sync = useCallback(
    async (command?: MusicCommand) => {
      if (!room || (command && pending.current)) return false;
      const current = latest.current?.state;
      const generation = epoch.current;
      if (command) {
        if (!current || current.room !== room) return false;
        pending.current = true;
        setBusy(true);
      }
      const start = Date.now();
      try {
        const loaded = current?.sources.length ? current.current?.key : "";
        const response = await apiFetch(
          "/api/music/session?channel=" + room + "&loaded=" + (loaded || ""),
          {
            cache: "no-store",
            signal: AbortSignal.timeout(18000),
            ...(command
              ? {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ revision: current!.revision, command }),
                }
              : {}),
          },
        );
        const data = await response.json();
        if (epoch.current !== generation) return false;
        if (!response.ok) {
          if (response.status === 401 || (response.status === 403 && !command)) {
            latest.current = undefined;
            setClock(undefined);
          }
          if (response.status === 409)
            window.dispatchEvent(new CustomEvent("siq:music-sync", { detail: room }));
          throw new Error(data.error || "Music sync failed.");
        }
        const next: MusicSnapshot = data;
        const prev = latest.current?.state;
        if (next.room !== room || (prev && next.revision < prev.revision)) return false;
        if (loaded && loaded === next.current?.key && current) next.sources = current.sources;
        if (!next.current && prev?.current) setDuration(0);
        // serverTime is stamped after catalog retrieval, so exclude slow upstream work from the estimate.
        const now = Date.now();
        const value = { state: next, delta: next.serverTime - now + Math.min(200, (now - start) / 2) };
        latest.current = value;
        setClock(value);
        setError("");
        return true;
      } catch (err) {
        if (generation === epoch.current)
          setError(err instanceof Error ? err.message : "Music sync failed.");
        return false;
      } finally {
        if (command && generation === epoch.current) {
          pending.current = false;
          setBusy(false);
        }
      }
    },
    [room],
  );

  useEffect(() => {
    latest.current = undefined;
    pending.current = false;
    setBusy(false);
    setError("");
    setClock(undefined);
    setStatus("ready");
    if (!room) return;
    const currentEpoch = epoch.current;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = (e: Event) => {
      if (e instanceof CustomEvent && e.detail !== room) return;
      clearTimeout(timer);
      timer = setTimeout(() => void sync(), 100);
    };
    void sync();
    const poll = setInterval(() => {
      if (latest.current?.state.current || !latest.current) void sync();
    }, 15000);
    window.addEventListener("siq:music-sync", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      epoch.current = currentEpoch + 1;
      clearInterval(poll);
      clearTimeout(timer);
      window.removeEventListener("siq:music-sync", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [room, sync]);

  const announced = channel ? summaries[channel.slug]?.revision : undefined;
  const received = state?.revision;
  useEffect(() => {
    if (announced !== undefined && received !== undefined && announced > received) void sync();
  }, [announced, received, sync]);

  const getTime = useCallback(() => {
    const c = latest.current;
    return c ? position(c.state, Date.now() + c.delta) : 0;
  }, []);

  const key = state?.current?.key;
  const paused = state?.paused;
  const sources = state?.sources;
  const src = sources?.[attempt];
  useEffect(() => {
    setAttempt(0);
    setDuration(0);
  }, [key]);
  useEffect(() => {
    if (!key || paused) {
      setStatus("ready");
      return;
    }
    if (!src) {
      setStatus("failed");
      return;
    }
    const el = new Audio();
    el.volume = 0;
    audio.current = el;
    setStatus("loading");
    const readDuration = () => {
      if (Number.isFinite(el.duration)) setDuration(el.duration);
    };
    el.addEventListener("durationchange", readDuration);
    const disconnect = connectStream(el, src, {
      position: getTime(),
      loading: (on) => setStatus(on ? "loading" : "ready"),
      reconnecting: (on) => {
        if (on) setStatus("loading");
      },
      blocked: () => setStatus("blocked"),
      unavailable: () => setAttempt((a) => a + 1),
    });
    return () => {
      disconnect();
      audio.current = null;
      el.removeEventListener("durationchange", readDuration);
      el.pause();
      el.removeAttribute("src");
      el.load();
    };
  }, [key, src, getTime, paused]);

  useEffect(() => {
    if (!audio.current) return;
    audio.current.muted = deaf || muted;
    audio.current.volume = volume / 100;
  }, [volume, muted, deaf, key, src, paused]);

  useEffect(() => {
    const el = audio.current;
    if (el?.setSinkId) void el.setSinkId(output).catch(() => undefined);
  }, [output, key, src, paused]);

  useEffect(() => {
    if (!key || paused) return;
    let lastEnd = 0;
    function align() {
      const info = latest.current?.state;
      if (!info?.current || info.current.key !== key || info.paused) return;
      const el = audio.current;
      const target = getTime();
      const total = info.current.duration;
      if ((total && target >= total) || (!total && info.manage && el?.ended)) {
        if (Date.now() - lastEnd > 4000) {
          lastEnd = Date.now();
          void sync({ action: "ended" });
        }
        return;
      }
      if (!el || el.readyState < 1 || el.ended || el.seeking) return;
      if (Math.abs(el.currentTime - target) > 0.7) {
        if (el.seekable.length) {
          try {
            el.currentTime = target;
          } catch {
            /* range may still be loading */
          }
        } else if (el.readyState >= 3 && Math.abs(el.currentTime - target) > 2) {
          // A non-seekable fallback cannot catch up with a room already in progress.
          setAttempt((a) => a + 1);
        }
      }
    }
    align();
    const tick = setInterval(align, 500);
    return () => clearInterval(tick);
  }, [key, paused, sync, getTime, state?.since, state?.offset]);

  function retry() {
    if (status === "blocked" && audio.current) {
      audio.current
        .play()
        .then(() => setStatus("ready"))
        .catch(() => setStatus("blocked"));
    } else {
      setAttempt(0);
      void sync();
    }
  }

  return {
    channel,
    summaries,
    setSummaries,
    state,
    busy,
    sync,
    getTime,
    duration,
    muted,
    mute,
    volume,
    changeVolume,
    error,
    status,
    retry,
    deaf,
  };
}
