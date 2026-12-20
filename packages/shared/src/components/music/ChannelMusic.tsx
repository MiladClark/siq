"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowLeft,
  Check,
  Heart,
  ListMusic,
  Music2,
  Pause,
  Play,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import type { ChannelItem } from "../../lib/types";
import type { Catalog, MusicCommand, Song } from "../../lib/channel-music";
import type { Music } from "./useChannelMusic";
import VdNowPlaying from "./siqotify/kit/vd-now-playing";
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
      className="siq-icon-btn siq-icon-btn-sm sqm-toggle"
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

export function ChannelNowPlaying({
  music: m,
  channel,
  open,
}: {
  music: Music;
  channel: ChannelItem;
  open: () => void;
}) {
  const here = channel.id === m.channel?.id;
  const info = (here && m.state) || m.summaries[channel.slug];
  const song = info?.current;
  if (!song) return null;
  return (
    <div className="sqm-row sqm-skin">
      <button type="button" onClick={open} className="sqm-item" title={song.title + " · " + song.artist}>
        <Art src={song.cover} />
        <span>
          <b dir="auto">{song.title}</b>
          <small dir="auto">{song.artist}</small>
        </span>
        {info.paused ? <Pause size={13} aria-label="Paused" /> : <Equalizer />}
      </button>
      {here && (
        <button
          type="button"
          aria-label={m.muted ? "Unmute music" : "Mute music"}
          onClick={() => m.mute(!m.muted)}
        >
          {m.muted || m.deaf ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
      )}
    </div>
  );
}

type View = "Playing" | "Queue" | "History" | "Favorites" | "Lyrics";
type Artist = Catalog["artists"][number];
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
  const [view, setView] = useState<View>("Playing");
  const [query, setQuery] = useState("");
  const [artist, setArtist] = useState<Artist>();
  const [results, setResults] = useState<Catalog>();
  const [lyrics, setLyrics] = useState("");
  const [problem, setProblem] = useState(false);
  const [retry, refresh] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [removed, setRemoved] = useState<Song>();
  const [favorites, setFavorites] = useState<Song[]>([]);
  const [added, setAdded] = useState<number>();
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
    setConfirm(false);
  }
  useEffect(() => {
    try {
      setFavorites(JSON.parse(localStorage.getItem(savedKey) || "[]"));
    } catch {
      setFavorites([]);
    }
  }, [savedKey]);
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
    setConfirm(false);
    setRemoved(undefined);
    return () => clearTimeout(seek.current);
  }, [current?.key, open]);
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(undefined), 1700);
    return () => clearTimeout(timer);
  }, [added]);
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

  const enqueue = async (song: Song) => {
    if (await m.sync({ action: "enqueue", track: song.id })) {
      setAdded(song.id);
      if (!current) show("Playing");
    }
  };
  function result(song: Song) {
    const name = current ? "Add to queue" : "Play in " + (m.channel?.name ?? "voice");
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
          name={favorite(song) ? "Remove from favorites" : "Save on this device"}
          run={() => save(song)}
        >
          <Heart size={15} fill={favorite(song) ? "currentColor" : "none"} />
        </Icon>
        {current && state?.manage && (
          <Icon
            name="Play now in channel"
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
  const tabs: View[] = ["Playing", "Queue", "History", "Favorites"];
  const summary = outside && m.summaries[outside.slug];
  return (
    <aside
      ref={root}
      id="siq-music"
      aria-label="Siqotify"
      tabIndex={-1}
      hidden={!open}
      data-open={open}
      className="siq-members-rail sqm-panel sqm-skin"
      style={theme.vars}
    >
      <header className="sqm-head">
        <Mark />
        <strong>siqotify</strong>
        <span dir="auto">{outside?.name || m.channel?.name}</span>
        <Icon name="Back to members" run={close}>
          <X size={18} />
        </Icon>
      </header>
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
      {outside ? (
        <button className="sqm-notice" type="button" onClick={() => join(outside)}>
          {summary?.current && (
            <span dir="auto">
              {summary.current.title} · {summary.current.artist}
            </span>
          )}
          Join {outside.name} to listen
        </button>
      ) : !m.channel ? (
        <p className="sqm-notice">Join a voice channel to play music.</p>
      ) : null}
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
            state.queue.map((song, i) => (
              <div key={song.key} className="sqm-result">
                <button
                  type="button"
                  className="sqm-item"
                  disabled={locked}
                  title="Play next in channel"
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
                  <>
                    <Icon
                      name="Move up"
                      disabled={locked || i === 0}
                      run={() => run({ action: "up", key: song.key })}
                    >
                      <ArrowUp size={15} />
                    </Icon>
                    <Icon
                      name="Move down"
                      disabled={locked || i === state.queue.length - 1}
                      run={() => run({ action: "down", key: song.key })}
                    >
                      <ArrowDown size={15} />
                    </Icon>
                    <Icon
                      name="Remove from queue"
                      disabled={locked}
                      run={async () => {
                        if (await m.sync({ action: "remove", key: song.key })) setRemoved(song);
                      }}
                    >
                      <Trash2 size={15} />
                    </Icon>
                  </>
                )}
              </div>
            ))
          ) : (
            <p>Queue empty. Search for a song to add.</p>
          )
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
        ) : current && state ? (
          <>
            <VdNowPlaying
              {...controls}
              transportLocked={locked}
              queue={state.queue.slice(0, 3).map((s) => ({
                id: s.key,
                title: s.title,
                artist: s.artist + " · " + s.by,
                cover: s.cover,
                seed: String(s.id),
              }))}
              onOpenQueue={() => show("Queue")}
              onSelect={(key) => (locked ? show("Queue") : run({ action: "select", key }))}
            />
            <div className="sqm-credit">
              Added by <b dir="auto">{current.by}</b>
            </div>
          </>
        ) : (
          <div className="sqm-empty">
            <Mark />
            <strong>Play music together</strong>
            <p>Search for a song or artist to start a queue.</p>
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
            current={state.offset}
            getTime={m.getTime}
            loading={m.status === "loading"}
            onOpen={() => show("Playing")}
            onSeek={(seconds) => {
              clearTimeout(seek.current);
              seek.current = setTimeout(() => run({ action: "seek", seconds }), 180);
            }}
            muted={m.muted}
            onMutedChange={m.mute}
            volume={m.volume}
            onVolumeChange={m.changeVolume}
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
            {state.manage && (
              <button
                type="button"
                disabled={m.busy}
                onClick={() => {
                  if (confirm) run({ action: "stop" });
                  setConfirm(!confirm);
                }}
              >
                {confirm ? "Stop & clear queue" : "Stop"}
              </button>
            )}
            {confirm && (
              <Icon name="Cancel" run={() => setConfirm(false)}>
                <X size={14} />
              </Icon>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
