"use client";

import { Check, MousePointerClick, ShieldAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useVoice } from "@siq/shared/components/voice/VoiceProvider";
import {
  getRemoteControlBridge, validRcSession,
  type RcDataEvent,
} from "@siq/shared/lib/remote-control";

import { playSound } from "@siq/shared/lib/sounds";

interface IncomingRequest {
  session: string;
  senderId: string;
  senderName: string;
}

interface RemoteControlHostOverlayProps {
  installed: boolean;
  allowRequests: boolean;
  currentUserId: string;
  onNotify?: (title: string, message: string, kind?: "info" | "success" | "warning") => void;
}

/**
 * Always-mounted host safety overlay for the `remote-control` plugin.
 * Ensures incoming control requests and the active Stop control strip are visible
 * regardless of which channel or tab the host is currently viewing.
 */
export function RemoteControlHostOverlay({
  installed,
  allowRequests,
  currentUserId,
  onNotify,
}: RemoteControlHostOverlayProps) {
  const { isScreenSharing, participants, publishVoiceData } = useVoice();
  const [incoming, setIncoming] = useState<IncomingRequest | null>(null);
  const [controller, setController] = useState<IncomingRequest | null>(null);
  // Keep one slot across renders, including the interval while the native grant is pending.
  const slot = useRef<IncomingRequest | null>(null);
  const notify = useRef(onNotify);
  notify.current = onNotify;
  const enabled = installed && allowRequests && isScreenSharing;
  const isViewer = useCallback((id: string) => participants.find(p =>
    !p.isLocal && p.identity === id && p.watchingStreamIdentity === currentUserId
  ), [participants, currentUserId]);

  const signal = useCallback((req: IncomingRequest, action: RcDataEvent["action"], reason?: string) =>
    publishVoiceData(JSON.stringify({
      type: "siq-rc", session: req.session, target: req.senderId, action, reason,
    }), true, req.senderId), [publishVoiceData]);

  const finish = useCallback(async (req: IncomingRequest, action?: "stop" | "deny", reason?: string) => {
    if (slot.current !== req) return;
    slot.current = null;
    setIncoming(null);
    try {
      const status = await getRemoteControlBridge()?.revoke(req.session);
      if (status?.session === req.session) throw new Error("Still active");
      setController(prev => prev === req ? null : prev);
    } catch {
      if (!slot.current) {
        slot.current = req;
        setController(req);
        notify.current?.("Stop not confirmed", "Press Esc or stop sharing immediately.", "warning");
      }
      return;
    }
    if (action) void signal(req, action, reason).catch(() => {});
  }, [signal]);

  useEffect(() => {
    const req = slot.current;
    if (req && (!enabled || !isViewer(req.senderId))) void finish(req, "stop", "ended");
  }, [enabled, isViewer, finish]);

  useEffect(() => {
    if (!incoming) return;
    const timer = window.setTimeout(() => void finish(incoming, "deny", "timeout"), 25000);
    return () => window.clearTimeout(timer);
  }, [incoming, finish]);

  useEffect(() => {
    const bridge = getRemoteControlBridge();
    if (!bridge) return;
    const off = bridge.onRevoked(session => {
      const req = slot.current;
      if (req?.session === session) void finish(req, "stop", "revoked");
    });
    return () => {
      off();
      const req = slot.current;
      slot.current = null;
      if (req) {
        void bridge.revoke(req.session).catch(() => {});
        void signal(req, "stop", "closed").catch(() => {});
      }
    };
  }, [finish, signal]);

  useEffect(() => {
    function onEvent(event: Event) {
      const d = (event as CustomEvent<RcDataEvent>).detail;
      if (!d?.sender || d.target !== currentUserId || !validRcSession(d.session)) return;
      const current = slot.current;
      if (current?.session === d.session && current.senderId === d.sender) {
        if (d.action === "stop") void finish(current);
        return;
      }
      if (d.action !== "request") return;
      const viewer = isViewer(d.sender);
      const req = { senderId: d.sender, senderName: viewer?.name || d.sender, session: d.session };
      const bridge = getRemoteControlBridge();
      if (!enabled || !viewer || !bridge?.isNative || current) {
        if (current?.session !== req.session) void bridge?.revoke(req.session).catch(() => {});
        void signal(req, "deny", current ? "busy" : "unavailable").catch(() => {});
        return;
      }
      slot.current = req;
      setIncoming(req);
      playSound("control-request");
    }
    window.addEventListener("siq:rc-event", onEvent);
    return () => window.removeEventListener("siq:rc-event", onEvent);
  }, [enabled, currentUserId, isViewer, signal, finish]);

  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !slot.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void finish(slot.current, "stop", "escape");
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [finish]);

  // A lost Stop packet must not leave the viewer capturing their own keyboard.
  useEffect(() => {
    if (!controller) return;
    const timer = window.setInterval(async () => {
      if (slot.current !== controller) return;
      try {
        const status = await getRemoteControlBridge()?.status();
        if (slot.current !== controller) return;
        if (status?.active && status.session === controller.session) await signal(controller, "alive");
        else await finish(controller, "stop");
      } catch {
        await finish(controller, "stop");
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [controller, signal, finish]);

  async function handleAllow() {
    const req = incoming;
    if (!req || slot.current !== req) return;
    const bridge = getRemoteControlBridge();
    if (!enabled || !bridge?.isNative || !isViewer(req.senderId)) {
      await finish(req, "deny", "unavailable");
      return;
    }
    setIncoming(null);
    try {
      const status = await bridge.grant(req.senderId, req.senderName, req.session);
      if (slot.current !== req || status.session !== req.session || !status.active) {
        await bridge.revoke(req.session);
        await finish(req, "deny");
        return;
      }
      setController(req);
      await signal(req, "accept");
    } catch {
      await finish(req, "deny", "grant-failed");
      notify.current?.("Remote control unavailable", "Please ask the viewer to request again.", "warning");
    }
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-14 z-[140] flex flex-col items-center gap-2 px-4">
      <AnimatePresence>
        {incoming && (
          <motion.div
            key={incoming.session}
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            role="alertdialog"
            aria-label="Remote control request"
            className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-2xl border border-amber-400/25 bg-[#18191c]/95 px-4 py-2.5 text-zinc-100 shadow-[0_18px_40px_rgba(0,0,0,0.55)]"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-300">
              <MousePointerClick className="size-4" />
            </span>
            <div className="min-w-0 max-w-sm text-[13px]">
              <span dir="auto" className="font-semibold text-white">
                {incoming.senderName}
              </span>{" "}
              <span className="text-zinc-300">wants mouse and keyboard access to your PC.
              <p className="text-xs text-zinc-400">Only allow someone you trust. Other viewers can see the stream. Esc stops control.</p></span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void finish(incoming, "deny")}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 text-[12px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.12]"
              >
                <X className="size-3.5" />
                Deny
              </button>
              <button
                type="button"
                onClick={() => void handleAllow()}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-500 px-3 text-[12px] font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
              >
                <Check className="size-3.5" />
                Allow
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {controller && (
          <motion.div
            key="rc-active"
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            className="pointer-events-auto flex items-center gap-3 rounded-full border border-emerald-400/30 bg-[#141715]/95 pl-3 pr-1.5 py-1.5 text-[12.5px] text-zinc-100 shadow-[0_14px_32px_rgba(0,0,0,0.5)]"
          >
            <ShieldAlert className="size-4 shrink-0 text-emerald-400" />
            <span>
              <strong dir="auto" className="font-semibold text-white">
                {controller.senderName}
              </strong>{" "}
              is controlling your screen
            </span>
            <button
              type="button"
              onClick={() => void finish(controller, "stop", "host-stopped")}
              className="rounded-full bg-rose-500 px-3 py-1 text-[11.5px] font-semibold text-white transition-colors hover:bg-rose-400"
            >
              Stop · Esc
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
