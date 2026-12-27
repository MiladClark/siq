import { expireMusic, initialMusic, transition, type Song } from "@siq/shared/lib/channel-music";
import type { MessageItem } from "@siq/shared/lib/types";
import { messages, rooms, server, started, user, users } from "./fixtures";

// This module replaces client-api only in the public guest build. Nothing leaves this frame.
export const mediaUrl = <T>(url: T) => url;
export const siteUrl = (path: string) => path;
export const markPresenceOffline = () => {};
export const systemNotificationsSupported = () => false;
export const ensureSystemNotificationPermission = async () => false;
export const showSystemNotification = () => {};
export const onSystemNotificationClick = () => () => {};
export const downloadFile = async () => undefined;

const tracks: Song[] = ["Tehran Nights", "Morning Run", "After Hours", "Skyline"].map((title, i) => ({
  title, id: i + 1, artist: users[i].displayName, artistId: i + 1, duration: 192 + i * 16, cover: "",
}));
const entries = tracks.map(t => ({ ...t, key: String(t.id), by: user.displayName }));
let music: ReturnType<typeof initialMusic> = { ...initialMusic(), paused: true, idleSince: Date.now(), current: entries[0], queue: entries.slice(1), owner: user.id };
let revision = 1;
const json = Response.json.bind(Response);

export async function apiFetch(input: string, init?: RequestInit) {
  const { pathname: path, searchParams: params } = new URL(input, location.href);
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  if (path === "/api/presence" || path === "/api/voice/occupancy") {
    return json({ members: users, voiceOccupancy: rooms, voiceRoomCreatedAt: started, serverTime: Date.now() });
  }
  if (path === "/api/servers" && method === "GET") return json({ servers: [server] });
  if (path === "/api/auth/me") {
    if (method === "PATCH") Object.assign(user, body);
    return json({ user });
  }
  const role = server.roles.find(r => path === "/api/servers/s/roles/" + r.id);
  if (role && method === "PATCH") {
    Object.assign(role, body);
    return json({ role, servers: [server] });
  }
  const channel = path.match(/^\/api\/channels\/(\w+)\/messages(?:\/(\w+))?$/);
  if (channel && method === "GET") {
    const after = params.get("after"), before = params.get("before");
    return json({ messages: messages.filter(m => m.channelId === channel[1] &&
      (!after || m.createdAt > after) && (!before || m.createdAt < before) &&
      (!params.has("pinned") || m.pinned)) });
  }
  if (channel && method === "POST") {
    const parent = messages.find(m => m.id === body.replyToId);
    const message: MessageItem = {
      id: crypto.randomUUID(), channelId: channel[1], content: body.content, author: user,
      createdAt: new Date().toISOString(), reactions: [], attachments: [], editedAt: null,
      pinned: false, pinnedAt: null, replyToId: parent?.id ?? null,
      replyTo: parent ? { id: parent.id, content: parent.content,
        authorDisplayName: parent.author.displayName, hasAttachments: false } : null,
    };
    messages.push(message);
    return json({ message });
  }
  const message = messages.find(m => m.id === (channel?.[2] ?? path.split("/")[3]));
  if (message && path.endsWith("/reactions")) {
    message.reactions = message.reactions.some(r => r.emoji === body.emoji)
      ? message.reactions.filter(r => r.emoji !== body.emoji)
      : [...message.reactions, { emoji: body.emoji, count: 1, userIds: [user.id], reactedByMe: true }];
    return json({ reactions: message.reactions });
  }
  if (message && channel) {
    if (method === "DELETE") messages.splice(messages.indexOf(message), 1);
    if ("pinned" in body) Object.assign(message, { pinned: body.pinned, pinnedAt: body.pinned ? new Date().toISOString() : null });
    if ("content" in body) Object.assign(message, { content: body.content, editedAt: new Date().toISOString() });
    return json({ message });
  }
  if (path === "/api/music/session") {
    const active = expireMusic(music, Date.now());
    if (active !== music) { music = active; revision++; }
    if (body.command) {
      const track = tracks.find(t => t.id === body.command.track);
      const entry = track && { ...track, key: crypto.randomUUID(), by: user.displayName };
      try {
        music = transition(music, body.command, { user: user.id, manage: true, now: Date.now(), entry });
        revision++;
      } catch {
        return json({ error: "Unavailable in preview" }, { status: 400 });
      }
    }
    return json({ ...music, revision, room: params.get("channel"), serverTime: Date.now(), manage: true, sources: [] });
  }
  if (path === "/api/music/catalog") {
    const query = (params.get("q") ?? "").toLowerCase();
    return json({ artists: [], tracks: tracks.filter(t => (t.title + " " + t.artist).toLowerCase().includes(query)) });
  }
  return method === "GET" ? json({}) : json({ error: "Open Siqord to use this feature." }, { status: 403 });
}
