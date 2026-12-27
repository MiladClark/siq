"use client";

import { useContext } from "react";
import { ScreenSendContext } from "./VoiceStats";
import { CallTools, initialCallView, useCallReactions } from "./CallTools";
import QuickAudio from "./QuickAudio";

import {
  Expand,
  Eye,
  EyeOff,
  Fullscreen,
  HeadphoneOff,
  Headphones,
  LayoutGrid,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize,
  Minimize2,
  MousePointerClick,
  PhoneOff,
  PictureInPicture2,
  Play,
  ScreenShare,
  ScreenShareOff,
  Shrink,
  SlidersHorizontal,
  SwitchCamera,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ConnectionState, type Track } from "livekit-client";
import { AnimatePresence, motion } from "motion/react";
import {
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Avatar } from "@siq/shared/components/ui/Avatar";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { BarVisualizer } from "@siq/shared/components/ui/BarVisualizer";
import { DockItem, FloatingDock } from "@siq/shared/components/ui/MotionPrimitives";
import type { ProfilePopoverTarget } from "@siq/shared/components/ui/UserProfilePopover";
import {
  useVoice,
  type VoiceParticipantView,
} from "@siq/shared/components/voice/VoiceProvider";
import { useSystemNotify } from "@siq/shared/components/ui/NotificationCenter";
import {
  domKeyToWin32Vk,
  mapClientPointToVideo,
  normalizeWheelDelta,
  type RcDataEvent,
} from "@siq/shared/lib/remote-control";
import type { ChannelItem, PublicUser, VoiceParticipantSummary } from "@siq/shared/lib/types";

function VideoTrackCanvas({
  track,
  mirror = false,
  style,
  className = "",
  videoRefExternal,
}: {
  track: Track;
  mirror?: boolean;
  style?: React.CSSProperties;
  className?: string;
  videoRefExternal?: React.MutableRefObject<HTMLVideoElement | null>;
}) {
  const localRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = localRef.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  return (
    <video
      ref={(node) => {
        localRef.current = node;
        if (videoRefExternal) videoRefExternal.current = node;
      }}
      autoPlay
      playsInline
      muted
      style={style}
      className={`${mirror ? "-scale-x-100" : ""} ${className}`}
    />
  );
}

interface VoiceStageProps {
  channel: ChannelItem;
  currentUser: PublicUser;
  members: PublicUser[];
  livekitReady: boolean;
  previewOccupants: VoiceParticipantSummary[];
  isStageMaximized: boolean;
  onToggleMaximize: () => void;
  onOpenScreenShareModal: () => void;
  onOpenVoiceSettings: () => void;
  onOpenUserProfile: (target: ProfilePopoverTarget) => void;
  onJoinVoiceChannel: (channel: ChannelItem, watchIdentity?: string) => void;
  onLeaveVoiceChannel: () => void;
  onParticipantMenu: (e: React.MouseEvent<HTMLElement>, p: VoiceParticipantView) => void;
  onParticipantDrag: (e: React.PointerEvent<HTMLElement>, p: VoiceParticipantView) => void;
  suppressClick: () => boolean;
  onInvite?: () => void;
  onChat: () => void;
  previews: boolean;
  togglePreviews: () => void;
  remoteControlInstalled?: boolean;
}

function clampZoom(val: number): number {
  return Math.min(3, Math.max(1, Number(val.toFixed(2))));
}

