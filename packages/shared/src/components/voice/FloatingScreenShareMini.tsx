"use client";

import {
  ArrowUpRight,
  Eye,
  EyeOff,
  ScreenShareOff,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { Track } from "livekit-client";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { CapsuleSlider } from "../ui/CapsuleSlider";
import { Avatar } from "@siq/shared/components/ui/Avatar";
import { BarVisualizer } from "@siq/shared/components/ui/BarVisualizer";
import {
  useVoice,
  type VoiceParticipantView,
} from "@siq/shared/components/voice/VoiceProvider";
import { useWindowFocused } from "@siq/shared/lib/use-window-focused";
import type { PublicUser } from "@siq/shared/lib/types";

const ASPECT_RATIO = 16 / 9;
const MIN_WIDTH = 260;
const MAX_WIDTH = 720;
const DEFAULT_WIDTH = 352;
const MARGIN_SIDE = 14;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 16;

type ResizeCorner = "nw" | "ne" | "sw" | "se";

function MiniVideoCanvas({ track }: { track: Track }) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className="pointer-events-none h-full w-full object-contain"
    />
  );
}

interface RectState {
  x: number;
  y: number;
  width: number;
}

function clampRect(rect: RectState): RectState {
  if (typeof window === "undefined") return rect;
  const maxW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, window.innerWidth - MARGIN_SIDE * 2));
  const width = Math.max(MIN_WIDTH, Math.min(maxW, Math.round(rect.width)));
  const height = Math.round(width / ASPECT_RATIO);
  const maxX = Math.max(MARGIN_SIDE, window.innerWidth - width - MARGIN_SIDE);
  const maxY = Math.max(MARGIN_TOP, window.innerHeight - height - MARGIN_BOTTOM);
  const x = Math.max(MARGIN_SIDE, Math.min(maxX, Math.round(rect.x)));
  const y = Math.max(MARGIN_TOP, Math.min(maxY, Math.round(rect.y)));
  return { x, y, width };
}

export interface FloatingScreenShareMiniProps {
  sharer: VoiceParticipantView;
  channelName: string;
  members: PublicUser[];
  onReturnToVoice: () => void;
  onDismissLocal: () => void;
}

