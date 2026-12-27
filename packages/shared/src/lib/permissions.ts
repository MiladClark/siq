import type {
  ChannelItem,
  RoleItem,
  RolePermissions,
  ServerDetail,
} from "@siq/shared/lib/types";

export type EffectivePermissions = Required<RolePermissions>;

export const ALL_PERMISSIONS_TRUE: EffectivePermissions = {
  manageServer: true,
  manageChannels: true,
  createInvites: true,
  kickMembers: true,
  banMembers: true,
  muteMembers: true,
  moveMembers: true,
  manageMessages: true,
  sendMessages: true,
  connectVoice: true,
  streamScreen: true,
};

export const EMPTY_PERMISSIONS: EffectivePermissions = {
  manageServer: false,
  manageChannels: false,
  createInvites: false,
  kickMembers: false,
  banMembers: false,
  muteMembers: false,
  moveMembers: false,
  manageMessages: false,
  sendMessages: true,
  connectVoice: true,
  streamScreen: true,
};

/* Ignore retired seed records without deleting an existing server’s data. */
export function isCustomServerRole(role: { isDefault: boolean; name?: string; position?: number; permissions: RolePermissions }) {
  return !role.isDefault && !(role.name === "Admin" && role.position === 10 &&
    (role.permissions as { administrator?: boolean } | null)?.administrator === true);
}

export function editablePermissions(stored: RolePermissions) {
  const clean: RolePermissions = {};
  for (const key of Object.keys(ALL_PERMISSIONS_TRUE) as (keyof RolePermissions)[]) {
    if (typeof stored?.[key] === "boolean") clean[key] = stored[key];
  }
  return clean;
}

export function computeEffectivePermissions(params: {
  userId: string;
  ownerId: string | null;
  serverRoles: Array<{ id: string; isDefault: boolean; permissions: RolePermissions }>;
  assignedRoleIds: string[];
}): EffectivePermissions {
  if (params.ownerId && params.ownerId === params.userId) {
    return ALL_PERMISSIONS_TRUE;
  }

  const assignedSet = new Set(params.assignedRoleIds);
  const assigned = params.serverRoles.filter(r => isCustomServerRole(r) && assignedSet.has(r.id));
  if (!assigned.length) return EMPTY_PERMISSIONS;

  const merged = { ...EMPTY_PERMISSIONS };
  for (const key of Object.keys(merged) as (keyof RolePermissions)[]) {
    merged[key] = assigned.some(role => role.permissions?.[key] === true);
  }
  return merged;
}

export function canUserAccessChannel(params: {
  channel: Pick<ChannelItem, "isPrivate" | "allowedRoleIds">;
  permissions: EffectivePermissions;
  assignedRoleIds: string[];
}): boolean {
  if (!params.channel.isPrivate) return true;
  if (params.permissions.manageChannels) {
    return true;
  }
  const allowed = params.channel.allowedRoleIds ?? [];
  if (allowed.length === 0) return false;
  return params.assignedRoleIds.some((rid) => allowed.includes(rid));
}

export function getMemberRolesInServer(
  server: ServerDetail,
  userId: string
): RoleItem[] {
  const ids = new Set(server.memberRoleIds[userId] ?? []);
  return server.roles
    .filter((r) => isCustomServerRole(r) && ids.has(r.id))
    .sort((a, b) => b.position - a.position);
}

export const PERMISSION_DEFINITIONS: Array<{
  key: keyof RolePermissions;
  label: string;
  description: string;
}> = [
  {
    key: "manageServer",
    label: "Manage Server",
    description: "Edit server name, icon, banner, tag, and accent color.",
  },
  {
    key: "manageChannels",
    label: "Manage Channels",
    description: "Create, edit, lock, and delete text/voice channels and categories.",
  },
  {
    key: "createInvites",
    label: "Create Invites",
    description: "Generate invite codes and links for friends to join this server.",
  },
  {
    key: "kickMembers",
    label: "Kick Members",
    description: "Kick users from voice channels or remove them from the server.",
  },
  {
    key: "banMembers",
    label: "Ban Members",
    description: "Remove members and block their return until unbanned.",
  },
  {
    key: "muteMembers",
    label: "Server Mute Voice",
    description: "Server-mute members inside voice channels.",
  },
  {
    key: "moveMembers",
    label: "Move Members",
    description: "Move members from one voice channel to another.",
  },
  {
    key: "manageMessages",
    label: "Manage Messages",
    description: "Pin, unpin, or delete messages sent by other members.",
  },
  {
    key: "sendMessages",
    label: "Send Messages",
    description: "Post messages and upload attachments in text channels.",
  },
  {
    key: "connectVoice",
    label: "Connect to Voice",
    description: "Join and speak in voice channels.",
  },
  {
    key: "streamScreen",
    label: "Share Screen & Video",
    description: "Broadcast screen share or webcam inside voice channels.",
  },
];
