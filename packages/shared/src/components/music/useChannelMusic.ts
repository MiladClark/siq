"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import type { ChannelItem } from "../../lib/types";
import {
  initialMusic,
  musicDeadline,
  position,
  transition,
  type Entry,
  type MusicCommand,
  type MusicSnapshot,
  type MusicSummary,
  type Song,
} from "../../lib/channel-music";
import { connectStream } from "./siqotify/stream";

export type Music = ReturnType<typeof useChannelMusic>;
export type MusicMode = "solo" | "channel";
type Clock = { state: MusicSnapshot; delta: number };
type AudioStatus = "loading" | "ready" | "blocked" | "failed";

function createSoloSnapshot(): MusicSnapshot {
  return {
    ...initialMusic(),
    revision: 0,
    room: "solo",
    serverTime: Date.now(),
    manage: true,
    sources: [],
  };
}

export function useChannelMusic(channel: ChannelItem | null, deaf: boolean, output = "", enabled = true) {
  const room = channel?.id;
  const [mode, setModeState] = useState<MusicMode>("solo");
  const modeRef = useRef<MusicMode>("solo");
  modeRef.current = mode;

  const [summaries, setSummaries] = useState<Record<string, MusicSummary>>({});
  const [clock, setClock] = useState<Clock>();
  const latest = useRef<Clock | undefined>(undefined);
  const activeChannelClock = clock?.state.room === room ? clock : undefined;
  const channelState = activeChannelClock?.state;

  const [soloState, setSoloState] = useState<MusicSnapshot>(() => createSoloSnapshot());
  const soloRef = useRef<MusicSnapshot>(soloState);
  soloRef.current = soloState;

  const [channelBusy, setChannelBusy] = useState(false);
  const [soloBusy, setSoloBusy] = useState(false);
  const pending = useRef(false);
  const soloPending = useRef(false);

  const [channelError, setChannelError] = useState("");
  const [soloError, setSoloError] = useState("");
  const [status, setStatus] = useState<AudioStatus>("ready");
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(50);
  const [muted, setMuted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const epoch = useRef(0);
  const soloFetchSeq = useRef(0);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const deafRef = useRef(deaf);
  deafRef.current = deaf;

  const state = !enabled ? undefined : mode === "solo" ? soloState : channelState;
  const busy = mode === "solo" ? soloBusy || channelBusy : channelBusy;
  const error = mode === "solo" ? soloError : channelError;

  useEffect(() => {
    const saved = localStorage.getItem("siq.music.volume");
    if (saved !== null && Number.isFinite(Number(saved)) && Number(saved) >= 0 && Number(saved) <= 100) {
      setVolume(Number(saved));
    }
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

  const updateSolo = useCallback((next: MusicSnapshot) => {
    soloRef.current = next;
    setSoloState(next);
  }, []);

  const soloEpoch = useRef(0);
  useEffect(() => {
    if (enabled) return;
    soloEpoch.current++;
    soloFetchSeq.current++;
    soloPending.current = false;
    setSoloBusy(false);
    setSoloError("");
    updateSolo(createSoloSnapshot());
  }, [enabled, updateSolo]);

  const fetchSoloStream = useCallback(async (trackId: number) => {
    const response = await apiFetch("/api/music/catalog?stream=" + trackId, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const data = (await response.json().catch(() => ({}))) as {
      song?: Song;
      sources?: string[];
      error?: string;
    };
    if (!response.ok || !data.song || !Array.isArray(data.sources) || !data.sources.length) {
      throw new Error(data.error || "This song has no playable stream.");
    }
    return { song: data.song, sources: data.sources };
  }, []);

  const loadSoloSourcesForKey = useCallback(
    async (trackId: number, trackKey: string) => {
      const seq = ++soloFetchSeq.current;
      try {
        const result = await fetchSoloStream(trackId);
        if (soloFetchSeq.current !== seq) return;
        const cur = soloRef.current;
        if (cur.current?.key !== trackKey) return;
        updateSolo({
          ...cur,
          serverTime: Date.now(),
          sources: result.sources,
        });
        setSoloError("");
      } catch (err) {
        if (soloFetchSeq.current !== seq) return;
        setSoloError(err instanceof Error ? err.message : "Could not load song stream.");
        setStatus("failed");
      }
    },
    [fetchSoloStream, updateSolo],
  );

  const syncChannel = useCallback(
    async (command?: MusicCommand) => {
      if (!room || (command && pending.current)) return false;
      const current = latest.current?.state;
      const generation = epoch.current;
      if (command) {
        if (!current || current.room !== room) return false;
        pending.current = true;
        setChannelBusy(true);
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
        if (!next.current && prev?.current && modeRef.current === "channel") setDuration(0);
        // serverTime is stamped after catalog retrieval, so exclude slow upstream work from the estimate.
        const now = Date.now();
        const value = { state: next, delta: next.serverTime - now + Math.min(200, (now - start) / 2) };
        latest.current = value;
        setClock(value);
        setChannelError("");
        return true;
      } catch (err) {
        if (generation === epoch.current)
          setChannelError(err instanceof Error ? err.message : "Music sync failed.");
        return false;
      } finally {
        if (command && generation === epoch.current) {
          pending.current = false;
          setChannelBusy(false);
        }
      }
    },
    [room],
  );

  const syncSolo = useCallback(
    async (command?: MusicCommand) => {
      if (!command) return true;
      if (!enabled || soloPending.current) return false;
      const generation = soloEpoch.current;
      soloPending.current = true;
      setSoloBusy(true);
      try {
        const prev = soloRef.current;
        let entry: Entry | undefined;
        let fetchedSources: string[] | undefined;

        if ("track" in command) {
          const res = await fetchSoloStream(command.track);
          if (generation !== soloEpoch.current) return false;
          entry = { ...res.song, by: "You", key: crypto.randomUUID() };
          fetchedSources = res.sources;
        }

        const now = Date.now();
        const nextCore = transition(prev, command, {
          now,
          user: "solo",
          solo: true,
          manage: true,
          entry,
        });

        const sameTrack = nextCore.current?.key === prev.current?.key;
        const startedNewFetched =
          Boolean(entry && fetchedSources && nextCore.current?.key === entry.key);
        const nextSources = !nextCore.current
          ? []
          : startedNewFetched
            ? fetchedSources!
            : sameTrack
              ? prev.sources
              : [];

        if (!nextCore.current && prev.current) setDuration(0);

        const nextSnap: MusicSnapshot = {
          ...nextCore,
          revision: prev.revision + 1,
          room: "solo",
          serverTime: now,
          manage: true,
          sources: nextSources,
        };
        updateSolo(nextSnap);
        setSoloError("");

        if (nextCore.current && !nextCore.paused && !nextSources.length && (!sameTrack || command.action === "resume")) {
          void loadSoloSourcesForKey(nextCore.current.id, nextCore.current.key);
        }
        return true;
      } catch (err) {
        if (generation === soloEpoch.current) setSoloError(err instanceof Error ? err.message : "Playback error.");
        return false;
      } finally {
        if (generation === soloEpoch.current) {
          soloPending.current = false;
          setSoloBusy(false);
        }
      }
    },
    [enabled, fetchSoloStream, loadSoloSourcesForKey, updateSolo],
  );

  const sync = useCallback(
    async (command?: MusicCommand) => {
      if (modeRef.current === "solo") {
        return syncSolo(command);
      }
      return syncChannel(command);
    },
    [syncChannel, syncSolo],
  );

  const setMode = useCallback(
    (next: MusicMode) => {
      if (modeRef.current === next) return;
      if (next === "channel" && !room) return;
      if (next === "channel" && soloRef.current.current && !soloRef.current.paused) {
        void syncSolo({ action: "pause" });
      }
      setModeState(next);
      modeRef.current = next;
      setAttempt(0);
      setDuration(0);
      setStatus("ready");
      if (next === "channel") {
        void syncChannel();
      }
    },
    [room, syncChannel, syncSolo],
  );

  const portToChannel = useCallback(async () => {
    if (!room || pending.current || soloPending.current) return false;
    const solo = soloRef.current;
    if (latest.current?.state.room !== room && !(await syncChannel())) return false;
    if (modeRef.current !== "solo" || solo !== soloRef.current) return false;
    if (solo.current && !solo.finished) {
      // A port is a move. Never replace a live queue or leave a second, resumable copy.
      soloPending.current = true;
      const ok = await syncChannel({ action: "port", track: solo.current.id, seconds: position(solo, Date.now()) });
      soloPending.current = false;
      if (!ok) {
        setSoloError("Could not move playback. Check the channel and try again.");
        return false;
      }
      ++soloFetchSeq.current;
      // Keep unported personal queue entries private, paused until the user resumes Solo.
      const [first, ...rest] = solo.queue;
      updateSolo({ ...createSoloSnapshot(), history: solo.history, current: first ?? null,
        paused: Boolean(first), owner: first ? "solo" : "", queue: rest });
    }
    setSoloError("");
    setModeState("channel");
    modeRef.current = "channel";
    setAttempt(0);
    setDuration(0);
    setStatus("ready");
    return true;
  }, [room, syncChannel, updateSolo]);

  const disconnect = useCallback(async (target: MusicMode) => {
    if (target === "solo") return syncSolo({ action: "stop" });
    const current = latest.current?.state;
    if (!current?.current || !(current.manage || current.canDisconnect)) return false;
    return syncChannel({ action: "stop" });
  }, [syncChannel, syncSolo]);

  // Follow the voice channel on join unless a personal session is already in use.
  useEffect(() => {
    if (room && !soloRef.current.current && !soloPending.current) {
      setModeState("channel");
      modeRef.current = "channel";
    } else if (!room && modeRef.current === "channel") {
      setModeState("solo");
      modeRef.current = "solo";
      setAttempt(0);
      setDuration(0);
      setStatus("ready");
    }
  }, [room]);

  // Background channel session sync (keeps ChannelNowPlaying and channel handoff fresh).
  useEffect(() => {
    latest.current = undefined;
    pending.current = false;
    setChannelBusy(false);
    setChannelError("");
    setClock(undefined);
    if (!room) return;
    const currentEpoch = epoch.current;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = (e: Event) => {
      if (e instanceof CustomEvent && e.detail !== room) return;
      clearTimeout(timer);
      timer = setTimeout(() => void syncChannel(), 100);
    };
    void syncChannel();
    const poll = setInterval(() => {
      if (latest.current?.state.current || !latest.current) void syncChannel();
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
  }, [room, syncChannel]);

  // The server owns the deadline. No new track is stopped by a stale client timer.
  const deadline = channelState && musicDeadline(channelState);
  const delta = activeChannelClock?.delta;
  useEffect(() => {
    if (deadline === undefined || delta === undefined) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const delay = Math.max(0, deadline - Date.now() - delta) + 100;
      timer = delay > 2_000_000_000
        ? setTimeout(schedule, 2_000_000_000)
        : setTimeout(() => void syncChannel(), delay);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [deadline, delta, syncChannel]);

  const announced = channel ? summaries[channel.slug]?.revision : undefined;
  const received = channelState?.revision;
  useEffect(() => {
    if (announced !== undefined && received !== undefined && announced > received)
      void syncChannel();
  }, [announced, received, syncChannel]);

  const getTime = useCallback(() => {
    if (modeRef.current === "solo") {
      return position(soloRef.current, Date.now());
    }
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
  }, [key, mode]);

  useEffect(() => {
    if (!key || paused) {
      setStatus("ready");
      return;
    }
    if (!src) {
      setStatus(mode === "solo" && !soloError ? "loading" : "failed");
      return;
    }
    const el = new Audio();
    // Apply the real target volume immediately so ported/new tracks are never stuck silent.
    el.muted = deafRef.current || mutedRef.current;
    el.volume = Math.max(0, Math.min(1, volumeRef.current / 100));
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
  }, [key, src, getTime, paused, mode, soloError]);

  useEffect(() => {
    if (!audio.current) return;
    audio.current.muted = deaf || muted;
    audio.current.volume = volume / 100;
  }, [volume, muted, deaf, key, src, paused, mode]);

  useEffect(() => {
    const el = audio.current;
    // Skip raw Windows WASAPI endpoint IDs which HTMLAudioElement.setSinkId cannot consume.
    if (!el?.setSinkId || !output || output.startsWith("{0.0.0.")) return;
    void el.setSinkId(output).catch(() => undefined);
  }, [output, key, src, paused, mode]);

  useEffect(() => {
    if (!key || paused) return;
    let lastEnd = 0;
    function align() {
      const isSolo = modeRef.current === "solo";
      const info = isSolo ? soloRef.current : latest.current?.state;
      if (!info?.current || info.current.key !== key || info.paused) return;
      const el = audio.current;
      const target = getTime();
      const total = info.current.duration;
      if ((total && target >= total) || (!total && info.manage && el?.ended)) {
        if (Date.now() - lastEnd > 4000) {
          lastEnd = Date.now();
          if (isSolo) void syncSolo({ action: "ended" });
          else void syncChannel({ action: "ended" });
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
          setAttempt((a) => a + 1);
        }
      }
    }
    align();
    const tick = setInterval(align, 500);
    return () => clearInterval(tick);
  }, [key, paused, syncChannel, syncSolo, getTime, state?.since, state?.offset, mode]);

  // A broken stream on the host must not leave an immortal playing widget.
  useEffect(() => {
    if (mode !== "channel" || !key || paused || !channelState?.manage || channelBusy || status !== "failed") return;
    const timer = setTimeout(() => void syncChannel({ action: "pause" }), 1500);
    return () => clearTimeout(timer);
  }, [mode, key, paused, channelState?.manage, channelBusy, status, syncChannel]);

  function retry() {
    if (status === "blocked" && audio.current) {
      audio.current
        .play()
        .then(() => setStatus("ready"))
        .catch(() => setStatus("blocked"));
    } else if (modeRef.current === "solo") {
      setAttempt(0);
      setSoloError("");
      const cur = soloRef.current.current;
      if (cur) void loadSoloSourcesForKey(cur.id, cur.key);
    } else {
      setAttempt(0);
      void syncChannel();
    }
  }

  return {
    channel,
    mode,
    setMode,
    portToChannel,
    disconnect,
    channelBusy,
    summaries,
    setSummaries,
    state,
    channelState,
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