export function VoiceStage({
  channel,
  currentUser,
  members,
  livekitReady,
  previewOccupants,
  isStageMaximized,
  onToggleMaximize,
  onOpenScreenShareModal,
  onOpenVoiceSettings,
  onOpenUserProfile,
  onJoinVoiceChannel,
  onLeaveVoiceChannel,
  onParticipantMenu,
  onParticipantDrag,
  suppressClick,
  onInvite,
  onChat,
  previews,
  togglePreviews,
  remoteControlInstalled = false,
}: VoiceStageProps) {
  const [view, updateView] = useState(initialCallView);
  const { react, overlay } = useCallReactions(channel.id);
  const {
    activeChannel,
    connectionState,
    participants,
    isMuted,
    isDeafened,
    isCameraOn,
    cameraFacingMode,
    isSwitchingCamera,
    canSwitchCamera,
    isScreenSharing,
    isUpdatingScreenShare,
    hasNativeScreenPicker,
    screenShareConfig,
    stopScreenShare,
    userVolumes,
    setUserVolume,
    watchTargetIdentity,
    setWatchTargetIdentity,
    publishVoiceData,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    switchCameraFacingMode,
    activeSoundboardByUser,
  } = useVoice();

  const [streamFit, setStreamFit] = useState<"contain" | "cover">("contain");
  const [streamZoom, setStreamZoom] = useState<number>(1);
  const [streamPan, setStreamPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(
    null
  );

  const [showParticipantsStrip, setShowParticipantsStrip] = useState(true);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const [isPipActive, setIsPipActive] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevStreamVolRef = useRef<number>(1);

  const [renderedVideo, setRenderedVideo] = useState<{
    track: Track;
    width: number;
    height: number;
    fps: number;
  } | null>(null);

  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const videoSurfaceRef = useRef<HTMLDivElement | null>(null);
  const focusedVideoElRef = useRef<HTMLVideoElement | null>(null);

  const isInThisChannel =
    activeChannel?.id === channel.id &&
    connectionState !== ConnectionState.Disconnected;

  const isConnecting =
    activeChannel?.id === channel.id &&
    connectionState === ConnectionState.Connecting;

  const screenSharers = participants.filter((p) => p.isScreenSharing);

  useEffect(() => {
    setPipSupported(
      typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled)
    );
  }, []);

  // Track native OS Fullscreen accurately
  useEffect(() => {
    function handleFsChange() {
      const active = document.fullscreenElement === stageRootRef.current;
      setIsBrowserFullscreen(active);
      setHudVisible(true);
    }
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  // Only clear watch target if the watched stream ends (never during an in-place settings update)
  useEffect(() => {
    if (!watchTargetIdentity || isUpdatingScreenShare || !isInThisChannel || isConnecting) return;
    const stillLive = screenSharers.some((s) => s.identity === watchTargetIdentity);
    if (!stillLive) {
      setWatchTargetIdentity(null);
      setStreamZoom(1);
      setStreamPan({ x: 0, y: 0 });
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    }
  }, [
    isUpdatingScreenShare,
    isInThisChannel,
    isConnecting,
    screenSharers,
    setWatchTargetIdentity,
    watchTargetIdentity,
  ]);

  const focusedSharer: VoiceParticipantView | null = watchTargetIdentity
    ? (screenSharers.find((s) => s.identity === watchTargetIdentity) ?? null)
    : null;
  const [rcState, setRcState] = useState<"idle" | "pending" | "controlling">("idle");
  const rcNotice = useSystemNotify();
  const rcLastAck = useRef(0);
  const rcSession = useRef<string | null>(null);
  const rcTargetIdRef = useRef<string | null>(null);
  const rcRequestTimerRef = useRef<number | null>(null);
  const rcPointer = useRef<number | null>(null);
  const rcLastMoveAtRef = useRef(0);
  const rcLastMovePtRef = useRef<{ x: number; y: number } | null>(null);
  const rcControlling = remoteControlInstalled && rcState === "controlling" && Boolean(focusedSharer && !focusedSharer.isLocal && focusedSharer.identity === rcTargetIdRef.current);

  const sendRcPacket = useCallback(
    (msg: Omit<RcDataEvent, "type" | "session">, reliable = true) => {
      const session = rcSession.current;
      if (!session || !msg.target || msg.target !== rcTargetIdRef.current) return;
      void publishVoiceData(JSON.stringify({ type: "siq-rc", session, ...msg }), reliable, msg.target).catch(() => {
        if (rcSession.current === session && reliable) {
          rcTargetIdRef.current = null;
          rcSession.current = null;
          setRcState("idle");
        }
      });
    },
    [publishVoiceData]
  );

  const releaseRemoteControl = useCallback(
    (notifyHost = true) => {
      if (rcRequestTimerRef.current !== null) {
        window.clearTimeout(rcRequestTimerRef.current);
        rcRequestTimerRef.current = null;
      }
      const targetId = rcTargetIdRef.current;
      if (notifyHost && targetId) {
        sendRcPacket({ action: "input", target: targetId, op: "release_all" }, true);
        sendRcPacket({ action: "stop", target: targetId }, true);
      }
      rcTargetIdRef.current = null;
      rcSession.current = null;
      setRcState("idle");
    },
    [sendRcPacket]
  );

  const toggleRemoteControlRequest = useCallback(() => {
    if (!focusedSharer || focusedSharer.isLocal || !remoteControlInstalled) return;
    if (rcState === "pending" || rcState === "controlling") {
      releaseRemoteControl(true);
      return;
    }
    const targetId = focusedSharer.identity;
    rcSession.current = crypto.randomUUID();
    rcTargetIdRef.current = targetId;
    setRcState("pending");
    sendRcPacket(
      { action: "request", target: targetId },
      true
    );
    if (rcRequestTimerRef.current !== null) window.clearTimeout(rcRequestTimerRef.current);
    rcRequestTimerRef.current = window.setTimeout(() => {
      if (rcTargetIdRef.current === targetId) {
        releaseRemoteControl(true);
      }
    }, 26_000);
  }, [focusedSharer, remoteControlInstalled, rcState, releaseRemoteControl, sendRcPacket]);

  // Cancel remote control if user switches stream, leaves channel, or uninstalls plugin.
  useEffect(() => {
    if (
      !remoteControlInstalled || !isInThisChannel || connectionState !== ConnectionState.Connected ||
      !focusedSharer ||
      focusedSharer.isLocal ||
      (rcTargetIdRef.current && rcTargetIdRef.current !== focusedSharer.identity)
    ) {
      if (rcTargetIdRef.current) releaseRemoteControl(true);
    }
  }, [remoteControlInstalled, isInThisChannel, connectionState, focusedSharer, releaseRemoteControl]);

  useEffect(() => () => releaseRemoteControl(true), [releaseRemoteControl]);

  // Handle host accept / deny / stop signaling packets.
  useEffect(() => {
    const onRcEvent = (event: Event) => {
      const detail = (event as CustomEvent<RcDataEvent>).detail;
      if (!detail || detail.target !== currentUser.id) return;
      const targetId = rcTargetIdRef.current;
      if (!targetId || detail.sender !== targetId || detail.session !== rcSession.current) return;

      if (detail.action === "alive" || detail.action === "accept") rcLastAck.current = Date.now();
      if (detail.action === "accept") {
        if (rcRequestTimerRef.current !== null) {
          window.clearTimeout(rcRequestTimerRef.current);
          rcRequestTimerRef.current = null;
        }
        setRcState("controlling");
        return;
      }
      if (detail.action === "deny" || detail.action === "stop") {
        releaseRemoteControl(false);
        if (detail.action === "deny") rcNotice({
          kind: "info", title: "Remote control", sound: false,
          message: detail.reason === "busy" ? "Another request or controller is active. You can keep watching." :
            detail.reason === "unavailable" ? "The host is not accepting control requests." : "Control request declined.",
        });
      }
    };
    window.addEventListener("siq:rc-event", onRcEvent);
    return () => window.removeEventListener("siq:rc-event", onRcEvent);
  }, [currentUser.id, releaseRemoteControl, rcNotice]);

  // Heartbeat + layout-independent keyboard forwarding while actively controlling.
  useEffect(() => {
    if (!rcControlling) return;
    const targetId = rcTargetIdRef.current;
    if (!targetId) return;

    const hb = window.setInterval(() => {
      if (Date.now() - rcLastAck.current >= 15000) {
        releaseRemoteControl(true);
        return;
      }
      sendRcPacket({ action: "heartbeat", target: targetId }, false);
    }, 4000);

    const isEditable = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        releaseRemoteControl(true);
        return;
      }
      if (isEditable(e.target) || e.target instanceof HTMLElement && e.target.closest('[role="dialog"],[role="alertdialog"]')) return;
      const mapped = domKeyToWin32Vk(e);
      if (!mapped) return;
      e.preventDefault();
      e.stopPropagation();
      sendRcPacket(
        { action: "input", target: targetId, op: "kdown", vk: mapped.vk, ext: mapped.ext },
        true
      );
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const mapped = domKeyToWin32Vk(e);
      if (!mapped) return;
      e.preventDefault();
      e.stopPropagation();
      sendRcPacket(
        { action: "input", target: targetId, op: "kup", vk: mapped.vk, ext: mapped.ext },
        true
      );
    };

    const releaseAll = () => {
      sendRcPacket({ action: "input", target: targetId, op: "release_all" }, true);
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", releaseAll);
    const onFocus = (e: FocusEvent) => { if (isEditable(e.target)) releaseAll(); };
    window.addEventListener("focusin", onFocus);
    document.addEventListener("visibilitychange", releaseAll);
    return () => {
      window.clearInterval(hb);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", releaseAll);
      window.removeEventListener("focusin", onFocus);
      document.removeEventListener("visibilitychange", releaseAll);
    };
  }, [rcControlling, sendRcPacket, releaseRemoteControl]);
  const isCinemaLayout = Boolean(focusedSharer && (isStageMaximized || isBrowserFullscreen));
  const [cinemaStrip, setCinemaStrip] = useState(false);
  const stripVisible = isCinemaLayout ? cinemaStrip : showParticipantsStrip;
  useEffect(() => {
    if (!isCinemaLayout) setCinemaStrip(false);
  }, [isCinemaLayout]);
  const focusedStreamViewers = focusedSharer
    ? participants.filter(
        (p) => !p.isLocal && p.watchingStreamIdentity === focusedSharer.identity
      )
    : [];
  const myStreamViewers = isScreenSharing
    ? participants.filter(
        (p) => !p.isLocal && p.watchingStreamIdentity === currentUser.id
      )
    : [];
  const pauseLocalPreview = Boolean(focusedSharer?.isLocal && !focusedSharer.screenTrack);
  const [speakerId, setSpeakerId] = useState("");
  const speakingId = participants.find(p => p.isSpeaking && !p.isMuted)?.identity;
  useEffect(() => {
    if (!view.grid && speakingId) setSpeakerId(speakingId);
  }, [speakingId, view.grid]);

  useEffect(() => {
    setViewersOpen(false);
  }, [focusedSharer?.identity]);

  // Reset zoom/pan when switching watched streamer
  useEffect(() => {
    setStreamZoom(1);
    setStreamPan({ x: 0, y: 0 });
  }, [focusedSharer?.identity]);

  // Track Picture-in-Picture state accurately
  useEffect(() => {
    const el = focusedVideoElRef.current;
    if (!el) {
      setIsPipActive(false);
      return;
    }
    const onEnter = () => setIsPipActive(true);
    const onLeave = () => setIsPipActive(false);
    el.addEventListener("enterpictureinpicture", onEnter);
    el.addEventListener("leavepictureinpicture", onLeave);
    return () => {
      el.removeEventListener("enterpictureinpicture", onEnter);
      el.removeEventListener("leavepictureinpicture", onLeave);
    };
  }, [focusedSharer?.screenTrack, pauseLocalPreview]);

  // Stable identity of the focused stream: participant objects are rebuilt every ~45 ms by the
  // speaking detector, so effects must not depend on the object itself.
  const focusedSharerId = focusedSharer?.identity ?? null;
  const focusedScreenTrack = focusedSharer?.screenTrack ?? null;
  const nativeSelf = hasNativeScreenPicker && focusedSharer?.isLocal;
  const sent = useContext(ScreenSendContext);
  const liveVideoMeta = nativeSelf
    ? (sent && sent.trackKey === focusedScreenTrack?.sid ? sent : null)
    : (renderedVideo?.track === focusedScreenTrack ? renderedVideo : null);
  const targetQuality = `${screenShareConfig.resolution === "source" ? "Source" : screenShareConfig.resolution} · ${screenShareConfig.fps} fps`;

  // The sender's local WebView renders a scaled copy. Only use playback
  // counters for a viewer or the browser's original capture.
  useEffect(() => {
    setRenderedVideo(null);
    if (!focusedSharerId || !focusedScreenTrack || nativeSelf) return;
    let lastFrames: number | null = null;
    let lastTime = performance.now();

    const timer = setInterval(() => {
      const el = focusedVideoElRef.current;
      if (!el || !el.videoWidth) return;
      const now = performance.now();
      const quality = el.getVideoPlaybackQuality?.();
      const totalFrames = (quality?.totalVideoFrames ?? 0) - (quality?.droppedVideoFrames ?? 0);
      const dt = (now - lastTime) / 1000;
      const rawFps =
        dt > 0.2 && lastFrames !== null
          ? Math.max(0, Math.round((totalFrames - lastFrames) / dt))
          : 0;

      lastFrames = totalFrames;
      lastTime = now;
      setRenderedVideo({
        track: focusedScreenTrack,
        width: el.videoWidth,
        height: el.videoHeight,
        fps: rawFps,
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [focusedSharerId, focusedScreenTrack, nativeSelf]);

  // Auto-hide HUD & cursor on idle mouse in Cinema / Fullscreen modes
  const wakeHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    if (focusedSharerId && (isBrowserFullscreen || isStageMaximized)) {
      hudTimerRef.current = setTimeout(() => {
        setHudVisible(false);
      }, 2600);
    }
  }, [focusedSharerId, isBrowserFullscreen, isStageMaximized]);

  useEffect(() => {
    wakeHud();
    return () => {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    };
  }, [wakeHud]);

  const toggleBrowserFullscreen = useCallback(() => {
    const el = stageRootRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const resetZoomAndPan = useCallback(() => {
    setStreamZoom(1);
    setStreamPan({ x: 0, y: 0 });
  }, []);

  const applyZoomDelta = useCallback((delta: number) => {
    setStreamZoom((prev) => {
      const next = clampZoom(prev + delta);
      if (next <= 1) {
        setStreamPan({ x: 0, y: 0 });
      }
      return next;
    });
  }, []);

  // Desktop keyboard shortcuts while watching a stream
  useEffect(() => {
    if (!focusedSharer) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey ||
          document.querySelector('[role="dialog"][aria-modal="true"], [role="listbox"], [role="menu"]')) return;

      if (e.key === "f" || e.key === "F") {
        if (e.repeat) return;
        e.preventDefault();
        toggleBrowserFullscreen();
      } else if (e.key === "t" || e.key === "T") {
        if (e.repeat || document.fullscreenElement) return;
        e.preventDefault();
        onToggleMaximize();
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoomAndPan();
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        applyZoomDelta(0.25);
      } else if (e.key === "-") {
        e.preventDefault();
        applyZoomDelta(-0.25);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyZoomDelta, focusedSharer, onToggleMaximize, resetZoomAndPan, toggleBrowserFullscreen]);

  async function togglePictureInPicture() {
    const videoEl = focusedVideoElRef.current;
    if (!videoEl) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await videoEl.requestPictureInPicture();
      }
    } catch {
      // ignore PiP refusal
    }
  }

  function handleCloseStream() {
    setWatchTargetIdentity(null);
    resetZoomAndPan();
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    if (isStageMaximized) {
      onToggleMaximize();
    }
  }

  function handleStopOrCloseLive() {
    const stoppingOwnStream = Boolean(focusedSharer?.isLocal);
    handleCloseStream();
    if (stoppingOwnStream) {
      void stopScreenShare();
    }
  }

  function clampPanBounds(panX: number, panY: number, zoom: number) {
    const container = videoSurfaceRef.current;
    if (!container || zoom <= 1) return { x: 0, y: 0 };
    const maxX = ((zoom - 1) * container.clientWidth) / 2;
    const maxY = ((zoom - 1) * container.clientHeight) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, panX)),
      y: Math.max(-maxY, Math.min(maxY, panY)),
    };
  }

  function handleVideoWheel(e: ReactWheelEvent<HTMLDivElement> | WheelEvent) {
    if (!focusedSharer?.screenTrack) return;
    if (rcControlling && rcTargetIdRef.current) {
      e.preventDefault();
      const { dx, dy } = normalizeWheelDelta(e instanceof WheelEvent ? e : e.nativeEvent);
      if (dx !== 0 || dy !== 0) {
        sendRcPacket({ action: "input", target: rcTargetIdRef.current, op: "wheel", dx, dy }, false);
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || streamZoom > 1 || isStageMaximized || isBrowserFullscreen) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.2 : -0.2;
      setStreamZoom((prev) => {
        const next = clampZoom(prev + delta);
        if (next <= 1) {
          setStreamPan({ x: 0, y: 0 });
        } else {
          setStreamPan((p) => clampPanBounds(p.x, p.y, next));
        }
        return next;
      });
    }
  }

  const wheelHandlerRef = useRef(handleVideoWheel);
  wheelHandlerRef.current = handleVideoWheel;
  useEffect(() => {
    const el = videoSurfaceRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => wheelHandlerRef.current(e);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [focusedScreenTrack]);

  function handleVideoPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (rcControlling && rcTargetIdRef.current) {
      const pt = mapClientPointToVideo(e.clientX, e.clientY, focusedVideoElRef.current, streamFit);
      if (!pt) return;
      e.preventDefault();
      rcPointer.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      sendRcPacket(
        { action: "input", target: rcTargetIdRef.current, op: "mdown", x: pt.x, y: pt.y, btn: e.button },
        true
      );
      return;
    }
    if (e.button !== 0 || streamZoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      panX: streamPan.x,
      panY: streamPan.y,
    };
  }

  function handleVideoPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    wakeHud();
    if (rcControlling && rcTargetIdRef.current) {
      const now = performance.now();
      if (now - rcLastMoveAtRef.current < 16) return;
      const pt = mapClientPointToVideo(e.clientX, e.clientY, focusedVideoElRef.current, streamFit);
      if (!pt) return;
      const prevPt = rcLastMovePtRef.current;
      if (prevPt && prevPt.x === pt.x && prevPt.y === pt.y) return;
      rcLastMovePtRef.current = pt;
      rcLastMoveAtRef.current = now;
      sendRcPacket(
        { action: "input", target: rcTargetIdRef.current, op: "move", x: pt.x, y: pt.y },
        false
      );
      return;
    }
    if (!isPanning || !panStartRef.current) return;
    const dx = e.clientX - panStartRef.current.startX;
    const dy = e.clientY - panStartRef.current.startY;
    setStreamPan(
      clampPanBounds(
        panStartRef.current.panX + dx,
        panStartRef.current.panY + dy,
        streamZoom
      )
    );
  }

  function handleVideoPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (rcControlling && rcTargetIdRef.current) {
      rcPointer.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      const pt = mapClientPointToVideo(e.clientX, e.clientY, focusedVideoElRef.current, streamFit);
      if (pt && e.type !== "pointercancel" && e.button >= 0 && e.button <= 2) {
        sendRcPacket(
          { action: "input", target: rcTargetIdRef.current, op: "mup", x: pt.x, y: pt.y, btn: e.button },
          true
        );
      } else {
        sendRcPacket({ action: "input", target: rcTargetIdRef.current, op: "release_all" });
      }
      return;
    }
    if (isPanning) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setIsPanning(false);
      panStartRef.current = null;
    }
  }

  function resolveMemberVisuals(
    identity: string,
    fallback: {
      name: string;
      username?: string;
      avatarColor: string;
      avatarUrl?: string | null;
      bannerUrl?: string | null;
      role?: "admin" | "member";
    }
  ) {
    const m = members.find((item) => item.id === identity);
    return {
      name: m?.displayName ?? fallback.name,
      username: m?.username ?? fallback.username,
      avatarColor: m?.avatarColor ?? fallback.avatarColor,
      avatarUrl: m ? m.avatarUrl : (fallback.avatarUrl ?? null),
      bannerUrl: m ? m.bannerUrl : (fallback.bannerUrl ?? null),
      role: m?.role ?? fallback.role,
      profileStyle: m?.profileStyle ?? null,
    };
  }

  function openParticipantProfile(
    e: React.MouseEvent<HTMLElement>,
    p: {
      identity: string;
      name: string;
      username?: string;
      avatarColor: string;
      avatarUrl?: string | null;
      bannerUrl?: string | null;
      role?: "admin" | "member";
      isScreenSharing?: boolean;
    }
  ) {
    const rect = e.currentTarget.getBoundingClientRect();
    const fresh = resolveMemberVisuals(p.identity, p);
    onOpenUserProfile({
      id: p.identity,
      displayName: fresh.name,
      username: fresh.username,
      avatarColor: fresh.avatarColor,
      avatarUrl: fresh.avatarUrl,
      bannerUrl: fresh.bannerUrl,
      role: fresh.role,
      online: true,
      inVoiceChannelName: channel.name,
      isScreenSharing: p.isScreenSharing,
      voiceChannelId: channel.id,
      anchorRect: {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    });
  }

  // Pre-join lobby
  if (!isInThisChannel) {
    const liveLobbyStreamer = previewOccupants.find((o) => o.isScreenSharing);
    const occupantSummary = (() => {
      if (previewOccupants.length === 0) return "No one is here yet";
      const names = previewOccupants.map((occ) => resolveMemberVisuals(occ.identity, occ).name);
      if (names.length === 1) return `${names[0]} is in voice`;
      if (names.length === 2) return `${names[0]} and ${names[1]} are in voice`;
      return `${names[0]}, ${names[1]} and ${names.length - 2} more are in voice`;
    })();

    return (
      <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[var(--siq-sunken)] p-8">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="flex w-full max-w-xl flex-col items-center text-center"
        >
          {previewOccupants.length > 0 ? (
            <div className="mb-8 flex flex-wrap items-start justify-center gap-5">
              {previewOccupants.slice(0, 6).map((occ) => {
                const fresh = resolveMemberVisuals(occ.identity, occ);
                return (
                  <button
                    key={occ.identity}
                    type="button"
                    data-popover-trigger="user-profile"
                    onClick={(e) =>
                      occ.isScreenSharing
                        ? onJoinVoiceChannel(channel, occ.identity)
                        : openParticipantProfile(e, occ)
                    }
                    className="group flex w-20 flex-col items-center gap-2 focus:outline-none"
                  >
                    <span className="relative">
                      <Avatar
                        name={fresh.name}
                        color={fresh.avatarColor}
                        avatarUrl={fresh.avatarUrl}
                        size="lg"
                      />
                      {occ.isScreenSharing && (
                        <span className="siq-chip siq-chip-live absolute -bottom-1.5 left-1/2 !h-[18px] -translate-x-1/2 !px-1.5 !text-[9px] shadow-[0_0_0_3px_var(--siq-sunken)]">
                          LIVE
                        </span>
                      )}
                    </span>
                    <span
                      dir="auto"
                      className="max-w-full truncate text-[12px] font-medium text-zinc-300 group-hover:text-zinc-100"
                    >
                      {fresh.name}
                    </span>
                  </button>
                );
              })}
              {previewOccupants.length > 6 && (
                <span className="grid size-14 place-items-center rounded-full bg-white/[0.06] text-sm font-semibold tabular-nums text-zinc-300">
                  +{previewOccupants.length - 6}
                </span>
              )}
            </div>
          ) : (
            <span className="mb-6 grid size-14 place-items-center rounded-[var(--siq-r-lg)] bg-white/[0.05] text-zinc-400">
              <Volume2 className="size-6" />
            </span>
          )}

          <h2 dir="auto" className="text-balance text-2xl font-semibold tracking-tight text-zinc-50">
            {channel.name}
          </h2>
          <p className="mt-1.5 text-[13px] text-zinc-500">{occupantSummary}</p>

          {!livekitReady && (
            <p className="mt-5 max-w-sm rounded-[var(--siq-r-md)] bg-amber-500/[0.08] px-4 py-3 text-left text-[12.5px] leading-relaxed text-amber-200">
              Voice isn&apos;t available on this workspace yet. Try again later or ask the admin.
            </p>
          )}

          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={!livekitReady || isConnecting}
              onClick={() => onJoinVoiceChannel(channel)}
              className="siq-btn siq-btn-lg siq-btn-primary min-w-36"
            >
              <Headphones className="size-4" />
              <span>{isConnecting ? "Connecting…" : "Join voice"}</span>
            </button>

            {liveLobbyStreamer && (
              <button
                type="button"
                disabled={!livekitReady || isConnecting}
                onClick={() => onJoinVoiceChannel(channel, liveLobbyStreamer.identity)}
                className="siq-btn siq-btn-lg"
              >
                <Play className="size-4 fill-current" />
                <span dir="auto">
                  Watch {resolveMemberVisuals(liveLobbyStreamer.identity, liveLobbyStreamer).name}
                </span>
              </button>
            )}
          </div>
        </motion.div>
      </div>
    );
  }

  const streamAudioKey = focusedSharer ? `${focusedSharer.identity}:screen` : "";
  const streamAudioVol = streamAudioKey ? (userVolumes[streamAudioKey] ?? 1) : 1;
  const isStreamAudioMuted = streamAudioVol === 0;
  const focusedVisual = focusedSharer ? resolveMemberVisuals(focusedSharer.identity, focusedSharer) : null;
  const toolbarVisible = !isCinemaLayout || hudVisible || isPanning;

  function handleToggleStreamAudioMute() {
    if (!streamAudioKey) return;
    if (streamAudioVol > 0) {
      prevStreamVolRef.current = streamAudioVol;
      setUserVolume(streamAudioKey, 0);
    } else {
      setUserVolume(streamAudioKey, prevStreamVolRef.current > 0 ? prevStreamVolRef.current : 1);
    }
  }

  function renderParticipantTile(p: VoiceParticipantView, compact: boolean) {
    const fresh = resolveMemberVisuals(p.identity, p);
    const isBeingWatched = focusedSharer?.identity === p.identity;
    const speaking = p.isSpeaking && !p.isMuted;
    const sbEvent = activeSoundboardByUser[p.identity];

    const canWatch = p.isScreenSharing && !isBeingWatched;
    const actions = {
      "data-stage-action": "",
      "data-popover-trigger": "user-profile",
      "data-stream-preview": canWatch && !p.isLocal ? p.identity : undefined,
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => onParticipantDrag(e, p),
      onContextMenu: (e: React.MouseEvent<HTMLElement>) => onParticipantMenu(e, p),
      onClick: (e: React.MouseEvent<HTMLElement>) => {
        if (suppressClick()) return;
        openParticipantProfile(e, p);
      },
    };
    const profileAction = (
      <button
        type="button"
        className="studioTileAction absolute inset-0 rounded-[inherit]"
        aria-label={"View profile of " + fresh.name}
        {...actions}
      />
    );
    const watchLabel = p.isLocal ? "View your stream" : "Watch " + fresh.name;
    const watchAction = canWatch && (
      <button
        type="button"
        className={"siq-chip siq-chip-live absolute right-2.5 top-2.5 " + (compact ? "!h-4 !px-1 !text-[8.5px]" : "")}
        title={watchLabel}
        aria-label={watchLabel}
        onClick={() => setWatchTargetIdentity(p.identity)}
      >
        LIVE
      </button>
    );
    if (compact) {
      return (
        <div
          key={p.identity}
          onContextMenu={(e) => { if (!e.defaultPrevented) onParticipantMenu(e, p); }}
          data-siq-effect=""
          data-studio-strip="" data-watching={isBeingWatched} data-speaking={speaking}
          style={{ "--speaker": fresh.avatarColor } as React.CSSProperties} className={`flex h-10 shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-3 transition-colors ${
            isBeingWatched ? "bg-white/[0.1]" : "bg-white/[0.04] hover:bg-white/[0.08]"
          }`}
        >
          <span className={`inline-flex shrink-0 rounded-full ${speaking ? "siq-speaking-ring" : ""}`}>
            <Avatar name={fresh.name} color={fresh.avatarColor} avatarUrl={fresh.avatarUrl} size="sm" decoration={fresh.profileStyle?.avatarDecoration} />
          </span>
          <span dir="auto" className="max-w-28 truncate text-[12px] font-medium text-zinc-200">
            {p.isLocal ? "You" : fresh.name}
          </span>
          {sbEvent && (
            <span
              title={`Playing ${sbEvent.name}`}
              className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-emerald-500/40 bg-[var(--siq-raised)] px-1.5 text-[11px] font-medium text-emerald-200"
            >
              <span className="leading-none">{sbEvent.emoji}</span>
            </span>
          )}
          {p.isDeafened ? (
            <HeadphoneOff aria-label="Deafened" className="size-3.5 text-rose-400" />
          ) : p.isMuted ? (
            <MicOff aria-label="Muted" className="size-3.5 text-rose-400" />
          ) : null}
          {profileAction}
          {watchAction}
        </div>
      );
    }

    return (
      <div
        key={p.identity}
        onContextMenu={(e) => { if (!e.defaultPrevented) onParticipantMenu(e, p); }}
        data-siq-effect=""
        data-studio-tile=""
        style={{ "--speaker": fresh.avatarColor } as React.CSSProperties} className={`relative isolate flex min-h-[180px] cursor-default select-none overflow-hidden rounded-[var(--siq-r-lg)] bg-white/[0.035] ${
          speaking
            ? "siq-keep-shadow transition-none shadow-[inset_0_0_0_2px_#22c55e]"
            : "transition-shadow duration-75"
        }`}
      >
        <div className="flex h-full w-full flex-col items-center justify-center">
          {p.isCameraOn && p.cameraTrack && (!p.isLocal || view.self) ? (
            <VideoTrackCanvas
              track={p.cameraTrack}
              mirror={p.isLocal && cameraFacingMode === "user"}
              className="absolute inset-0 -z-10 h-full w-full object-cover"
            />
          ) : (
            <Avatar
              name={fresh.name}
              color={fresh.avatarColor}
              avatarUrl={fresh.avatarUrl}
              size="xl"
              decoration={fresh.profileStyle?.avatarDecoration}
            />
          )}
        </div>

        {profileAction}
        {watchAction}

        {p.isLocal && p.isCameraOn && canSwitchCamera && (
          <button
            type="button"
            disabled={isSwitchingCamera}
            onClick={() => void switchCameraFacingMode()}
            title={cameraFacingMode === "user" ? "Switch to rear camera" : "Switch to front camera"}
            aria-label={cameraFacingMode === "user" ? "Switch to rear camera" : "Switch to front camera"}
            className="siq-glass-thin absolute left-2.5 top-2.5 grid size-8 place-items-center rounded-full text-zinc-100 disabled:opacity-50"
          >
            <SwitchCamera className={`size-4 ${isSwitchingCamera ? "animate-spin" : ""}`} />
          </button>
        )}

        <AnimatePresence>
          {sbEvent && (
            <motion.div
              key={`${sbEvent.soundId}-${sbEvent.playedAt}`}
              initial={{ opacity: 0, y: -8, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.94 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-none absolute left-1/2 top-2.5 z-10 inline-flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-1.5 rounded-full border border-emerald-500/45 bg-[var(--siq-raised)] px-2.5 py-1 text-[12px] font-semibold text-zinc-100 shadow-[0_6px_20px_rgba(0,0,0,0.45)]"
            >
              <span className="shrink-0 text-[15px] leading-none">{sbEvent.emoji}</span>
              <span className="truncate">{sbEvent.name}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="studioCaption pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2">
          <span className="siq-glass-thin inline-flex min-w-0 items-center gap-1.5 rounded-[var(--siq-r-xs)] px-2 py-1">
            {p.isDeafened ? (
              <HeadphoneOff aria-label="Deafened" className="size-3.5 shrink-0 text-rose-400" />
            ) : p.isMuted ? (
              <MicOff className="size-3.5 shrink-0 text-rose-400" />
            ) : (
              <BarVisualizer
                state={speaking ? "speaking" : "idle"}
                barCount={3}
                size="xs"
                mediaStreamTrack={p.micAudioTrack?.mediaStreamTrack ?? null}
              />
            )}
            <span dir="auto" className="truncate text-[12px] font-medium text-zinc-100">
              {fresh.name}
              {p.isLocal && <span className="text-zinc-400"> (you)</span>}
            </span>
          </span>
        </div>
      </div>
    );
  }

  const visible = participants.filter(p => view.nonVideo ||
    (p.isCameraOn && (!p.isLocal || view.self)) || (p.isScreenSharing && !focusedSharer));
  const lead = visible.find(p => p.identity === speakerId) ?? visible[0];
  const tiles = view.grid || !lead ? visible : [lead, ...visible.filter(p => p !== lead)];
  const gridCols = tiles.length < 2 ? "grid-cols-1" : tiles.length <= 4 ? "grid-cols-2" : "grid-cols-3";

  return (
    <div
      ref={stageRootRef}
      data-studio-stage={isCinemaLayout ? "cinema" : "call"}
      onMouseMove={wakeHud}
      onPointerDown={wakeHud}
      onFocus={wakeHud}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--siq-sunken)]"
    >
      {overlay}
      <div
        className={`studioStageBody flex min-h-0 flex-1 flex-col ${
          isCinemaLayout ? "gap-0 p-0" : "gap-3 p-3"
        }`}
      >
        {/* Live streams in this channel (only while none is open) */}
        <AnimatePresence>
          {!focusedSharer && screenSharers.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              className="studioLiveRail flex items-center justify-center gap-2"
            >
              {screenSharers.map((sharer) => {
                const v = resolveMemberVisuals(sharer.identity, sharer);
                if (sharer.isLocal) {
                  return (
                    <button type="button" onClick={() => setWatchTargetIdentity(sharer.identity)}
                      key={sharer.identity}
                      className="flex h-9 items-center gap-2 rounded-full bg-white/[0.05] py-1 pl-1 pr-3.5 text-[12.5px] font-medium text-zinc-200"
                    >
                      <Avatar name={v.name} color={v.avatarColor} avatarUrl={v.avatarUrl} size="xs" />
                      <span className="siq-chip siq-chip-live !h-4 !px-1 !text-[8.5px]">LIVE</span>
                      <span>Show my stream</span>
                      {myStreamViewers.length > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-zinc-300">
                          <Eye className="size-3 text-emerald-400" />
                          {myStreamViewers.length}
                        </span>
                      )}
                    </button>
                  );
                }
                return (
                  <button
                    data-stream-preview={sharer.identity}
                    key={sharer.identity}
                    type="button"
                    onClick={() => setWatchTargetIdentity(sharer.identity)}
                    className="flex h-9 items-center gap-2 rounded-full bg-white/[0.05] py-1 pl-1 pr-3.5 text-[12.5px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.09]"
                  >
                    <Avatar name={v.name} color={v.avatarColor} avatarUrl={v.avatarUrl} size="xs" />
                    <span className="siq-chip siq-chip-live !h-4 !px-1 !text-[8.5px]">LIVE</span>
                    <span dir="auto">Watch {v.name}</span>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Stream theater */}
        {focusedSharer && focusedVisual && (
          <div
            onMouseLeave={() => {
              if (!isPanning) setHudVisible(false);
            }}
            className={`studioTheater group/theater relative flex min-h-0 flex-1 overflow-hidden bg-black ${
              isCinemaLayout ? "rounded-none" : "rounded-[var(--siq-r-lg)]"
            }`}
          >
            <div
              data-video-surface=""
              ref={videoSurfaceRef}
              onPointerDown={handleVideoPointerDown}
              onPointerMove={handleVideoPointerMove}
              onPointerUp={handleVideoPointerUp}
              onPointerCancel={handleVideoPointerUp}
              onLostPointerCapture={e => {
                if (rcControlling && rcTargetIdRef.current && rcPointer.current === e.pointerId) {
                  rcPointer.current = null;
                  sendRcPacket({ action: "input", target: rcTargetIdRef.current, op: "release_all" });
                }
              }}
              onContextMenu={(e) => {
                if (rcControlling) e.preventDefault();
              }}
              onDoubleClick={() => {
                if (rcControlling) return;
                if (streamZoom > 1) resetZoomAndPan();
                else toggleBrowserFullscreen();
              }}
              className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden select-none ${
                rcControlling
                  ? "cursor-crosshair ring-2 ring-inset ring-emerald-400/60"
                  : !toolbarVisible
                    ? "cursor-none"
                    : streamZoom > 1
                      ? isPanning
                        ? "cursor-grabbing"
                        : "cursor-grab"
                      : "cursor-default"
              }`}
            >
              {pauseLocalPreview ? (
                <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-white/[0.06] text-zinc-300">
                    <EyeOff className="size-5" />
                  </span>
                  <p className="text-[13.5px] font-medium text-zinc-100">
                    {isUpdatingScreenShare ? "Switching stream…" : "Your stream is live"}
                  </p>
                  <p className="max-w-xs text-[12px] text-zinc-400">
                    Waiting for the local preview…
                  </p>
                </div>
              ) : focusedSharer.screenTrack ? (
                <VideoTrackCanvas
                  track={focusedSharer.screenTrack}
                  videoRefExternal={focusedVideoElRef}
                  style={{
                    transform:
                      streamZoom > 1 || streamPan.x !== 0 || streamPan.y !== 0
                        ? `translate3d(${streamPan.x}px, ${streamPan.y}px, 0) scale(${streamZoom})`
                        : undefined,
                    transformOrigin: "center center",
                  }}
                  className={`h-full w-full transition-transform ${
                    isPanning ? "duration-0" : "duration-150 ease-out"
                  } ${streamFit === "cover" ? "object-cover" : "object-contain"}`}
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
                  <BarVisualizer state="connecting" barCount={5} size="sm" />
                  <p className="text-[12.5px] text-zinc-400">
                    Connecting to <span dir="auto" className="text-zinc-200">{focusedVisual.name}</span>
                    &apos;s stream…
                  </p>
                </div>
              )}
            </div>

            {/* Top overlay: who + quality, return to participants */}
            {rcControlling && (
              <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3">
                <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-emerald-400/35 bg-[#111614]/95 pl-3 pr-1.5 py-1 text-[12px] font-medium text-emerald-200 shadow-[0_12px_28px_rgba(0,0,0,0.45)]">
                  <MousePointerClick className="size-3.5 text-emerald-400" />
                  <span>Controlling {focusedVisual.name}&apos;s screen</span>
                  <button
                    type="button"
                    onClick={() => releaseRemoteControl(true)}
                    className="rounded-full bg-rose-500 px-2.5 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-rose-400"
                  >
                    Release
                  </button>
                </div>
              </div>
            )}
            <div
              inert={!toolbarVisible}
              className={`studioStreamHead pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-black/60 to-transparent p-3 pb-10 transition-opacity duration-200 ${
                toolbarVisible ? "opacity-100" : "opacity-0"
              }`}
            >
              <div className="studioStreamInfo pointer-events-auto flex min-w-0 flex-wrap items-center gap-2">
                <span className="siq-chip siq-chip-live">LIVE</span>
                <span className="siq-glass-thin inline-flex h-7 min-w-0 max-w-48 items-center gap-2 rounded-full pl-1 pr-3">
                  <Avatar
                    name={focusedVisual.name}
                    color={focusedVisual.avatarColor}
                    avatarUrl={focusedVisual.avatarUrl}
                    size="xs"
                  />
                  <span dir="auto" className="truncate text-[12.5px] font-medium text-zinc-100">
                    {focusedSharer.isLocal ? "Your stream" : focusedVisual.name}
                  </span>
                </span>
                {nativeSelf && (
                  <span title="Selected resolution and frame rate" className="siq-glass-thin inline-flex h-7 items-center rounded-full px-2.5 text-[11px] tabular-nums text-zinc-300">
                    {isUpdatingScreenShare ? "Switching…" : `Target ${targetQuality}`}
                  </span>
                )}
                {liveVideoMeta && !pauseLocalPreview && !(nativeSelf && isUpdatingScreenShare) && (
                  <span title={nativeSelf ? "Outgoing screen video measured by WebRTC" : "Rendered video"} className="siq-glass-thin inline-flex h-7 items-center rounded-full px-2.5 font-mono text-[11px] tabular-nums text-zinc-300">
                    {nativeSelf ? "Sending " : ""}
                    {liveVideoMeta.height >= 2100
                      ? "4K"
                      : liveVideoMeta.height >= 1400
                        ? "1440p"
                        : `${liveVideoMeta.height}p`}
                    {liveVideoMeta.fps > 0 || nativeSelf ? ` · ${liveVideoMeta.fps} fps` : ""}
                  </span>
                )}
                {focusedSharer.isLocal && (
                  <div
                    className="relative"
                    onMouseEnter={() => setViewersOpen(true)}
                    onMouseLeave={() => setViewersOpen(false)}
                  >
                    <button
                      type="button"
                      onClick={() => setViewersOpen((v) => !v)}
                      title="Viewers watching your stream"
                      aria-label={`${focusedStreamViewers.length} watching your stream`}
                      className="siq-glass-thin inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.12]"
                    >
                      <Eye className="size-3.5 text-emerald-400" />
                      <span className="font-mono tabular-nums">{focusedStreamViewers.length}</span>
                      {focusedStreamViewers.length > 0 && (
                        <span className="hidden items-center -space-x-1.5 pl-0.5 sm:flex">
                          {focusedStreamViewers.slice(0, 3).map((viewer) => {
                            const vv = resolveMemberVisuals(viewer.identity, viewer);
                            return (
                              <span key={viewer.identity} className="inline-flex shrink-0 rounded-full ring-1 ring-black/70">
                                <Avatar
                                  name={vv.name}
                                  color={vv.avatarColor}
                                  avatarUrl={vv.avatarUrl}
                                  size="xs"
                                />
                              </span>
                            );
                          })}
                        </span>
                      )}
                    </button>
                    {viewersOpen && (
                      <div className="siq-float absolute left-0 top-full z-20 mt-1.5 w-52 rounded-[var(--siq-r-md)] p-2">
                        <p className="px-1.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          Watching ({focusedStreamViewers.length})
                        </p>
                        {focusedStreamViewers.length === 0 ? (
                          <p className="px-1.5 py-1 text-[12px] text-zinc-500">
                            No one is watching yet
                          </p>
                        ) : (
                          <div className="max-h-44 space-y-1 overflow-y-auto">
                            {focusedStreamViewers.map((viewer) => {
                              const vv = resolveMemberVisuals(viewer.identity, viewer);
                              return (
                                <div
                                  key={viewer.identity}
                                  className="flex items-center gap-2 rounded-[var(--siq-r-sm)] px-1.5 py-1 text-[12px] text-zinc-200"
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
                  </div>
                )}
                {screenSharers.length > 1 && (
                  <span className="siq-glass-thin inline-flex h-7 min-w-0 max-w-full items-center gap-1 overflow-x-auto rounded-full p-0.5 [scrollbar-width:none]">
                    {screenSharers.map((s) => {
                      const active = s.identity === focusedSharer.identity;
                      const sv = resolveMemberVisuals(s.identity, s);
                      return (
                        <button
                          key={s.identity}
                          type="button"
                          onClick={() => setWatchTargetIdentity(s.identity)}
                          aria-pressed={active}
                          title={s.isLocal ? "You" : sv.name}
                          className={`h-6 max-w-36 shrink-0 truncate rounded-full px-2.5 text-[11.5px] font-medium transition-colors ${
                            active ? "bg-white/[0.16] text-white" : "text-zinc-300 hover:text-white"
                          }`}
                        >
                          {s.isLocal ? "You" : sv.name}
                        </button>
                      );
                    })}
                  </span>
                )}
              </div>
              <div className="pointer-events-auto shrink-0">
                <StageToolButton label={focusedSharer.isLocal ? "Hide preview" : "Participant grid"} onClick={handleCloseStream}>
                  {focusedSharer.isLocal ? <EyeOff className="size-4" /> : <LayoutGrid className="size-4" />}
                </StageToolButton>
              </div>
            </div>

            {/* Bottom toolbar: icon only */}
            <div
              inert={!toolbarVisible}
              className={`studioStreamFooter pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/55 to-transparent px-3 pb-3 pt-12 transition-opacity duration-200 ${
                toolbarVisible ? "opacity-100" : "opacity-0"
              }`}
            >
              <div
                onMouseEnter={wakeHud}
                className="studioStreamTools siq-float pointer-events-auto flex items-center gap-0.5 rounded-[var(--siq-r-lg)] p-1"
              >
                {focusedSharer.isLocal ? (
                  <StageToolButton label="Stream settings" onClick={onOpenScreenShareModal}>
                    <SlidersHorizontal className="size-4" />
                  </StageToolButton>
                ) : focusedSharer.screenAudioTrack ? (
                  <div className="flex items-center gap-1 pr-2">
                    <StageToolButton
                      label={isStreamAudioMuted ? "Unmute stream" : "Mute stream"}
                      onClick={handleToggleStreamAudioMute}
                      active={isStreamAudioMuted}
                    >
                      {isStreamAudioMuted ? (
                        <VolumeX className="size-4 text-rose-400" />
                      ) : (
                        <Volume2 className="size-4" />
                      )}
                    </StageToolButton>
                    <CapsuleSlider
                      min={0}
                      max={2}
                      step={0.05}
                      aria-label="Stream volume"
                      value={streamAudioVol}
                      onChange={(v) => {
                        if (v > 0) prevStreamVolRef.current = v;
                        setUserVolume(streamAudioKey, v);
                      }}
                      className="w-24"
                    />
                  </div>
                ) : (
                  <StageToolButton label="No stream audio" disabled>
                    <VolumeX className="size-4" />
                  </StageToolButton>
                )}

                {!focusedSharer.isLocal && remoteControlInstalled && (
                  <StageToolButton
                    label={
                      rcState === "controlling"
                        ? "Release remote control"
                        : rcState === "pending"
                          ? "Cancel control request"
                          : "Request control"
                    }
                    active={rcState === "controlling"}
                    onClick={toggleRemoteControlRequest}
                  >
                    {rcState === "pending" ? (
                      <Loader2 className="size-4 animate-spin text-amber-300" />
                    ) : (
                      <MousePointerClick
                        className={`size-4 ${rcState === "controlling" ? "text-emerald-300" : ""}`}
                      />
                    )}
                  </StageToolButton>
                )}

                <span aria-hidden="true" className="mx-1 h-5 w-px bg-white/[0.1]" />

                <StageToolButton label="Zoom out (−)" onClick={() => applyZoomDelta(-0.25)} disabled={streamZoom <= 1}>
                  <ZoomOut className="size-4" />
                </StageToolButton>
                <button
                  type="button"
                  onClick={resetZoomAndPan}
                  title="Reset zoom (0)"
                  className="h-8 min-w-12 rounded-[var(--siq-r-sm)] px-1.5 font-mono text-[11.5px] tabular-nums text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  {Math.round(streamZoom * 100)}%
                </button>
                <StageToolButton label="Zoom in (+)" onClick={() => applyZoomDelta(0.25)} disabled={streamZoom >= 3}>
                  <ZoomIn className="size-4" />
                </StageToolButton>

                <span aria-hidden="true" className="mx-1 h-5 w-px bg-white/[0.1]" />

                <StageToolButton
                  label={streamFit === "contain" ? "Fill frame" : "Fit to frame"}
                  active={streamFit === "cover"}
                  onClick={() => {
                    resetZoomAndPan();
                    setStreamFit((f) => (f === "contain" ? "cover" : "contain"));
                  }}
                >
                  {streamFit === "contain" ? <Expand className="size-4" /> : <Shrink className="size-4" />}
                </StageToolButton>
                <StageToolButton
                  label={stripVisible ? "Hide participants" : "Show participants"}
                  active={stripVisible}
                  onClick={() => isCinemaLayout ? setCinemaStrip(v => !v) : setShowParticipantsStrip(v => !v)}
                >
                  <Users className="size-4" />
                </StageToolButton>
                {pipSupported && (
                  <StageToolButton
                    label={isPipActive ? "Exit picture-in-picture" : "Picture-in-picture"}
                    active={isPipActive}
                    onClick={() => void togglePictureInPicture()}
                  >
                    <PictureInPicture2 className="size-4" />
                  </StageToolButton>
                )}
                {!isBrowserFullscreen && (
                  <StageToolButton
                    label={isStageMaximized ? "Exit theater (T)" : "Theater mode (T)"}
                    active={isStageMaximized}
                    onClick={onToggleMaximize}
                  >
                    {isStageMaximized ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
                  </StageToolButton>
                )}
                <StageToolButton
                  label={isBrowserFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
                  active={isBrowserFullscreen}
                  onClick={toggleBrowserFullscreen}
                >
                  {isBrowserFullscreen ? <Minimize className="size-4" /> : <Fullscreen className="size-4" />}
                </StageToolButton>
                <button
                  type="button"
                  onClick={handleStopOrCloseLive}
                  title={focusedSharer.isLocal ? "Stop sharing" : "Leave stream"}
                  aria-label={focusedSharer.isLocal ? "Stop sharing" : "Leave stream"}
                  className="ml-0.5 grid size-8 place-items-center rounded-[var(--siq-r-sm)] bg-rose-500 text-white transition-colors hover:bg-rose-400 active:scale-95"
                >
                  {focusedSharer.isLocal ? (
                    <ScreenShareOff className="size-4" />
                  ) : (
                    <X className="size-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Participants */}
        {focusedSharer ? (
          stripVisible && tiles.length > 0 && (
            <div className="studioPeopleStrip flex shrink-0 items-center gap-2 overflow-x-auto [scrollbar-width:none]">
              {tiles.map((p) => renderParticipantTile(p, true))}
            </div>
          )
        ) : (
          tiles.length === 0 ? (
            <div className="m-auto flex flex-col items-center gap-3 text-sm text-zinc-400">
              <VideoOff />No cameras are on
              <button className="siq-cta px-3 py-2" onClick={() => updateView({ ...view, nonVideo: true })}>Show all participants</button>
            </div>
          ) : (
          <div className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto">
            <div
              data-focus={!view.grid && tiles.length > 1}
              className={"studioCallGrid grid w-full gap-3 " + gridCols}
              style={{ "--other-members": Math.max(1, tiles.length - 1) } as React.CSSProperties}
            >
              {tiles.map((p) => renderParticipantTile(p, false))}
            </div>
          </div>
        ))}
      </div>

      {/* Call dock */}
      <div
        onMouseEnter={wakeHud}
        className={`flex shrink-0 justify-center px-3 pb-3 transition-opacity duration-200 ${
          !toolbarVisible ? "pointer-events-none opacity-0" : "opacity-100"
        } ${isCinemaLayout && !stripVisible ? "absolute inset-x-0 bottom-16 z-10" : ""}`}
      >
        <FloatingDock className="siq-voice-stage-dock">
          <div className="studioSplit">
          <DockItem
            label={isMuted ? "Unmute" : "Mute"}
            onClick={() => void toggleMute()}
            danger={isMuted}
          >
            {isMuted ? <MicOff className="size-[18px]" /> : <Mic className="size-[18px]" />}
          </DockItem>
            <QuickAudio settings={onOpenVoiceSettings} />
          </div>
          <DockItem
            label={isDeafened ? "Undeafen" : "Deafen"}
            onClick={() => void toggleDeafen()}
            danger={isDeafened}
          >
            {isDeafened ? <HeadphoneOff className="size-[18px]" /> : <Headphones className="size-[18px]" />}
          </DockItem>
          <DockItem
            label={isCameraOn ? "Turn camera off" : "Turn camera on"}
            onClick={() => void toggleCamera()}
            active={isCameraOn}
          >
            {isCameraOn ? <Video className="size-[18px]" /> : <VideoOff className="size-[18px]" />}
          </DockItem>
          {isCameraOn && canSwitchCamera && (
            <DockItem
              label={cameraFacingMode === "user" ? "Rear camera" : "Front camera"}
              onClick={() => void switchCameraFacingMode()}
            >
              <SwitchCamera className={`size-[18px] ${isSwitchingCamera ? "animate-spin" : ""}`} />
            </DockItem>
          )}
          <DockItem
            label={isScreenSharing ? "You're live — stream settings" : "Share screen"}
            onClick={onOpenScreenShareModal}
            active={isScreenSharing}
            live={isScreenSharing}
          >
            <ScreenShare className="size-[18px]" />
          </DockItem>

          <CallTools view={view} update={updateView} watching={!!focusedSharer}
            showGrid={handleCloseStream} invite={onInvite} settings={onOpenVoiceSettings}
            chat={isCinemaLayout ? undefined : onChat} react={react}
            previews={previews} togglePreviews={togglePreviews} />
          <DockItem
            label="Leave"
            onClick={() => {
              if (document.fullscreenElement) {
                void document.exitFullscreen().catch(() => {});
              }
              onLeaveVoiceChannel();
            }}
            solidDanger
          >
            <PhoneOff className="size-[18px]" />
          </DockItem>
        </FloatingDock>
      </div>
    </div>
  );
}

function StageToolButton({
  label,
  onClick,
  active = false,
  disabled = false,
  children,
}: {
  label: string;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      onClick={onClick}
      className={`grid size-8 place-items-center rounded-[var(--siq-r-sm)] transition-colors disabled:pointer-events-none disabled:opacity-35 ${
        active ? "bg-white/[0.14] text-white" : "text-zinc-300 hover:bg-white/[0.08] hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}
