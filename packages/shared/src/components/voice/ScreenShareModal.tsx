"use client";

import {
  AppWindow,
  Camera,
  Check,
  Monitor,
  RefreshCw,
  ScreenShare,
  ScreenShareOff,
  SwitchCamera,
  Volume2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useVoice } from "@siq/shared/components/voice/VoiceProvider";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { useDialogEscape } from "@siq/shared/lib/use-dialog-escape";
import { usePortalRoot } from "@siq/shared/lib/use-portal-root";
import type {
  ScreenCodecOption,
  ScreenFpsOption,
  ScreenModeOption,
  ScreenResolutionOption,
  ScreenShareConfig,
} from "@siq/shared/lib/preferences";
import type {
  NativeCaptureSource,
  NativeCaptureSourcesSnapshot,
  NativeScreenAudioMode,
} from "@siq/shared/lib/voice-controls";

interface ScreenShareModalProps {
  open: boolean;
  onClose: () => void;
  onStarted?: () => void;
}

type Surface = "monitor" | "window";

const RESOLUTIONS: Array<{ id: ScreenResolutionOption; label: string }> = [
  { id: "720p", label: "720p" },
  { id: "1080p", label: "1080p" },
  { id: "1440p", label: "1440p" },
  { id: "2160p", label: "4K" },
  { id: "source", label: "Native" },
];
const FRAME_RATES: ScreenFpsOption[] = [15, 30, 60];
const CODECS: Array<{ id: ScreenCodecOption; label: string }> = [
  { id: "h264", label: "H.264" },
  { id: "vp9", label: "VP9" },
  { id: "vp8", label: "VP8" },
];

/** Bitrate that keeps the picture clean for a given size and frame rate (Mbps) */
const RECOMMENDED_MBPS: Record<ScreenResolutionOption, Record<ScreenFpsOption, number>> = {
  "720p": { 15: 2, 30: 3, 60: 5 },
  "1080p": { 15: 3, 30: 5, 60: 8 },
  "1440p": { 15: 5, 30: 8, 60: 12 },
  "2160p": { 15: 8, 30: 14, 60: 22 },
  source: { 15: 8, 30: 14, 60: 22 },
};
const MIN_MBPS = 1;
const MAX_MBPS = 30;

const PRESETS: Array<{ id: string; label: string; spec: string; config: Partial<ScreenShareConfig> }> = [
  {
    id: "light",
    label: "Light",
    spec: "720p · 30",
    config: { resolution: "720p", fps: 30, mode: "motion", codec: "h264", bitrateMbps: 3 },
  },
  {
    id: "standard",
    label: "Standard",
    spec: "1080p · 60",
    config: { resolution: "1080p", fps: 60, mode: "motion", codec: "h264", bitrateMbps: 8 },
  },
  {
    id: "text",
    label: "Text & code",
    spec: "1080p · sharp",
    config: { resolution: "1080p", fps: 30, mode: "detail", codec: "h264", bitrateMbps: 5 },
  },
  {
    id: "high",
    label: "High",
    spec: "1440p · 60",
    config: { resolution: "1440p", fps: 60, mode: "motion", codec: "h264", bitrateMbps: 12 },
  },
  {
    id: "ultra",
    label: "4K",
    spec: "2160p · 60",
    config: { resolution: "2160p", fps: 60, mode: "motion", codec: "h264", bitrateMbps: 22 },
  },
];

function resolutionLabel(res: ScreenResolutionOption) {
  return RESOLUTIONS.find((r) => r.id === res)?.label ?? res;
}

