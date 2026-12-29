"use client";

import { Gamepad2, Play } from "lucide-react";
import { siteUrl } from "@/lib/client-api";
import type { ChannelActivitySummary } from "@siq/shared/lib/channel-activities";
import type { PluginCatalogEntry, PluginRuntimeConfig } from "@siq/shared/lib/plugins";

export function ActivityIcon({ runtime, size }: { runtime?: PluginRuntimeConfig; size: number }) {
  const path = runtime?.iconPath;
  if (path && /^\/activities\/[\w/-]+\.(svg|webp|png)$/.test(path)) {
    return <span aria-hidden="true" className="shrink-0 bg-contain bg-center bg-no-repeat"
      style={{ width: size, height: size, backgroundImage: `url("${siteUrl(path)}")` }} />;
  }
  return <Gamepad2 size={size * 0.75} aria-hidden="true" />;
}

interface ChannelActivityDockProps {
  activities: ChannelActivitySummary[];
  catalogById: Map<string, PluginCatalogEntry>;
  userId: string;
  onOpenActivity: (activity: ChannelActivitySummary) => void;
}

export function ChannelActivityDock({ activities, catalogById, userId, onOpenActivity }: ChannelActivityDockProps) {
  if (!activities.length) return null;
  const groups = new Map<string, ChannelActivitySummary>();
  for (const activity of activities) {
    const key = activity.serverId + "/" + activity.gameId;
    if (!groups.has(key) || activity.turnUserId === userId) groups.set(key, activity);
  }
  return (
    <div className="max-h-40 space-y-1 overflow-y-auto p-1">
      {Array.from(groups, ([key, activity]) => {
        const entry = catalogById.get(activity.gameId);
        const title = entry?.runtime?.shortLabel || entry?.name || activity.gameId;
        return (
          <button key={key} type="button" onClick={() => onOpenActivity(activity)}
            className="group flex min-h-14 w-full items-center gap-2.5 rounded-xl bg-[var(--siq-fill-1)] p-2 text-left transition hover:bg-[var(--siq-fill-2)]"
            aria-label={`Open ${title} in ${activity.serverName}`}>
            <ActivityIcon runtime={entry?.runtime} size={38} />
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-[13px] font-extrabold">{title}</strong>
              <span className="block truncate text-[11px] text-zinc-400">
                {activity.turnUserId === userId && <span className="text-emerald-400">Your turn · </span>}
                {activity.serverName}
              </span>
            </span>
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 transition group-hover:bg-emerald-400 group-hover:text-black">
              <Play className="size-3.5 fill-current" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
