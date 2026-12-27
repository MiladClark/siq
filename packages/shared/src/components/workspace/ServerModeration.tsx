"use client";

import { useState } from "react";
import { Ban, ChevronDown } from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { useConfirm } from "../ui/ConfirmDialog";
import { useSystemNotify } from "../ui/NotificationCenter";
import type { ServerDetail } from "@siq/shared/lib/types";

type Member = { id: string; displayName: string; username: string };

export function useMemberModeration() {
  const confirm = useConfirm();
  const notify = useSystemNotify();
  return async (server: ServerDetail, member: Pick<Member, "id" | "displayName">,
    action: "ban" | "kick", refresh: () => Promise<void>) => {
    const ban = action === "ban";
    const verb = ban ? "Ban" : "Kick";
    if (!await confirm({
      title: verb + " " + member.displayName + "?",
      message: ban
        ? "Remove them from " + server.name + " and block new invites until you lift the ban."
        : "Remove them from " + server.name + ". They can rejoin with an invite.",
      confirmLabel: verb + " member",
      danger: true,
    })) return;
    try {
      const path = "/api/servers/" + server.id +
        (ban ? "/bans?userId=" + member.id : "/members/" + member.id + "/roles");
      const response = await apiFetch(path, { method: ban ? "POST" : "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not remove member.");
      notify({
        kind: data.voicePending ? "error" : "info",
        title: ban ? "Member banned" : "Member kicked",
        message: member.displayName + " was removed from " + server.name + "." +
          (data.voicePending ? " Voice disconnection could not be confirmed." : ""),
        source: server.name,
      });
      await refresh();
    } catch (error) {
      notify({ kind: "error", title: verb + " member", source: server.name,
        message: error instanceof Error ? error.message : "Could not update members." });
    }
  };
}

export function ServerBans({ serverId }: { serverId: string }) {
  const [items, setItems] = useState<Member[]>();
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const notify = useSystemNotify();
  async function update(member?: Member) {
    if (busy) return;
    if (member && !await confirm({
      title: "Unban " + member.displayName + "?",
      message: "They can rejoin with an invite. Their old roles will not be restored.",
      confirmLabel: "Unban",
    })) return;
    setBusy(true);
    try {
      const res = await apiFetch("/api/servers/" + serverId + "/bans" + (member ? "?userId=" + member.id : ""),
        { method: member ? "DELETE" : "GET", cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to update bans.");
      setItems(member ? items?.filter(item => item.id !== member.id) : data.items);
    } catch (error) {
      notify({ kind: "error", title: "Banned members",
        message: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mb-3 shrink-0 text-xs">
      <button type="button" className="siq-btn siq-btn-sm" aria-expanded={!!items} disabled={busy}
        onClick={() => items ? setItems(undefined) : void update()}>
        <Ban size={14} /> Banned members <ChevronDown size={14} className={items ? "rotate-180" : ""} />
      </button>
      {items && (
        <div className="mt-2 max-h-40 overflow-y-auto rounded-lg bg-[var(--siq-sunken)] px-3">
          {!items.length && <p className="py-3 text-zinc-400">No banned members</p>}
          {items.map(member => (
            <div className="flex items-center gap-3 py-2" key={member.id}>
              <span className="min-w-0 flex-1 truncate"><bdi>{member.displayName}</bdi> @{member.username}</span>
              <button type="button" className="siq-btn siq-btn-sm" disabled={busy}
                onClick={() => void update(member)}>Unban</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
