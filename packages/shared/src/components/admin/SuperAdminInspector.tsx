"use client";

import { mediaUrl } from "@/lib/client-api";
import type {
  AdminInviteRow,
  AdminServerRow,
  AdminUserRow,
} from "@siq/shared/lib/admin-types";
import { Avatar, resolveDisplayStatus } from "@siq/shared/components/ui/Avatar";
import {
  Ban,
  Check,
  Copy,
  Crown,
  Hash,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  RotateCcw,
  Server,
  Shield,
  Trash2,
  UserMinus,
  Volume2,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import {
  formatAbsoluteDate,
  formatCount,
  formatRelativeTime,
  formatShortDate,
  serverInitials,
} from "./admin-format";

interface ServerInspectorProps {
  server: AdminServerRow;
  busyKey: string | null;
  onClose: () => void;
  onSelectUser: (userId: string) => void;
  onDeleteServer: (server: AdminServerRow) => void;
  onKickMember: (server: AdminServerRow, userId: string, username: string) => void;
  onToggleInviteRevoke: (invite: AdminInviteRow) => void;
  onDeleteInvite: (invite: AdminInviteRow) => void;
  onCopyText: (value: string, label: string) => void;
}

export function ServerInspectorPanel({
  server,
  busyKey,
  onClose,
  onSelectUser,
  onDeleteServer,
  onKickMember,
  onToggleInviteRevoke,
  onDeleteInvite,
  onCopyText,
}: ServerInspectorProps) {
  const [subTab, setSubTab] = useState<"members" | "channels" | "invites">("members");
  const [memberQuery, setMemberQuery] = useState("");
  const [copiedId, setCopiedId] = useState(false);

  const filteredMembers = server.members.filter((m) => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      m.displayName.toLowerCase().includes(q) ||
      m.username.toLowerCase().includes(q) ||
      (m.email && m.email.toLowerCase().includes(q)) ||
      (m.nickname && m.nickname.toLowerCase().includes(q))
    );
  });

  function copyId() {
    onCopyText(server.id, "Server ID");
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1400);
  }

  return (
    <motion.aside
      key={`srv-inspector-${server.id}`}
      initial={{ x: 32, opacity: 0 }}
      animate={{ x: 0, opacity: 1, transition: { type: "spring", stiffness: 420, damping: 36 } }}
      exit={{ x: 24, opacity: 0, transition: { duration: 0.14 } }}
      aria-label={`Inspect server ${server.name}`}
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[540px] flex-col border-l border-white/[0.08] bg-[var(--siq-sidebar)] shadow-2xl"
    >
      {/* Accent strip */}
      <div
        className="h-1.5 w-full shrink-0"
        style={{ backgroundColor: server.accentColor || "#10B981" }}
      />

      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="flex min-w-0 items-center gap-3.5">
          {server.iconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaUrl(server.iconUrl)}
              alt={server.name}
              className="h-11 w-11 shrink-0 rounded-xl object-cover"
              style={{ backgroundColor: server.accentColor }}
            />
          ) : (
            <span
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-sm font-bold tracking-tight text-zinc-950 select-none"
              style={{ backgroundColor: server.accentColor || "#10B981" }}
            >
              {serverInitials(server.name, server.tag)}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 dir="auto" className="truncate text-base font-semibold tracking-tight text-zinc-100">
                {server.name}
              </h2>
              {server.tag && (
                <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-300">
                  {server.tag}
                </span>
              )}
              {server.isDefault && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-emerald-300">
                  Default
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-zinc-400">
              <span>Created {formatAbsoluteDate(server.createdAt)}</span>
              <button
                type="button"
                onClick={copyId}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-500 transition-colors hover:text-zinc-200"
                title="Copy Server ID"
              >
                {copiedId ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {server.id.slice(0, 8)}
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100 active:scale-[0.97]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Owner + Metric strip */}
      <div className="border-b border-white/[0.06] bg-[var(--siq-content)] px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
              Server Creator / Owner
            </p>
            {server.owner ? (
              <button
                type="button"
                onClick={() => onSelectUser(server.owner!.id)}
                className="mt-1.5 flex items-center gap-2 rounded-lg py-0.5 pr-2 text-left transition-colors hover:bg-white/[0.05]"
              >
                <Avatar
                  name={server.owner.displayName}
                  color={server.owner.avatarColor}
                  avatarUrl={server.owner.avatarUrl}
                  size="xs"
                />
                <span dir="auto" className="text-[13px] font-medium text-zinc-100">
                  {server.owner.displayName}
                </span>
                <span className="font-mono text-[11.5px] text-zinc-400">
                  @{server.owner.username}
                </span>
              </button>
            ) : (
              <p className="mt-1 text-xs text-zinc-500">No owner assigned (account deleted)</p>
            )}
          </div>

          <button
            type="button"
            disabled={busyKey === `del-srv:${server.id}`}
            onClick={() => onDeleteServer(server)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-500/12 px-3 text-xs font-medium text-rose-300 ring-1 ring-inset ring-rose-500/25 transition-colors hover:bg-rose-500/20 hover:text-rose-200 active:scale-[0.98] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Server
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-4 divide-x divide-white/[0.06] rounded-lg bg-[var(--siq-sunken)] py-2.5 text-center">
          <div className="px-2">
            <div className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
              {formatCount(server.memberCount)}
            </div>
            <div className="mt-0.5 text-[10.5px] text-zinc-500">
              Members ({server.onlineMemberCount} on)
            </div>
          </div>
          <div className="px-2">
            <div className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
              {formatCount(server.textChannelCount + server.voiceChannelCount)}
            </div>
            <div className="mt-0.5 text-[10.5px] text-zinc-500">
              {server.textChannelCount}T / {server.voiceChannelCount}V
            </div>
          </div>
          <div className="px-2">
            <div className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
              {formatCount(server.messageCount)}
            </div>
            <div className="mt-0.5 text-[10.5px] text-zinc-500">Messages</div>
          </div>
          <div className="px-2">
            <div className="font-mono text-sm font-semibold tabular-nums text-emerald-400">
              {formatCount(server.liveVoiceCount)}
            </div>
            <div className="mt-0.5 text-[10.5px] text-zinc-500">In Voice</div>
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-white/[0.06] px-5 pt-2">
        {(
          [
            { id: "members", label: "Members", count: server.members.length },
            { id: "channels", label: "Channels", count: server.channels.length },
            { id: "invites", label: "Invites", count: server.invites.length },
          ] as const
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`relative px-3 py-2 text-xs font-medium transition-colors ${
                active ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span>{tab.label}</span>
              <span className="ml-1.5 font-mono text-[10.5px] tabular-nums text-zinc-500">
                {tab.count}
              </span>
              {active && (
                <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-emerald-500" />
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {subTab === "members" && (
          <div>
            <div className="mb-3">
              <input
                type="search"
                value={memberQuery}
                onChange={(e) => setMemberQuery(e.target.value)}
                placeholder="Filter joined members by name, @username, or email..."
                className="h-9 w-full rounded-lg bg-[var(--siq-sunken)] px-3 text-xs text-zinc-100 placeholder:text-zinc-500 ring-1 ring-inset ring-white/[0.07] outline-none focus:ring-emerald-500/50"
              />
            </div>

            {filteredMembers.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                No matching members in this server.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {filteredMembers.map((member) => {
                  const status = resolveDisplayStatus(member.isOnline, member.presenceStatus);
                  const kicking = busyKey === `kick:${server.id}:${member.userId}`;
                  return (
                    <div
                      key={member.userId}
                      className="flex items-start justify-between gap-3 py-3 first:pt-1"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <button
                          type="button"
                          onClick={() => onSelectUser(member.userId)}
                          className="mt-0.5 shrink-0"
                          title={`Inspect @${member.username}`}
                        >
                          <Avatar
                            name={member.displayName}
                            color={member.avatarColor}
                            avatarUrl={member.avatarUrl}
                            size="sm"
                            status={status}
                            ringClassName="ring-[var(--siq-sidebar)]"
                          />
                        </button>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectUser(member.userId)}
                              dir="auto"
                              className="truncate text-[13px] font-medium text-zinc-100 transition-colors hover:text-emerald-400"
                            >
                              {member.displayName}
                            </button>
                            <span className="font-mono text-[11px] text-zinc-500">
                              @{member.username}
                            </span>
                            {member.isOwner && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300">
                                <Crown className="h-2.5 w-2.5" />
                                Owner
                              </span>
                            )}
                            {member.globalRole === "admin" && (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-300">
                                <Shield className="h-2.5 w-2.5" />
                                Super Admin
                              </span>
                            )}
                          </div>

                          {member.nickname && (
                            <p className="mt-0.5 text-[11px] text-zinc-400">
                              Nickname: <span className="text-zinc-200">{member.nickname}</span>
                            </p>
                          )}

                          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-zinc-500">
                            <span title={formatAbsoluteDate(member.joinedAt)}>
                              Joined {formatShortDate(member.joinedAt)} ({formatRelativeTime(member.joinedAt)})
                            </span>
                            {member.email && (
                              <span className="truncate font-mono text-[10.5px] text-zinc-500">
                                {member.email}
                              </span>
                            )}
                          </div>

                          {member.roles.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {member.roles.map((r) => (
                                <span
                                  key={r.id}
                                  className="inline-flex items-center gap-1 rounded bg-white/[0.05] px-1.5 py-0.5 text-[10.5px] text-zinc-300"
                                >
                                  <span
                                    className="h-1.5 w-1.5 rounded-full"
                                    style={{ backgroundColor: r.color }}
                                  />
                                  {r.name}
                                  {r.isAdmin && (
                                    <span className="font-mono text-[9px] uppercase text-zinc-500">
                                      admin
                                    </span>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {!member.isOwner && (
                        <button
                          type="button"
                          disabled={kicking}
                          onClick={() => onKickMember(server, member.userId, member.username)}
                          title={`Remove @${member.username} from ${server.name}`}
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300 active:scale-[0.98] disabled:opacity-40"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {subTab === "channels" && (
          <div className="divide-y divide-white/[0.06]">
            {server.channels.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                No channels in this server.
              </div>
            ) : (
              server.channels.map((ch) => (
                <div key={ch.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {ch.type === "voice" ? (
                      <Volume2 className="h-4 w-4 shrink-0 text-zinc-400" />
                    ) : (
                      <Hash className="h-4 w-4 shrink-0 text-zinc-400" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span dir="auto" className="truncate text-[13px] font-medium text-zinc-100">
                          {ch.name}
                        </span>
                        {ch.isPrivate && <Lock className="h-3 w-3 shrink-0 text-amber-400/80" />}
                      </div>
                      <div className="font-mono text-[10.5px] text-zinc-500">
                        /{ch.slug} · created {formatShortDate(ch.createdAt)}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums text-zinc-400">
                    {ch.type === "voice" ? (
                      <span
                        className={
                          ch.liveVoiceCount > 0 ? "font-medium text-emerald-400" : "text-zinc-500"
                        }
                      >
                        {ch.liveVoiceCount} live
                      </span>
                    ) : (
                      <span>{formatCount(ch.messageCount)} msgs</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === "invites" && (
          <div className="divide-y divide-white/[0.06]">
            {server.invites.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                No invite codes have been generated for this server.
              </div>
            ) : (
              server.invites.map((inv) => {
                const busy = busyKey === `inv:${inv.id}`;
                return (
                  <div key={inv.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onCopyText(inv.code, "Invite code")}
                          className="font-mono text-xs font-semibold tracking-wide text-zinc-100 transition-colors hover:text-emerald-400"
                          title="Copy invite code"
                        >
                          {inv.code}
                        </button>
                        <InviteStatusBadge status={inv.status} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[11px] text-zinc-500">
                        <span className="font-mono tabular-nums">
                          {inv.usesCount}/{inv.maxUses} uses
                        </span>
                        {inv.createdBy && (
                          <span>by @{inv.createdBy.username}</span>
                        )}
                        <span>{formatShortDate(inv.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onToggleInviteRevoke(inv)}
                        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] active:scale-[0.98] disabled:opacity-40"
                        title={inv.revoked ? "Restore invite" : "Revoke invite"}
                      >
                        {inv.revoked ? (
                          <>
                            <RotateCcw className="h-3 w-3" />
                            Restore
                          </>
                        ) : (
                          <>
                            <Ban className="h-3 w-3 text-amber-300" />
                            Revoke
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDeleteInvite(inv)}
                        className="grid h-7 w-7 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-rose-500/15 hover:text-rose-300 active:scale-[0.98] disabled:opacity-40"
                        title="Delete invite permanently"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </motion.aside>
  );
}

interface UserInspectorProps {
  user: AdminUserRow;
  isSelf: boolean;
  busyKey: string | null;
  onClose: () => void;
  onSelectServer: (serverId: string) => void;
  onKickFromServer: (serverId: string, serverName: string, user: AdminUserRow) => void;
  onDeleteUser: (user: AdminUserRow) => void;
  onCopyText: (value: string, label: string) => void;
}

export function UserInspectorPanel({
  user,
  isSelf,
  busyKey,
  onClose,
  onSelectServer,
  onKickFromServer,
  onDeleteUser,
  onCopyText,
}: UserInspectorProps) {
  const [copiedId, setCopiedId] = useState(false);
  const status = resolveDisplayStatus(user.isOnline, user.presenceStatus);
  const ownedMemberships = user.memberships.filter((m) => m.isOwner);
  const joinedMemberships = user.memberships.filter((m) => !m.isOwner);

  function copyId() {
    onCopyText(user.id, "User ID");
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1400);
  }

  return (
    <motion.aside
      key={`usr-inspector-${user.id}`}
      initial={{ x: 32, opacity: 0 }}
      animate={{ x: 0, opacity: 1, transition: { type: "spring", stiffness: 420, damping: 36 } }}
      exit={{ x: 24, opacity: 0, transition: { duration: 0.14 } }}
      aria-label={`Inspect user ${user.username}`}
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[520px] flex-col border-l border-white/[0.08] bg-[var(--siq-sidebar)] shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <Avatar
            name={user.displayName}
            color={user.avatarColor}
            avatarUrl={user.avatarUrl}
            size="lg"
            status={status}
            ringClassName="ring-[var(--siq-sidebar)]"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 dir="auto" className="truncate text-base font-semibold tracking-tight text-zinc-100">
                {user.displayName}
              </h2>
              {user.role === "admin" && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-emerald-300">
                  <Shield className="h-2.5 w-2.5" />
                  Super Admin
                </span>
              )}
              {isSelf && (
                <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                  You
                </span>
              )}
            </div>
            <p className="mt-0.5 font-mono text-xs text-zinc-400">@{user.username}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
              <span>Registered {formatShortDate(user.createdAt)}</span>
              <button
                type="button"
                onClick={copyId}
                className="inline-flex items-center gap-1 font-mono transition-colors hover:text-zinc-200"
              >
                {copiedId ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {user.id.slice(0, 8)}
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100 active:scale-[0.97]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
        {/* Account Details Grid */}
        <section>
          <h3 className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-zinc-500">
            Account Metadata
          </h3>
          <div className="mt-2.5 divide-y divide-white/[0.06] rounded-xl bg-[var(--siq-content)] px-4">
            <div className="flex items-center justify-between gap-3 py-2.5 text-xs">
              <span className="inline-flex items-center gap-2 text-zinc-400">
                <Mail className="h-3.5 w-3.5 text-zinc-500" />
                Email
              </span>
              {user.email ? (
                <button
                  type="button"
                  onClick={() => onCopyText(user.email!, "Email")}
                  className="truncate font-mono text-[11.5px] text-zinc-200 hover:text-emerald-400"
                >
                  {user.email}
                </button>
              ) : (
                <span className="text-zinc-500">None</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5 text-xs">
              <span className="inline-flex items-center gap-2 text-zinc-400">
                <KeyRound className="h-3.5 w-3.5 text-zinc-500" />
                Sign-in Methods
              </span>
              <div className="flex items-center gap-1.5">
                {user.googleLinked && (
                  <span className="rounded bg-white/[0.07] px-2 py-0.5 font-mono text-[10.5px] text-zinc-200">
                    Google
                  </span>
                )}
                {user.hasPassword && (
                  <span className="rounded bg-white/[0.07] px-2 py-0.5 font-mono text-[10.5px] text-zinc-200">
                    Password
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5 text-xs">
              <span className="inline-flex items-center gap-2 text-zinc-400">
                <MessageSquare className="h-3.5 w-3.5 text-zinc-500" />
                Total Messages
              </span>
              <span className="font-mono tabular-nums text-zinc-200">
                {formatCount(user.messageCount)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5 text-xs">
              <span className="text-zinc-400">Registered At</span>
              <span className="font-mono text-[11.5px] text-zinc-300">
                {formatAbsoluteDate(user.createdAt)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5 text-xs">
              <span className="text-zinc-400">Last Active</span>
              <span className="font-mono text-[11.5px] text-zinc-300" title={formatAbsoluteDate(user.lastSeenAt)}>
                {user.isOnline ? (
                  <span className="text-emerald-400">Online now</span>
                ) : (
                  formatRelativeTime(user.lastSeenAt)
                )}
              </span>
            </div>
          </div>
        </section>

        {/* Servers Created (Owned) */}
        <section>
          <div className="flex items-center justify-between">
            <h3 className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-zinc-500">
              <Crown className="h-3 w-3 text-amber-400" />
              Servers Created ({ownedMemberships.length})
            </h3>
          </div>
          {ownedMemberships.length === 0 ? (
            <p className="mt-2 rounded-xl bg-[var(--siq-content)] px-4 py-3 text-xs text-zinc-500">
              Has not created any servers.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-white/[0.06] rounded-xl bg-[var(--siq-content)] px-4">
              {ownedMemberships.map((m) => (
                <button
                  key={m.serverId}
                  type="button"
                  onClick={() => onSelectServer(m.serverId)}
                  className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:text-emerald-400"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <MiniServerIcon
                      name={m.serverName}
                      tag={m.serverTag}
                      iconUrl={m.serverIconUrl}
                      accentColor={m.serverAccentColor}
                    />
                    <div className="min-w-0">
                      <div dir="auto" className="truncate text-[13px] font-medium text-zinc-100">
                        {m.serverName}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Created {formatShortDate(m.joinedAt)}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-500">Inspect</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Servers Joined */}
        <section>
          <h3 className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-zinc-500">
            <Server className="h-3 w-3 text-zinc-400" />
            Joined Servers ({joinedMemberships.length})
          </h3>
          {joinedMemberships.length === 0 ? (
            <p className="mt-2 rounded-xl bg-[var(--siq-content)] px-4 py-3 text-xs text-zinc-500">
              Has not joined any other servers.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-white/[0.06] rounded-xl bg-[var(--siq-content)] px-4">
              {joinedMemberships.map((m) => {
                const kicking = busyKey === `kick:${m.serverId}:${user.id}`;
                return (
                  <div key={m.serverId} className="flex items-center justify-between gap-3 py-3">
                    <button
                      type="button"
                      onClick={() => onSelectServer(m.serverId)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <MiniServerIcon
                        name={m.serverName}
                        tag={m.serverTag}
                        iconUrl={m.serverIconUrl}
                        accentColor={m.serverAccentColor}
                      />
                      <div className="min-w-0">
                        <div dir="auto" className="truncate text-[13px] font-medium text-zinc-100 hover:text-emerald-400">
                          {m.serverName}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                          <span>Joined {formatShortDate(m.joinedAt)}</span>
                          {m.roles.map((r) => (
                            <span
                              key={r.id}
                              className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-300"
                            >
                              {r.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={kicking}
                      onClick={() => onKickFromServer(m.serverId, m.serverName, user)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300 active:scale-[0.98] disabled:opacity-40"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Danger Zone */}
        {user.role !== "admin" && !isSelf && (
          <section className="rounded-xl bg-rose-500/[0.06] p-4 ring-1 ring-inset ring-rose-500/20">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h4 className="text-xs font-semibold text-rose-200">Delete Account</h4>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-zinc-400">
                  Permanently removes @{user.username}, their memberships, DMs, and messages.
                </p>
              </div>
              <button
                type="button"
                disabled={busyKey === `del-usr:${user.id}`}
                onClick={() => onDeleteUser(user)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-rose-500 px-3 text-xs font-semibold text-white transition-colors hover:bg-rose-400 active:scale-[0.98] disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete User
              </button>
            </div>
          </section>
        )}
      </div>
    </motion.aside>
  );
}

export function MiniServerIcon({
  name,
  tag,
  iconUrl,
  accentColor,
}: {
  name: string;
  tag?: string | null;
  iconUrl?: string | null;
  accentColor: string;
}) {
  if (iconUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={mediaUrl(iconUrl)}
        alt={name}
        className="h-8 w-8 shrink-0 rounded-lg object-cover"
        style={{ backgroundColor: accentColor }}
      />
    );
  }
  return (
    <span
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[11px] font-bold tracking-tight text-zinc-950 select-none"
      style={{ backgroundColor: accentColor || "#10B981" }}
      aria-hidden="true"
    >
      {serverInitials(name, tag)}
    </span>
  );
}

export function InviteStatusBadge({ status }: { status: AdminInviteRow["status"] }) {
  const styles: Record<AdminInviteRow["status"], string> = {
    active: "bg-emerald-500/15 text-emerald-300",
    revoked: "bg-rose-500/15 text-rose-300",
    expired: "bg-amber-500/15 text-amber-300",
    exhausted: "bg-zinc-500/20 text-zinc-300",
  };
  return (
    <span
      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${styles[status]}`}
    >
      {status}
    </span>
  );
}
