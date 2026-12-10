"use client";

import { mediaUrl } from "@/lib/client-api";
import {
  Calendar,
  Expand,
  Eye,
  EyeOff,
  Fullscreen,
  Gamepad2,
  Maximize2,
  Mic,
  MicOff,
  Minimize,
  Minimize2,
  Monitor,
  MonitorOff,
  Phone,
  PhoneOff,
  Shrink,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ConnectionState, type Track } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { TextChannelView } from "@siq/shared/components/chat/TextChannelView";
import { Avatar, resolveDisplayStatus } from "@siq/shared/components/ui/Avatar";
import {
  STREAM_BTN,
  STREAM_BTN_ACTIVE,
  STREAM_BTN_DANGER,
  STREAM_BTN_IDLE,
  STREAM_GROUP,
  STREAM_GROUP_BTN,
  STREAM_ICON_BTN,
} from "@siq/shared/lib/stream-controls";
import type { ProfilePopoverTarget } from "@siq/shared/components/ui/UserProfilePopover";
import { useVoice } from "@siq/shared/components/voice/VoiceProvider";
import { useWindowFocused } from "@siq/shared/lib/use-window-focused";
import type { MessageDensity, TextScale } from "@siq/shared/lib/preferences";
import type {
  DmConversationItem,
  PublicUser,
  ServerDetail,
  VoiceOccupancyMap,
} from "@siq/shared/lib/types";

interface DmConversationViewProps {
  conversation: DmConversationItem;
  currentUser: PublicUser;
  members: PublicUser[];
  servers: ServerDetail[];
  onlineMemberIds: Set<string>;
  voiceOccupancy: VoiceOccupancyMap;
  blobReady: boolean;
  showProfileSidebar: boolean;
  isStageMaximized?: boolean;
  onToggleMaximize?: () => void;
  density: MessageDensity;
  textScale: TextScale;
  jumpTarget: { messageId: string; nonce: number } | null;
  unpinnedEvent: { messageId: string; nonce: number } | null;
  onStartCall: (withVideo: boolean) => void;
  onLeaveCall: () => void;
  onOpenScreenShareModal: () => void;
  onOpenUserProfile: (target: ProfilePopoverTarget) => void;
  onSelectServer: (serverId: string) => void;
  onMessagesSeen: (
    conversationId: string,
    messageIds: string[],
    latestCreatedAt?: string
  ) => void;
}

function CallVideoCanvas({
  track,
  mirror = false,
  fit = "cover",
}: {
  track: Track;
  mirror?: boolean;
  fit?: "contain" | "cover";
}) {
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
      className={`h-full w-full ${fit === "contain" ? "object-contain" : "object-cover"} ${
        mirror ? "-scale-x-100" : ""
      }`}
    />
  );
}

