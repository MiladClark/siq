import { ALL_PERMISSIONS_TRUE, EMPTY_PERMISSIONS } from "@siq/shared/lib/permissions";
import type { PrivateUser, ServerDetail, VoiceOccupancyMap, MessageItem } from "@siq/shared/lib/types";
import { view } from "./storage";

const now = new Date().toISOString();
export const users = ["Kian", "Nika", "Sam", "Ava", "Adrian", "Tara", "Arman", "Milan"].map(
  (name, i): PrivateUser => ({
    id: "m" + i, displayName: name, username: name.toLowerCase(), email: null, bio: null,
    avatarColor: ["#E96B37", "#248F7F", "#4062BD", "#C04966", "#D69417", "#298BAC", "#56822D", "#AB4E2A"][i],
    avatarUrl: i < 4 ? "/live-preview/face" + [2, 0, 1, 3][i] + ".webp" : null,
    bannerUrl: null, presenceStatus: i === 6 ? "idle" : "online", role: i ? "member" : "admin",
    customActivity: ["", "Listening to Siqotify", "In the zone", "Ready for another round?"][i] || null,
    lastSeenAt: now, createdAt: now,
  })
);
export const user = users[0];
export const server: ServerDetail = {
  id: "s", name: "Night Shift", tag: "NITE", iconUrl: null, bannerUrl: null, ownerId: user.id,
  accentColor: "#FF9159", createdAt: now, isDefault: false, memberIds: users.map(u => u.id),
  memberRoleIds: { m0: ["r0"], m1: ["r1"], m3: ["r1"] },
  categories: ["Clubhouse", "Voice channels"].map((name, i) => ({ id: "g" + i, name, serverId: "s", position: i })),
  channels: ["general", "clips", "music", "Lounge", "Co-op", "AFK"].map((name, i) => ({
    id: "c" + i, name, slug: name, type: i < 3 ? "text" : "voice", serverId: "s",
    categoryId: i < 3 ? "g0" : "g1", position: i, allowedRoleIds: [], description: null,
  })),
  roles: ["Captains", "Squad", "Everyone"].map((name, i) => ({
    id: "r" + i, name, serverId: "s", position: 3 - i,
    permissions: i === 0 ? ALL_PERMISSIONS_TRUE : { ...EMPTY_PERMISSIONS, sendMessages: true },
    isDefault: i === 2, color: ["#ff9159", "#50bcb3", "#9ca3af"][i],
  })),
};
if (view === "lounge") {
  server.channels = server.channels.filter(c => c.type === "voice");
  server.categories = server.categories.slice(-1);
}
export const started = { Lounge: Date.now() - 182000 };
export const rooms: VoiceOccupancyMap = {
  Lounge: users.slice(1, 4).map((u, i) => ({
    ...u, identity: u.id, name: u.displayName, joinedAt: started.Lounge, isMuted: i === 1,
  })),
};
export const messages: MessageItem[] = [
  "Everyone around tonight?", "Just finished work. Give me ten.", "I saved the replay from last night.",
  "The one where you missed the jump?", "Both times 😅", "Drop it in clips!", "Lounge is open. Who’s in?",
  "I’m here. Got the playlist ready.", "On my way 🎧",
].map((content, i) => ({
  id: "msg" + i, channelId: "c0", author: users[[2, 1, 0, 3, 0, 2, 1, 3, 0][i]], content,
  createdAt: new Date(Date.now() - 60000 * (10 - i)).toISOString(), reactions: [], attachments: [],
  replyTo: null, replyToId: null, pinned: false, pinnedAt: null, editedAt: null,
}));
