import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import type { MusicState } from "@siq/shared/lib/channel-music";
import type { GameActivity, RolePermissions } from "@siq/shared/lib/types";
export type { RolePermissions } from "@siq/shared/lib/types";

export interface MessageAttachment {
  url: string;
  name: string;
  contentType: string;
  size: number;
}

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  username: varchar("username", { length: 32 }).notNull().unique(),
  email: varchar("email", { length: 255 }).unique(),
  googleSub: varchar("google_sub", { length: 255 }).unique(),
  displayName: varchar("display_name", { length: 64 }).notNull(),
  passwordHash: text("password_hash").notNull(),
  avatarColor: varchar("avatar_color", { length: 16 }).notNull().default("#10B981"),
  avatarUrl: text("avatar_url"),
  bannerUrl: text("banner_url"),
  bio: text("bio"),
  profileStyle: jsonb("profile_style").$type<Record<string, unknown> | null>(),
  presenceStatus: varchar("presence_status", { length: 16 })
    .$type<"online" | "idle" | "dnd" | "invisible">()
    .notNull()
    .default("online"),
  customActivity: varchar("custom_activity", { length: 120 }),
  gameActivity: jsonb("game_activity").$type<GameActivity | null>(),
  role: varchar("role", { length: 16 }).$type<"admin" | "member">().notNull().default("member"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// One independently revocable credential per successful native app sign-in.
export const desktopSessions = pgTable("desktop_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("desktop_sessions_user_idx").on(table.userId)]);

export const desktopSignIns = pgTable("desktop_sign_ins", {
  id: uuid("id").defaultRandom().primaryKey(),
  verifierHash: text("verifier_hash").notNull(),
  codeHash: text("code_hash").notNull(),
  remember: boolean("remember").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
}, (table) => [index("desktop_sign_ins_expiry").on(table.expiresAt)]);

export const servers = pgTable("servers", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 64 }).notNull(),
  tag: varchar("tag", { length: 8 }),
  iconUrl: text("icon_url"),
  bannerUrl: text("banner_url"),
  accentColor: varchar("accent_color", { length: 16 }).notNull().default("#10B981"),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  isDefault: boolean("is_default").notNull().default(false),
  pokeCooldownSec: integer("poke_cooldown_sec").notNull().default(5),
  pokeBurstLimit: integer("poke_burst_limit").notNull().default(5),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const serverMembers = pgTable(
  "server_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    nickname: varchar("nickname", { length: 40 }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("server_members_server_user_idx").on(table.serverId, table.userId),
    index("server_members_user_idx").on(table.userId),
  ]
);

export const serverBans = pgTable("server_bans", {
  id: uuid("id").defaultRandom().primaryKey(),
  serverId: uuid("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [uniqueIndex("server_bans_server_user_idx").on(table.serverId, table.userId)]);

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 48 }).notNull(),
    color: varchar("color", { length: 16 }).notNull().default("#94A3B8"),
    position: integer("position").notNull().default(0),
    permissions: jsonb("permissions").$type<RolePermissions>().notNull().default({}),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("roles_server_pos_idx").on(table.serverId, table.position)]
);

export const memberRoles = pgTable(
  "member_roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("member_roles_srv_usr_role_idx").on(
      table.serverId,
      table.userId,
      table.roleId
    ),
  ]
);

export const channelCategories = pgTable(
  "channel_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 48 }).notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("channel_categories_server_pos_idx").on(table.serverId, table.position)]
);

export const inviteCodes = pgTable("invite_codes", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 32 }).notNull().unique(),
  serverId: uuid("server_id").references(() => servers.id, { onDelete: "cascade" }),
  createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
  maxUses: integer("max_uses").notNull().default(5),
  usesCount: integer("uses_count").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  revoked: boolean("revoked").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userPokes = pgTable(
  "user_pokes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id").references(() => servers.id, { onDelete: "cascade" }),
    fromUserId: uuid("from_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    toUserId: uuid("to_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id"),
    channelName: varchar("channel_name", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("user_pokes_to_created_idx").on(table.toUserId, table.createdAt),
    index("user_pokes_from_to_created_idx").on(table.fromUserId, table.toUserId, table.createdAt),
  ]
);