function formatMemberSince(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function DmConversationView({
  conversation,
  currentUser,
  members,
  servers,
  onlineMemberIds,
  voiceOccupancy,
  blobReady,
  showProfileSidebar,
  isStageMaximized = false,
  onToggleMaximize,
  density,
  textScale,
  jumpTarget,
  unpinnedEvent,
  onStartCall,
  onLeaveCall,
  onOpenScreenShareModal,
  onOpenUserProfile,
  onSelectServer,
  onMessagesSeen,
}: DmConversationViewProps) {
  const voice = useVoice();
  const dmCallStageRef = useRef<HTMLDivElement | null>(null);
  const [dmStreamFit, setDmStreamFit] = useState<"contain" | "cover">("contain");
  const [isDmFullscreen, setIsDmFullscreen] = useState(false);
  const prevDmStreamVolRef = useRef<number>(1);
  const isWindowFocused = useWindowFocused();

  useEffect(() => {
    const onFs = () => setIsDmFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const livePeer =
    members.find((m) => m.id === conversation.peer.id) ?? conversation.peer;
  const peerOnline = onlineMemberIds.has(livePeer.id);
  const peerStatus = resolveDisplayStatus(peerOnline, livePeer.presenceStatus);

  const dmRoomSlug = `dm-${conversation.id}`;
  const isInThisDmCall =
    voice.activeChannel?.slug === dmRoomSlug &&
    voice.connectionState !== ConnectionState.Disconnected;

  // Auto-subscribe to the remote peer's screen share during an active 1-on-1 DM call.
  // This happens once per share: afterwards the user's own choice (stop watching, or
  // previewing their own stream) is respected instead of being forced back every render.
  const remoteDmSharerIdentity = isInThisDmCall
    ? (voice.participants.find((p) => !p.isLocal && p.isScreenSharing)?.identity ?? null)
    : null;
  const dmAutoWatchedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isInThisDmCall) {
      dmAutoWatchedRef.current = null;
      return;
    }
    if (remoteDmSharerIdentity) {
      if (dmAutoWatchedRef.current === remoteDmSharerIdentity) return;
      dmAutoWatchedRef.current = remoteDmSharerIdentity;
      if (voice.watchTargetIdentity !== remoteDmSharerIdentity) {
        voice.setWatchTargetIdentity(remoteDmSharerIdentity);
      }
      return;
    }
    dmAutoWatchedRef.current = null;
    if (voice.watchTargetIdentity === livePeer.id) {
      voice.setWatchTargetIdentity(null);
    }
  }, [
    isInThisDmCall,
    livePeer.id,
    remoteDmSharerIdentity,
    voice.setWatchTargetIdentity,
    voice.watchTargetIdentity,
  ]);
  const waitingCallOccupants = voiceOccupancy[dmRoomSlug] ?? [];
  const peerWaitingInCall =
    !isInThisDmCall && waitingCallOccupants.some((o) => o.identity === livePeer.id);

  const mutualServers = servers.filter((s) => s.memberIds.includes(livePeer.id));

  // Synthetic ChannelItem adapter so our battle-tested TextChannelView powers DMs identically
  const syntheticDmChannel = {
    id: conversation.id,
    name: livePeer.displayName,
    slug: dmRoomSlug,
    type: "text" as const,
    description: `@${livePeer.username}`,
    position: 0,
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Incoming / Waiting 1-on-1 Call Banner */}
        {peerWaitingInCall && (
          <div className="flex flex-col gap-2.5 border-b border-emerald-500/25 bg-emerald-500/10 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar
                name={livePeer.displayName}
                color={livePeer.avatarColor}
                avatarUrl={livePeer.avatarUrl}
                size="sm"
                speaking
                speakingOffsetClassName="ring-offset-[#121316]"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-emerald-200">
                  {livePeer.displayName} started a call
                </p>
                <p className="truncate text-[11px] text-emerald-300/75">
                  Join voice or video call right here in this DM
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => onStartCall(false)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 sm:flex-none sm:py-1.5"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>Join Call</span>
              </button>
              <button
                type="button"
                onClick={() => onStartCall(true)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-500/25 sm:flex-none sm:py-1.5"
              >
                <Video className="h-3.5 w-3.5" />
                <span>Video</span>
              </button>
            </div>
          </div>
        )}

        {/* Active 1-on-1 DM Call Stage */}
        {isInThisDmCall && (() => {
          const dmScreenSharers = voice.participants.filter((p) => p.isScreenSharing);
          // Show whoever the user chose to watch; otherwise the peer, then their own stream
          const activeDmScreenSharer =
            dmScreenSharers.find((p) => p.identity === voice.watchTargetIdentity) ??
            dmScreenSharers.find((p) => !p.isLocal) ??
            dmScreenSharers[0] ??
            null;
          const otherDmScreenSharer = activeDmScreenSharer
            ? (dmScreenSharers.find((p) => p.identity !== activeDmScreenSharer.identity) ?? null)
            : null;
          const isWatchingDmStream = Boolean(
            activeDmScreenSharer &&
              (activeDmScreenSharer.isLocal ||
                voice.watchTargetIdentity === activeDmScreenSharer.identity)
          );
          const dmStreamAudioKey = activeDmScreenSharer
            ? `${activeDmScreenSharer.identity}:screen`
            : "";
          const dmStreamVol = dmStreamAudioKey
            ? (voice.userVolumes[dmStreamAudioKey] ?? 1)
            : 1;
          const dmStreamViewers = activeDmScreenSharer?.isLocal
            ? voice.participants.filter(
                (p) => !p.isLocal && p.watchingStreamIdentity === activeDmScreenSharer.identity
              )
            : [];
          const pauseLocalDmPreview = Boolean(
            activeDmScreenSharer?.isLocal && !isWindowFocused
          );

          return (
            <div
              ref={dmCallStageRef}
              className={`flex flex-col border-b border-white/[0.08] bg-black/30 ${
                isStageMaximized || isDmFullscreen
                  ? "min-h-0 flex-1 border-b-0 p-2 sm:p-4"
                  : activeDmScreenSharer
                    ? "max-h-[62dvh] shrink-0 overflow-y-auto px-3 py-3 md:px-5"
                    : "max-h-[44dvh] shrink-0 overflow-y-auto px-3 py-2.5 md:max-h-none md:px-5 md:py-4"
              }`}
            >
              {/* Full DM Screen Share Theater when either participant shares screen */}
              {activeDmScreenSharer && (
                <div
                  className={`mb-3 flex flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-black ${
                    isStageMaximized || isDmFullscreen
                      ? "min-h-0 flex-1"
                      : "h-[34dvh] min-h-[220px] sm:h-[40dvh]"
                  }`}
                >
                  <div
                    onDoubleClick={() => {
                      const el = dmCallStageRef.current;
                      if (!el) return;
                      if (document.fullscreenElement) {
                        void document.exitFullscreen().catch(() => {});
                      } else {
                        void el.requestFullscreen?.().catch(() => {});
                      }
                    }}
                    className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#050507]"
                  >
                    {pauseLocalDmPreview ? (
                      <div className="flex flex-col items-center justify-center gap-2 px-4 py-6 text-center">
                        <span className="grid size-10 place-items-center rounded-full bg-white/[0.06] text-zinc-300">
                          <EyeOff className="size-4" />
                        </span>
                        <p className="text-xs font-medium text-zinc-100">Your stream is live</p>
                        <p className="text-[11px] text-zinc-400">
                          Preview is paused while the window is unfocused.
                        </p>
                      </div>
                    ) : !isWatchingDmStream ? (
                      <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-6 text-center">
                        <p className="text-xs font-medium text-zinc-100">
                          {livePeer.displayName} is sharing their screen
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            voice.setWatchTargetIdentity(activeDmScreenSharer.identity)
                          }
                          className={`${STREAM_BTN} ${STREAM_BTN_ACTIVE} font-semibold`}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Watch stream</span>
                        </button>
                      </div>
                    ) : activeDmScreenSharer.screenTrack ? (
                      <CallVideoCanvas
                        track={activeDmScreenSharer.screenTrack}
                        fit={dmStreamFit}
                      />
                    ) : (
                      <p className="text-xs text-zinc-400">
                        Connecting to {livePeer.displayName}&apos;s stream…
                      </p>
                    )}
                    <div className="pointer-events-none absolute left-3 top-2.5 inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-black/75 px-2.5 py-1 text-xs font-medium text-white">
                      <span className="inline-flex items-center gap-1 rounded bg-rose-500/25 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                        LIVE
                      </span>
                      <span dir="auto">
                        {activeDmScreenSharer.isLocal
                          ? "Your Screen"
                          : `${livePeer.displayName}'s Screen`}
                      </span>
                      {activeDmScreenSharer.isLocal && dmStreamViewers.length > 0 && (
                        <span className="inline-flex items-center gap-1 border-l border-white/15 pl-2 text-[11px] text-emerald-300">
                          <Eye className="h-3 w-3" />
                          <span>{dmStreamViewers.length}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-black/35 px-3 py-1.5">
                    <div className="flex items-center gap-2">
                      {activeDmScreenSharer.isLocal ? (
                        <button
                          type="button"
                          onClick={() => void voice.stopScreenShare()}
                          className={`${STREAM_BTN} ${STREAM_BTN_DANGER} font-semibold`}
                        >
                          <MonitorOff className="h-3.5 w-3.5" />
                          <span>Stop sharing</span>
                        </button>
                      ) : activeDmScreenSharer.screenAudioTrack ? (
                        <div className={`${STREAM_GROUP} gap-2 pr-2.5`}>
                          <button
                            type="button"
                            title={dmStreamVol === 0 ? "Unmute stream audio" : "Mute stream audio"}
                            aria-label={dmStreamVol === 0 ? "Unmute stream audio" : "Mute stream audio"}
                            onClick={() => {
                              if (dmStreamVol > 0) {
                                prevDmStreamVolRef.current = dmStreamVol;
                                voice.setUserVolume(dmStreamAudioKey, 0);
                              } else {
                                voice.setUserVolume(
                                  dmStreamAudioKey,
                                  prevDmStreamVolRef.current || 1
                                );
                              }
                            }}
                            className={STREAM_GROUP_BTN}
                          >
                            {dmStreamVol === 0 ? (
                              <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                          </button>
                          <input
                            type="range"
                            min={0}
                            max={2}
                            step={0.05}
                            value={dmStreamVol}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (v > 0) prevDmStreamVolRef.current = v;
                              voice.setUserVolume(dmStreamAudioKey, v);
                            }}
                            className="h-1.5 w-24 cursor-pointer accent-emerald-500"
                          />
                          <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                            {Math.round(dmStreamVol * 100)}%
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] text-zinc-500">Video stream</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {otherDmScreenSharer && (
                        <button
                          type="button"
                          onClick={() =>
                            voice.setWatchTargetIdentity(otherDmScreenSharer.identity)
                          }
                          title={
                            otherDmScreenSharer.isLocal
                              ? "View your stream"
                              : `View ${livePeer.displayName}'s stream`
                          }
                          className={`${STREAM_BTN} ${STREAM_BTN_IDLE}`}
                        >
                          <SwitchCamera className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">
                            {otherDmScreenSharer.isLocal ? "Your stream" : livePeer.displayName}
                          </span>
                        </button>
                      )}

                      {!activeDmScreenSharer.isLocal && isWatchingDmStream && (
                        <button
                          type="button"
                          onClick={() => voice.setWatchTargetIdentity(null)}
                          title="Stop watching"
                          aria-label="Stop watching"
                          className={`${STREAM_BTN} ${STREAM_ICON_BTN} ${STREAM_BTN_IDLE}`}
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setDmStreamFit((f) => (f === "contain" ? "cover" : "contain"))
                        }
                        title={dmStreamFit === "contain" ? "Fill frame" : "Fit frame"}
                        aria-label={dmStreamFit === "contain" ? "Fill frame" : "Fit frame"}
                        className={`${STREAM_BTN} ${STREAM_ICON_BTN} ${STREAM_BTN_IDLE}`}
                      >
                        {dmStreamFit === "contain" ? (
                          <Expand className="h-3.5 w-3.5" />
                        ) : (
                          <Shrink className="h-3.5 w-3.5" />
                        )}
                      </button>

                      {onToggleMaximize && !isDmFullscreen && (
                        <button
                          type="button"
                          onClick={onToggleMaximize}
                          title={isStageMaximized ? "Exit full width" : "Full width"}
                          className={`${STREAM_BTN} ${isStageMaximized ? STREAM_BTN_ACTIVE : STREAM_BTN_IDLE}`}
                        >
                          {isStageMaximized ? (
                            <Minimize2 className="h-3.5 w-3.5" />
                          ) : (
                            <Maximize2 className="h-3.5 w-3.5" />
                          )}
                          <span className="hidden sm:inline">
                            {isStageMaximized ? "Exit full width" : "Full width"}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const el = dmCallStageRef.current;
                          if (!el) return;
                          if (document.fullscreenElement) {
                            void document.exitFullscreen().catch(() => {});
                          } else {
                            void el.requestFullscreen?.().catch(() => {});
                          }
                        }}
                        title={isDmFullscreen ? "Exit fullscreen" : "Fullscreen"}
                        className={`${STREAM_BTN} ${isDmFullscreen ? STREAM_BTN_ACTIVE : STREAM_BTN_IDLE}`}
                      >
                        {isDmFullscreen ? (
                          <Minimize className="h-3.5 w-3.5" />
                        ) : (
                          <Fullscreen className="h-3.5 w-3.5" />
                        )}
                        <span className="hidden sm:inline">
                          {isDmFullscreen ? "Exit" : "Fullscreen"}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex shrink-0 flex-wrap items-center justify-center gap-2.5 sm:gap-4">
                {voice.participants.map((p) => {
                  const m = members.find((item) => item.id === p.identity);
                  const name = m?.displayName ?? p.name;
                  const avatarColor = m?.avatarColor ?? p.avatarColor;
                  const avatarUrl = m ? m.avatarUrl : p.avatarUrl;
                  const cameraVideo = p.isCameraOn ? p.cameraTrack : null;
                  return (
                    <div
                      key={p.identity}
                      className={`relative flex flex-col items-center justify-center overflow-hidden rounded-xl border bg-white/[0.035] ${
                        activeDmScreenSharer
                          ? "h-20 w-36 sm:h-24 sm:w-44"
                          : cameraVideo
                            ? "h-44 w-full max-w-[320px] sm:w-72"
                            : "h-28 w-[calc(50%-0.375rem)] sm:h-32 sm:w-48"
                      } ${
                        p.isSpeaking
                          ? "siq-keep-border transition-none border-[#22c55e]/80 ring-1 ring-[#22c55e]/40"
                          : "border-white/[0.08]"
                      }`}
                    >
                      {cameraVideo ? (
                        <CallVideoCanvas
                          track={cameraVideo}
                          mirror={p.isLocal && voice.cameraFacingMode === "user"}
                        />
                      ) : (
                        <Avatar
                          name={name}
                          color={avatarColor}
                          avatarUrl={avatarUrl}
                          size={activeDmScreenSharer ? "md" : "lg"}
                          speaking={p.isSpeaking}
                          speakingOffsetClassName="ring-offset-[#14151A]"
                        />
                      )}
                      {p.isLocal && p.isCameraOn && voice.canSwitchCamera && (
                        <button
                          type="button"
                          disabled={voice.isSwitchingCamera}
                          onClick={() => void voice.switchCameraFacingMode()}
                          title={
                            voice.cameraFacingMode === "user"
                              ? "Switch to rear camera"
                              : "Switch to front camera"
                          }
                          aria-label={
                            voice.cameraFacingMode === "user"
                              ? "Switch to rear camera"
                              : "Switch to front camera"
                          }
                          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.15] bg-black/75 text-zinc-100 transition-colors hover:border-emerald-500/50 hover:text-emerald-300 active:scale-95 disabled:opacity-50"
                        >
                          <SwitchCamera
                            className={`h-3.5 w-3.5 ${voice.isSwitchingCamera ? "animate-spin" : ""}`}
                          />
                        </button>
                      )}
                      <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between">
                        <span
                          dir="auto"
                          className="truncate rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-zinc-100"
                        >
                          {name}
                        </span>
                        {p.isMuted && (
                          <span className="rounded-md bg-rose-500/80 p-1 text-white">
                            <MicOff className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Compact DM Call Control Bar */}
              <div className="mt-3 flex shrink-0 flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void voice.toggleMute()}
                  title={voice.isMuted ? "Unmute" : "Mute"}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors sm:h-9 sm:w-9 ${
                    voice.isMuted
                      ? "border-rose-500/40 bg-rose-500/20 text-rose-300"
                      : "border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.08]"
                  }`}
                >
                  {voice.isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => void voice.toggleDeafen()}
                  title={voice.isDeafened ? "Undeafen" : "Deafen"}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors sm:h-9 sm:w-9 ${
                    voice.isDeafened
                      ? "border-rose-500/40 bg-rose-500/20 text-rose-300"
                      : "border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.08]"
                  }`}
                >
                  {voice.isDeafened ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void voice.toggleCamera()}
                  title={voice.isCameraOn ? "Turn off camera" : "Turn on camera"}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors sm:h-9 sm:w-9 ${
                    voice.isCameraOn
                      ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300"
                      : "border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.08]"
                  }`}
                >
                  {voice.isCameraOn ? (
                    <Video className="h-4 w-4" />
                  ) : (
                    <VideoOff className="h-4 w-4" />
                  )}
                </button>
                {voice.isCameraOn && voice.canSwitchCamera && (
                  <button
                    type="button"
                    disabled={voice.isSwitchingCamera}
                    onClick={() => void voice.switchCameraFacingMode()}
                    title={
                      voice.cameraFacingMode === "user"
                        ? "Switch to rear camera"
                        : "Switch to front camera"
                    }
                    aria-label={
                      voice.cameraFacingMode === "user"
                        ? "Switch to rear camera"
                        : "Switch to front camera"
                    }
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.05] text-zinc-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-50 sm:h-9 sm:w-9"
                  >
                    <SwitchCamera
                      className={`h-4 w-4 ${voice.isSwitchingCamera ? "animate-spin" : ""}`}
                    />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenScreenShareModal}
                  title={voice.isScreenSharing ? "Stream options" : "Share screen"}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors sm:h-9 sm:w-9 ${
                    voice.isScreenSharing
                      ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300"
                      : "border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.08]"
                  }`}
                >
                  <Monitor className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (document.fullscreenElement) {
                      void document.exitFullscreen().catch(() => {});
                    }
                    onLeaveCall();
                  }}
                  title="End call"
                  className="flex h-10 items-center gap-1.5 rounded-full bg-rose-500 px-4 text-xs font-semibold text-white transition-colors hover:bg-rose-400 sm:h-9 sm:px-3.5"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  <span>Leave</span>
                </button>
              </div>
            </div>
          );
        })()}

        {/* Unified Direct Message Chat Feed (hidden when call stage is expanded to full-app width) */}
        {!(isInThisDmCall && isStageMaximized) && (
        <TextChannelView
          channel={syntheticDmChannel}
          currentUser={currentUser}
          members={members}
          mentionMembers={[livePeer]}
          blobReady={blobReady}
          isDm
          density={density}
          textScale={textScale}
          jumpTarget={jumpTarget}
          unpinnedEvent={unpinnedEvent}
          onOpenUserProfile={onOpenUserProfile}
          onMessagesSeen={onMessagesSeen}
        />
        )}
      </div>

      {/* Right Sticky Friend Profile Sidebar (Image 8 ergonomics) */}
      {showProfileSidebar && (
        <aside className="hidden w-[300px] shrink-0 flex-col overflow-y-auto border-l border-white/[0.07] bg-black/[0.14] select-none lg:flex">
          {/* Banner */}
          <div
            className="h-28 w-full shrink-0"
            style={
              !livePeer.bannerUrl
                ? {
                    background: `linear-gradient(135deg, ${livePeer.avatarColor}45 0%, #0E0F12 100%)`,
                  }
                : {
                    backgroundImage: `url(${mediaUrl(livePeer.bannerUrl)})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }
            }
          />

          <div className="flex flex-1 flex-col gap-4 px-4 pb-5">
            {/* Avatar */}
            <div className="-mt-10">
              <div className="inline-flex rounded-full ring-[5px] ring-[#0E0F12]">
                <Avatar
                  name={livePeer.displayName}
                  color={livePeer.avatarColor}
                  avatarUrl={livePeer.avatarUrl}
                  size="xl"
                  status={peerStatus}
                  ringClassName="ring-[#0E0F12]"
                />
              </div>
            </div>

            {/* Identity */}
            <div>
              <h3 dir="auto" className="text-lg font-bold tracking-tight text-zinc-50">
                {livePeer.displayName}
              </h3>
              <p className="text-xs font-medium text-zinc-400">@{livePeer.username}</p>
            </div>

            {/* Quick Call Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onStartCall(false)}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.045] py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>Voice Call</span>
              </button>
              <button
                type="button"
                onClick={() => onStartCall(true)}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.045] py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300"
              >
                <Video className="h-3.5 w-3.5" />
                <span>Video Call</span>
              </button>
            </div>

            {/* Activity & Bio Card */}
            <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-white/[0.035] p-3.5">
              {livePeer.customActivity && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Activity
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-200">
                    <Gamepad2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span dir="auto" className="truncate">
                      {livePeer.customActivity}
                    </span>
                  </p>
                </div>
              )}

              {livePeer.bio && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    About Me
                  </p>
                  <p
                    dir="auto"
                    className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-300"
                  >
                    {livePeer.bio}
                  </p>
                </div>
              )}

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Member Since
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-xs font-medium tabular-nums text-zinc-300">
                  <Calendar className="h-3.5 w-3.5 text-zinc-500" />
                  <span>{formatMemberSince(livePeer.createdAt)}</span>
                </p>
              </div>
            </div>

            {/* Mutual Servers */}
            {mutualServers.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-white/[0.07] bg-white/[0.035] p-3.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 tabular-nums">
                  Mutual Servers — {mutualServers.length}
                </p>
                <div className="space-y-1">
                  {mutualServers.map((srv) => (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => onSelectServer(srv.id)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05]"
                    >
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-zinc-950"
                        style={{ backgroundColor: srv.accentColor }}
                      >
                        {srv.iconUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={mediaUrl(srv.iconUrl)}
                            alt={srv.name}
                            className="h-full w-full rounded-md object-cover"
                          />
                        ) : (
                          srv.name.slice(0, 2).toUpperCase()
                        )}
                      </span>
                      <span dir="auto" className="truncate text-xs font-medium text-zinc-200">
                        {srv.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
