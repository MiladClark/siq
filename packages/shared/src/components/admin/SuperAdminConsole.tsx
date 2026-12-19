"use client";

import { apiFetch } from "@/lib/client-api";
import type {
  AdminActivityEvent,
  AdminDashboardSnapshot,
  AdminInviteRow,
  AdminInviteStatus,
  AdminServerRow,
  AdminUserRow,
} from "@siq/shared/lib/admin-types";
import { Avatar, resolveDisplayStatus } from "@siq/shared/components/ui/Avatar";
import { ConfirmProvider, useConfirm } from "@siq/shared/components/ui/ConfirmDialog";
import { SiqMark } from "@siq/shared/components/ui/SiqMark";
import { markAppReady } from "@siq/shared/components/ui/SplashScreen";
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Ban,
  ChevronRight,
  Copy,
  Crown,
  Hash,
  Link2,
  MessageSquare,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Shield,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatAbsoluteDate,
  formatCount,
  formatRelativeTime,
  formatShortDate,
} from "./admin-format";
import {
  InviteStatusBadge,
  MiniServerIcon,
  ServerInspectorPanel,
  UserInspectorPanel,
} from "./SuperAdminInspector";
import { SuperAdminCosmeticsPanel } from "./SuperAdminCosmeticsPanel";

type AdminTab = "overview" | "servers" | "users" | "invites" | "cosmetics";
type ActivityFilter = "all" | "user_registered" | "server_created" | "member_joined";
type ServerSort = "newest" | "members" | "messages" | "activity";
type UserFilter = "all" | "online" | "owners" | "no_servers" | "google" | "password";
type UserSort = "newest" | "last_seen" | "servers" | "messages";
type InviteFilter = "all" | AdminInviteStatus;

type InspectorSelection =
  | { kind: "server"; id: string }
  | { kind: "user"; id: string }
  | null;

interface ToastMessage {
  id: number;
  tone: "success" | "error";
  text: string;
}

export function SuperAdminConsole({
  initialData,
}: {
  initialData: AdminDashboardSnapshot;
}) {
  return (
    <ConfirmProvider>
      <SuperAdminConsoleInner initialData={initialData} />
    </ConfirmProvider>
  );
}