export function FloatingScreenShareMini({
  sharer,
  channelName,
  members,
  onReturnToVoice,
  onDismissLocal,
}: FloatingScreenShareMiniProps) {
  const {
    participants,
    userVolumes,
    setUserVolume,
    setWatchTargetIdentity,
    stopScreenShare,
  } = useVoice();
  const isWindowFocused = useWindowFocused();
  const prevVolRef = useRef<number>(1);
  const [hovered, setHovered] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [interacting, setInteracting] = useState<"drag" | ResizeCorner | null>(null);

  const [rect, setRect] = useState<RectState>(() => {
    if (typeof window === "undefined") {
      return { x: 24, y: 64, width: DEFAULT_WIDTH };
    }
    const width = Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - MARGIN_SIDE * 2));
    const height = Math.round(width / ASPECT_RATIO);
    return clampRect({
      x: window.innerWidth - width - MARGIN_SIDE,
      y: window.innerHeight - height - MARGIN_BOTTOM,
      width,
    });
  });

  const rectRef = useRef(rect);
  rectRef.current = rect;

  const gestureRef = useRef<{
    mode: "drag" | ResizeCorner;
    startX: number;
    startY: number;
    orig: RectState;
  } | null>(null);

  useEffect(() => {
    const onResize = () => setRect((prev) => clampRect(prev));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const resolveVisuals = useCallback(
    (p: VoiceParticipantView) => {
      const m = members.find((item) => item.id === p.identity);
      return {
        name: m?.displayName ?? p.name,
        avatarColor: m?.avatarColor ?? p.avatarColor,
        avatarUrl: m ? m.avatarUrl : p.avatarUrl,
      };
    },
    [members]
  );

  const visuals = resolveVisuals(sharer);
  const viewers = sharer.isLocal
    ? participants.filter(
        (p) => !p.isLocal && p.watchingStreamIdentity === sharer.identity
      )
    : [];
  const pauseLocalPreview = Boolean(sharer.isLocal && !isWindowFocused);

  const streamAudioKey = `${sharer.identity}:screen`;
  const streamAudioVol = userVolumes[streamAudioKey] ?? 1;
  const isStreamAudioMuted = streamAudioVol === 0;

  function handleToggleStreamAudioMute() {
    if (streamAudioVol > 0) {
      prevVolRef.current = streamAudioVol;
      setUserVolume(streamAudioKey, 0);
    } else {
      setUserVolume(streamAudioKey, prevVolRef.current > 0 ? prevVolRef.current : 1);
    }
  }

  function startDrag(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, [role=slider], [data-resize-handle]")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureRef.current = {
      mode: "drag",
      startX: e.clientX,
      startY: e.clientY,
      orig: rectRef.current,
    };
    setInteracting("drag");
  }

  function startResize(corner: ResizeCorner, e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureRef.current = {
      mode: corner,
      startX: e.clientX,
      startY: e.clientY,
      orig: rectRef.current,
    };
    setInteracting(corner);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (!g) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.mode === "drag") {
      setRect(
        clampRect({
          x: g.orig.x + dx,
          y: g.orig.y + dy,
          width: g.orig.width,
        })
      );
      return;
    }

    const origH = g.orig.width / ASPECT_RATIO;
    const maxW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, window.innerWidth - MARGIN_SIDE * 2));

    let nextW = g.orig.width;
    if (g.mode === "se" || g.mode === "ne") {
      nextW = g.orig.width + dx;
    } else {
      nextW = g.orig.width - dx;
    }
    nextW = Math.max(MIN_WIDTH, Math.min(maxW, nextW));
    const nextH = nextW / ASPECT_RATIO;

    let nextX = g.orig.x;
    let nextY = g.orig.y;
    if (g.mode === "nw" || g.mode === "sw") {
      nextX = g.orig.x + (g.orig.width - nextW);
    }
    if (g.mode === "nw" || g.mode === "ne") {
      nextY = g.orig.y + (origH - nextH);
    }

    setRect(clampRect({ x: nextX, y: nextY, width: nextW }));
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!gestureRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    gestureRef.current = null;
    setInteracting(null);
  }

  function handleClose() {
    if (sharer.isLocal) {
      onDismissLocal();
    } else {
      setWatchTargetIdentity(null);
    }
  }

  const height = Math.round(rect.width / ASPECT_RATIO);
  const showOverlay = hovered || viewersOpen || interacting !== null;

  return (
    <div
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setViewersOpen(false);
      }}
      onPointerDown={startDrag}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button, [data-resize-handle]")) return;
        onReturnToVoice();
      }}
      className={`studioMini siq-float fixed z-[85] select-none overflow-visible rounded-[var(--siq-r-lg)] border border-white/[0.12] bg-black shadow-[0_24px_64px_-16px_rgba(0,0,0,0.88)] ${
        interacting === "drag" ? "cursor-grabbing" : "cursor-grab"
      }`}
    >
      {/* Clipped video surface */}
      <div className="relative h-full w-full overflow-hidden rounded-[inherit] bg-[#050507]">
        {pauseLocalPreview ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-4 text-center">
            <span className="grid size-9 place-items-center rounded-full bg-white/[0.06] text-zinc-300">
              <EyeOff className="size-4" />
            </span>
            <p className="text-[12px] font-medium text-zinc-200">Preview paused</p>
            <p className="text-[10.5px] text-zinc-500">Focus window to resume</p>
          </div>
        ) : sharer.screenTrack ? (
          <MiniVideoCanvas track={sharer.screenTrack} />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center">
            <BarVisualizer state="connecting" barCount={4} size="xs" />
            <p className="truncate text-[11.5px] text-zinc-400">
              Connecting to {visuals.name}…
            </p>
          </div>
        )}

        {/* Top overlay */}
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/45 to-transparent p-2 pb-6 transition-opacity duration-150 ${
            showOverlay ? "opacity-100" : "opacity-0"
          }`}
        >
          <div className="pointer-events-auto flex min-w-0 items-center gap-1.5">
            <span className="siq-chip siq-chip-live !h-5 !px-1.5 !text-[9px]">LIVE</span>
            <span className="siq-glass-thin inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full pl-1 pr-2">
              <Avatar
                name={visuals.name}
                color={visuals.avatarColor}
                avatarUrl={visuals.avatarUrl}
                size="xs"
              />
              <span dir="auto" className="truncate text-[11px] font-medium text-zinc-100">
                {sharer.isLocal ? "Your stream" : visuals.name}
              </span>
            </span>
          </div>

        </div>

        {/* Bottom bar: channel hint + viewer count */}
        <div
          className={`studioMiniFoot pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 pb-2 pt-6 transition-opacity duration-150 ${
            showOverlay ? "opacity-100" : "opacity-0"
          }`}
        >
          <button type="button" className="pointer-events-auto min-w-0 flex-1 truncate text-left text-xs" onClick={onReturnToVoice}>
            {channelName}
          </button>
          {!sharer.isLocal && sharer.screenAudioTrack && (
            <div className="pointer-events-auto w-16">
              <CapsuleSlider aria-label="Stream volume" min={0} max={2} step={0.05} value={streamAudioVol}
                onChange={v => { if (v > 0) prevVolRef.current = v; setUserVolume(streamAudioKey, v); }} />
            </div>
          )}
          <div className="pointer-events-auto flex shrink-0 items-center gap-1">
            {!sharer.isLocal && sharer.screenAudioTrack && (
              <button
                type="button"
                onClick={handleToggleStreamAudioMute}
                title={isStreamAudioMuted ? "Unmute stream audio" : "Mute stream audio"}
                aria-label={isStreamAudioMuted ? "Unmute stream audio" : "Mute stream audio"}
                className="siq-glass-thin grid size-6 place-items-center rounded-full text-zinc-200 transition-colors hover:bg-white/[0.18] hover:text-white"
              >
                {isStreamAudioMuted ? (
                  <VolumeX className="size-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="size-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onReturnToVoice}
              title={`Return to ${channelName}`}
              aria-label={`Return to ${channelName}`}
              className="siq-glass-thin grid size-6 place-items-center rounded-full text-zinc-200 transition-colors hover:bg-white/[0.18] hover:text-white"
            >
              <ArrowUpRight className="size-3.5" />
            </button>
            {sharer.isLocal && (
              <button
                type="button"
                onClick={() => void stopScreenShare()}
                title="Stop sharing"
                aria-label="Stop sharing"
                className="grid size-6 place-items-center rounded-full bg-rose-500/85 text-white transition-colors hover:bg-rose-500"
              >
                <ScreenShareOff className="size-3" />
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              title={sharer.isLocal ? "Hide mini preview" : "Stop watching"}
              aria-label={sharer.isLocal ? "Hide mini preview" : "Stop watching"}
              className="siq-glass-thin grid size-6 place-items-center rounded-full text-zinc-200 transition-colors hover:bg-white/[0.18] hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          </div>

          {sharer.isLocal && (
            <button
              type="button"
              onClick={() => setViewersOpen((v) => !v)}
              title="Viewers watching your stream"
              aria-label={`${viewers.length} watching your stream`}
              className="siq-glass-thin pointer-events-auto inline-flex h-5 items-center gap-1 rounded-full px-2 font-mono text-[10.5px] tabular-nums text-zinc-200 transition-colors hover:bg-white/[0.16]"
            >
              <Eye className="size-3 text-emerald-400" />
              <span>{viewers.length}</span>
            </button>
          )}
        </div>

        {/* Visual bottom-right resize indicator */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-1 right-1 h-2.5 w-2.5 rounded-br-[4px] border-b-2 border-r-2 border-white/40 transition-opacity ${
            showOverlay ? "opacity-100" : "opacity-0"
          }`}
        />
      </div>

      {/* Viewer list popover for local sharer */}
      {sharer.isLocal && viewersOpen && (
        <div className="siq-float absolute bottom-full right-0 z-30 mb-1.5 w-48 rounded-[var(--siq-r-md)] p-2">
          <p className="px-1.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
            Watching ({viewers.length})
          </p>
          {viewers.length === 0 ? (
            <p className="px-1.5 py-0.5 text-[11.5px] text-zinc-500">No one is watching yet</p>
          ) : (
            <div className="max-h-36 space-y-1 overflow-y-auto">
              {viewers.map((v) => {
                const vv = resolveVisuals(v);
                return (
                  <div
                    key={v.identity}
                    className="flex items-center gap-2 rounded-[var(--siq-r-sm)] px-1.5 py-0.5 text-[11.5px] text-zinc-200"
                  >
                    <Avatar
                      name={vv.name}
                      color={vv.avatarColor}
                      avatarUrl={vv.avatarUrl}
                      size="xs"
                    />
                    <span dir="auto" className="truncate font-medium">
                      {vv.name}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4 corner resize handles */}
      <div
        data-resize-handle="nw"
        onPointerDown={(e) => startResize("nw", e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="absolute -left-1 -top-1 z-20 h-3.5 w-3.5 cursor-nwse-resize"
      />
      <div
        data-resize-handle="ne"
        onPointerDown={(e) => startResize("ne", e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="absolute -right-1 -top-1 z-20 h-3.5 w-3.5 cursor-nesw-resize"
      />
      <div
        data-resize-handle="sw"
        onPointerDown={(e) => startResize("sw", e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="absolute -bottom-1 -left-1 z-20 h-3.5 w-3.5 cursor-nesw-resize"
      />
      <div
        data-resize-handle="se"
        onPointerDown={(e) => startResize("se", e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="absolute -bottom-1 -right-1 z-20 h-4 w-4 cursor-nwse-resize"
      />
    </div>
  );
}
