import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { channelMusic, channels } from "@/db/schema";
import { musicConfigured } from "@/lib/siqotify";
import type { MusicSummary } from "@siq/shared/lib/channel-music";

// Use the already permission-filtered occupancy. Never expose the queue or stream URLs.
export async function musicSummaries(rooms: Record<string, string>) {
  const slugs = Object.keys(rooms);
  if (!musicConfigured() || !slugs.length) return {};
  const rows = await getDb()
    .select({
      slug: channels.slug,
      sid: channelMusic.roomSid,
      revision: channelMusic.revision,
      current: sql<MusicSummary["current"]>`${channelMusic.state}->'current'`,
      paused: sql<boolean>`(${channelMusic.state}->>'paused')::boolean`,
    })
    .from(channelMusic)
    .innerJoin(channels, eq(channels.id, channelMusic.channelId))
    .where(inArray(channels.slug, slugs));
  return Object.fromEntries(
    rows
      .filter((row) => row.sid === rooms[row.slug] && row.current)
      .map(({ slug, revision, current, paused }) => [slug, { revision, current, paused }]),
  );
}