function SuperAdminConsoleInner({
  initialData,
}: {
  initialData: AdminDashboardSnapshot;
}) {
  const confirm = useConfirm();
  const [data, setData] = useState<AdminDashboardSnapshot>(initialData);
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [serverSort, setServerSort] = useState<ServerSort>("newest");
  const [userFilter, setUserFilter] = useState<UserFilter>("all");
  const [userSort, setUserSort] = useState<UserSort>("newest");
  const [inviteFilter, setInviteFilter] = useState<InviteFilter>("all");
  const [inspector, setInspector] = useState<InspectorSelection>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastSeq = useRef(0);

  useEffect(() => {
    markAppReady();
  }, []);

  const pushToast = useCallback((tone: "success" | "error", text: string) => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const refreshSnapshot = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const res = await apiFetch("/api/siqadmin/overview", { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      const next = (await res.json()) as AdminDashboardSnapshot;
      setData(next);
      setErrorBanner(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to refresh telemetry.";
      if (!silent) {
        setErrorBanner(message);
        pushToast("error", message);
      }
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, [pushToast]);

  // Periodic background sync every 30s when enabled and tab is visible
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshSnapshot(true);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, refreshSnapshot]);

  // Keyboard shortcuts: "/" focuses search, "Escape" closes inspector
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (e.key === "/" && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape" && inspector) {
        setInspector(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspector]);

  const handleCopyText = useCallback(
    (value: string, label: string) => {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        void navigator.clipboard.writeText(value).then(() => {
          pushToast("success", `${label} copied to clipboard.`);
        });
      }
    },
    [pushToast]
  );

  // Management Actions
  const handleDeleteServer = useCallback(
    async (server: AdminServerRow) => {
      const ok = await confirm({
        title: `Delete server "${server.name}"?`,
        message: (
          <span>
            This permanently deletes <strong>{server.name}</strong>, all{" "}
            {formatCount(server.textChannelCount + server.voiceChannelCount)} channels,{" "}
            {formatCount(server.messageCount)} messages, {formatCount(server.memberCount)} memberships,
            and all invite codes.
            {server.isDefault ? " Warning: this is currently marked as the default server." : ""}
          </span>
        ),
        confirmLabel: "Delete Server",
        danger: true,
        requireText: server.name,
      });
      if (!ok) return;

      setBusyKey(`del-srv:${server.id}`);
      try {
        const res = await apiFetch(`/api/siqadmin/servers/${server.id}`, {
          method: "DELETE",
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(body.error ?? "Failed to delete server.");
        setInspector((prev) => (prev?.kind === "server" && prev.id === server.id ? null : prev));
        pushToast("success", `Deleted server "${server.name}".`);
        await refreshSnapshot(true);
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to delete server.");
      } finally {
        setBusyKey(null);
      }
    },
    [confirm, pushToast, refreshSnapshot]
  );

  const handleKickMember = useCallback(
    async (serverId: string, serverName: string, userId: string, username: string) => {
      const ok = await confirm({
        title: `Remove @${username} from ${serverName}?`,
        message: `They will immediately lose access to ${serverName} and all of its channels until invited again.`,
        confirmLabel: "Remove Member",
        danger: true,
      });
      if (!ok) return;

      setBusyKey(`kick:${serverId}:${userId}`);
      try {
        const res = await apiFetch(
          `/api/siqadmin/servers/${serverId}/members/${userId}`,
          { method: "DELETE" }
        );
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(body.error ?? "Failed to remove member.");
        pushToast("success", `Removed @${username} from ${serverName}.`);
        await refreshSnapshot(true);
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to remove member.");
      } finally {
        setBusyKey(null);
      }
    },
    [confirm, pushToast, refreshSnapshot]
  );

  const handleToggleInviteRevoke = useCallback(
    async (invite: AdminInviteRow) => {
      const nextRevoked = !invite.revoked;
      setBusyKey(`inv:${invite.id}`);
      try {
        const res = await apiFetch(`/api/siqadmin/invites/${invite.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revoked: nextRevoked }),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(body.error ?? "Failed to update invite.");
        pushToast(
          "success",
          nextRevoked ? `Revoked invite ${invite.code}.` : `Restored invite ${invite.code}.`
        );
        await refreshSnapshot(true);
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to update invite.");
      } finally {
        setBusyKey(null);
      }
    },
    [pushToast, refreshSnapshot]
  );

  const handleDeleteInvite = useCallback(
    async (invite: AdminInviteRow) => {
      const ok = await confirm({
        title: `Delete invite ${invite.code}?`,
        message: "This invite record will be permanently removed from the database.",
        confirmLabel: "Delete Invite",
        danger: true,
      });
      if (!ok) return;

      setBusyKey(`inv:${invite.id}`);
      try {
        const res = await apiFetch(`/api/siqadmin/invites/${invite.id}`, {
          method: "DELETE",
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(body.error ?? "Failed to delete invite.");
        pushToast("success", `Deleted invite ${invite.code}.`);
        await refreshSnapshot(true);
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to delete invite.");
      } finally {
        setBusyKey(null);
      }
    },
    [confirm, pushToast, refreshSnapshot]
  );

  const handleDeleteUser = useCallback(
    async (target: AdminUserRow) => {
      const ok = await confirm({
        title: `Delete account @${target.username}?`,
        message: (
          <span>
            This permanently deletes <strong>{target.displayName}</strong> (@{target.username}),
            removes them from {target.joinedServerCount} server(s), and deletes all their messages
            and DM history. Any servers they own will remain without an owner.
          </span>
        ),
        confirmLabel: "Delete User",
        danger: true,
        requireText: target.username,
      });
      if (!ok) return;

      setBusyKey(`del-usr:${target.id}`);
      try {
        const res = await apiFetch(`/api/siqadmin/users/${target.id}`, {
          method: "DELETE",
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(body.error ?? "Failed to delete user.");
        setInspector((prev) => (prev?.kind === "user" && prev.id === target.id ? null : prev));
        pushToast("success", `Deleted user @${target.username}.`);
        await refreshSnapshot(true);
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to delete user.");
      } finally {
        setBusyKey(null);
      }
    },
    [confirm, pushToast, refreshSnapshot]
  );

  // Derived filtered/sorted views
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredActivity = useMemo(() => {
    return data.recentActivity.filter((ev) => {
      if (activityFilter !== "all" && ev.type !== activityFilter) return false;
      if (!normalizedQuery) return true;
      return (
        ev.actor.displayName.toLowerCase().includes(normalizedQuery) ||
        ev.actor.username.toLowerCase().includes(normalizedQuery) ||
        (ev.server && ev.server.name.toLowerCase().includes(normalizedQuery))
      );
    });
  }, [data.recentActivity, activityFilter, normalizedQuery]);

  const filteredServers = useMemo(() => {
    const list = data.servers.filter((srv) => {
      if (!normalizedQuery) return true;
      return (
        srv.name.toLowerCase().includes(normalizedQuery) ||
        (srv.tag && srv.tag.toLowerCase().includes(normalizedQuery)) ||
        (srv.owner &&
          (srv.owner.username.toLowerCase().includes(normalizedQuery) ||
            srv.owner.displayName.toLowerCase().includes(normalizedQuery))) ||
        srv.members.some(
          (m) =>
            m.username.toLowerCase().includes(normalizedQuery) ||
            m.displayName.toLowerCase().includes(normalizedQuery)
        )
      );
    });

    return [...list].sort((a, b) => {
      if (serverSort === "members") return b.memberCount - a.memberCount;
      if (serverSort === "messages") return b.messageCount - a.messageCount;
      if (serverSort === "activity") {
        const at = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
        const bt = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
        return bt - at;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [data.servers, normalizedQuery, serverSort]);

  const filteredUsers = useMemo(() => {
    const list = data.users.filter((u) => {
      if (userFilter === "online" && !u.isOnline) return false;
      if (userFilter === "owners" && u.ownedServerCount === 0) return false;
      if (userFilter === "no_servers" && u.joinedServerCount > 0) return false;
      if (userFilter === "google" && !u.googleLinked) return false;
      if (userFilter === "password" && !u.hasPassword) return false;

      if (!normalizedQuery) return true;
      return (
        u.displayName.toLowerCase().includes(normalizedQuery) ||
        u.username.toLowerCase().includes(normalizedQuery) ||
        (u.email && u.email.toLowerCase().includes(normalizedQuery)) ||
        u.memberships.some((m) => m.serverName.toLowerCase().includes(normalizedQuery))
      );
    });

    return [...list].sort((a, b) => {
      if (userSort === "last_seen") {
        return new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime();
      }
      if (userSort === "servers") return b.joinedServerCount - a.joinedServerCount;
      if (userSort === "messages") return b.messageCount - a.messageCount;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [data.users, userFilter, userSort, normalizedQuery]);

  const filteredInvites = useMemo(() => {
    return data.invites.filter((inv) => {
      if (inviteFilter !== "all" && inv.status !== inviteFilter) return false;
      if (!normalizedQuery) return true;
      return (
        inv.code.toLowerCase().includes(normalizedQuery) ||
        (inv.serverName && inv.serverName.toLowerCase().includes(normalizedQuery)) ||
        (inv.createdBy &&
          (inv.createdBy.username.toLowerCase().includes(normalizedQuery) ||
            inv.createdBy.displayName.toLowerCase().includes(normalizedQuery)))
      );
    });
  }, [data.invites, inviteFilter, normalizedQuery]);

  const inspectedServer = useMemo(
    () =>
      inspector?.kind === "server"
        ? data.servers.find((s) => s.id === inspector.id) ?? null
        : null,
    [inspector, data.servers]
  );

  const inspectedUser = useMemo(
    () =>
      inspector?.kind === "user"
        ? data.users.find((u) => u.id === inspector.id) ?? null
        : null,
    [inspector, data.users]
  );

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: typeof Activity;
    badge?: number;
  }> = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "servers", label: "Servers", icon: Server, badge: data.stats.totalServers },
    { id: "users", label: "Users", icon: Users, badge: data.stats.totalUsers },
    { id: "invites", label: "Invites", icon: Link2, badge: data.stats.activeInvites },
    { id: "cosmetics", label: "Cosmetics Bank", icon: Sparkles },
  ];

  const searchPlaceholder: Record<AdminTab, string> = {
    overview: "Filter activity by username or server name...",
    servers: "Search servers by name, tag, owner, or joined member...",
    users: "Search users by name, @username, email, or server...",
    invites: "Search invite codes by code, server, or creator...",
    cosmetics: "Manage global Nameplates, Frames & Profile Effects",
  };

  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-[var(--siq-frame)] text-zinc-100 lg:flex-row">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden w-[248px] shrink-0 flex-col border-r border-white/[0.06] bg-[var(--siq-sidebar)] lg:flex">
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <SiqMark className="text-lg text-emerald-400" />
            <div>
              <div className="text-xs font-semibold tracking-tight text-zinc-100">
                siqord
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-400">
                Super Admin
              </div>
            </div>
          </div>
          <span
            className="inline-flex h-6 items-center rounded bg-emerald-500/12 px-1.5 font-mono text-[10px] font-medium text-emerald-300"
            title="Global admin role"
          >
            ROOT
          </span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Super admin sections">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition-colors active:scale-[0.99] ${
                  active
                    ? "bg-white/[0.08] text-zinc-100"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${active ? "text-emerald-400" : "text-zinc-500"}`}
                  />
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                    {formatCount(item.badge)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Admin Identity + Return link */}
        <div className="border-t border-white/[0.06] p-3.5">
          <div className="flex items-center gap-2.5 rounded-lg bg-[var(--siq-sunken)] px-2.5 py-2">
            <Avatar
              name={data.currentAdmin.displayName}
              color={data.currentAdmin.avatarColor}
              avatarUrl={data.currentAdmin.avatarUrl}
              size="sm"
              status="online"
              ringClassName="ring-[var(--siq-sunken)]"
            />
            <div className="min-w-0 flex-1">
              <div dir="auto" className="truncate text-xs font-medium text-zinc-100">
                {data.currentAdmin.displayName}
              </div>
              <div className="truncate font-mono text-[10.5px] text-zinc-500">
                @{data.currentAdmin.username}
              </div>
            </div>
          </div>

          <Link
            href="/"
            className="mt-2.5 flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-white/[0.05] text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.09] hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Workspace
          </Link>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--siq-content)]">
        {/* Mobile Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] bg-[var(--siq-sidebar)] px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2">
            <SiqMark className="text-base text-emerald-400" />
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-emerald-400">
              Super Admin
            </span>
          </div>
          <Link
            href="/"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 text-xs text-zinc-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            App
          </Link>
        </div>

        {/* Mobile Tab Strip */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-white/[0.06] bg-[var(--siq-sidebar)] px-3 py-2 lg:hidden">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-white/[0.1] text-zinc-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {item.label}
                {item.badge !== undefined && (
                  <span className="ml-1.5 font-mono text-[10.5px] text-zinc-500">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Top Utility Bar */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-[var(--siq-content)] px-4 py-3 sm:px-6">
          <div className="relative min-w-[220px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={searchPlaceholder[activeTab]}
              className="h-9 w-full rounded-lg bg-[var(--siq-sunken)] pr-8 pl-9 text-xs text-zinc-100 placeholder:text-zinc-500 ring-1 ring-inset ring-white/[0.07] outline-none transition-shadow focus:ring-emerald-500/50"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 sm:inline-block">
                /
              </kbd>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 font-mono text-[11px] transition-colors ${
                autoRefresh
                  ? "bg-emerald-500/12 text-emerald-300 ring-1 ring-inset ring-emerald-500/25"
                  : "bg-white/[0.05] text-zinc-400 hover:text-zinc-200"
              }`}
              title="Toggle 30-second live refresh"
            >
              <Radio className="h-3 w-3" />
              {autoRefresh ? "Live 30s" : "Paused"}
            </button>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void refreshSnapshot(false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.1] active:scale-[0.98] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>

            <span
              className="hidden font-mono text-[11px] tabular-nums text-zinc-500 xl:inline"
              title={`Last synced at ${formatAbsoluteDate(data.generatedAt)}`}
            >
              Synced {formatRelativeTime(data.generatedAt)}
            </span>
          </div>
        </header>

        {/* Inline Error Banner */}
        {errorBanner && (
          <div
            role="alert"
            className="mx-4 mt-4 flex items-center justify-between gap-3 rounded-lg bg-rose-500/12 px-4 py-2.5 text-xs text-rose-200 ring-1 ring-inset ring-rose-500/25 sm:mx-6"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-rose-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Active View Body */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
          {/* OVERVIEW VIEW */}
          {activeTab === "overview" && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
                    Platform Oversight
                  </p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-100">
                    Global Telemetry &amp; Activity
                  </h1>
                </div>
                <p className="font-mono text-xs text-zinc-500">
                  {formatCount(data.stats.totalUsers)} accounts · {formatCount(data.stats.totalServers)} servers · {formatCount(data.stats.totalMemberships)} memberships
                </p>
              </div>

              {/* Telemetry Strip — Flat, Hairline-Divided, No Boxed Card Clutter */}
              <section
                aria-label="Key metrics"
                className="grid grid-cols-2 divide-y divide-white/[0.06] border-y border-white/[0.06] sm:grid-cols-3 sm:divide-x sm:divide-y-0 xl:grid-cols-6"
              >
                <MetricCell
                  label="Registered Users"
                  value={formatCount(data.stats.totalUsers)}
                  sub={`+${formatCount(data.stats.usersLast7d)} last 7d`}
                  accent={data.stats.usersLast7d > 0}
                />
                <MetricCell
                  label="Online Now"
                  value={formatCount(data.stats.onlineUsers)}
                  sub={`${formatCount(data.stats.liveVoiceUsers)} in voice`}
                  accent={data.stats.onlineUsers > 0}
                />
                <MetricCell
                  label="Servers"
                  value={formatCount(data.stats.totalServers)}
                  sub={`+${formatCount(data.stats.serversLast7d)} last 7d`}
                />
                <MetricCell
                  label="Server Joins"
                  value={formatCount(data.stats.totalMemberships)}
                  sub={`${formatCount(data.stats.totalChannels)} channels`}
                />
                <MetricCell
                  label="Messages"
                  value={formatCount(data.stats.totalMessages)}
                  sub={`+${formatCount(data.stats.messagesLast24h)} last 24h`}
                />
                <MetricCell
                  label="Active Invites"
                  value={formatCount(data.stats.activeInvites)}
                  sub={`${formatCount(data.stats.totalDms)} DM threads`}
                />
              </section>

              {/* Asymmetric 2-Column Split: Activity Timeline (Left) + Snapshot Lists (Right) */}
              <div className="grid grid-cols-1 gap-8 xl:grid-cols-[1.45fr_1fr]">
                {/* Activity Timeline */}
                <section className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
                    <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                      Recent Registrations, Servers &amp; Joins
                    </h2>
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: "all", label: "All" },
                          { id: "user_registered", label: "Signups" },
                          { id: "server_created", label: "Servers Created" },
                          { id: "member_joined", label: "Server Joins" },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setActivityFilter(f.id)}
                          className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                            activityFilter === f.id
                              ? "bg-white/[0.1] text-zinc-100"
                              : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                    {filteredActivity.length === 0 ? (
                      <div className="py-12 text-center text-xs text-zinc-500">
                        No platform events match your filter.
                      </div>
                    ) : (
                      filteredActivity.slice(0, 35).map((ev) => (
                        <ActivityRow
                          key={ev.id}
                          event={ev}
                          onSelectUser={(id) => setInspector({ kind: "user", id })}
                          onSelectServer={(id) => setInspector({ kind: "server", id })}
                        />
                      ))
                    )}
                  </div>
                </section>

                {/* Right Rail: Latest Servers + Latest Users */}
                <div className="min-w-0 space-y-8">
                  <section>
                    <div className="flex items-center justify-between pb-3">
                      <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                        Latest Servers
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab("servers")}
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300"
                      >
                        View all
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                      {data.servers.slice(0, 6).map((srv) => (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => setInspector({ kind: "server", id: srv.id })}
                          className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-white/[0.025] px-2 -mx-2 rounded-lg"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <MiniServerIcon
                              name={srv.name}
                              tag={srv.tag}
                              iconUrl={srv.iconUrl}
                              accentColor={srv.accentColor}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span dir="auto" className="truncate text-[13px] font-medium text-zinc-100">
                                  {srv.name}
                                </span>
                                {srv.isDefault && (
                                  <span className="rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[9.5px] uppercase text-emerald-300">
                                    default
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-zinc-500">
                                Owner: {srv.owner ? `@${srv.owner.username}` : "None"} ·{" "}
                                {formatRelativeTime(srv.createdAt)}
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 text-right font-mono text-[11.5px] tabular-nums text-zinc-300">
                            <div>{formatCount(srv.memberCount)} mbrs</div>
                            <div className="text-[10.5px] text-zinc-500">
                              {srv.onlineMemberCount} online
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>

                  <section>
                    <div className="flex items-center justify-between pb-3">
                      <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                        Newest Registered Users
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab("users")}
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300"
                      >
                        View all
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                      {data.users.slice(0, 6).map((u) => {
                        const status = resolveDisplayStatus(u.isOnline, u.presenceStatus);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => setInspector({ kind: "user", id: u.id })}
                            className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-white/[0.025] px-2 -mx-2 rounded-lg"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <Avatar
                                name={u.displayName}
                                color={u.avatarColor}
                                avatarUrl={u.avatarUrl}
                                size="sm"
                                status={status}
                                ringClassName="ring-[var(--siq-content)]"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span dir="auto" className="truncate text-[13px] font-medium text-zinc-100">
                                    {u.displayName}
                                  </span>
                                  {u.role === "admin" && (
                                    <Shield className="h-3 w-3 shrink-0 text-emerald-400" />
                                  )}
                                </div>
                                <div className="truncate font-mono text-[11px] text-zinc-500">
                                  @{u.username}
                                  {u.googleLinked ? " · Google" : ""}
                                </div>
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono text-[11px] tabular-nums text-zinc-400">
                              <div>{u.joinedServerCount} srv</div>
                              <div className="text-[10.5px] text-zinc-500">
                                {formatRelativeTime(u.createdAt)}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </div>
              </div>
            </div>
          )}

          {/* SERVERS VIEW */}
          {activeTab === "servers" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
                    Servers Directory
                  </p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-100">
                    All Servers ({formatCount(filteredServers.length)})
                  </h1>
                  <p className="mt-1 text-xs text-zinc-400">
                    Click any server row to inspect every member who joined, their roles, channels, and invites.
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] text-zinc-500">Sort:</span>
                  {(
                    [
                      { id: "newest", label: "Newest" },
                      { id: "members", label: "Members" },
                      { id: "messages", label: "Messages" },
                      { id: "activity", label: "Active" },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setServerSort(s.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        serverSort === s.id
                          ? "bg-white/[0.1] text-zinc-100"
                          : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto border-t border-white/[0.06]">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.06] font-mono text-[10.5px] uppercase tracking-[0.1em] text-zinc-500">
                      <th className="py-3 pr-4 font-medium">Server</th>
                      <th className="py-3 pr-4 font-medium">Creator / Owner</th>
                      <th className="py-3 pr-4 font-medium">Members</th>
                      <th className="py-3 pr-4 font-medium">Channels</th>
                      <th className="py-3 pr-4 font-medium">Messages</th>
                      <th className="py-3 pr-4 font-medium">Created</th>
                      <th className="py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {filteredServers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-zinc-500">
                          No servers match &ldquo;{searchQuery}&rdquo;.
                        </td>
                      </tr>
                    ) : (
                      filteredServers.map((srv) => {
                        const selected = inspector?.kind === "server" && inspector.id === srv.id;
                        return (
                          <tr
                            key={srv.id}
                            onClick={() => setInspector({ kind: "server", id: srv.id })}
                            className={`cursor-pointer transition-colors ${
                              selected ? "bg-emerald-500/[0.07]" : "hover:bg-white/[0.03]"
                            }`}
                          >
                            <td className="py-3.5 pr-4">
                              <div className="flex items-center gap-3">
                                <MiniServerIcon
                                  name={srv.name}
                                  tag={srv.tag}
                                  iconUrl={srv.iconUrl}
                                  accentColor={srv.accentColor}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span dir="auto" className="truncate text-[13px] font-medium text-zinc-100">
                                      {srv.name}
                                    </span>
                                    {srv.tag && (
                                      <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-300">
                                        {srv.tag}
                                      </span>
                                    )}
                                    {srv.isDefault && (
                                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-emerald-300">
                                        Default
                                      </span>
                                    )}
                                  </div>
                                  {srv.liveVoiceCount > 0 && (
                                    <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10.5px] text-emerald-400">
                                      <Volume2 className="h-3 w-3" />
                                      {srv.liveVoiceCount} in voice now
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 pr-4">
                              {srv.owner ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspector({ kind: "user", id: srv.owner!.id });
                                  }}
                                  className="inline-flex items-center gap-2 rounded-md py-0.5 pr-1.5 transition-colors hover:text-emerald-400"
                                >
                                  <Avatar
                                    name={srv.owner.displayName}
                                    color={srv.owner.avatarColor}
                                    avatarUrl={srv.owner.avatarUrl}
                                    size="xs"
                                  />
                                  <div className="text-left">
                                    <div dir="auto" className="text-xs font-medium text-zinc-200">
                                      {srv.owner.displayName}
                                    </div>
                                    <div className="font-mono text-[10.5px] text-zinc-500">
                                      @{srv.owner.username}
                                    </div>
                                  </div>
                                </button>
                              ) : (
                                <span className="text-zinc-500">Orphaned</span>
                              )}
                            </td>

                            <td className="py-3.5 pr-4 font-mono tabular-nums">
                              <div className="text-zinc-100">{formatCount(srv.memberCount)}</div>
                              <div className="text-[10.5px] text-zinc-500">
                                {srv.onlineMemberCount} online
                              </div>
                            </td>

                            <td className="py-3.5 pr-4 font-mono tabular-nums text-zinc-300">
                              <span className="inline-flex items-center gap-1">
                                <Hash className="h-3 w-3 text-zinc-500" />
                                {srv.textChannelCount}
                              </span>
                              <span className="mx-1.5 text-zinc-600">/</span>
                              <span className="inline-flex items-center gap-1">
                                <Volume2 className="h-3 w-3 text-zinc-500" />
                                {srv.voiceChannelCount}
                              </span>
                            </td>

                            <td className="py-3.5 pr-4 font-mono tabular-nums text-zinc-300">
                              <div>{formatCount(srv.messageCount)}</div>
                              <div className="text-[10.5px] text-zinc-500">
                                {srv.lastActivityAt
                                  ? `last ${formatRelativeTime(srv.lastActivityAt)}`
                                  : "no msgs"}
                              </div>
                            </td>

                            <td
                              className="py-3.5 pr-4 font-mono text-[11px] text-zinc-400"
                              title={formatAbsoluteDate(srv.createdAt)}
                            >
                              <div>{formatShortDate(srv.createdAt)}</div>
                              <div className="text-[10.5px] text-zinc-500">
                                {formatRelativeTime(srv.createdAt)}
                              </div>
                            </td>

                            <td className="py-3.5 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDeleteServer(srv);
                                  }}
                                  disabled={busyKey === `del-srv:${srv.id}`}
                                  title={`Delete ${srv.name}`}
                                  className="grid h-7 w-7 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                                <ChevronRight className="h-4 w-4 text-zinc-600" />
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* USERS VIEW */}
          {activeTab === "users" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
                    Accounts Directory
                  </p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-100">
                    Registered Users ({formatCount(filteredUsers.length)})
                  </h1>
                  <p className="mt-1 text-xs text-zinc-400">
                    Inspect every account, see which servers they created or joined, or remove accounts.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "online", label: "Online" },
                        { id: "owners", label: "Server Owners" },
                        { id: "no_servers", label: "No Servers" },
                        { id: "google", label: "Google" },
                        { id: "password", label: "Password" },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setUserFilter(f.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          userFilter === f.id
                            ? "bg-white/[0.1] text-zinc-100"
                            : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <select
                    aria-label="Sort users"
                    value={userSort}
                    onChange={(e) => setUserSort(e.target.value as UserSort)}
                    className="h-8 rounded-md bg-[var(--siq-sunken)] px-2.5 text-xs text-zinc-200 ring-1 ring-inset ring-white/[0.08] outline-none focus:ring-emerald-500/50"
                  >
                    <option value="newest">Sort: Newest</option>
                    <option value="last_seen">Sort: Last Active</option>
                    <option value="servers">Sort: Most Servers</option>
                    <option value="messages">Sort: Most Messages</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto border-t border-white/[0.06]">
                <table className="w-full min-w-[860px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.06] font-mono text-[10.5px] uppercase tracking-[0.1em] text-zinc-500">
                      <th className="py-3 pr-4 font-medium">User</th>
                      <th className="py-3 pr-4 font-medium">Email &amp; Auth</th>
                      <th className="py-3 pr-4 font-medium">Servers</th>
                      <th className="py-3 pr-4 font-medium">Messages</th>
                      <th className="py-3 pr-4 font-medium">Last Active</th>
                      <th className="py-3 pr-4 font-medium">Registered</th>
                      <th className="py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-zinc-500">
                          No users match your current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => {
                        const status = resolveDisplayStatus(u.isOnline, u.presenceStatus);
                        const selected = inspector?.kind === "user" && inspector.id === u.id;
                        const canDelete = u.role !== "admin" && u.id !== data.currentAdmin.id;
                        return (
                          <tr
                            key={u.id}
                            onClick={() => setInspector({ kind: "user", id: u.id })}
                            className={`cursor-pointer transition-colors ${
                              selected ? "bg-emerald-500/[0.07]" : "hover:bg-white/[0.03]"
                            }`}
                          >
                            <td className="py-3.5 pr-4">
                              <div className="flex items-center gap-3">
                                <Avatar
                                  name={u.displayName}
                                  color={u.avatarColor}
                                  avatarUrl={u.avatarUrl}
                                  size="sm"
                                  status={status}
                                  ringClassName="ring-[var(--siq-content)]"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span dir="auto" className="truncate text-[13px] font-medium text-zinc-100">
                                      {u.displayName}
                                    </span>
                                    {u.role === "admin" && (
                                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-emerald-300">
                                        <Shield className="h-2.5 w-2.5" />
                                        Super
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono text-[11px] text-zinc-500">
                                    @{u.username}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 pr-4">
                              <div className="max-w-[220px] truncate font-mono text-[11px] text-zinc-300">
                                {u.email ?? <span className="text-zinc-600">—</span>}
                              </div>
                              <div className="mt-1 flex items-center gap-1">
                                {u.googleLinked && (
                                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                                    Google
                                  </span>
                                )}
                                {u.hasPassword && (
                                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                                    Pass
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-3.5 pr-4">
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                                <span className="text-zinc-200">
                                  {u.joinedServerCount} joined
                                </span>
                                {u.ownedServerCount > 0 && (
                                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/12 px-1.5 py-0.5 text-[10px] text-amber-300">
                                    <Crown className="h-2.5 w-2.5" />
                                    {u.ownedServerCount} owned
                                  </span>
                                )}
                              </div>
                              {u.memberships.length > 0 && (
                                <div className="mt-1 max-w-[240px] truncate text-[11px] text-zinc-500">
                                  {u.memberships.map((m) => m.serverName).join(", ")}
                                </div>
                              )}
                            </td>

                            <td className="py-3.5 pr-4 font-mono tabular-nums text-zinc-300">
                              <span className="inline-flex items-center gap-1">
                                <MessageSquare className="h-3 w-3 text-zinc-500" />
                                {formatCount(u.messageCount)}
                              </span>
                            </td>

                            <td
                              className="py-3.5 pr-4 font-mono text-[11px]"
                              title={formatAbsoluteDate(u.lastSeenAt)}
                            >
                              {u.isOnline ? (
                                <span className="text-emerald-400">Online</span>
                              ) : (
                                <span className="text-zinc-400">
                                  {formatRelativeTime(u.lastSeenAt)}
                                </span>
                              )}
                            </td>

                            <td
                              className="py-3.5 pr-4 font-mono text-[11px] text-zinc-400"
                              title={formatAbsoluteDate(u.createdAt)}
                            >
                              <div>{formatShortDate(u.createdAt)}</div>
                              <div className="text-[10.5px] text-zinc-500">
                                {formatRelativeTime(u.createdAt)}
                              </div>
                            </td>

                            <td className="py-3.5 text-right">
                              <div className="inline-flex items-center gap-1">
                                {canDelete && (
                                  <button
                                    type="button"
                                    disabled={busyKey === `del-usr:${u.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleDeleteUser(u);
                                    }}
                                    title={`Delete @${u.username}`}
                                    className="grid h-7 w-7 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <ChevronRight className="h-4 w-4 text-zinc-600" />
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* INVITES VIEW */}
          {activeTab === "invites" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
                    Access Control
                  </p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-100">
                    Invite Codes ({formatCount(filteredInvites.length)})
                  </h1>
                  <p className="mt-1 text-xs text-zinc-400">
                    Audit, revoke, restore, or delete invite links generated across all servers.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "active", label: "Active" },
                      { id: "revoked", label: "Revoked" },
                      { id: "expired", label: "Expired" },
                      { id: "exhausted", label: "Exhausted" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setInviteFilter(f.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        inviteFilter === f.id
                          ? "bg-white/[0.1] text-zinc-100"
                          : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto border-t border-white/[0.06]">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.06] font-mono text-[10.5px] uppercase tracking-[0.1em] text-zinc-500">
                      <th className="py-3 pr-4 font-medium">Code</th>
                      <th className="py-3 pr-4 font-medium">Status</th>
                      <th className="py-3 pr-4 font-medium">Target Server</th>
                      <th className="py-3 pr-4 font-medium">Created By</th>
                      <th className="py-3 pr-4 font-medium">Uses</th>
                      <th className="py-3 pr-4 font-medium">Expires</th>
                      <th className="py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {filteredInvites.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-zinc-500">
                          No invite codes match your current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredInvites.map((inv) => {
                        const busy = busyKey === `inv:${inv.id}`;
                        return (
                          <tr key={inv.id} className="transition-colors hover:bg-white/[0.025]">
                            <td className="py-3.5 pr-4">
                              <button
                                type="button"
                                onClick={() => handleCopyText(inv.code, "Invite code")}
                                className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wide text-zinc-100 transition-colors hover:text-emerald-400"
                                title="Click to copy code"
                              >
                                {inv.code}
                                <Copy className="h-3 w-3 text-zinc-500" />
                              </button>
                            </td>

                            <td className="py-3.5 pr-4">
                              <InviteStatusBadge status={inv.status} />
                            </td>

                            <td className="py-3.5 pr-4">
                              {inv.serverId && inv.serverName ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInspector({ kind: "server", id: inv.serverId! })
                                  }
                                  dir="auto"
                                  className="font-medium text-zinc-200 transition-colors hover:text-emerald-400"
                                >
                                  {inv.serverName}
                                </button>
                              ) : (
                                <span className="text-zinc-500">Legacy / Default</span>
                              )}
                            </td>

                            <td className="py-3.5 pr-4">
                              {inv.createdBy ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInspector({ kind: "user", id: inv.createdBy!.id })
                                  }
                                  className="font-mono text-[11px] text-zinc-300 transition-colors hover:text-emerald-400"
                                >
                                  @{inv.createdBy.username}
                                </button>
                              ) : (
                                <span className="text-zinc-500">Deleted user</span>
                              )}
                            </td>

                            <td className="py-3.5 pr-4 font-mono tabular-nums text-zinc-300">
                              {inv.usesCount} / {inv.maxUses}
                            </td>

                            <td className="py-3.5 pr-4 font-mono text-[11px] text-zinc-400">
                              {inv.expiresAt ? formatShortDate(inv.expiresAt) : "Never"}
                            </td>

                            <td className="py-3.5 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleToggleInviteRevoke(inv)}
                                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] disabled:opacity-40"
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
                                  onClick={() => void handleDeleteInvite(inv)}
                                  title="Delete invite permanently"
                                  className="grid h-7 w-7 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* COSMETICS BANK VIEW (Super Admin Only) */}
          {activeTab === "cosmetics" && (
            <SuperAdminCosmeticsPanel onToast={pushToast} />
          )}
        </main>
      </div>

      {/* Inspector Backdrop & Slide-Over Panels */}
      <AnimatePresence>
        {(inspectedServer || inspectedUser) && (
          <motion.div
            key="inspector-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            onClick={() => setInspector(null)}
            className="fixed inset-0 z-40 bg-black/60"
          />
        )}
        {inspectedServer && (
          <ServerInspectorPanel
            server={inspectedServer}
            busyKey={busyKey}
            onClose={() => setInspector(null)}
            onSelectUser={(userId) => setInspector({ kind: "user", id: userId })}
            onDeleteServer={(srv) => void handleDeleteServer(srv)}
            onKickMember={(srv, userId, username) =>
              void handleKickMember(srv.id, srv.name, userId, username)
            }
            onToggleInviteRevoke={(inv) => void handleToggleInviteRevoke(inv)}
            onDeleteInvite={(inv) => void handleDeleteInvite(inv)}
            onCopyText={handleCopyText}
          />
        )}
        {inspectedUser && (
          <UserInspectorPanel
            user={inspectedUser}
            isSelf={inspectedUser.id === data.currentAdmin.id}
            busyKey={busyKey}
            onClose={() => setInspector(null)}
            onSelectServer={(serverId) => setInspector({ kind: "server", id: serverId })}
            onKickFromServer={(serverId, serverName, u) =>
              void handleKickMember(serverId, serverName, u.id, u.username)
            }
            onDeleteUser={(u) => void handleDeleteUser(u)}
            onCopyText={handleCopyText}
          />
        )}
      </AnimatePresence>

      {/* Toast Stack */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-4 z-[90] flex flex-col gap-2"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6, transition: { duration: 0.14 } }}
              className={`pointer-events-auto flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-xs font-medium shadow-xl ring-1 ring-inset ${
                t.tone === "error"
                  ? "bg-rose-950/95 text-rose-100 ring-rose-500/35"
                  : "bg-[var(--siq-raised)] text-zinc-100 ring-white/[0.1]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  t.tone === "error" ? "bg-rose-400" : "bg-emerald-400"
                }`}
              />
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function MetricCell({
  label,
  value,
  sub,
  accent = false,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: boolean;
}) {
  return (
    <div className="px-4 py-4 xl:first:pl-0">
      <div className="font-mono text-[10.5px] uppercase tracking-[0.11em] text-zinc-500">
        {label}
      </div>
      <div
        className={`mt-1.5 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
          accent ? "text-emerald-400" : "text-zinc-100"
        }`}
      >
        {value}
      </div>
      <div className="mt-1 font-mono text-[11px] text-zinc-500">{sub}</div>
    </div>
  );
}

function ActivityRow({
  event,
  onSelectUser,
  onSelectServer,
}: {
  event: AdminActivityEvent;
  onSelectUser: (userId: string) => void;
  onSelectServer: (serverId: string) => void;
}) {
  const badgeConfig: Record<
    AdminActivityEvent["type"],
    { icon: typeof UserPlus; label: string; tone: string }
  > = {
    user_registered: {
      icon: UserPlus,
      label: "Registered",
      tone: "text-emerald-400 bg-emerald-500/12",
    },
    server_created: {
      icon: Server,
      label: "Created server",
      tone: "text-amber-300 bg-amber-500/12",
    },
    member_joined: {
      icon: Users,
      label: "Joined server",
      tone: "text-sky-300 bg-sky-500/12",
    },
  };

  const cfg = badgeConfig[event.type];
  const Icon = cfg.icon;

  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${cfg.tone}`}
          aria-hidden="true"
        >
          <Icon className="h-3.5 w-3.5" />
        </span>

        <div className="min-w-0 text-[12.5px] leading-snug text-zinc-300">
          <button
            type="button"
            onClick={() => onSelectUser(event.actor.id)}
            className="inline-flex items-center gap-1.5 font-medium text-zinc-100 transition-colors hover:text-emerald-400"
          >
            <span dir="auto">{event.actor.displayName}</span>
            <span className="font-mono text-[11px] text-zinc-500">
              @{event.actor.username}
            </span>
          </button>

          {event.type === "user_registered" && (
            <span className="text-zinc-400"> created an account</span>
          )}

          {event.type === "server_created" && event.server && (
            <>
              <span className="text-zinc-400"> created server </span>
              <button
                type="button"
                onClick={() => onSelectServer(event.server!.id)}
                dir="auto"
                className="font-medium text-zinc-100 underline decoration-white/20 underline-offset-2 transition-colors hover:text-emerald-400 hover:decoration-emerald-400/50"
              >
                {event.server.name}
              </button>
            </>
          )}

          {event.type === "member_joined" && event.server && (
            <>
              <span className="text-zinc-400"> joined </span>
              <button
                type="button"
                onClick={() => onSelectServer(event.server!.id)}
                dir="auto"
                className="font-medium text-zinc-100 underline decoration-white/20 underline-offset-2 transition-colors hover:text-emerald-400 hover:decoration-emerald-400/50"
              >
                {event.server.name}
              </button>
            </>
          )}
        </div>
      </div>

      <span
        className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-500"
        title={formatAbsoluteDate(event.timestamp)}
      >
        {formatRelativeTime(event.timestamp)}
      </span>
    </div>
  );
}
