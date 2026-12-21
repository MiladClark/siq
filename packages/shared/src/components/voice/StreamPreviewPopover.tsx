"use client";

import { Play } from "lucide-react";
import { LivePlaceholder } from "../ui/LivePlaceholder";
import { motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useVoice } from "./VoiceProvider";
import { Avatar, type AvatarStatus } from "@siq/shared/components/ui/Avatar";

export interface StreamPreviewTarget {
  identity: string;
  displayName: string;
  avatarColor: string;
  avatarUrl: string | null;
  status: AvatarStatus;
  channelId: string;
  channelName: string;
  startedAtMs: number | null;
  anchorRect: {
    top: number;
    left: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
}

function formatDuration(elapsedMs: number): string {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function StreamPreviewPopover({
  target,
  onMouseEnter,
  onMouseLeave,
  onWatchStream,
}: {
  target: StreamPreviewTarget;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onWatchStream: (target: StreamPreviewTarget) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: target.anchorRect.top,
    left: target.anchorRect.right + 12,
  });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!target.startedAtMs) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [target.startedAtMs]);

  useLayoutEffect(() => {
    const el = ref.current;
    const width = el?.offsetWidth || 292;
    const height = el?.offsetHeight || 245;
    const pad = 12;

    let left = target.anchorRect.right + 12;
    if (left + width > window.innerWidth - pad) {
      left = target.anchorRect.left - width - 12;
    }
    if (left < pad) left = pad;

    let top = target.anchorRect.top - 16;
    if (top + height > window.innerHeight - pad) {
      top = window.innerHeight - height - pad;
    }
    if (top < pad) top = pad;

    setCoords({ top, left });
  }, [target.anchorRect]);

  const elapsedText = target.startedAtMs
    ? formatDuration(nowMs - target.startedAtMs)
    : "LIVE";

  // Grow out of the side facing the voice roster row that opened the preview
  const opensRight = coords.left >= target.anchorRect.left;

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, x: opensRight ? -8 : 8, scale: 0.95 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{
        opacity: 0,
        x: opensRight ? -4 : 4,
        scale: 0.96,
        transition: { duration: 0.12, ease: [0.4, 0, 1, 1] },
      }}
      transition={{ type: "spring", stiffness: 480, damping: 32 }}
      style={{
        top: coords.top,
        left: coords.left,
        transformOrigin: opensRight ? "left top" : "right top",
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      data-stream-peek=""
      className="siq-float fixed z-[88] w-[292px] max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl p-3"
    >
      {/* Rose stage light spilling from the live badge */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_45%_at_100%_0%,rgba(244,63,94,0.12),transparent_70%)]"
      />

      {/* Header: Avatar + Name + Ticking Timer */}
      <div className="relative flex items-center justify-between gap-2.5 border-b border-white/[0.06] px-0.5 pb-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar
            name={target.displayName}
            color={target.avatarColor}
            avatarUrl={target.avatarUrl}
            size="sm"
            status={target.status}
            ringClassName="ring-[#1b1c23]"
          />
          <span dir="auto" className="truncate text-xs font-semibold text-zinc-100">
            {target.displayName}
          </span>
        </div>
        <span className="siq-chip siq-chip-live tabular-nums">
          <span aria-hidden="true" className="h-1 w-1 rounded-full bg-white" />
          {elapsedText}
        </span>
      </div>

      <div className="mt-2"><LivePlaceholder /></div>

      {/* Full-Width Watch Stream CTA */}
      <button
        type="button"
        onClick={() => onWatchStream(target)}
        className="siq-cta mt-3 flex w-full items-center justify-center gap-2 px-3.5 py-2 text-xs"
      >
        <Play className="h-3.5 w-3.5 fill-current" />
        <span>Watch Stream</span>
      </button>
    </motion.div>
  );
}

/** Hover only exposes the channel status and an explicit Watch action. */
export function StreamHoverPreview({ watch }: { watch: (id: string, channel: string) => void }) {
  const { activeChannel, participants, watchTargetIdentity } = useVoice();
  const [peek, setPeek] = useState<{ id: string; rect: DOMRect; anchor: HTMLElement } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const cancel = useCallback(() => window.clearTimeout(timer.current), []);
  const clear = useCallback(() => {
    cancel();
    setPeek(null);
  }, [cancel]);
  const leave = useCallback(() => {
    cancel();
    timer.current = window.setTimeout(clear, 180);
  }, [cancel, clear]);
  const peer = peek && participants.find(p => p.identity === peek.id && !p.isLocal && p.isScreenSharing);
  useEffect(() => {
    if (peek && (!peer || !peek.anchor.isConnected)) clear();
  }, [peek, peer, clear]);
  useEffect(() => {
    if (!activeChannel?.id || watchTargetIdentity) return;
    const handle = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.buttons || !(event.target instanceof Element)) return;
      const el = event.target.closest<HTMLElement>("[data-stream-preview]");
      if (!el || (event.relatedTarget instanceof Node && el.contains(event.relatedTarget))) return;
      if (event.type === "pointerout") return leave();
      cancel();
      timer.current = window.setTimeout(() => {
        const id = el.dataset.streamPreview;
        if (!id || !el.isConnected || !el.matches(":hover")) return clear();
        setPeek({ id, rect: el.getBoundingClientRect(), anchor: el });
      }, 320);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") clear(); };
    const down = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest("[data-stream-peek]"))) clear();
    };
    document.addEventListener("pointerover", handle);
    document.addEventListener("pointerout", handle);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", clear);
    window.addEventListener("scroll", clear, true);
    return () => {
      document.removeEventListener("pointerover", handle);
      document.removeEventListener("pointerout", handle);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("blur", clear);
      window.removeEventListener("scroll", clear, true);
      clear();
    };
  }, [activeChannel?.id, watchTargetIdentity, cancel, clear, leave]);
  if (!peek || !peer || !activeChannel || watchTargetIdentity) return null;
  return createPortal(
    <StreamPreviewPopover key={peer.identity}
      target={{
        identity: peer.identity, displayName: peer.name, status: "online",
        avatarColor: peer.avatarColor, avatarUrl: peer.avatarUrl,
        channelId: activeChannel.id, channelName: activeChannel.name,
        startedAtMs: null, anchorRect: peek.rect,
      }}
      onMouseEnter={cancel} onMouseLeave={leave}
      onWatchStream={() => { clear(); watch(peer.identity, activeChannel.id); }}
    />, document.body
  );
}