export const channels = pgTable(
  "channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id").references(() => servers.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => channelCategories.id, {
      onDelete: "set null",
    }),
    name: varchar("name", { length: 64 }).notNull(),
    slug: varchar("slug", { length: 96 }).notNull().unique(),
    type: varchar("type", { length: 16 }).$type<"text" | "voice">().notNull(),
    description: varchar("description", { length: 200 }),
    isPrivate: boolean("is_private").notNull().default(false),
    allowedRoleIds: jsonb("allowed_role_ids").$type<string[]>().notNull().default([]),
    position: integer("position").notNull().default(0),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("channels_type_pos_idx").on(table.type, table.position),
    index("channels_server_idx").on(table.serverId),
  ]
);

export const channelMusic = pgTable("channel_music", {
  channelId: uuid("channel_id")
    .primaryKey()
    .references(() => channels.id, { onDelete: "cascade" }),
  roomSid: text("room_sid").notNull(),
  revision: integer("revision").notNull(),
  state: jsonb("state").$type<MusicState>().notNull(),
});

export const pokerProfiles = pgTable("poker_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  balance: bigint("balance", {mode:"number"}).notNull().default(10000),
  reserved: bigint("reserved", {mode:"number"}).notNull().default(0),
  hands: integer("hands").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  biggestWin: bigint("biggest_win", {mode:"number"}).notNull().default(0),
  coins: bigint("coins", {mode:"number"}).notNull().default(0),
  earned: bigint("earned", {mode:"number"}).notNull().default(0),
  exchangeNo: integer("exchange_no").notNull().default(0),
  transactions: jsonb("transactions").$type<{kind:"win"|"gift"|"exchange";amount:number;at:string;game?:string;name?:string}[]>().notNull().default([]),
  refillAt: timestamp("refill_at", {withTimezone:true}),
  history: jsonb("history").$type<{amount:number;at:string;balance:number}[]>().notNull().default([]),
});

export const channelGames = pgTable(
  "channel_games",
  {
    instanceId: uuid("instance_id").defaultRandom().notNull(),
    seatExpiry: jsonb("seat_expiry").$type<Record<string, number>>().notNull().default({}),
    preview: jsonb("preview").$type<{ at: number; fromId: string; data: object }>(),
    serverId: uuid("server_id").references(() => servers.id, { onDelete: "cascade" }),
    slot: integer("slot"),
    channelId: uuid("channel_id").references(() => channels.id, { onDelete: "cascade" }),
    gameId: varchar("game_id", { length: 48 }).notNull(),
    roomSid: text("room_sid"),
    revision: integer("revision").notNull().default(0),
    status: varchar("status", { length: 16 }).notNull().default("lobby"),
    hostUserId: uuid("host_user_id").references(() => users.id, { onDelete: "set null" }),
    state: jsonb("state").$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("channel_games_instance_idx").on(table.instanceId),
    uniqueIndex("channel_games_server_slot_idx").on(table.serverId, table.gameId, table.slot),
    index("channel_games_channel_status_idx").on(table.channelId, table.status),
  ]
);

export const siqotifyProfiles = pgTable("siqotify_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  externalId: text("external_id").notNull().unique(),
  remoteUserId: text("remote_user_id"),
  displayName: text("display_name").notNull(),
  avatarUrl: text("avatar_url"),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const siqotifyPlaylists = pgTable(
  "siqotify_playlists",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("siqotify_playlists_user_idx").on(table.userId, table.updatedAt)]
);

export const siqotifyPlaylistTracks = pgTable(
  "siqotify_playlist_tracks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    playlistId: uuid("playlist_id")
      .notNull()
      .references(() => siqotifyPlaylists.id, { onDelete: "cascade" }),
    trackId: integer("track_id").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    artistId: integer("artist_id"),
    cover: text("cover"),
    duration: integer("duration").notNull().default(0),
    position: integer("position").notNull().default(0),
    addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("siqotify_playlist_tracks_pl_pos_idx").on(table.playlistId, table.position),
    uniqueIndex("siqotify_playlist_tracks_pl_track_idx").on(table.playlistId, table.trackId),
  ]
);

