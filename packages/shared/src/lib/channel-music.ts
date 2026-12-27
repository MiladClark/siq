export interface Song {
  id: number;
  title: string;
  artist: string;
  artistId: number;
  cover: string;
  duration: number;
}
export type Entry = Song & { key: string; by: string };
export type Catalog = { tracks: Song[]; artists: { id: number; name: string; image: string }[] };
export type MusicState = {
  current: Entry | null;
  queue: Entry[];
  history: Entry[];
  owner: string;
  paused: boolean;
  idleSince?: number;
  finished?: boolean;
  offset: number;
  since: number;
  repeat: "off" | "all" | "one";
  shuffle: boolean;
};
export type MusicSnapshot = MusicState & {
  revision: number;
  room: string;
  serverTime: number;
  manage: boolean;
  canDisconnect?: boolean;
  sources: string[];
};
export type MusicSummary = Pick<MusicState, "current" | "paused"> & { revision: number };
export type MusicCommand =
  | { action: "enqueue" | "play"; track: number }
  | { action: "port"; track: number; seconds: number }
  | { action: "remove" | "up" | "down" | "select"; key: string }
  | { action: "seek"; seconds: number }
  | { action: "repeat"; mode: MusicState["repeat"] }
  | { action: "pause" | "resume" | "next" | "previous" | "stop" | "shuffle" | "ended" };

export function initialMusic(history: Entry[] = []): MusicState {
  return {
    current: null,
    queue: [],
    history,
    owner: "",
    paused: false,
    offset: 0,
    since: 0,
    repeat: "off",
    shuffle: false,
  };
}

export function position(s: MusicState, now: number) {
  return s.offset + (s.paused ? 0 : Math.max(0, now - s.since) / 1000);
}

export function remember(s: MusicState) {
  return s.current ? [s.current, ...s.history].slice(0, 30) : s.history;
}

export const MUSIC_IDLE_MS = 60_000;

export function musicDeadline(s: Pick<MusicState, "current" | "paused" | "idleSince" | "since" | "offset">) {
  if (!s.current) return undefined;
  if (s.paused) return (s.idleSince ?? s.since) + MUSIC_IDLE_MS;
  if (!s.current.duration) return undefined;
  return s.since + Math.max(0, s.current.duration - s.offset) * 1000 + MUSIC_IDLE_MS;
}

export function expireMusic(s: MusicState, now: number) {
  const deadline = musicDeadline(s);
  return deadline !== undefined && now >= deadline ? initialMusic(remember(s)) : s;
}

export class MusicError extends Error {}

// The server supplies the track, identity and clock. One revision can only be consumed once.
export function transition(
  previous: MusicState,
  command: MusicCommand,
  ctx: { user: string; manage: boolean; now: number; entry?: Entry; solo?: boolean },
): MusicState {
  const { user, now, entry } = ctx;
  const s = { ...previous, queue: [...previous.queue], history: [...previous.history] };
  const start = (song: Entry) => {
    delete s.idleSince;
    delete s.finished;
    s.current = song;
    s.paused = false;
    s.offset = 0;
    s.since = now;
    s.owner ||= user;
    return s;
  };
  if (command.action === "port") {
    if (!entry || (s.current && !s.finished)) throw new MusicError("This channel is already playing music.");
    if (s.finished) s.history = remember(s);
    s.owner = user;
    start(entry);
    s.offset = entry.duration && command.seconds >= entry.duration ? 0 : command.seconds;
    return s;
  }
  if (s.finished && entry && (command.action === "enqueue" || command.action === "play")) {
    s.history = remember(s);
    s.owner = user;
    return start(entry);
  }
  if (command.action === "enqueue" || (command.action === "play" && !s.current)) {
    if (!entry) throw new MusicError("Track unavailable.");
    if (!s.current) return start(entry);
    if (s.queue.length >= 80) throw new MusicError("The queue is full.");
    s.queue.push(entry);
    return s;
  }
  if (!s.current) throw new MusicError("Nothing is playing.");
  if (!ctx.manage && command.action !== "ended")
    throw new MusicError("Only the host can control playback.");
  switch (command.action) {
    case "stop":
      return initialMusic(remember(s));
    case "pause":
      if (s.paused) return s;
      s.idleSince = now;
      s.offset = position(s, now);
      s.paused = true;
      break;
    case "resume":
      delete s.idleSince;
      delete s.finished;
      if (s.paused) s.since = now;
      s.paused = false;
      break;
    case "seek":
      s.offset = Math.min(s.current.duration || 86400, Math.max(0, command.seconds));
      s.since = now;
      break;
    case "shuffle":
      s.shuffle = !s.shuffle;
      break;
    case "repeat":
      s.repeat = command.mode;
      break;
    case "play":
      if (!entry || s.queue.length >= 80) throw new MusicError("Cannot insert this song.");
      s.queue.unshift(s.current);
      return start(entry);
    case "previous": {
      if (!s.history.length) return start(s.current);
      if (s.queue.length >= 80) throw new MusicError("The queue is full.");
      s.queue.unshift(s.current);
      return start(s.history.shift()!);
    }
    case "ended":
    case "next": {
      if (command.action === "ended") {
        if (
          s.paused ||
          (s.current.duration ? position(s, now) + 0.25 < s.current.duration : !ctx.manage)
        )
          throw new MusicError("Track has not finished.");
        if (s.repeat === "one") return start({ ...s.current, key: crypto.randomUUID() });
      }
      if (!ctx.solo && command.action === "ended" && !s.queue.length && s.repeat === "off") {
        s.idleSince = s.current.duration ? Math.min(now, s.since + (s.current.duration - s.offset) * 1000) : now;
        s.paused = true;
        s.finished = true;
        s.offset = 0;
        return s;
      }
      const old = s.current;
      s.history = remember(s);
      const index = s.shuffle ? Math.floor(Math.random() * s.queue.length) : 0;
      const next = s.queue.splice(index, 1)[0];
      if (s.repeat === "all") {
        // Recycled entries must have distinct keys from the history copy.
        s.queue.push({ ...old, key: crypto.randomUUID() });
      }
      const song = next ?? s.queue.shift();
      return song ? start(song) : initialMusic(s.history);
    }
    case "up":
    case "down":
    case "select":
    case "remove": {
      const i = s.queue.findIndex((x) => x.key === command.key);
      if (i < 0) throw new MusicError("This song is no longer queued.");
      const [item] = s.queue.splice(i, 1);
      if (command.action === "select") {
        s.queue.unshift(s.current);
        return start(item);
      }
      if (command.action !== "remove")
        s.queue.splice(Math.max(0, i + (command.action === "up" ? -1 : 1)), 0, item);
      break;
    }
  }
  return s;
}