function prettyAppLabel(processName: string | null): string | null {
  if (!processName) return null;
  const trimmed = processName.replace(/\.exe$/i, "").trim();
  return trimmed || null;
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  layoutId,
}: {
  value: T;
  options: Array<{ id: T; label: ReactNode }>;
  onChange: (next: T) => void;
  label: string;
  layoutId: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="siq-seg">
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={String(opt.id)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.id)}
            className="siq-seg-item tabular-nums"
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="siq-seg-pill"
                transition={{ type: "spring", stiffness: 560, damping: 42 }}
              />
            )}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12px] font-medium text-zinc-400">{label}</span>
        {hint && <span className="text-[11.5px] text-zinc-500">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function ScreenShareModal({ open, onClose, onStarted }: ScreenShareModalProps) {
  const portalRoot = usePortalRoot();
  const {
    isScreenSharing,
    activeNativeScreenTarget,
    supportsScreenShare,
    hasNativeScreenPicker,
    listNativeScreenSources,
    screenShareConfig,
    startScreenShare,
    stopScreenShare,
    enableCameraWithFacing,
  } = useVoice();

  const [draft, setDraft] = useState<ScreenShareConfig>(screenShareConfig);
  const [surface, setSurface] = useState<Surface>("monitor");
  const [busy, setBusy] = useState(false);

  // Native in-app source picker state (Windows desktop-native)
  const [sources, setSources] = useState<NativeCaptureSourcesSnapshot | null>(null);
  const [loadingSources, setLoadingSources] = useState(false);
  const [sourcesError, setSourcesError] = useState<string | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [windowAudioMode, setWindowAudioMode] = useState<"app" | "system">("app");

  const loadNativeSources = useCallback(async () => {
    if (!hasNativeScreenPicker) return;
    setLoadingSources(true);
    setSourcesError(null);
    try {
      const snap = await listNativeScreenSources();
      if (!snap) return;
      setSources(snap);
      setSelectedSourceId((prev) => {
        const all = [...snap.monitors, ...snap.windows];
        if (isScreenSharing && activeNativeScreenTarget) {
          const liveMatch = all.find(
            (item) =>
              item.kind === activeNativeScreenTarget.sourceKind &&
              item.handle === activeNativeScreenTarget.sourceHandle
          );
          if (liveMatch) return liveMatch.id;
        }
        if (prev && all.some((item) => item.id === prev)) return prev;
        const primary = snap.monitors.find((m) => m.isPrimary) ?? snap.monitors[0] ?? snap.windows[0];
        return primary?.id ?? null;
      });
    } catch (err) {
      const msg =
        typeof err === "string" && err.trim()
          ? err.trim()
          : err instanceof Error && err.message
            ? err.message
            : "Could not load available screens and windows.";
      setSourcesError(msg);
    } finally {
      setLoadingSources(false);
    }
  }, [activeNativeScreenTarget, hasNativeScreenPicker, isScreenSharing, listNativeScreenSources]);

  // Reset only when the dialog opens: re-running on config changes would clear "busy" while
  // the source picker is still open and re-enable Go live.
  useEffect(() => {
    if (open) {
      setDraft(screenShareConfig);
      setBusy(false);
      if (isScreenSharing && activeNativeScreenTarget) {
        setSurface(activeNativeScreenTarget.sourceKind);
        if (activeNativeScreenTarget.audioMode === "app" || activeNativeScreenTarget.audioMode === "system") {
          setWindowAudioMode(activeNativeScreenTarget.audioMode);
        }
      }
      if (hasNativeScreenPicker) {
        void loadNativeSources();
      }
    } else {
      // Free Base64 monitor/window thumbnails immediately when the picker closes
      setSources(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hasNativeScreenPicker]);

  useDialogEscape(open, onClose);

  const visibleNativeSources: NativeCaptureSource[] = useMemo(() => {
    if (!sources) return [];
    return surface === "monitor" ? sources.monitors : sources.windows;
  }, [sources, surface]);

  const selectedNativeSource: NativeCaptureSource | null = useMemo(() => {
    if (!sources) return null;
    const all = [...sources.monitors, ...sources.windows];
    return (
      all.find((s) => s.id === selectedSourceId) ??
      visibleNativeSources[0] ??
      sources.monitors[0] ??
      sources.windows[0] ??
      null
    );
  }, [selectedSourceId, sources, visibleNativeSources]);

  function handleSwitchSurface(next: Surface) {
    setSurface(next);
    if (!sources) return;
    const list = next === "monitor" ? sources.monitors : sources.windows;
    if (list.length > 0 && !list.some((item) => item.id === selectedSourceId)) {
      setSelectedSourceId(list[0].id);
    }
  }

  const qualityChanged =
    draft.resolution !== screenShareConfig.resolution ||
    draft.fps !== screenShareConfig.fps ||
    draft.mode !== screenShareConfig.mode ||
    draft.codec !== screenShareConfig.codec ||
    draft.bitrateMbps !== screenShareConfig.bitrateMbps ||
    draft.shareAudio !== screenShareConfig.shareAudio;

  const nativeSourceChanged = Boolean(
    isScreenSharing &&
      hasNativeScreenPicker &&
      selectedNativeSource &&
      activeNativeScreenTarget &&
      (selectedNativeSource.kind !== activeNativeScreenTarget.sourceKind ||
        selectedNativeSource.handle !== activeNativeScreenTarget.sourceHandle)
  );

  const recommended = RECOMMENDED_MBPS[draft.resolution][draft.fps];
  const activePreset = PRESETS.find(
    (p) =>
      p.config.resolution === draft.resolution &&
      p.config.fps === draft.fps &&
      p.config.mode === draft.mode
  )?.id;

  function setSize(resolution: ScreenResolutionOption) {
    setDraft((d) => ({
      ...d,
      resolution,
      bitrateMbps: RECOMMENDED_MBPS[resolution][d.fps],
      // high resolutions encode on the GPU with H.264; software VP9 drops frames at 4K
      codec: resolution === "2160p" || resolution === "source" || resolution === "1440p" ? "h264" : d.codec,
    }));
  }

  function setFps(fps: ScreenFpsOption) {
    setDraft((d) => ({ ...d, fps, bitrateMbps: RECOMMENDED_MBPS[d.resolution][fps] }));
  }

  async function startWithSource(overrideSource?: NativeCaptureSource | null) {
    setBusy(true);
    let ok = false;
    if (hasNativeScreenPicker) {
      const chosen = overrideSource ?? selectedNativeSource;
      if (!chosen) {
        setBusy(false);
        return;
      }
      const audioMode: NativeScreenAudioMode = !draft.shareAudio
        ? "none"
        : chosen.kind === "window" && (sources?.supportsPerAppAudio ?? true)
          ? windowAudioMode
          : "system";
      ok = await startScreenShare(draft, {
        surface: chosen.kind,
        nativeTarget: {
          sourceKind: chosen.kind,
          sourceHandle: chosen.handle,
          sourcePid: chosen.pid,
          audioMode,
          hideBorder: true,
        },
      });
    } else {
      ok = await startScreenShare(draft, {
        surface,
        forceSwitchSource: isScreenSharing && !qualityChanged,
      });
    }
    setBusy(false);
    if (ok) {
      onStarted?.();
      onClose();
    }
  }

  async function handleStart() {
    await startWithSource();
  }

  async function handleStop() {
    setBusy(true);
    await stopScreenShare();
    setBusy(false);
    onClose();
  }

  async function handleFallbackCamera(facing: "environment" | "user") {
    setBusy(true);
    const ok = await enableCameraWithFacing(facing);
    setBusy(false);
    if (ok) onClose();
  }

  const selectedAppName = selectedNativeSource
    ? prettyAppLabel(selectedNativeSource.processName)
    : null;
  const canStartNative = !hasNativeScreenPicker || Boolean(selectedNativeSource);

  if (!portalRoot) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="siq-backdrop fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="screenshare-modal-title"
        >
          <motion.div
            initial={{ y: 14, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 10, scale: 0.985 }}
            transition={{ type: "spring", stiffness: 460, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
            className={`siq-float relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[var(--siq-r-xl)] sm:rounded-[var(--siq-r-xl)] ${
              hasNativeScreenPicker ? "sm:max-w-[680px]" : "sm:max-w-[560px]"
            }`}
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-4 pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <h2 id="screenshare-modal-title" className="truncate text-[15px] font-semibold text-zinc-50">
                  {isScreenSharing ? "Your stream" : "Share your screen"}
                </h2>
                {isScreenSharing && <span className="siq-chip siq-chip-live">LIVE</span>}
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="siq-icon-btn">
                <X className="size-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-5">
              {window.SiqAndroid ? (
                <div className="space-y-2 text-sm leading-6 text-zinc-300">
                  <p>{isScreenSharing ? "Your screen is live." : "Choose what to share in the Android prompt."}</p>
                  <p>Everyone in the call can see the selected content, including visible notifications. Your mic stays under your control. Device audio is off.</p>
                </div>
              ) : !supportsScreenShare && !isScreenSharing ? (
                <div className="space-y-3">
                  <p className="text-[13px] leading-relaxed text-zinc-400">
                    This browser can&apos;t share its screen. Stream a camera instead, or open siq
                    on a computer.
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleFallbackCamera("environment")}
                      className="siq-btn siq-btn-lg justify-start"
                    >
                      <SwitchCamera className="size-4" />
                      Rear camera
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleFallbackCamera("user")}
                      className="siq-btn siq-btn-lg justify-start"
                    >
                      <Camera className="size-4" />
                      Front camera
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* What to share */}
                  {hasNativeScreenPicker ? (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="w-[240px]">
                          <Segmented<Surface>
                            label="Source type"
                            layoutId="ss-native-surface"
                            value={surface}
                            options={[
                              {
                                id: "monitor",
                                label: (
                                  <span className="inline-flex items-center gap-1.5">
                                    <Monitor className="size-3.5" />
                                    <span>Screens</span>
                                    {sources && (
                                      <span className="text-[10.5px] text-zinc-500">
                                        {sources.monitors.length}
                                      </span>
                                    )}
                                  </span>
                                ),
                              },
                              {
                                id: "window",
                                label: (
                                  <span className="inline-flex items-center gap-1.5">
                                    <AppWindow className="size-3.5" />
                                    <span>Windows</span>
                                    {sources && (
                                      <span className="text-[10.5px] text-zinc-500">
                                        {sources.windows.length}
                                      </span>
                                    )}
                                  </span>
                                ),
                              },
                            ]}
                            onChange={handleSwitchSurface}
                          />
                        </div>
                        <button
                          type="button"
                          disabled={loadingSources}
                          onClick={() => void loadNativeSources()}
                          title="Refresh screens and windows"
                          className="siq-btn !h-8 !px-2.5 !text-[12px] text-zinc-300"
                        >
                          <RefreshCw
                            className={`size-3.5 ${loadingSources ? "animate-spin text-emerald-400" : ""}`}
                          />
                          <span>Refresh</span>
                        </button>
                      </div>

                      {sourcesError ? (
                        <div className="flex items-center justify-between gap-3 rounded-[var(--siq-r-md)] bg-rose-500/10 px-3.5 py-3 text-[12.5px] text-rose-200">
                          <span className="min-w-0 flex-1">{sourcesError}</span>
                          <button
                            type="button"
                            onClick={() => void loadNativeSources()}
                            className="siq-btn !h-7 !px-2.5 !text-[11.5px]"
                          >
                            Retry
                          </button>
                        </div>
                      ) : loadingSources && !sources ? (
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                          {[0, 1, 2].map((idx) => (
                            <div
                              key={idx}
                              className="space-y-2 rounded-[var(--siq-r-md)] bg-white/[0.035] p-2"
                            >
                              <div className="aspect-video w-full animate-pulse rounded-[var(--siq-r-sm)] bg-white/[0.06]" />
                              <div className="h-3 w-3/4 animate-pulse rounded bg-white/[0.06]" />
                              <div className="h-2.5 w-1/2 animate-pulse rounded bg-white/[0.04]" />
                            </div>
                          ))}
                        </div>
                      ) : visibleNativeSources.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-1.5 rounded-[var(--siq-r-md)] bg-white/[0.03] px-4 py-8 text-center">
                          {surface === "monitor" ? (
                            <Monitor className="size-6 text-zinc-500" />
                          ) : (
                            <AppWindow className="size-6 text-zinc-500" />
                          )}
                          <p className="text-[13px] font-medium text-zinc-300">
                            {surface === "monitor"
                              ? "No monitors detected"
                              : "No open application windows found"}
                          </p>
                          <p className="text-[11.5px] text-zinc-500">
                            {surface === "window"
                              ? "Minimized windows are hidden by Windows. Restore a window and click Refresh."
                              : "Click Refresh to scan again."}
                          </p>
                        </div>
                      ) : (
                        <div className="grid max-h-[268px] grid-cols-2 gap-2.5 overflow-y-auto overscroll-contain pr-0.5 sm:grid-cols-3">
                          {visibleNativeSources.map((item) => {
                            const active = selectedNativeSource?.id === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setSelectedSourceId(item.id)}
                                onDoubleClick={() => {
                                  setSelectedSourceId(item.id);
                                  if (!busy) void startWithSource(item);
                                }}
                                title={`${item.title} (${item.subtitle})`}
                                className={`group flex flex-col gap-1.5 rounded-[var(--siq-r-md)] p-2 text-left transition-colors ${
                                  active
                                    ? "siq-keep-shadow bg-white/[0.1] shadow-[inset_0_0_0_2px_rgb(var(--siq-accent-rgb)/0.92)]"
                                    : "bg-white/[0.035] hover:bg-white/[0.07]"
                                }`}
                              >
                                <div className="relative aspect-video w-full overflow-hidden rounded-[var(--siq-r-sm)] bg-black/55">
                                  {item.thumbnailDataUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={item.thumbnailDataUrl}
                                      alt={item.title}
                                      draggable={false}
                                      className="h-full w-full object-cover select-none"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                                      {item.kind === "monitor" ? (
                                        <Monitor className="size-7" />
                                      ) : (
                                        <AppWindow className="size-7" />
                                      )}
                                    </div>
                                  )}
                                  {item.isPrimary && (
                                    <span className="absolute left-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[9.5px] font-semibold text-zinc-200">
                                      Primary
                                    </span>
                                  )}
                                  {active && (
                                    <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-emerald-500 text-zinc-950">
                                      <Check className="size-3 stroke-[3]" />
                                    </span>
                                  )}
                                </div>
                                <div className="min-w-0 px-0.5">
                                  <p
                                    dir="auto"
                                    className={`truncate text-[12px] font-medium leading-snug ${
                                      active ? "text-zinc-50" : "text-zinc-200"
                                    }`}
                                  >
                                    {item.title}
                                  </p>
                                  <p className="truncate text-[10.5px] tabular-nums text-zinc-500">
                                    {item.subtitle}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <Field label={isScreenSharing ? "Switch source" : "What to share"}>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { id: "monitor", label: "Entire screen", icon: <Monitor className="size-5" /> },
                            { id: "window", label: "A window", icon: <AppWindow className="size-5" /> },
                          ] as const
                        ).map((opt) => {
                          const active = surface === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setSurface(opt.id)}
                              className={`flex h-[68px] items-center gap-3 rounded-[var(--siq-r-md)] px-4 text-left transition-colors ${
                                active
                                  ? "siq-keep-shadow bg-white/[0.1] text-zinc-50 shadow-[inset_0_0_0_1.5px_rgb(var(--siq-accent-rgb)/0.8)]"
                                  : "bg-white/[0.04] text-zinc-300 hover:bg-white/[0.07]"
                              }`}
                            >
                              <span className={active ? "text-emerald-300" : "text-zinc-500"}>{opt.icon}</span>
                              <span className="text-[13px] font-medium">{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </Field>
                  )}

                  {/* Presets */}
                  <Field label="Quality">
                    <div className="grid grid-cols-5 gap-1.5">
                      {PRESETS.map((p) => {
                        const active = activePreset === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setDraft((d) => ({ ...d, ...p.config }))}
                            className={`flex flex-col items-start gap-0.5 rounded-[var(--siq-r-sm)] px-2.5 py-2 text-left transition-colors ${
                              active
                                ? "siq-keep-shadow bg-white/[0.1] shadow-[inset_0_0_0_1.5px_rgb(var(--siq-accent-rgb)/0.8)]"
                                : "bg-white/[0.04] hover:bg-white/[0.07]"
                            }`}
                          >
                            <span className={`text-[12.5px] font-semibold ${active ? "text-zinc-50" : "text-zinc-200"}`}>
                              {p.label}
                            </span>
                            <span className="text-[10.5px] tabular-nums text-zinc-500">{p.spec}</span>
                          </button>
                        );
                      })}
                    </div>
                  </Field>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1.6fr_1fr]">
                    <Field label="Resolution">
                      <Segmented
                        label="Resolution"
                        layoutId="ss-res"
                        value={draft.resolution}
                        options={RESOLUTIONS}
                        onChange={setSize}
                      />
                    </Field>
                    <Field label="Frame rate">
                      <Segmented
                        label="Frame rate"
                        layoutId="ss-fps"
                        value={draft.fps}
                        options={FRAME_RATES.map((f) => ({ id: f, label: f }))}
                        onChange={setFps}
                      />
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Optimise for">
                      <Segmented<ScreenModeOption>
                        label="Optimise for"
                        layoutId="ss-mode"
                        value={draft.mode}
                        options={[
                          { id: "motion", label: "Motion" },
                          { id: "detail", label: "Sharp text" },
                        ]}
                        onChange={(mode) => setDraft((d) => ({ ...d, mode }))}
                      />
                    </Field>
                    <Field label="Codec">
                      <Segmented
                        label="Codec"
                        layoutId="ss-codec"
                        value={draft.codec}
                        options={CODECS}
                        onChange={(codec) => setDraft((d) => ({ ...d, codec }))}
                      />
                    </Field>
                  </div>

                  <Field
                    label="Bitrate"
                    hint={
                      <>
                        <span className="font-mono tabular-nums text-zinc-200">{draft.bitrateMbps} Mbps</span>
                        {draft.bitrateMbps !== recommended && (
                          <button
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, bitrateMbps: recommended }))}
                            className="ml-2 text-emerald-300 hover:text-emerald-200"
                          >
                            Use {recommended}
                          </button>
                        )}
                      </>
                    }
                  >
                    <CapsuleSlider
                      min={MIN_MBPS}
                      max={MAX_MBPS}
                      step={1}
                      value={draft.bitrateMbps}
                      aria-label="Bitrate in megabits per second"
                      onChange={(bitrateMbps) => setDraft((d) => ({ ...d, bitrateMbps }))}
                      className="w-full"
                    />
                    <p className="text-[11.5px] leading-relaxed text-zinc-500">
                      {resolutionLabel(draft.resolution)} at {draft.fps} fps looks clean at about {recommended} Mbps.
                      Your upload speed needs to keep up.
                    </p>
                  </Field>

                  <div className="space-y-2.5 rounded-[var(--siq-r-md)] bg-white/[0.04] px-4 py-3">
                    <label className="flex cursor-pointer items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Volume2 className="size-4 shrink-0 text-zinc-400" />
                        <span className="min-w-0">
                          <span className="block text-[13px] font-medium text-zinc-100">Share audio</span>
                          <span className="block truncate text-[11.5px] text-zinc-500">
                            {hasNativeScreenPicker
                              ? selectedNativeSource?.kind === "window" && windowAudioMode === "app"
                                ? selectedAppName
                                  ? `Only audio from ${selectedAppName}`
                                  : "Only audio from the selected window"
                                : "Desktop audio (siqord excluded so there's no echo)"
                              : "Sound from the screen or window you pick"}
                          </span>
                        </span>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draft.shareAudio}
                        aria-label="Share audio"
                        onClick={() => setDraft((d) => ({ ...d, shareAudio: !d.shareAudio }))}
                        className="siq-switch"
                      >
                        <span className="siq-switch-track" />
                      </button>
                    </label>

                    {hasNativeScreenPicker &&
                      draft.shareAudio &&
                      selectedNativeSource?.kind === "window" &&
                      (sources?.supportsPerAppAudio ?? true) && (
                        <div className="pt-0.5">
                          <Segmented<"app" | "system">
                            label="Audio source"
                            layoutId="ss-audio-scope"
                            value={windowAudioMode}
                            options={[
                              {
                                id: "app",
                                label: selectedAppName ? `${selectedAppName} only` : "App audio only",
                              },
                              { id: "system", label: "All desktop (no echo)" },
                            ]}
                            onChange={setWindowAudioMode}
                          />
                        </div>
                      )}
                  </div>

                  {!hasNativeScreenPicker &&
                    isScreenSharing &&
                    (draft.shareAudio !== screenShareConfig.shareAudio ||
                      draft.codec !== screenShareConfig.codec) && (
                    <p role="status" className="text-[12px] leading-relaxed text-amber-300/90">
                      Changing audio or codec re-opens the browser source picker; resolution, FPS, and bitrate apply live without restarting.
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            {(supportsScreenShare || isScreenSharing) && (
              <div className="flex shrink-0 items-center justify-between gap-2 bg-black/20 px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-3">
                {isScreenSharing ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStop()}
                    className="siq-btn siq-btn-danger-soft"
                  >
                    <ScreenShareOff className="size-4" />
                    Stop sharing
                  </button>
                ) : (
                  <span className="truncate text-[11.5px] text-zinc-500">
                    {hasNativeScreenPicker && selectedNativeSource
                      ? selectedNativeSource.title
                      : ""}
                  </span>
                )}
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={onClose} className="siq-btn siq-btn-ghost">
                    Cancel
                  </button>
                  {!(window.SiqAndroid && isScreenSharing) && <button
                    type="button"
                    disabled={busy || !canStartNative}
                    onClick={() => void handleStart()}
                    className="siq-btn siq-btn-primary min-w-28"
                  >
                    <ScreenShare className="size-4" />
                    {busy
                      ? isScreenSharing
                        ? "Switching…"
                        : "Starting…"
                      : isScreenSharing
                        ? hasNativeScreenPicker
                          ? nativeSourceChanged
                            ? "Switch source"
                            : "Apply"
                          : qualityChanged
                            ? "Apply"
                            : "Switch source"
                        : "Go live"}
                  </button>}
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    portalRoot
  );
}
