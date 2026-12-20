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
  sources: string[];
};
export type MusicSummary = Pick<MusicState, "current" | "paused"> & { revision: number };
export type MusicCommand =
  | { action: "enqueue" | "play"; track: number }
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

export class MusicError extends Error {}

// The server supplies the track, identity and clock. One revision can only be consumed once.
export function transition(
  previous: MusicState,
  command: MusicCommand,
  ctx: { user: string; manage: boolean; now: number; entry?: Entry },
): MusicState {
  const { user, now, entry } = ctx;
  const s = { ...previous, queue: [...previous.queue], history: [...previous.history] };
  const start = (song: Entry) => {
    s.current = song;
    s.paused = false;
    s.offset = 0;
    s.since = now;
    s.owner ||= user;
    return s;
  };
  if (command.action === "enqueue" || (command.action === "play" && !s.current)) {
    if (!entry) throw new MusicError("Track unavailable.");
    if (!s.current) return start(entry);
    if (s.queue.length >= 80) throw new MusicError("The queue is full.");
    s.queue.push(entry);
    return s;
  }
  if (!s.current) throw new MusicError("Nothing is playing.");
  if (!ctx.manage && command.action !== "ended")
    throw new MusicError("Only the host or an administrator can control playback.");
  switch (command.action) {
    case "stop":
      return initialMusic(remember(s));
    case "pause":
      s.offset = position(s, now);
      s.paused = true;
      break;
    case "resume":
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
