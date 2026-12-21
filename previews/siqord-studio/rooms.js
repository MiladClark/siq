import { getDb } from "@/db";
import { channels } from "@/db/schema";
import { eq } from "drizzle-orm";
// Session fixtures at the media transport boundary. Workspace logic runs unchanged.
export let occupancy = {},
  roomCreatedAt = {};
export const isLiveKitConfigured = () => true;
export const createLiveKitRoomToken = async (params) => JSON.stringify(params);
export function seedRoom(slug, users) {
  if (occupancy[slug]) return;
  roomCreatedAt[slug] = Date.now();
  occupancy[slug] = users.map((u, i) => ({
    identity: u.id,
    name: u.displayName,
    username: u.username,
    avatarUrl: u.avatarUrl,
    avatarColor: u.avatarColor,
    isMuted: i === 2,
    isDeafened: false,
    isScreenSharing: true,
    isCameraOn: false,
    joinedAt: Date.now(),
  }));
}
export async function fetchVoiceOccupancySnapshot() {
  return { occupancy, roomCreatedAt };
}
export const getRoomServiceClient = () => ({
  async getParticipant(room, id) {
    if (!occupancy[room]?.some((x) => x.identity === id)) throw Error("Not connected");
    return { tracks: [{ type: 0, sid: id }] };
  },
  async removeParticipant(room, id) {
    occupancy[room] = occupancy[room].filter((x) => x.identity !== id);
  },
  async mutePublishedTrack(room, id) {
    occupancy[room].find((x) => x.identity === id).isMuted = true;
  },
  async sendData(room, body, kind, options) {
    const { channelId } = JSON.parse(new TextDecoder().decode(body));
    const [channel] = await getDb()
      .select({ slug: channels.slug })
      .from(channels)
      .where(eq(channels.id, channelId));
    const dest = channel?.slug;
    if (!dest) throw Error("No target");
    const id = options.destinationIdentities[0],
      member = occupancy[room].find((x) => x.identity === id);
    await this.removeParticipant(room, id);
    roomCreatedAt[dest] ??= Date.now();
    (occupancy[dest] ??= []).push({ ...member, isScreenSharing: false });
  },
});
