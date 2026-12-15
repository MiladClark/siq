import type { PresenceStatus } from "@siq/shared/lib/types";

export interface AdminActorSummary {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl: string | null;
}

export interface AdminServerSummary {
  id: string;
  name: string;
  tag: string | null;
  accentColor: string;
  iconUrl: string | null;
}

export interface AdminRoleTag {
  id: string;
  name: string;
  color: string;
  isAdmin: boolean;
}

export interface AdminServerMemberRow {
  userId: string;
  username: string;
  displayName: string;
  email: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  globalRole: "admin" | "member";
  presenceStatus: PresenceStatus;
  lastSeenAt: string;
  isOnline: boolean;
  nickname: string | null;
  joinedAt: string;
  isOwner: boolean;
  roles: AdminRoleTag[];
}

export interface AdminServerChannelRow {
  id: string;
  name: string;
  slug: string;
  type: "text" | "voice";
  isPrivate: boolean;
  messageCount: number;
  liveVoiceCount: number;
  createdAt: string;
}

export type AdminInviteStatus = "active" | "revoked" | "expired" | "exhausted";

export interface AdminInviteRow {
  id: string;
  code: string;
  serverId: string | null;
  serverName: string | null;
  serverTag: string | null;
  createdBy: AdminActorSummary | null;
  maxUses: number;
  usesCount: number;
  expiresAt: string | null;
  revoked: boolean;
  createdAt: string;
  status: AdminInviteStatus;
}

export interface AdminServerRow {
  id: string;
  name: string;
  tag: string | null;
  iconUrl: string | null;
  bannerUrl: string | null;
  accentColor: string;
  isDefault: boolean;
  createdAt: string;
  owner: AdminActorSummary | null;
  memberCount: number;
  onlineMemberCount: number;
  textChannelCount: number;
  voiceChannelCount: number;
  messageCount: number;
  liveVoiceCount: number;
  activeInviteCount: number;
  lastActivityAt: string | null;
  members: AdminServerMemberRow[];
  channels: AdminServerChannelRow[];
  invites: AdminInviteRow[];
}

export interface AdminUserMembership {
  serverId: string;
  serverName: string;
  serverTag: string | null;
  serverAccentColor: string;
  serverIconUrl: string | null;
  joinedAt: string;
  nickname: string | null;
  isOwner: boolean;
  roles: AdminRoleTag[];
}

export interface AdminUserRow {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  role: "admin" | "member";
  presenceStatus: PresenceStatus;
  customActivity: string | null;
  googleLinked: boolean;
  hasPassword: boolean;
  lastSeenAt: string;
  createdAt: string;
  isOnline: boolean;
  ownedServerCount: number;
  joinedServerCount: number;
  messageCount: number;
  memberships: AdminUserMembership[];
}

export interface AdminActivityEvent {
  id: string;
  type: "user_registered" | "server_created" | "member_joined";
  timestamp: string;
  actor: AdminActorSummary;
  server?: AdminServerSummary;
}

export interface AdminOverviewStats {
  totalUsers: number;
  onlineUsers: number;
  googleUsers: number;
  usersLast7d: number;
  totalServers: number;
  serversLast7d: number;
  totalMemberships: number;
  totalChannels: number;
  textChannels: number;
  voiceChannels: number;
  totalMessages: number;
  messagesLast24h: number;
  totalDms: number;
  activeInvites: number;
  liveVoiceUsers: number;
}

export interface AdminDashboardSnapshot {
  generatedAt: string;
  currentAdmin: {
    id: string;
    username: string;
    displayName: string;
    email: string | null;
    avatarColor: string;
    avatarUrl: string | null;
  };
  stats: AdminOverviewStats;
  servers: AdminServerRow[];
  users: AdminUserRow[];
  invites: AdminInviteRow[];
  recentActivity: AdminActivityEvent[];
}