export const friendships = pgTable(
  "friendships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 16 })
      .$type<"pending" | "accepted" | "blocked">()
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("friendships_pair_idx").on(table.requesterId, table.addresseeId),
    index("friendships_addressee_idx").on(table.addresseeId),
  ]
);

export const dmConversations = pgTable(
  "dm_conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userAId: uuid("user_a_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userBId: uuid("user_b_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    /** set when user A deleted the conversation: older messages stay hidden for them */
    userAClearedAt: timestamp("user_a_cleared_at", { withTimezone: true }),
    /** same for user B */
    userBClearedAt: timestamp("user_b_cleared_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("dm_conversations_pair_idx").on(table.userAId, table.userBId),
    index("dm_conversations_last_msg_idx").on(table.lastMessageAt),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id").references(() => channels.id, { onDelete: "cascade" }),
    dmConversationId: uuid("dm_conversation_id").references(() => dmConversations.id, {
      onDelete: "cascade",
    }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    content: text("content").notNull().default(""),
    replyToId: uuid("reply_to_id"),
    attachments: jsonb("attachments").$type<MessageAttachment[]>().notNull().default([]),
    pinned: boolean("pinned").notNull().default(false),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    pinnedById: uuid("pinned_by_id").references(() => users.id, { onDelete: "set null" }),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("messages_channel_created_idx").on(table.channelId, table.createdAt),
    index("messages_dm_created_idx").on(table.dmConversationId, table.createdAt),
  ]
);

export const messageReactions = pgTable(
  "message_reactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: varchar("emoji", { length: 32 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("message_reactions_msg_user_emoji_idx").on(
      table.messageId,
      table.userId,
      table.emoji
    ),
    index("message_reactions_message_idx").on(table.messageId),
  ]
);

export const soundboardSounds = pgTable(
  "soundboard_sounds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 48 }).notNull(),
    emoji: varchar("emoji", { length: 16 }).notNull().default("🔊"),
    url: text("url").notNull(),
    durationMs: integer("duration_ms").notNull().default(0),
    sizeBytes: integer("size_bytes").notNull().default(0),
    volume: integer("volume").notNull().default(100),
    playCount: integer("play_count").notNull().default(0),
    uploadedById: uuid("uploaded_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("soundboard_sounds_server_created_idx").on(table.serverId, table.createdAt),
    index("soundboard_sounds_server_plays_idx").on(table.serverId, table.playCount),
  ]
);

export const cosmeticItems = pgTable(
  "cosmetic_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slot: varchar("slot", { length: 24 })
      .$type<"nameplate" | "avatarDecoration" | "profileEffect">()
      .notNull(),
    label: varchar("label", { length: 48 }).notNull(),
    url: text("url").notNull(),
    staticUrl: text("static_url"),
    palette: varchar("palette", { length: 16 }),
    sizeBytes: integer("size_bytes").notNull().default(0),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("cosmetic_items_slot_created_idx").on(table.slot, table.createdAt)]
);

export type User = typeof users.$inferSelect;
export type CosmeticItem = typeof cosmeticItems.$inferSelect;
export type SoundboardSound = typeof soundboardSounds.$inferSelect;
export type Server = typeof servers.$inferSelect;
export type ServerMember = typeof serverMembers.$inferSelect;
export type Role = typeof roles.$inferSelect;
export type MemberRole = typeof memberRoles.$inferSelect;
export type ChannelCategory = typeof channelCategories.$inferSelect;
export type InviteCode = typeof inviteCodes.$inferSelect;
export type Channel = typeof channels.$inferSelect;
export type Friendship = typeof friendships.$inferSelect;
export type DmConversation = typeof dmConversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type MessageReaction = typeof messageReactions.$inferSelect;
export type SiqotifyProfile = typeof siqotifyProfiles.$inferSelect;
export type SiqotifyPlaylist = typeof siqotifyPlaylists.$inferSelect;
export type SiqotifyPlaylistTrack = typeof siqotifyPlaylistTracks.$inferSelect;
