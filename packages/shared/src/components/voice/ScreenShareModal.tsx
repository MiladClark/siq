"use client";

import {
  AppWindow,
  Camera,
  Monitor,
  ScreenShare,
  ScreenShareOff,
  SwitchCamera,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useState } from "react";
import { useVoice } from "@siq/shared/components/voice/VoiceProvider";
import { useDialogEscape } from "@siq/shared/lib/use-dialog-escape";
import type {
  ScreenCodecOption,
  ScreenFpsOption,
  ScreenModeOption,
  ScreenResolutionOption,
  ScreenShareConfig,
} from "@siq/shared/lib/preferences";

interface ScreenShareModalProps {
  open: boolean;
  onClose: () => void;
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
    config: { resolution: "1080p", fps: 60, mode: "motion", codec: "vp9", bitrateMbps: 8 },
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

export function ScreenShareModal({ open, onClose }: ScreenShareModalProps) {
  const {
    isScreenSharing,
    supportsScreenShare,
    screenShareConfig,
    startScreenShare,
    stopScreenShare,
    enableCameraWithFacing,
  } = useVoice();

  const [draft, setDraft] = useState<ScreenShareConfig>(screenShareConfig);
  const [surface, setSurface] = useState<Surface>("monitor");
  const [busy, setBusy] = useState(false);

  // Reset only when the dialog opens: re-running on config changes would clear "busy" while
  // the source picker is still open and re-enable Go live.
  useEffect(() => {
    if (open) {
      setDraft(screenShareConfig);
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useDialogEscape(open, onClose);

  const qualityChanged =
    draft.resolution !== screenShareConfig.resolution ||
    draft.fps !== screenShareConfig.fps ||
    draft.mode !== screenShareConfig.mode ||
    draft.codec !== screenShareConfig.codec ||
    draft.bitrateMbps !== screenShareConfig.bitrateMbps ||
    draft.shareAudio !== screenShareConfig.shareAudio;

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

  async function handleStart() {
    setBusy(true);
    const ok = await startScreenShare(draft, { surface });
    setBusy(false);
    if (ok) onClose();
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

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="siq-backdrop fixed inset-0 z-[75] flex items-end justify-center sm:items-center sm:p-6"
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
            className="siq-float relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[var(--siq-r-xl)] sm:max-w-[560px] sm:rounded-[var(--siq-r-xl)]"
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
              {!supportsScreenShare && !isScreenSharing ? (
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
                                ? "bg-white/[0.1] text-zinc-50 shadow-[inset_0_0_0_1.5px_rgb(var(--siq-accent-rgb)/0.8)]"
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
                                ? "bg-white/[0.1] shadow-[inset_0_0_0_1.5px_rgb(var(--siq-accent-rgb)/0.8)]"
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
                    <input
                      type="range"
                      min={MIN_MBPS}
                      max={MAX_MBPS}
                      step={1}
                      value={draft.bitrateMbps}
                      aria-label="Bitrate in megabits per second"
                      onChange={(e) => setDraft((d) => ({ ...d, bitrateMbps: Number(e.target.value) }))}
                      className="siq-range w-full"
                    />
                    <p className="text-[11.5px] leading-relaxed text-zinc-500">
                      {resolutionLabel(draft.resolution)} at {draft.fps} fps looks clean at about {recommended} Mbps.
                      Your upload speed needs to keep up.
                    </p>
                  </Field>

                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--siq-r-md)] bg-white/[0.04] px-4 py-3">
                    <span>
                      <span className="block text-[13px] font-medium text-zinc-100">Share audio</span>
                      <span className="block text-[11.5px] text-zinc-500">
                        Sound from the screen or window you pick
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

                  {isScreenSharing && qualityChanged && (
                    <p role="status" className="text-[12px] leading-relaxed text-amber-300/90">
                      Applying new quality restarts the stream, so you&apos;ll pick what to share again.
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
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button type="button" onClick={onClose} className="siq-btn siq-btn-ghost">
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStart()}
                    className="siq-btn siq-btn-primary min-w-28"
                  >
                    <ScreenShare className="size-4" />
                    {busy
                      ? isScreenSharing
                        ? "Switching…"
                        : "Starting…"
                      : isScreenSharing
                        ? qualityChanged
                          ? "Apply"
                          : "Change source"
                        : "Go live"}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
