"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import {
  ArrowDown,
  ArrowUp,
  ArrowLeft,
  Check,
  Headphones,
  Heart,
  ListMusic,
  Music2,
  Pause,
  PhoneOff,
  Play,
  Plus,
  Radio,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { useContextMenu, type ContextMenuEntry } from "@siq/shared/components/ui/ContextMenu";
import type { ChannelItem } from "../../lib/types";
import type { Catalog, MusicCommand, Song } from "../../lib/channel-music";
import type { Music } from "./useChannelMusic";
import { TrackCard } from "./TrackCard";
import VdPlayerBar from "./siqotify/kit/vd-player-bar";
import VdTopBar from "./siqotify/kit/vd-top-bar";
import KitCover from "./siqotify/kit/kit-cover";
import { looks } from "./siqotify/looks";
import "./music.css";

const theme = looks(true);
function Mark() {
  return <span className="sqm-mark" aria-hidden="true" />;
}
function Equalizer() {
  return (
    <span className="sqm-eq" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export function MusicButton({
  open,
  toggle,
  playing,
}: {
  open: boolean;
  toggle: () => void;
  playing: boolean;
}) {
  return (
    <button
      type="button"
      aria-label="Siqotify"
      title="Siqotify"
      aria-pressed={open}
      aria-controls="siq-music"
      onClick={toggle}
      className="siq-icon-btn sqm-toggle"
    >
      <Mark />
      {playing && <Equalizer />}
    </button>
  );
}

function Art({ src }: { src: string }) {
  return (
    <span className="sqm-art">
      <KitCover src={src}>
        <Music2 size={17} />
      </KitCover>
    </span>
  );
}

function openMusicVolumeMenu(
  openMenu: ReturnType<typeof useContextMenu>["openMenu"],
  event: React.MouseEvent,
  music: Music,
  label: string,
  onOpen?: () => void,
  target: Music["mode"] | null = music.mode,
) {
  const entries: ContextMenuEntry[] = [
    { type: "header", id: "sq-hdr", label },
    ...(onOpen
      ? [
          {
            type: "item" as const,
            id: "sq-open",
            label: "Open Siqotify",
            icon: <Music2 className="h-3.5 w-3.5" />,
            onSelect: onOpen,
          },
          { type: "divider" as const, id: "sq-div" },
        ]
      : []),
    {
      type: "slider",
      id: "sq-vol",
      label: "Player Volume",
      value: music.muted ? 0 : music.volume / 100,
      min: 0,
      max: 1,
      step: 0.02,
      onChange: (next) => {
        const pct = Math.round(Math.max(0, Math.min(1, next)) * 100);
        music.changeVolume(pct);
        if (pct === 0) music.mute(true);
      },
    },
    {
      type: "item",
      id: "sq-mute",
      label: music.muted ? "Unmute for me" : "Mute for me",
      icon: music.muted ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />,
      onSelect: () => music.mute(!music.muted),
    },
  ];
  const session = target === "channel" ? music.channelState : music.state;
  if (target && session?.current && (session.manage || session.canDisconnect)) {
    entries.push({ type: "divider", id: "sq-exit-divider" }, {
      type: "item", id: "sq-disconnect", label: "Disconnect Siqotify", danger: true,
      icon: <PhoneOff size={15} />,
      disabled: target === "channel" ? music.channelBusy : music.busy,
      onSelect: () => { void music.disconnect(target); },
    });
  }
  openMenu(event, entries);
}

export function MusicDock({ music, open }: { music: Music; open: () => void }) {
  const { openMenu } = useContextMenu();
  const { state, duration, getTime } = music;
  const song = state?.current;
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!song) return;
    const tick = () => setElapsed(getTime());
    tick();
    if (state?.paused) return;
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [getTime, song, state?.paused, state?.offset]);
  if (!song || !state) return null;
  const total = song.duration || duration;
  return (
    <div
      className="sqm-row sqm-skin studioMusic"
      onContextMenu={(e) => openMusicVolumeMenu(openMenu, e, music, song.title || "Siqotify", open)}
    >
      <button type="button" className="sqm-item" onClick={open} title={song.title + " · " + song.artist + " (Right-click for controls)"}>
        <Art src={song.cover} />
        <span>
          <b dir="auto">{song.title}</b>
          <small>Siqotify · {music.mode === "solo" ? "Solo" : "Channel"}</small>
        </span>
      </button>
      {state.manage && (
        <button type="button" disabled={music.busy} aria-label={state.paused ? "Resume music" : "Pause music"}
          onClick={() => void music.sync({ action: state.paused ? "resume" : "pause" })}>
          {state.paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
      )}
      {total > 0 && <progress aria-label="Track progress" value={elapsed} max={total} />}
    </div>
  );
}

export function ChannelNowPlaying({
  music: m,
  channel,
  open,
}: {
  music: Music;
  channel: ChannelItem;
  open: () => void;
}) {
  const { openMenu } = useContextMenu();
  const here = channel.id === m.channel?.id;
  const info = (here && m.channelState) || m.summaries[channel.slug];
  const song = info?.current;
  if (!song) return null;
  return (
    <div
      className="sqm-row sqm-skin sqm-channel-widget"
      onContextMenu={(e) => openMusicVolumeMenu(openMenu, e, m, `Siqotify · #${channel.name}`, open, here ? "channel" : null)}
    >
      <button
        type="button"
        onClick={open}
        className="sqm-item"
        title={song.title + " · " + song.artist + " (Right-click for controls)"}
      >
        <Art src={song.cover} />
        <span>
          <b dir="auto">{song.title}</b>
          <small dir="auto">{song.artist}</small>
        </span>
        {info.paused ? <Pause size={13} aria-label="Paused" /> : <Equalizer />}
      </button>
    </div>
  );
}

type View = "Playing" | "Queue" | "Playlists" | "History" | "Favorites" | "Lyrics";
type Artist = Catalog["artists"][number];
interface UserMusicProfile {
  userId: string;
  externalId: string;
  remoteUserId: string | null;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  syncedAt: string | null;
}
interface UserPlaylist {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  tracks: Song[];
}
type PanelProps = {
  music: Music;
  open: boolean;
  close: () => void;
  preview?: ChannelItem;
  join: (ch: ChannelItem) => void;
  userId: string;
};

function Icon({
  name,
  children,
  run,
  disabled,
}: {
  name: string;
  children: ReactNode;
  run: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" title={name} aria-label={name} disabled={disabled} onClick={run}>
      {children}
    </button>
  );
}

export function MusicPanel({ music: m, open, close, preview, join, userId }: PanelProps) {
  const { openMenu } = useContextMenu();
  const [view, setView] = useState<View>("Playing");
  const [query, setQuery] = useState("");
  const [artist, setArtist] = useState<Artist>();
  const [results, setResults] = useState<Catalog>();
  const [lyrics, setLyrics] = useState("");
  const [problem, setProblem] = useState(false);
  const [retry, refresh] = useState(0);
  const [removed, setRemoved] = useState<Song>();
  const [favorites, setFavorites] = useState<Song[]>([]);
  const [added, setAdded] = useState<number>();
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserMusicProfile | null>(null);
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([]);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState("");
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [playlistPickerSong, setPlaylistPickerSong] = useState<Song | null>(null);
  const [playlistMsg, setPlaylistMsg] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const seek = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const savedKey = "siq.music.favorites." + userId;
  const outside = preview && preview.id !== m.channel?.id ? preview : undefined;
  const state = outside ? undefined : m.state;
  const current = state?.current;
  const searching = Boolean(query.trim() || artist);
  const full = !searching && view === "Playing";
  const locked = !state?.manage || m.busy;
  const run = (cmd: MusicCommand) => void m.sync(cmd);
  const searchArtist = (song: Song) => setArtist({ id: song.artistId, name: song.artist, image: "" });
  const target = artist
    ? "artist=" + artist.id
    : query.trim()
      ? "q=" + encodeURIComponent(query.trim())
      : view === "Lyrics" && current
        ? "lyrics=" + current.id
        : "";
  const favorite = (song: Song) => favorites.some((f) => f.id === song.id);
  function save(song: Song) {
    const { id, title, artist, artistId, cover, duration } = song;
    const list = favorite(song)
      ? favorites.filter((f) => f.id !== id)
      : [{ id, title, artist, artistId, cover, duration }, ...favorites].slice(0, 200);
    setFavorites(list);
    localStorage.setItem(savedKey, JSON.stringify(list));
  }
  function show(next: View) {
    setArtist(undefined);
    setQuery("");
    setView(next);
  }
  useEffect(() => {
    // A channel widget can be clicked while this panel is already showing a search.
    if (preview) show("Playing");
  }, [preview]);
  useEffect(() => {
    try {
      setFavorites(JSON.parse(localStorage.getItem(savedKey) || "[]"));
    } catch {
      setFavorites([]);
    }
  }, [savedKey]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void apiFetch("/api/music/profile")
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          profile?: UserMusicProfile | null;
          playlists?: UserPlaylist[];
        };
        if (!active) return;
        if (data.profile) setProfile(data.profile);
        if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);
  useEffect(() => {
    if (!playlistMsg) return;
    const t = setTimeout(() => setPlaylistMsg(null), 2200);
    return () => clearTimeout(t);
  }, [playlistMsg]);
  useEffect(() => {
    if (!open) return;
    root.current?.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open, close]);
  useEffect(() => {
    setRemoved(undefined);
    return () => clearTimeout(seek.current);
  }, [current?.key, open]);
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(undefined), 1700);
    return () => clearTimeout(timer);
  }, [added]);
  useEffect(() => {
    if (!queuedNotice) return;
    const timer = setTimeout(() => setQueuedNotice(null), 2600);
    return () => clearTimeout(timer);
  }, [queuedNotice]);
  useEffect(() => {
    setProblem(false);
    if (!target || !open) return;
    setResults(undefined);
    setLyrics("");
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const res = await apiFetch("/api/music/catalog?" + target, { signal: controller.signal });
          if (!res.ok) throw new Error();
          const data = await res.json();
          if (controller.signal.aborted) return;
          if (target.startsWith("lyrics")) setLyrics(data.lyrics || "No lyrics for this song.");
          else setResults(data);
        } catch {
          if (!controller.signal.aborted) setProblem(true);
        }
      },
      target.startsWith("q=") ? 280 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [target, open, retry]);

  const createPlaylist = async (title: string, initialSong?: Song) => {
    const clean = title.trim();
    if (!clean || playlistBusy) return;
    setPlaylistBusy(true);
    try {
      const res = await apiFetch("/api/music/playlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: clean,
          ...(initialSong
            ? {
                track: {
                  id: initialSong.id,
                  title: initialSong.title,
                  artist: initialSong.artist,
                  artistId: initialSong.artistId,
                  cover: initialSong.cover,
                  duration: initialSong.duration,
                },
              }
            : {}),
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { id?: string; playlists?: UserPlaylist[] };
      if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
      if (data.id) setActivePlaylistId(data.id);
      setNewPlaylistTitle("");
      setPlaylistPickerSong(null);
      setPlaylistMsg(initialSong ? `Saved to "${clean}"` : `Created "${clean}"`);
    } finally {
      setPlaylistBusy(false);
    }
  };
  const addTrackToPlaylist = async (playlistId: string, song: Song) => {
    if (playlistBusy) return;
    setPlaylistBusy(true);
    try {
      const res = await apiFetch("/api/music/playlists", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playlistId,
          action: "add",
          track: {
            id: song.id,
            title: song.title,
            artist: song.artist,
            artistId: song.artistId,
            cover: song.cover,
            duration: song.duration,
          },
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { playlists?: UserPlaylist[] };
      if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
      setPlaylistPickerSong(null);
      setPlaylistMsg("Added to playlist");
    } finally {
      setPlaylistBusy(false);
    }
  };
  const removeTrackFromPlaylist = async (playlistId: string, trackId: number) => {
    if (playlistBusy) return;
    setPlaylistBusy(true);
    try {
      const res = await apiFetch("/api/music/playlists", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playlistId, action: "remove", trackId }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { playlists?: UserPlaylist[] };
      if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
    } finally {
      setPlaylistBusy(false);
    }
  };
  const deletePlaylist = async (playlistId: string) => {
    if (playlistBusy) return;
    setPlaylistBusy(true);
    try {
      const res = await apiFetch("/api/music/playlists?id=" + encodeURIComponent(playlistId), {
        method: "DELETE",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { playlists?: UserPlaylist[] };
      if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
      if (activePlaylistId === playlistId) setActivePlaylistId(null);
    } finally {
      setPlaylistBusy(false);
    }
  };
  const batch = useRef(0);
  useEffect(() => () => { batch.current++; }, [state?.room]);
  const enqueuePlaylist = async (pl: UserPlaylist) => {
    if (!state || pl.tracks.length === 0) return;
    const request = ++batch.current;
    let count = 0;
    for (const s of pl.tracks) {
      if (request !== batch.current) return;
      if (!await m.sync({ action: "enqueue", track: s.id })) break;
      count++;
    }
    if (request !== batch.current) return;
    setPlaylistMsg(`Queued ${count} of ${pl.tracks.length} songs`);
    if (!current) show("Playing");
  };
  const enqueue = async (song: Song) => {
    const hadCurrent = Boolean(current && !state?.finished);
    if (await m.sync({ action: "enqueue", track: song.id })) {
      setAdded(song.id);
      if (!hadCurrent) {
        show("Playing");
      } else {
        setQueuedNotice(song.title);
      }
    }
  };
  function result(song: Song) {
    const name = current && !state?.finished
      ? "Add to queue"
      : m.mode === "solo"
        ? "Play solo"
        : "Play in " + (m.channel?.name ?? "voice");
    return (
      <div key={song.id} className="sqm-result">
        <button
          type="button"
          className="sqm-item"
          onClick={() => searchArtist(song)}
          title={"See songs by " + song.artist}
        >
          <Art src={song.cover} />
          <span>
            <b dir="auto">{song.title}</b>
            <small dir="auto">{song.artist}</small>
          </span>
        </button>
        <Icon
          name="Add to playlist"
          run={() => {
            setPlaylistPickerSong(song);
            show("Playlists");
          }}
        >
          <ListMusic size={15} />
        </Icon>
        <Icon
          name={favorite(song) ? "Remove from favorites" : "Save on this device"}
          run={() => save(song)}
        >
          <Heart size={15} fill={favorite(song) ? "currentColor" : "none"} />
        </Icon>
        {current && !state?.finished && state?.manage && (
          <Icon
            name={m.mode === "channel" ? "Play now in channel" : "Play now"}
            disabled={m.busy}
            run={() => run({ action: "play", track: song.id })}
          >
            <Play size={15} />
          </Icon>
        )}
        <Icon
          name={name}
          disabled={!state || m.busy || added === song.id}
          run={() => void enqueue(song)}
        >
          {added === song.id ? <Check size={18} /> : current ? <Plus size={18} /> : <Play size={17} />}
        </Icon>
      </div>
    );
  }
  const track = current && {
    ...current,
    seed: String(current.id),
    duration: current.duration || m.duration,
  };
  const controls = {
    track: track || undefined,
    appearance: theme.kit,
    playing: !state?.paused,
    shuffle: state?.shuffle,
    repeat: state?.repeat,
    onPlayingChange: (play: boolean) => run({ action: play ? "resume" : "pause" }),
    onNext: () => run({ action: "next" }),
    onPrev: () => run({ action: "previous" }),
    onRepeatChange: (mode: "one" | "off" | "all") => run({ action: "repeat", mode }),
    onShuffleChange: () => run({ action: "shuffle" }),
    onArtist: () => current && searchArtist(current),
    liked: current ? favorite(current) : false,
    onLikedChange: () => current && save(current),
  };
  const list = view === "Favorites" ? favorites : (state?.history ?? []);
  const tabs: View[] = ["Playing", "Queue", "Playlists", "History", "Favorites"];
  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) ?? null;
  const summary = outside && m.summaries[outside.slug];
  return (
    <motion.aside
      key="siq-music"
      ref={root}
      id="siq-music"
      aria-label="Siqotify"
      tabIndex={-1}
      data-open={open}
      initial={{ opacity: 0, x: 28 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 28 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="siq-members-rail sqm-panel sqm-skin"
      style={theme.vars}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement)?.closest("input, textarea")) return;
        openMusicVolumeMenu(openMenu, e, m, current ? `Siqotify · ${current.title}` : "Siqotify Player", undefined, outside ? null : m.mode);
      }}
    >
      <header className="sqm-head">
        <Mark />
        <strong>Siqotify</strong>
        <span dir="auto">{outside?.name ?? (m.mode === "channel" ? m.channel?.name : "Solo")}</span>
        <Icon name="Back to members" run={close}>
          <X size={18} />
        </Icon>
      </header>
      {!outside && <div className="sqm-mode-bar" role="group" aria-label="Playback mode">
        <span className="sqm-mode-badge">
          <span className="sqm-mode-dot" data-live={m.mode === "channel"} aria-hidden="true" />
          {m.mode === "channel" ? (
            <>
              <span>In</span>
              <small dir="auto">#{m.channel?.name ?? "voice"}</small>
            </>
          ) : (
            <>
              <span>Solo</span>
              <small>Only you hear this</small>
            </>
          )}
        </span>
        {m.mode === "channel" ? (
          <button
            type="button"
            className="sqm-port-btn"
            data-variant="ghost"
            onClick={() => m.setMode("solo")}
          >
            <Headphones size={12} aria-hidden="true" />
            Switch to Solo
          </button>
        ) : (
          <button
            type="button"
            className="sqm-port-btn"
            disabled={!m.channel || m.busy || m.channelBusy}
            title={m.channelState?.current && !m.channelState.finished ? "Listen without replacing the current queue" : m.channel ? `Port playback to #${m.channel.name}` : "Join a voice channel first"}
            onClick={() => m.channelState?.current && !m.channelState.finished ? m.setMode("channel") : void m.portToChannel()}
          >
            <Radio size={12} aria-hidden="true" />
            {m.channelState?.current && !m.channelState.finished ? "Listen to Channel" : "Port to Channel"}
          </button>
        )}
      </div>}
      <VdTopBar
        value={query}
        onChange={(value) => {
          setArtist(undefined);
          setQuery(value);
        }}
        shortcuts={false}
        appearance={theme.kit}
        dark
        placeholder="Search songs and artists"
      />
      {outside && (
        <button className="sqm-notice" type="button" onClick={() => join(outside)}>
          {summary?.current && (
            <span dir="auto">
              {summary.current.title} · {summary.current.artist}
            </span>
          )}
          Join {outside.name} to listen
        </button>
      )}
      {queuedNotice && (
        <div className="sqm-queued-pill" role="status">
          <Check size={13} aria-hidden="true" />
          <span dir="auto">Added to queue: <b>{queuedNotice}</b></span>
          <button type="button" onClick={() => { setQueuedNotice(null); show("Queue"); }}>
            View queue
          </button>
        </div>
      )}
      {!outside && (m.error || m.status === "failed" || m.status === "blocked") && (
        <button className="sqm-notice" role="status" type="button" onClick={m.retry}>
          {m.status === "blocked" ? "Enable sound" : (m.error || "Stream unavailable.") + " Retry"}
        </button>
      )}
      {searching ? (
        <div className="sqm-tools">
          <Icon name="Back" run={() => (artist ? setArtist(undefined) : show("Playing"))}>
            <ArrowLeft size={17} />
          </Icon>
          <b dir="auto">{artist?.name || "Search results"}</b>
        </div>
      ) : (
        <nav className="sqm-tabs" aria-label="Music views">
          {tabs.map((t) => (
            <button key={t} type="button" aria-pressed={view === t} onClick={() => show(t)}>
              {t}
            </button>
          ))}
        </nav>
      )}
      {removed && view === "Queue" && !searching && (
        <div className="sqm-tools" role="status">
          <span>Removed from queue</span>
          <button
            type="button"
            disabled={m.busy}
            onClick={async () => {
              if (await m.sync({ action: "enqueue", track: removed.id })) setRemoved(undefined);
            }}
          >
            Add back to end
          </button>
          <Icon name="Dismiss" run={() => setRemoved(undefined)}>
            <X size={14} />
          </Icon>
        </div>
      )}
      <div className="sqm-body" key={target || view}>
        {problem && target ? (
          <button type="button" className="sqm-notice" onClick={() => refresh((n) => n + 1)}>
            Catalog unavailable. Retry
          </button>
        ) : searching ? (
          !results ? (
            <p role="status">Searching…</p>
          ) : (
            <>
              {results.artists.map((a) => (
                <button
                  className="sqm-item sqm-artist"
                  key={a.id}
                  type="button"
                  onClick={() => setArtist(a)}
                >
                  <Art src={a.image} />
                  <span>
                    <b dir="auto">{a.name}</b>
                    <small>Artist</small>
                  </span>
                </button>
              ))}
              {results.tracks.map(result)}
              {!results.tracks.length && !results.artists.length && (
                <p>No matches. Try a different spelling.</p>
              )}
            </>
          )
        ) : view === "Queue" ? (
          state?.queue.length ? (
            <div className="sqm-queue-list">
              <div className="sqm-queue-meta">
                <span>Up next</span>
                <span className="sqm-queue-count">{state.queue.length}</span>
              </div>
              {state.queue.map((song, i) => (
                <div key={song.key} className="sqm-queue-row">
                  <span className="sqm-queue-num" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <button
                    type="button"
                    className="sqm-item"
                    disabled={locked}
                    title={locked ? "Only the host can reorder or skip" : "Play next"}
                    onClick={() => run({ action: "select", key: song.key })}
                  >
                    <Art src={song.cover} />
                    <span>
                      <b dir="auto">{song.title}</b>
                      <small dir="auto">
                        {song.artist} · {song.by}
                      </small>
                    </span>
                  </button>
                  {state.manage && (
                    <div className="sqm-queue-actions">
                      <Icon
                        name="Move up"
                        disabled={locked || i === 0}
                        run={() => run({ action: "up", key: song.key })}
                      >
                        <ArrowUp size={14} />
                      </Icon>
                      <Icon
                        name="Move down"
                        disabled={locked || i === state.queue.length - 1}
                        run={() => run({ action: "down", key: song.key })}
                      >
                        <ArrowDown size={14} />
                      </Icon>
                      <Icon
                        name="Remove from queue"
                        disabled={locked}
                        run={async () => {
                          if (await m.sync({ action: "remove", key: song.key })) setRemoved(song);
                        }}
                      >
                        <Trash2 size={14} />
                      </Icon>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="sqm-queue-empty">
              <ListMusic size={22} aria-hidden="true" />
              <b>Queue is empty</b>
              <p>Search for a song and tap + to add it to the list.</p>
            </div>
          )
        ) : view === "Playlists" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {profile && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "7px 10px",
                  borderRadius: 10,
                  background: "rgba(255,255,255,0.05)",
                  fontSize: 11.5,
                }}
              >
                <span style={{ opacity: 0.85 }} dir="auto">
                  <b>@{profile.username}</b> · auto-synced
                </span>
                <span style={{ fontSize: 10, opacity: 0.65 }}>
                  {profile.remoteUserId ? "Cloud" : "Siqord"}
                </span>
              </div>
            )}
            {playlistMsg && (
              <div className="sqm-notice" role="status">
                {playlistMsg}
              </div>
            )}
            {playlistPickerSong && (
              <div
                style={{
                  padding: "8px 10px",
                  borderRadius: 10,
                  background: "rgba(16,185,129,0.12)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  fontSize: 11.5,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span dir="auto" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    Save <b>{playlistPickerSong.title}</b>
                  </span>
                  <Icon name="Cancel" run={() => setPlaylistPickerSong(null)}>
                    <X size={14} />
                  </Icon>
                </div>
                {playlists.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        disabled={playlistBusy}
                        onClick={() => void addTrackToPlaylist(pl.id, playlistPickerSong)}
                        style={{
                          padding: "4px 8px",
                          borderRadius: 8,
                          background: "rgba(255,255,255,0.1)",
                          fontSize: 11,
                          cursor: "pointer",
                        }}
                      >
                        + {pl.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {activePlaylist ? (
              <>
                <div className="sqm-tools">
                  <Icon name="Back to playlists" run={() => setActivePlaylistId(null)}>
                    <ArrowLeft size={17} />
                  </Icon>
                  <b dir="auto" style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {activePlaylist.title}
                  </b>
                  {state && activePlaylist.tracks.length > 0 && (
                    <Icon name="Queue playlist" run={() => void enqueuePlaylist(activePlaylist)}>
                      <Play size={15} />
                    </Icon>
                  )}
                  <Icon name="Delete playlist" disabled={playlistBusy} run={() => void deletePlaylist(activePlaylist.id)}>
                    <Trash2 size={15} />
                  </Icon>
                </div>
                {activePlaylist.tracks.length === 0 ? (
                  <p>No songs yet. Search and click the playlist icon to save songs here.</p>
                ) : (
                  activePlaylist.tracks.map((song) => (
                    <div key={song.id} className="sqm-result">
                      <button
                        type="button"
                        className="sqm-item"
                        disabled={!state || m.busy}
                        onClick={() => void enqueue(song)}
                        title="Add to channel queue"
                      >
                        <Art src={song.cover} />
                        <span>
                          <b dir="auto">{song.title}</b>
                          <small dir="auto">{song.artist}</small>
                        </span>
                      </button>
                      <Icon
                        name="Remove from playlist"
                        disabled={playlistBusy}
                        run={() => void removeTrackFromPlaylist(activePlaylist.id, song.id)}
                      >
                        <Trash2 size={14} />
                      </Icon>
                    </div>
                  ))
                )}
              </>
            ) : (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void createPlaylist(newPlaylistTitle, playlistPickerSong ?? undefined);
                  }}
                  style={{ display: "flex", gap: 6 }}
                >
                  <input
                    type="text"
                    value={newPlaylistTitle}
                    onChange={(e) => setNewPlaylistTitle(e.target.value)}
                    placeholder={playlistPickerSong ? "New playlist & save song…" : "New playlist name…"}
                    maxLength={80}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: "6px 10px",
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.07)",
                      fontSize: 12,
                      color: "inherit",
                      outline: "none",
                    }}
                  />
                  <button
                    type="submit"
                    disabled={playlistBusy || !newPlaylistTitle.trim()}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 8,
                      background: "rgba(16,185,129,0.22)",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      opacity: playlistBusy || !newPlaylistTitle.trim() ? 0.5 : 1,
                    }}
                  >
                    <Plus size={15} />
                  </button>
                </form>
                {playlists.length === 0 ? (
                  <p>Create your first playlist. It saves automatically to your Siqord account.</p>
                ) : (
                  playlists.map((pl) => (
                    <div key={pl.id} className="sqm-result">
                      <button
                        type="button"
                        className="sqm-item"
                        onClick={() => setActivePlaylistId(pl.id)}
                      >
                        <Art src={pl.tracks[0]?.cover || ""} />
                        <span>
                          <b dir="auto">{pl.title}</b>
                          <small>
                            {pl.tracks.length} song{pl.tracks.length === 1 ? "" : "s"}
                          </small>
                        </span>
                      </button>
                      {state && pl.tracks.length > 0 && (
                        <Icon name="Queue playlist" run={() => void enqueuePlaylist(pl)}>
                          <Play size={15} />
                        </Icon>
                      )}
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        ) : view === "History" || view === "Favorites" ? (
          list.length ? (
            list.map((song, i) => <div key={i}>{result(song)}</div>)
          ) : (
            <p>
              {view === "History"
                ? "No songs played in this channel yet."
                : "Tap a heart to save a song on this device."}
            </p>
          )
        ) : view === "Lyrics" && current ? (
          <p className="sqm-lyrics" dir="auto">
            {lyrics || "Loading lyrics…"}
          </p>
        ) : outside ? null : current && state ? (
          <div className="sqm-now">
            <TrackCard title={current.title} artist={current.artist} by={current.by}
              cover={current.cover} liked={favorite(current)} onLike={() => save(current)}
              onArtist={() => searchArtist(current)} />
            {state.queue.length > 0 && (
              <section className="sqm-upcoming">
                <button type="button" className="sqm-next-title" onClick={() => show("Queue")}>
                  <span>Up next</span>
                  <span className="sqm-queue-count">{state.queue.length}</span>
                </button>
                <div className="sqm-queue-list">
                  {state.queue.slice(0, 4).map((song, idx) => (
                    <button
                      key={song.key}
                      className="sqm-queue-row sqm-upcoming-row"
                      type="button"
                      onClick={() => locked ? show("Queue") : run({ action: "select", key: song.key })}
                    >
                      <span className="sqm-queue-num" aria-hidden="true">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <Art src={song.cover} />
                      <span className="sqm-upcoming-meta">
                        <b dir="auto">{song.title}</b>
                        <small dir="auto">{song.artist}</small>
                      </span>
                      <small className="sqm-upcoming-by" dir="auto">{song.by}</small>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="sqm-empty">
            <TrackCard title="Siqotify" artist={m.mode === "channel" ? m.channel?.name : "Solo"}/>
            <strong>{m.mode === "channel" ? "Play music together" : "Listen solo"}</strong>
            <p>
              {m.mode === "channel"
                ? "Search for a song or artist to queue for this channel."
                : "Search a song to play for yourself, or port it to a voice channel anytime."}
            </p>
          </div>
        )}
      </div>
      {state && track && current && (
        <>
          <VdPlayerBar
            {...controls}
            key={current.key}
            className={full ? "sqm-full" : "sqm-mini"}
            transportLocked={locked}
            hideVolume
            current={state.offset}
            getTime={m.getTime}
            loading={m.status === "loading"}
            onOpen={() => show("Playing")}
            onSeek={(seconds) => {
              clearTimeout(seek.current);
              seek.current = setTimeout(() => run({ action: "seek", seconds }), 180);
            }}
            onQueueChange={() => show(view === "Queue" ? "Playing" : "Queue")}
            queueOpen={view === "Queue"}
            onLyricsChange={(v) => show(v ? "Lyrics" : "Playing")}
            lyricsOpen={view === "Lyrics"}
          />
          <div className="sqm-tools">
            <Icon name="Open queue" run={() => show("Queue")}>
              <ListMusic size={16} />
            </Icon>
            <span>{state.queue.length} up next</span>
            <button type="button" onClick={() => show(view === "Lyrics" ? "Playing" : "Lyrics")}>
              Lyrics
            </button>
            {(state.manage || state.canDisconnect) && (
              <button type="button" className="sqm-disconnect" disabled={m.busy}
                aria-label="Disconnect Siqotify" title="Disconnect Siqotify and clear queue"
                onClick={() => { batch.current++; clearTimeout(seek.current); void m.disconnect(m.mode); }}>
                <PhoneOff size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </>
      )}
    </motion.aside>
  );
}
