"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch, siteUrl } from "@/lib/client-api";
import { requestMemoryTrim, type PluginRuntimeConfig } from "@siq/shared/lib/plugins";
import type { PublicUser } from "@siq/shared/lib/types";
import { ActivityIcon } from "./ChannelActivityDock";

interface SessionReply {
  menu?: boolean;
  tables?: unknown[];
  exists?: boolean;
  seated?: boolean;
  instanceId?: string;
  revision: number;
  preview?: { at: number; fromId: string; data: object } | null;
}

interface RemotePluginHostProps {
  pluginId: string;
  pluginName: string;
  runtime: PluginRuntimeConfig;
  channelId: string;
  channelName: string;
  serverId: string;
  serverName: string;
  user: PublicUser;
  onClose: () => void;
  onChange: () => void;
  onNotify?: (title: string, message: string) => void;
}

export function RemotePluginHost(props: RemotePluginHostProps) {
  const { pluginId, pluginName, runtime, channelId } = props;
  const iframe = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLElement>(null);
  const exit = useRef<() => void>(() => props.onClose());
  const latest = useRef(props);
  latest.current = props;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  // Never let a downloaded manifest direct authenticated requests to arbitrary endpoints.
  const base = `/api/plugins/${encodeURIComponent(pluginId)}`;
  const entry = runtime.entryPath ?? `${base}/app`;
  const session = runtime.sessionPath ?? "/api/games/session";
  const valid = /^[a-z0-9-]{2,48}$/.test(pluginId) && entry === `${base}/app` &&
    (session === "/api/games/session" || session === `${base}/session`);
  const url = `${session}?server=${encodeURIComponent(props.serverId)}&channel=${encodeURIComponent(channelId)}&game=${pluginId}`;

  function expand() {
    const el = stage.current;
    if (!el || latest.current.runtime.allowFullscreen === false) return;
    if (document.fullscreenElement === el) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => latest.current.onNotify?.(latest.current.pluginName, "Fullscreen is unavailable."));
  }

  useEffect(() => {
    if (!valid) return;
    let alive = true;
    let connected = false;
    let pending = false;
    let poll: AbortController | undefined;
    let queued = false;
    let replyOnRefresh = false;
    let queuedAction: { command: Record<string, unknown>; rev: number } | null = null;
    let revision = -1;
    let instanceId: string | undefined;
    let menuSignature = "";
    let seated = false;
    let writing = false;
    let timer: number;
    let watching = false;
    let previewAt = 0;
    let previewChanged = 0;
    let previewTimer: number | undefined;
    let previewRead: AbortController | undefined;
    let previewWrite: AbortController | undefined;
    let previewQueue: string | undefined;
    let writeTimer: number | undefined;

    // Unmount immediately. Only the final seat release may outlive this
    // component. The instance ID prevents a late exit touching a new table.
    async function release() {
      if (!seated || !instanceId || writing) return;
      seated = false;
      const body = JSON.stringify({ instanceId, revision, command: { action: "leave" } });
      try {
        for (let i = 0; i < 3; i++) {
          const res = await apiFetch(url, {
            method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
            body, signal: AbortSignal.timeout(5000),
          });
          if (res.status !== 409) break;
        }
      } catch {
        // The seat expires without a heartbeat if the connection was lost.
      } finally {
        latest.current.onChange();
      }
    }
    function dispose() {
      if (!alive) return;
      alive = false;
      queued = false;
      queuedAction = null;
      previewQueue = undefined;
      menuSignature = "";
      exit.current = () => latest.current.onClose();
      poll?.abort();
      previewRead?.abort();
      previewWrite?.abort();
      window.clearTimeout(previewTimer);
      window.clearTimeout(writeTimer);
      window.clearTimeout(timeout);
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("message", receive);
      window.removeEventListener("siq:activity-sync", refresh);
      // Let React detach the frame before trimming the native working set.
      if (connected) window.setTimeout(requestMemoryTrim, 150);
      void release();
    }
    function closeView() {
      if (!alive) return;
      dispose();
      latest.current.onClose();
    }
    exit.current = closeView;
    const timeout = window.setTimeout(() => {
      if (!connected) setError("The activity did not respond.");
    }, 15000);
    const post = (type: string, payload: object = {}) => {
      if (alive) iframe.current?.contentWindow?.postMessage({ ...payload, source: "siq-host", pluginId, type }, "*");
    };
    const previewUrl = () => url + "&preview=1&instance=" + encodeURIComponent(instanceId!);
    // Keep at most one snapshot in flight and coalesce pointer movements.
    // Real game commands never wait for a preview.
    async function publishPreview() {
      writeTimer = undefined;
      if (!alive || !seated || !instanceId || !previewQueue) return;
      const body = previewQueue;
      previewQueue = undefined;
      previewWrite = new AbortController();
      const started = performance.now();
      try {
        await apiFetch(previewUrl(), {
          method: "POST", headers: { "Content-Type": "application/json" }, body,
          signal: AbortSignal.any([previewWrite.signal, AbortSignal.timeout(3000)]),
        });
      } catch { /* The next snapshot supersedes this one. */ }
      finally {
        previewWrite = undefined;
        if (alive) writeTimer = window.setTimeout(publishPreview, Math.max(0, 90 - (performance.now() - started)));
      }
    }
    function updatePreview(data: SessionReply) {
      const at = data.preview?.at ?? 0;
      if (at === previewAt || revision !== data.revision) return;
      previewAt = at;
      previewChanged = performance.now();
      post("preview", { preview: data.preview, revision });
      if (!previewRead) schedulePreview();
    }
    function schedulePreview() {
      window.clearTimeout(previewTimer);
      if (!watching || document.hidden || !alive || !seated || !previewAt) {
        previewRead?.abort();
        return;
      }
      if (!previewRead) {
        const idle = performance.now() - previewChanged > 1200;
        previewTimer = window.setTimeout(readPreview, idle ? 260 : 110);
      }
    }
    async function readPreview() {
      if (!alive || !instanceId || !seated || !watching || document.hidden) return;
      previewRead = new AbortController();
      try {
        const res = await apiFetch(previewUrl(), {
          cache: "no-store", signal: AbortSignal.any([previewRead.signal, AbortSignal.timeout(2500)]),
        });
        if (!res.ok) return;
        const data: SessionReply = await res.json();
        if (previewRead.signal.aborted || !alive) return;
        if (data.revision > revision) void sync();
        else updatePreview(data);
      } catch { /* Regular session reads continue independently. */ }
      finally {
        previewRead = undefined;
        schedulePreview();
      }
    }
    async function sync(command?: Record<string, unknown>, rev = 0) {
      if (!alive || !connected) return;
      if (pending) {
        if (command) {
          if (queuedAction?.command.action === "leave") return;
          queuedAction = { command, rev };
          // A read may be slow. Prioritize the player, never interrupt a write.
          poll?.abort();
        } else queued = true;
        return;
      }
      pending = true;
      poll = !command ? new AbortController() : undefined;
      try {
        const request = async (action?: Record<string, unknown>, retries = 3): Promise<SessionReply> => {
          writing = !!action;
          if (writing) poll = undefined;
          const timeout = AbortSignal.timeout(12000);
          const selected = !instanceId && action?.action === "join" ? action.instanceId : instanceId;
          const endpoint = url + (document.hidden ? "&background=1" : "") +
            (!action && instanceId ? "&instance=" + encodeURIComponent(instanceId) : "");
          const res = await apiFetch(endpoint, {
            cache: "no-store", signal: poll ? AbortSignal.any([timeout, poll.signal]) : timeout,
            ...(action ? {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ revision: rev, instanceId: selected, command: action }),
            } : {}),
          });
          if ([401, 403, 404].includes(res.status)) {
            seated = false;
            closeView();
          }
          if (res.status === 409 && (action?.action === "join" || action?.action === "leave") && retries > 0) {
            return request(action, retries - 1);
          }
          if (res.status === 409 || res.status === 410) queued = true;
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Sync failed.");
          return data;
        };
        const data = await request(command);
        if (!writing && (!alive || poll?.signal.aborted)) return;
        if (data.menu) {
          if (!alive) return;
          const signature = JSON.stringify(data);
          revision = 0;
          setReady(true);
          if (signature !== menuSignature || command) post("menu", data);
          menuSignature = signature;
          return;
        }
        const replaced = instanceId && data.instanceId !== instanceId;
        instanceId ??= data.instanceId;
        seated = !!data.seated && !replaced;
        if (!alive || poll?.signal.aborted) return;
        if (!data.exists || !seated || replaced || command?.action === "leave") {
          seated = false;
          latest.current.onChange();
          // A fresh menu frame drops all board, audio and bot resources.
          dispose();
          setReady(false);
          setAttempt(n => n + 1);
          return;
        }
        setReady(true);
        if (revision !== data.revision || command || replyOnRefresh) {
          replyOnRefresh = false;
          if (revision !== data.revision) {
            previewQueue = undefined;
            previewRead?.abort();
            previewAt = data.preview?.at ?? 0;
            previewChanged = performance.now();
            schedulePreview();
          }
          revision = data.revision;
          post("state", data);
          latest.current.onChange();
        } else if (!watching || !previewAt || document.hidden) updatePreview(data);
      } catch (err) {
        if (!alive || poll?.signal.aborted) return;
        const message = err instanceof Error ? err.message : "Connection failed.";
        if (queued && command?.action === "bot_step") {
          // A concurrent player may already have driven the bot. Complete the
          // pending command even if the refresh returns the same revision.
          replyOnRefresh = true;
          return;
        }
        if (!instanceId && command) {
          post("error", { message });
          queued = true;
          menuSignature = "";
        } else if (revision < 0 && !queued) setError(message);
        else post("error", { message });
      } finally {
        writing = false;
        if (!alive) void release();
        poll = undefined;
        pending = false;
        if (queuedAction) {
          const action = queuedAction;
          queuedAction = null;
          void sync(action.command, action.rev);
        } else if (queued) {
          queued = false;
          void sync();
        }
      }
    }

    function receive(event: MessageEvent) {
      const data = event.data;
      if (event.source !== iframe.current?.contentWindow || data?.source !== "siq-plugin" ||
          (data.pluginId && data.pluginId !== pluginId)) return;
      const { user, serverId, channelName, onNotify, pluginName } = latest.current;
      switch (data.type) {
        case "ready": {
          if (connected) return;
          connected = true;
          setError("");
          const { id, username, displayName, avatarUrl, avatarColor } = user;
          let preferences = {};
          try { preferences = JSON.parse(localStorage.getItem(`siq.activity.${pluginId}`) || "{}"); } catch {}
          post("init", {
            user: { id, username, displayName, avatarUrl, avatarColor }, preferences,
            channel: { id: channelId, name: channelName, serverId }, server: { id: serverId, name: latest.current.serverName },
          });
          revision = -1;
          void sync();
          break;
        }
        case "preferences": {
          const value = JSON.stringify(data.preferences ?? {});
          if (value.length <= 2048) {
            try { localStorage.setItem(`siq.activity.${pluginId}`, value); } catch {}
          }
          break;
        }
        case "action":
          if (data.command && typeof data.command.action === "string" && Number.isInteger(data.revision)) {
            void sync(data.command, data.revision);
          }
          break;
        case "preview":
          if (seated && instanceId && data.revision === revision && session === "/api/games/session") {
            const body = JSON.stringify({ revision, preview: data.preview });
            if (body.length <= 2048) {
              previewQueue = body;
              if (!previewWrite && writeTimer === undefined) void publishPreview();
            }
          }
          break;
        case "watch_preview":
          watching = data.enabled === true;
          schedulePreview();
          break;
        case "sync": void sync(); break;
        case "fullscreen": expand(); break;
        case "unloaded":
          if (pluginId === "siqgames" && !seated) requestMemoryTrim();
          break;
        case "close": closeView(); break;
        case "notify": if (typeof data.message === "string") onNotify?.(pluginName, data.message); break;
      }
    }
    function refresh(event: Event) {
      const detail = (event as CustomEvent).detail;
      if (detail?.serverId !== latest.current.serverId || detail.gameId !== pluginId) return;
      if (instanceId && (instanceId !== detail.instanceId || detail.revision === revision)) return;
      void sync();
    }
    function visibility() {
      schedulePreview();
      if (revision >= 0) void sync();
    }
    function checkTable() {
      if (revision >= 0 && !pending) void sync();
      timer = window.setTimeout(checkTable, document.hidden ? 3500 : instanceId ? 1000 : 2500);
    }
    checkTable();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("message", receive);
    window.addEventListener("siq:activity-sync", refresh);
    return dispose;
  }, [attempt, channelId, pluginId, session, url, valid]);

  const problem = valid ? error : "Unsupported activity manifest.";
  return (
    <section ref={stage} aria-label={pluginName}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0b2026] text-white">
      <div className="relative min-h-0 flex-1">
        {(!ready || problem) && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#0b2026] text-sm">
            <ActivityIcon runtime={runtime} size={64} />
            {problem ? <>
              <p role="alert">{problem}</p>
              {valid && <button type="button" className="siq-cta rounded-lg px-4 py-2"
                onClick={() => { setError(""); setReady(false); setAttempt((n) => n + 1); }}>Retry</button>}
            </> : <span className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" />Loading {pluginName}…</span>}
            <button type="button" className="rounded-lg px-4 py-2 hover:bg-white/10" onClick={() => exit.current()}>Close</button>
          </div>
        )}
        {valid && <iframe key={attempt} ref={iframe} title={pluginName} src={siteUrl(entry)}
          sandbox="allow-scripts" referrerPolicy="no-referrer"
          onError={() => setError("Could not load this activity.")}
          className="block h-full w-full border-0" />}
      </div>
    </section>
  );
}
