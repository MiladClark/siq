import { asc, eq, isNull, sql } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  channelCategories,
  channels,
  inviteCodes,
  serverMembers,
  servers,
  users,
} from "@/db/schema";

let ensuredPromise: Promise<void> | null = null;

/** Idempotently ensures ALL Phase 1-4 tables, columns, and default-server data migration
 *  exist cleanly on both local Docker Postgres and Production Neon Postgres with zero data loss. */
export async function ensureAppSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (ensuredPromise) return ensuredPromise;

  ensuredPromise = (async () => {
    const db = getDb();

    // 1. User profile & status columns
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255)`);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique ON users (google_sub)`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS desktop_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS desktop_sessions_user_idx ON desktop_sessions (user_id)`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS desktop_sign_ins (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), verifier_hash TEXT NOT NULL,
      code_hash TEXT NOT NULL, remember BOOLEAN NOT NULL, expires_at TIMESTAMPTZ NOT NULL,
      user_id UUID REFERENCES users(id) ON DELETE CASCADE
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS desktop_sign_ins_expiry ON desktop_sign_ins (expires_at)`);
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT`);
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_style JSONB`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS cosmetic_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        slot VARCHAR(24) NOT NULL,
        label VARCHAR(48) NOT NULL,
        url TEXT NOT NULL,
        static_url TEXT,
        palette VARCHAR(16),
        size_bytes INTEGER NOT NULL DEFAULT 0,
        created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS cosmetic_items_slot_created_idx ON cosmetic_items(slot, created_at)`
    );
    await db.execute(
      sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS presence_status VARCHAR(16) NOT NULL DEFAULT 'online'`
    );
    await db.execute(
      sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_activity VARCHAR(120)`
    );
    await db.execute(
      sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS game_activity JSONB`
    );

    // 2. Multi-server, members, roles, categories
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS servers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name VARCHAR(64) NOT NULL,
        tag VARCHAR(8),
        icon_url TEXT,
        banner_url TEXT,
        accent_color VARCHAR(16) NOT NULL DEFAULT '#10B981',
        owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
        is_default BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS servers_single_default_idx ON servers(is_default) WHERE is_default = true`
    );
    await db.execute(
      sql`ALTER TABLE servers ADD COLUMN IF NOT EXISTS poke_cooldown_sec INTEGER NOT NULL DEFAULT 5`
    );
    await db.execute(
      sql`ALTER TABLE servers ADD COLUMN IF NOT EXISTS poke_burst_limit INTEGER NOT NULL DEFAULT 5`
    );
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS user_pokes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id UUID REFERENCES servers(id) ON DELETE CASCADE,
        from_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        to_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        channel_id UUID,
        channel_name VARCHAR(64),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS user_pokes_to_created_idx ON user_pokes(to_user_id, created_at)`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS user_pokes_from_to_created_idx ON user_pokes(from_user_id, to_user_id, created_at)`
    );
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS server_members (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        nickname VARCHAR(40),
        joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS server_members_server_user_idx ON server_members(server_id, user_id)`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS server_members_user_idx ON server_members(user_id)`
    );

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS server_bans (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS server_bans_server_user_idx ON server_bans(server_id, user_id)`);

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS roles (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        name VARCHAR(48) NOT NULL,
        color VARCHAR(16) NOT NULL DEFAULT '#94A3B8',
        position INTEGER NOT NULL DEFAULT 0,
        permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
        is_default BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS roles_server_pos_idx ON roles(server_id, position)`
    );

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS member_roles (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE
      )
    `);
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS member_roles_srv_usr_role_idx ON member_roles(server_id, user_id, role_id)`
    );

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS channel_categories (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        name VARCHAR(48) NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS channel_categories_server_pos_idx ON channel_categories(server_id, position)`
    );

    // 3. Extend channels & invite_codes
    await db.execute(
      sql`ALTER TABLE invite_codes ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES servers(id) ON DELETE CASCADE`
    );
    await db.execute(
      sql`ALTER TABLE channels ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES servers(id) ON DELETE CASCADE`
    );
    await db.execute(
      sql`ALTER TABLE channels ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES channel_categories(id) ON DELETE SET NULL`
    );
    await db.execute(
      sql`ALTER TABLE channels ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT false`
    );
    await db.execute(
      sql`ALTER TABLE channels ADD COLUMN IF NOT EXISTS allowed_role_ids JSONB NOT NULL DEFAULT '[]'::jsonb`
    );
    await db.execute(
      sql`ALTER TABLE channels ALTER COLUMN slug TYPE VARCHAR(96)`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS channels_server_idx ON channels(server_id)`
    );

    // 4. Friendships & Direct Messages
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS friendships (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        addressee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx ON friendships(requester_id, addressee_id)`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS friendships_addressee_idx ON friendships(addressee_id)`
    );

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS dm_conversations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_a_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_b_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS dm_conversations_pair_idx ON dm_conversations(user_a_id, user_b_id)`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS dm_conversations_last_msg_idx ON dm_conversations(last_message_at)`
    );
    await db.execute(
      sql`ALTER TABLE dm_conversations ADD COLUMN IF NOT EXISTS user_a_cleared_at TIMESTAMPTZ`
    );
    await db.execute(
      sql`ALTER TABLE dm_conversations ADD COLUMN IF NOT EXISTS user_b_cleared_at TIMESTAMPTZ`
    );

    // 5. Extend messages (pins + nullable channel_id + dm_conversation_id) & reactions
    await db.execute(
      sql`ALTER TABLE messages ALTER COLUMN channel_id DROP NOT NULL`
    );
    await db.execute(
      sql`ALTER TABLE messages ADD COLUMN IF NOT EXISTS dm_conversation_id UUID REFERENCES dm_conversations(id) ON DELETE CASCADE`
    );
    await db.execute(
      sql`ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false`
    );
    await db.execute(
      sql`ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ`
    );
    await db.execute(
      sql`ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_by_id UUID REFERENCES users(id) ON DELETE SET NULL`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS messages_dm_created_idx ON messages(dm_conversation_id, created_at)`
    );

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS message_reactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        emoji VARCHAR(32) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS message_reactions_msg_user_emoji_idx ON message_reactions(message_id, user_id, emoji)`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS message_reactions_message_idx ON message_reactions(message_id)`
    );

    // 5b. Per-server Soundboard clips
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS soundboard_sounds (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        name VARCHAR(48) NOT NULL,
        emoji VARCHAR(16) NOT NULL DEFAULT '🔊',
        url TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        volume INTEGER NOT NULL DEFAULT 100,
        play_count INTEGER NOT NULL DEFAULT 0,
        uploaded_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS soundboard_sounds_server_created_idx ON soundboard_sounds(server_id, created_at)`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS soundboard_sounds_server_plays_idx ON soundboard_sounds(server_id, play_count)`
    );

    // 5c. Siqotify channel music sessions + auto-provisioned user profiles & personal playlists
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS channel_music (
        channel_id UUID PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
        room_sid TEXT NOT NULL,
        revision INTEGER NOT NULL,
        state JSONB NOT NULL
      )
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS channel_games (
        channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        game_id VARCHAR(48) NOT NULL,
        room_sid TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0,
        status VARCHAR(16) NOT NULL DEFAULT 'lobby',
        host_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        state JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`
      ALTER TABLE channel_games
        ADD COLUMN IF NOT EXISTS instance_id UUID NOT NULL DEFAULT gen_random_uuid(),
        ADD COLUMN IF NOT EXISTS seat_expiry JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS preview JSONB,
        ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES servers(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS slot INTEGER,
        ALTER COLUMN channel_id DROP NOT NULL,
        ALTER COLUMN room_sid DROP NOT NULL
    `);
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS channel_games_instance_idx ON channel_games(instance_id)`
    );
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS channel_games_server_slot_idx ON channel_games(server_id, game_id, slot)`
    );
    // Convert legacy channel tables once, keeping their instance IDs and state.
    await db.execute(sql`
      WITH legacy AS (
        SELECT g.instance_id, c.server_id,
          row_number() OVER (PARTITION BY c.server_id, g.game_id ORDER BY g.updated_at DESC, g.instance_id) AS slot
        FROM channel_games g JOIN channels c ON g.channel_id = c.id
        WHERE g.server_id IS NULL AND c.server_id IS NOT NULL
      )
      UPDATE channel_games g SET server_id = l.server_id, slot = l.slot, channel_id = NULL, room_sid = NULL
      FROM legacy l WHERE g.instance_id = l.instance_id AND g.server_id IS NULL
    `);
    await db.execute(
      sql`DROP INDEX IF EXISTS channel_games_channel_game_idx`
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS channel_games_channel_status_idx ON channel_games(channel_id, status)`
    );
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS siqotify_profiles (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        external_id TEXT NOT NULL UNIQUE,
        remote_user_id TEXT,
        display_name TEXT NOT NULL,
        avatar_url TEXT,
        synced_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS siqotify_playlists (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS siqotify_playlists_user_idx ON siqotify_playlists(user_id, updated_at)`
    );
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS siqotify_playlist_tracks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        playlist_id UUID NOT NULL REFERENCES siqotify_playlists(id) ON DELETE CASCADE,
        track_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        artist_id INTEGER,
        cover TEXT,
        duration INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        added_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS siqotify_playlist_tracks_pl_pos_idx ON siqotify_playlist_tracks(playlist_id, position)`
    );
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS siqotify_playlist_tracks_pl_track_idx ON siqotify_playlist_tracks(playlist_id, track_id)`
    );

    // 6. Auto-migrate legacy single-workspace data into a default "siq" server once
    const existingServers = await db.select({ id: servers.id }).from(servers).limit(1);
    const existingUsers = await db
      .select({ id: users.id })
      .from(users)
      .orderBy(asc(users.createdAt));

    if (existingServers.length === 0 && existingUsers.length > 0) {
      const owner = existingUsers[0];

      const [insertedDefault] = await db
        .insert(servers)
        .values({
          name: "siq",
          tag: "SIQ",
          accentColor: "#10B981",
          ownerId: owner.id,
          isDefault: true,
        })
        .onConflictDoNothing()
        .returning();

      if (!insertedDefault) {
        // Another concurrent serverless instance already bootstrapped the default server
        return;
      }
      const defaultServer = insertedDefault;

      const [textCat, voiceCat] = await db
        .insert(channelCategories)
        .values([
          { serverId: defaultServer.id, name: "TEXT", position: 0 },
          { serverId: defaultServer.id, name: "VOICES", position: 1 },
        ])
        .returning();

      // Attach all legacy channels to the default server + matching category
      const legacyChannels = await db
        .select({ id: channels.id, type: channels.type })
        .from(channels)
        .where(isNull(channels.serverId));

      for (const ch of legacyChannels) {
        await db
          .update(channels)
          .set({
            serverId: defaultServer.id,
            categoryId: ch.type === "voice" ? voiceCat.id : textCat.id,
          })
          .where(eq(channels.id, ch.id));
      }

      // Attach legacy invites to default server
      await db
        .update(inviteCodes)
        .set({ serverId: defaultServer.id })
        .where(isNull(inviteCodes.serverId));

      // Enroll all existing users into default server
      for (const u of existingUsers) {
        await db
          .insert(serverMembers)
          .values({ serverId: defaultServer.id, userId: u.id })
          .onConflictDoNothing();
      }
    }
  })().catch((err) => {
    ensuredPromise = null;
    console.warn("[db/ensure-schema] skipped:", err instanceof Error ? err.message : err);
  });

  return ensuredPromise;
}
