import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import {
  pickAvatarColor,
  type VoiceOccupancyMap,
  type VoiceRoomCreatedAtMap,
} from "@siq/shared/lib/types";

export function isLiveKitConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_LIVEKIT_URL?.trim();
  const key = process.env.LIVEKIT_API_KEY?.trim();
  const secret = process.env.LIVEKIT_API_SECRET?.trim();
  return Boolean(url && key && secret && !url.includes("your-project.livekit.cloud"));
}

export function getLiveKitHttpUrl(): string {
  // Self-hosted: server-to-server API calls can use the internal address (e.g. http://livekit:7880).
  const internalUrl = process.env.LIVEKIT_HTTP_URL?.trim();
  if (internalUrl) return internalUrl;
  const wsUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL?.trim() ?? "";
  if (wsUrl.startsWith("wss://")) return `https://${wsUrl.slice(6)}`;
  if (wsUrl.startsWith("ws://")) return `http://${wsUrl.slice(5)}`;
  return wsUrl;
}

export function getRoomServiceClient(): RoomServiceClient {
  return new RoomServiceClient(
    getLiveKitHttpUrl(),
    process.env.LIVEKIT_API_KEY!.trim(),
    process.env.LIVEKIT_API_SECRET!.trim()
  );
}

export async function createLiveKitRoomToken(params: {
  roomName: string;
  userId: string;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  role: "admin" | "member";
  canStreamVideo: boolean;
}): Promise<string> {
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!apiKey || !apiSecret) {
    throw new Error("LiveKit credentials are not configured.");
  }

  const at = new AccessToken(apiKey, apiSecret, {
    identity: params.userId,
    name: params.displayName,
    metadata: JSON.stringify({
      username: params.username,
      avatarColor: params.avatarColor,
      avatarUrl: params.avatarUrl,
      bannerUrl: params.bannerUrl,
      role: params.role,
    }),
    ttl: "6h",
  });

  at.addGrant({
    roomJoin: true,
    room: params.roomName,
    canPublish: true,
    canPublishSources: params.canStreamVideo ? undefined : [TrackSource.MICROPHONE],
    canSubscribe: true,
    canPublishData: true,
    // lets the client publish its deafen state as a participant attribute
    canUpdateOwnMetadata: true,
  });

  return at.toJwt();
}

export interface VoiceOccupancySnapshot {
  roomSids?: Record<string, string>;
  occupancy: VoiceOccupancyMap;
  roomCreatedAt: VoiceRoomCreatedAtMap;
}

export async function fetchVoiceOccupancySnapshot(): Promise<VoiceOccupancySnapshot | null> {
  if (!isLiveKitConfigured()) {
    return { occupancy: {}, roomCreatedAt: {} };
  }

  try {
    const client = getRoomServiceClient();
    const rooms = await client.listRooms();
    const occupancy: VoiceOccupancyMap = {};
    const roomCreatedAt: VoiceRoomCreatedAtMap = {};

    await Promise.all(
      rooms.map(async (room) => {
        const participants = await client.listParticipants(room.name).catch(() => []);
        if (participants.length === 0) return;
        const createdSec = Number(room.creationTime ?? 0);
        if (createdSec > 0) {
          roomCreatedAt[room.name] = createdSec * 1000;
        }
        occupancy[room.name] = participants.map((p) => {
          let avatarColor = pickAvatarColor(p.identity);
          let username: string | undefined;
          let avatarUrl: string | null = null;
          if (p.metadata) {
            try {
              const parsed = JSON.parse(p.metadata) as {
                avatarColor?: string;
                avatarUrl?: string | null;
                username?: string;
              };
              if (parsed.avatarColor) avatarColor = parsed.avatarColor;
              if (parsed.username) username = parsed.username;
              if (parsed.avatarUrl) avatarUrl = parsed.avatarUrl;
            } catch {
              // ignore malformed metadata
            }
          }
          const isCameraOn = (p.tracks ?? []).some(
            (t) => t.source === 1 && !t.muted // TrackSource.CAMERA = 1
          );
          const isScreenSharing = (p.tracks ?? []).some(
            (t) => t.source === 3 && !t.muted // TrackSource.SCREEN_SHARE = 3
          );
          const joinedSec = Number(p.joinedAt ?? 0);
          const isDeafened = p.attributes?.deafened === "1";
          const micTrack = (p.tracks ?? []).find((t) => t.source === 2); // TrackSource.MICROPHONE = 2
          return {
            isDeafened,
            isMuted: isDeafened || !micTrack || micTrack.muted,
            identity: p.identity,
            name: p.name || username || "Member",
            username,
            avatarColor,
            avatarUrl,
            isScreenSharing,
            isCameraOn,
            joinedAt: joinedSec > 0 ? joinedSec * 1000 : null,
          };
        });
      })
    );

    return { occupancy, roomCreatedAt, roomSids: Object.fromEntries(rooms.map(r => [r.name, r.sid])) };
  } catch (error) {
    console.warn(
      "[livekit] occupancy fetch skipped:",
      error instanceof Error ? error.message : error
    );
    return null;
  }
}
