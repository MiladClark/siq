import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import {
  baseIdentityOf,
  isScreenCompanionIdentity,
  makeScreenCompanionIdentity,
} from "@siq/shared/lib/screen-identity";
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

export type LiveKitTokenMode = "participant" | "screen_companion";

export async function createLiveKitRoomToken(params: {
  roomName: string;
  userId: string;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  role: "admin" | "member";
  mode?: LiveKitTokenMode;
}): Promise<string> {
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!apiKey || !apiSecret) {
    throw new Error("LiveKit credentials are not configured.");
  }

  const isCompanion = params.mode === "screen_companion";
  const identity = isCompanion ? makeScreenCompanionIdentity(params.userId) : params.userId;

  const at = new AccessToken(apiKey, apiSecret, {
    identity,
    name: isCompanion ? `${params.displayName} (Screen)` : params.displayName,
    metadata: JSON.stringify(
      isCompanion
        ? {
            companionOf: params.userId,
            kind: "screen_companion",
            username: params.username,
          }
        : {
            username: params.username,
            avatarColor: params.avatarColor,
            avatarUrl: params.avatarUrl,
            bannerUrl: params.bannerUrl,
            role: params.role,
          }
    ),
    ttl: "6h",
  });

  if (isCompanion) {
    at.addGrant({
      roomJoin: true,
      room: params.roomName,
      canPublish: true,
      canPublishSources: [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
      canSubscribe: false,
      canPublishData: false,
    });
  } else {
    at.addGrant({
      roomJoin: true,
      room: params.roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
  }

  return at.toJwt();
}

export interface VoiceOccupancySnapshot {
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
        if (!room.numParticipants) return;
        const createdSec = Number(room.creationTime ?? 0);
        if (createdSec > 0) {
          roomCreatedAt[room.name] = createdSec * 1000;
        }
        const participants = await client.listParticipants(room.name);
        const companionScreenOwners = new Set<string>();
        for (const p of participants) {
          if (!isScreenCompanionIdentity(p.identity)) continue;
          const hasScreen = (p.tracks ?? []).some(
            (t) => t.source === TrackSource.SCREEN_SHARE && !t.muted
          );
          if (hasScreen) {
            companionScreenOwners.add(baseIdentityOf(p.identity));
          }
        }

        const visible = participants
          .filter((p) => !isScreenCompanionIdentity(p.identity))
          .map((p) => {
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
              (t) => t.source === TrackSource.CAMERA && !t.muted
            );
            const isScreenSharing =
              companionScreenOwners.has(p.identity) ||
              (p.tracks ?? []).some((t) => t.source === TrackSource.SCREEN_SHARE && !t.muted);
            const joinedSec = Number(p.joinedAt ?? 0);
            return {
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

        if (visible.length > 0) {
          occupancy[room.name] = visible;
        }
      })
    );

    return { occupancy, roomCreatedAt };
  } catch (error) {
    console.warn(
      "[livekit] occupancy fetch skipped:",
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

export async function fetchVoiceOccupancy(): Promise<VoiceOccupancyMap | null> {
  const snap = await fetchVoiceOccupancySnapshot();
  return snap ? snap.occupancy : null;
}
