import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { channelMusic, channels } from "@/db/schema";
import { musicConfigured } from "@/lib/siqotify";
import { musicDeadline, type MusicSummary } from "@siq/shared/lib/channel-music";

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
      idleSince: sql<number | null>`(${channelMusic.state}->>'idleSince')::double precision`,
      since: sql<number>`(${channelMusic.state}->>'since')::double precision`,
      offset: sql<number>`(${channelMusic.state}->>'offset')::double precision`,
      paused: sql<boolean>`(${channelMusic.state}->>'paused')::boolean`,
    })
    .from(channelMusic)
    .innerJoin(channels, eq(channels.id, channelMusic.channelId))
    .where(inArray(channels.slug, slugs));
  const now = Date.now();
  return Object.fromEntries(
    rows
      .filter((row) => row.sid === rooms[row.slug] && row.current &&
        (musicDeadline({ ...row, idleSince: row.idleSince ?? undefined }) ?? Infinity) > now)
      .map(({ slug, revision, current, paused }) => [slug, { revision, current, paused }]),
  );
}
