"use client";

import { apiFetch } from "@/lib/client-api";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { Keyboard, Play, Square, Upload, Volume2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatComboKeys,
  keyboardEventToCombo,
  setHotkeyRecordingActive,
} from "@siq/shared/lib/hotkeys";
import {
  decodeSoundForTrim,
  encodeTrimmedWav24k,
  previewAudioSlice,
  SOUNDBOARD_MAX_DURATION_SEC,
} from "@siq/shared/lib/soundboard-audio";
import type { ServerDetail, SoundboardSoundItem } from "@siq/shared/lib/types";
import { useDialogEscape } from "@siq/shared/lib/use-dialog-escape";
import { usePortalRoot } from "@siq/shared/lib/use-portal-root";

const QUICK_EMOJIS = [
  "🔊",
  "😂",
  "💀",
  "🔥",
  "😭",
  "😮",
  "😡",
  "👏",
  "🍌",
  "🎺",
  "🥁",
  "🦆",
  "⚡",
  "🎉",
  "🫡",
  "🫠",
];

interface SoundboardAddModalProps {
  open: boolean;
  server: ServerDetail | null;
  editingSound?: SoundboardSoundItem | null;
  initialHotkey?: string;
  onClose: () => void;
  onSaved: (sound: SoundboardSoundItem, hotkey: string, isEdit: boolean) => void;
}

export function SoundboardAddModal({
  open,
  server,
  editingSound = null,
  initialHotkey = "",
  onClose,
  onSaved,
}: SoundboardAddModalProps) {
  const portalRoot = usePortalRoot();
  const isEdit = Boolean(editingSound);

  const serverId = editingSound?.serverId ?? server?.id ?? "";
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🔊");
  const [volume, setVolume] = useState(100);
  const [hotkey, setHotkey] = useState("");
  const [recordingKey, setRecordingKey] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [decoding, setDecoding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [playheadSec, setPlayheadSec] = useState<number | null>(null);
  const [zoom, setZoom] = useState<1 | 4 | 10>(1);
  const [viewOriginSec, setViewOriginSec] = useState<number | null>(null);

  const decodedBufferRef = useRef<AudioBuffer | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    mode: "start" | "end" | "move";
    originX: number;
    originStart: number;
    originEnd: number;
    spanSec: number;
  } | null>(null);
  const rafRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const stopPreviewRef = useRef<(() => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopPreview = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    stopPreviewRef.current?.();
    stopPreviewRef.current = null;
    setPreviewing(false);
    setPlayheadSec(null);
  };

  const formatTime = (sec: number) => {
    const safe = Math.max(0, sec);
    const m = Math.floor(safe / 60);
    const s = safe - m * 60;
    return m > 0 ? `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}` : `${s.toFixed(1)}s`;
  };

  useDialogEscape(open && !recordingKey, onClose);

  useEffect(() => {
    if (!open) {
      stopPreview();
      decodedBufferRef.current = null;
      setRecordingKey(false);
      setHotkeyRecordingActive(false);
      return;
    }
    stopPreview();
    setError(null);
    setSubmitting(false);
    setRecordingKey(false);
    if (editingSound) {
      decodedBufferRef.current = null;
      setName(editingSound.name);
      setEmoji(editingSound.emoji || "🔊");
      setVolume(editingSound.volume ?? 100);
      setHotkey(initialHotkey || "");
      setFile(null);
      setPeaks([]);
      setDurationSec(editingSound.durationMs / 1000);
      setStartSec(0);
      setEndSec(editingSound.durationMs / 1000);
    } else {
      decodedBufferRef.current = null;
      setName("");
      setEmoji("🔊");
      setVolume(100);
      setHotkey("");
      setFile(null);
      setPeaks([]);
      setDurationSec(0);
      setStartSec(0);
      setEndSec(0);
      setZoom(1);
      setViewOriginSec(null);
    }
  }, [open, editingSound, initialHotkey]);

  useEffect(() => {
    if (!recordingKey) {
      setHotkeyRecordingActive(false);
      return;
    }
    setHotkeyRecordingActive(true);
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setRecordingKey(false);
        return;
      }
      const combo = keyboardEventToCombo(e);
      if (combo) {
        setHotkey(combo);
        setRecordingKey(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      setHotkeyRecordingActive(false);
    };
  }, [recordingKey]);

  const handleFileChosen = async (chosen: File | null) => {
    stopPreview();
    decodedBufferRef.current = null;
    setError(null);
    if (!chosen) return;

    // Raw file stays 100% local in memory; only the <=7s cropped clip is ever uploaded.
    if (chosen.size > 100 * 1024 * 1024) {
      setError("Audio file is too large to decode locally (max 100 MB).");
      return;
    }
    setFile(chosen);
    if (!name.trim()) {
      const base = chosen.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 48);
      if (base) setName(base);
    }

    setDecoding(true);
    try {
      const info = await decodeSoundForTrim(chosen, 96);
      decodedBufferRef.current = info.buffer;
      setDurationSec(info.durationSec);
      setPeaks(info.peaks);
      setStartSec(0);
      setEndSec(Math.min(info.durationSec, SOUNDBOARD_MAX_DURATION_SEC));
      setZoom(info.durationSec > 45 ? 4 : 1);
      setViewOriginSec(0);
    } catch {
      setError("Could not decode that audio file. Try MP3, WAV, OGG, or M4A.");
      setFile(null);
      setPeaks([]);
      setDurationSec(0);
      setZoom(1);
      setViewOriginSec(null);
    } finally {
      setDecoding(false);
    }
  };

  const handlePreview = async () => {
    if (previewing) {
      stopPreview();
      return;
    }
    if (!file) return;
    setPreviewing(true);
    const clipStart = startSec;
    const clipEnd = endSec;
    const clipLen = Math.max(0.15, clipEnd - clipStart);
    try {
      const stop = await previewAudioSlice(
        file,
        clipStart,
        clipEnd,
        volume,
        decodedBufferRef.current
      );
      stopPreviewRef.current = stop;
      const startedAt = performance.now();
      setPlayheadSec(clipStart);
      const tick = () => {
        if (stopPreviewRef.current !== stop) return;
        const elapsed = (performance.now() - startedAt) / 1000;
        if (elapsed >= clipLen) {
          stopPreview();
          return;
        }
        setPlayheadSec(clipStart + elapsed);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
      previewTimerRef.current = window.setTimeout(() => {
        if (stopPreviewRef.current === stop) stopPreview();
      }, Math.round(clipLen * 1000) + 180);
    } catch {
      stopPreview();
    }
  };

  const viewSpan = durationSec > 0 ? durationSec / zoom : 0;
  const maxViewStart = Math.max(0, durationSec - viewSpan);
  const computedViewStart = (() => {
    if (zoom <= 1 || durationSec <= 0) return 0;
    if (viewOriginSec !== null) {
      return Math.max(0, Math.min(maxViewStart, viewOriginSec));
    }
    const mid = (startSec + endSec) / 2;
    return Math.max(0, Math.min(maxViewStart, mid - viewSpan / 2));
  })();
  const viewEndSec = computedViewStart + viewSpan;

  const visiblePeaks = useMemo(() => {
    const barCount = 96;
    if (durationSec <= 0 || viewSpan <= 0) return peaks;
    const buf = decodedBufferRef.current;
    if (!buf) {
      if (zoom <= 1 || peaks.length === 0) return peaks;
      const startIdx = Math.floor((computedViewStart / durationSec) * peaks.length);
      const endIdx = Math.max(
        startIdx + 1,
        Math.ceil((viewEndSec / durationSec) * peaks.length)
      );
      return peaks.slice(startIdx, endIdx);
    }
    const ch0 = buf.getChannelData(0);
    const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
    const sr = buf.sampleRate;
    const startSample = Math.max(0, Math.floor(computedViewStart * sr));
    const endSample = Math.min(buf.length, Math.ceil(viewEndSec * sr));
    const total = Math.max(1, endSample - startSample);
    const bucket = Math.max(1, Math.floor(total / barCount));
    const out: number[] = new Array(barCount);
    let maxVal = 0.001;
    for (let i = 0; i < barCount; i++) {
      const a = startSample + Math.floor((i * total) / barCount);
      const b = Math.min(endSample, a + bucket);
      const step = Math.max(1, Math.floor((b - a) / 64));
      let peak = 0;
      for (let j = a; j < b; j += step) {
        const s = ch1 ? (Math.abs(ch0[j]) + Math.abs(ch1[j])) * 0.5 : Math.abs(ch0[j]);
        if (s > peak) peak = s;
      }
      out[i] = peak;
      if (peak > maxVal) maxVal = peak;
    }
    return out.map((v) => v / maxVal);
  }, [computedViewStart, durationSec, peaks, viewEndSec, viewSpan, zoom]);

  const setZoomLevel = (next: 1 | 4 | 10) => {
    setZoom(next);
    if (next <= 1 || durationSec <= 0) {
      setViewOriginSec(0);
      return;
    }
    const nextSpan = durationSec / next;
    const mid = (startSec + endSec) / 2;
    setViewOriginSec(Math.max(0, Math.min(durationSec - nextSpan, mid - nextSpan / 2)));
  };

  const beginCropDrag = (
    mode: "start" | "end" | "move",
    e: React.PointerEvent<HTMLElement>,
    overrideStart?: number,
    overrideEnd?: number
  ) => {
    if (durationSec <= 0.2) return;
    e.preventDefault();
    e.stopPropagation();
    if (previewing) stopPreview();
    // Stabilize viewport during drag so handles never jump under the pointer.
    setViewOriginSec(computedViewStart);
    dragRef.current = {
      mode,
      originX: e.clientX,
      originStart: overrideStart ?? startSec,
      originEnd: overrideEnd ?? endSec,
      spanSec: viewSpan > 0 ? viewSpan : durationSec,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveCropDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const trackEl = waveformRef.current;
    if (!drag || !trackEl || durationSec <= 0) return;
    const width = trackEl.getBoundingClientRect().width;
    if (width <= 0) return;
    const deltaSec = ((e.clientX - drag.originX) / width) * drag.spanSec;
    const minLen = 0.2;
    const maxLen = Math.min(durationSec, SOUNDBOARD_MAX_DURATION_SEC);

    if (drag.mode === "start") {
      let nextStart = Math.max(0, Math.min(drag.originEnd - minLen, drag.originStart + deltaSec));
      if (drag.originEnd - nextStart > maxLen) {
        nextStart = drag.originEnd - maxLen;
      }
      setStartSec(nextStart);
    } else if (drag.mode === "end") {
      let nextEnd = Math.min(durationSec, Math.max(drag.originStart + minLen, drag.originEnd + deltaSec));
      if (nextEnd - drag.originStart > maxLen) {
        nextEnd = drag.originStart + maxLen;
      }
      setEndSec(nextEnd);
    } else {
      const len = drag.originEnd - drag.originStart;
      const nextStart = Math.max(0, Math.min(durationSec - len, drag.originStart + deltaSec));
      setStartSec(nextStart);
      setEndSec(nextStart + len);
    }
  };

  const handleWaveformPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const trackEl = waveformRef.current;
    if (!trackEl || durationSec <= 0.2 || viewSpan <= 0) return;
    const rect = trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const clickedSec = computedViewStart + ratio * viewSpan;
    const len = Math.max(0.2, Math.min(SOUNDBOARD_MAX_DURATION_SEC, endSec - startSec));
    const nextStart = Math.max(0, Math.min(durationSec - len, clickedSec - len / 2));
    const nextEnd = nextStart + len;
    setStartSec(nextStart);
    setEndSec(nextEnd);
    beginCropDrag("move", e, nextStart, nextEnd);
  };

  const jumpFromMinimap = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = minimapRef.current;
    if (!el || durationSec <= 0.2) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetSec = ratio * durationSec;
    const len = Math.max(0.2, Math.min(SOUNDBOARD_MAX_DURATION_SEC, endSec - startSec));
    const nextStart = Math.max(0, Math.min(durationSec - len, targetSec - len / 2));
    setStartSec(nextStart);
    setEndSec(nextStart + len);
    if (zoom > 1) {
      setViewOriginSec(
        Math.max(0, Math.min(durationSec - viewSpan, targetSec - viewSpan / 2))
      );
    }
  };

  const endCropDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Please enter a name for the sound.");
      return;
    }
    if (!serverId) {
      setError("Select a server first.");
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit && editingSound) {
        const res = await apiFetch(
          `/api/servers/${encodeURIComponent(editingSound.serverId)}/soundboard/${encodeURIComponent(editingSound.id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: cleanName,
              emoji: emoji.trim() || "🔊",
              volume,
            }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          sound?: SoundboardSoundItem;
          error?: string;
        };
        if (!res.ok || !data.sound) {
          throw new Error(data.error || "Failed to update sound.");
        }
        onSaved(data.sound, hotkey, true);
        onClose();
        return;
      }

      if (!file) {
        setError("Choose an audio file to upload.");
        setSubmitting(false);
        return;
      }

      // Pre-trim, mono 24 kHz downsample, and peak-normalize locally so only the <=7s clip uploads
      const trimmed = await encodeTrimmedWav24k(
        file,
        startSec,
        endSec,
        decodedBufferRef.current
      );
      const fd = new FormData();
      fd.append("file", trimmed.blob, "sound.wav");
      fd.append("name", cleanName);
      fd.append("emoji", emoji.trim() || "🔊");
      fd.append("volume", String(volume));
      fd.append("startSec", "0");
      fd.append("durationSec", String(trimmed.durationSec));

      const res = await apiFetch(`/api/servers/${encodeURIComponent(serverId)}/soundboard`, {
        method: "POST",
        body: fd,
      });
      const data = (await res.json().catch(() => ({}))) as {
        sound?: SoundboardSoundItem;
        error?: string;
      };
      if (!res.ok || !data.sound) {
        throw new Error(data.error || "Failed to upload sound.");
      }
      onSaved(data.sound, hotkey, false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save sound.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!portalRoot) return null;

  const selectedDuration = Math.max(0, endSec - startSec);
  const estOggKb = Math.max(2, Math.round(selectedDuration * 3)); // 24 kbps OGG Opus = 3 KB/s
  const startPct =
    viewSpan > 0 ? Math.max(0, Math.min(100, ((startSec - computedViewStart) / viewSpan) * 100)) : 0;
  const endPct =
    viewSpan > 0 ? Math.max(0, Math.min(100, ((endSec - computedViewStart) / viewSpan) * 100)) : 100;
  const playheadPct =
    playheadSec !== null && viewSpan > 0
      ? ((playheadSec - computedViewStart) / viewSpan) * 100
      : null;
  const fullStartPct = durationSec > 0 ? (startSec / durationSec) * 100 : 0;
  const fullEndPct = durationSec > 0 ? (endSec / durationSec) * 100 : 100;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="soundboard-add-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/70 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !recordingKey) onClose();
          }}
        >
          <motion.div
            key="soundboard-add-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={isEdit ? "Edit Sound" : "Add Sound to Server"}
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-[660px] rounded-[var(--siq-r-md)] border border-[var(--siq-hairline-strong)] bg-[var(--siq-raised)] shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--siq-hairline)] px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-100">
              {isEdit ? "Edit Sound" : "Add Sound"}
            </h2>
            <p className="text-[11.5px] text-zinc-400">
              {isEdit
                ? "Update name, emoji, volume, or your personal hotkey."
                : "Drop any song or clip — crop up to 7s locally before upload."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-7 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {!isEdit && server && (
            <div className="flex items-center justify-between rounded-[var(--siq-r-xs)] border border-white/[0.06] bg-[var(--siq-sunken)] px-3 py-1.5 text-[12px]">
              <span className="text-zinc-400">Server</span>
              <span className="truncate font-semibold text-zinc-100">{server.name}</span>
            </div>
          )}

          {!isEdit && (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm,.flac,.aac"
                className="hidden"
                onChange={(e) => void handleFileChosen(e.target.files?.[0] ?? null)}
              />

              {!file ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleFileChosen(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className="flex w-full flex-col items-center justify-center gap-1.5 rounded-[var(--siq-r-sm)] border border-dashed border-white/[0.16] bg-[var(--siq-sunken)] px-4 py-6 text-center transition-colors hover:border-emerald-500/70 hover:bg-white/[0.03]"
                >
                  <Upload className="size-5 text-emerald-400" />
                  <span className="text-[13px] font-medium text-zinc-200">
                    {decoding ? "Decoding audio..." : "Click or drop an audio file"}
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    MP3, WAV, OGG, M4A, FLAC · any length, crop up to 7s locally
                  </span>
                </button>
              ) : (
                <div className="space-y-3 rounded-[var(--siq-r-sm)] border border-white/[0.08] bg-[var(--siq-sunken)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-medium text-zinc-100">
                        {file.name}
                      </div>
                      <div className="text-[11px] tabular-nums text-zinc-400">
                        {selectedDuration.toFixed(1)}s / 7.0s max · full {formatTime(durationSec)} · ~{estOggKb} KB OGG
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {durationSec > 18 && (
                        <div
                          role="group"
                          aria-label="Waveform zoom"
                          className="inline-flex h-8 items-center rounded-md border border-white/[0.08] bg-black/30 p-0.5 text-[11px] font-medium"
                        >
                          {([
                            { value: 1, label: "Full" },
                            { value: 4, label: "4×" },
                            { value: 10, label: "10×" },
                          ] as const).map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={zoom === opt.value}
                              onClick={() => setZoomLevel(opt.value)}
                              className={`h-full rounded px-2 transition-colors ${
                                zoom === opt.value
                                  ? "bg-white/[0.14] text-white"
                                  : "text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => void handlePreview()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.1] bg-emerald-500/15 px-3 text-[11.5px] font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
                      >
                        {previewing ? (
                          <Square className="size-3 fill-current" />
                        ) : (
                          <Play className="size-3 fill-current" />
                        )}
                        {previewing ? "Stop" : "Play Crop"}
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="rounded-md px-2 py-1.5 text-[11px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                      >
                        Replace
                      </button>
                    </div>
                  </div>

                  {/* Interactive 96-bar waveform cropper with thin outward trim lines */}
                  <div
                    ref={waveformRef}
                    onPointerDown={handleWaveformPointerDown}
                    onPointerMove={moveCropDrag}
                    onPointerUp={endCropDrag}
                    onPointerCancel={endCropDrag}
                    className="relative flex h-28 cursor-crosshair select-none items-center gap-[2px] overflow-hidden rounded-lg border border-[var(--siq-hairline)] bg-[var(--siq-frame)] px-1"
                    style={{ touchAction: "none" }}
                  >
                    {/* Equalizer bars */}
                    {visiblePeaks.map((p, idx) => {
                      const barSec =
                        visiblePeaks.length > 0
                          ? computedViewStart + ((idx + 0.5) / visiblePeaks.length) * viewSpan
                          : 0;
                      const inside = barSec >= startSec && barSec <= endSec;
                      return (
                        <span
                          key={idx}
                          className={`pointer-events-none relative z-[1] flex-1 rounded-full transition-colors duration-75 ${
                            inside ? "bg-emerald-400" : "bg-zinc-600/45"
                          }`}
                          style={{ height: `${Math.max(10, Math.round(p * 86))}%` }}
                        />
                      );
                    })}

                    {/* Dimmed outside overlays */}
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 z-[2] bg-black/55"
                      style={{ width: `${startPct}%` }}
                    />
                    <div
                      className="pointer-events-none absolute inset-y-0 right-0 z-[2] bg-black/55"
                      style={{ width: `${Math.max(0, 100 - endPct)}%` }}
                    />

                    {/* Draggable crop window + thin outward left/right trim lines */}
                    <div
                      role="group"
                      aria-label="Crop selection window"
                      onPointerDown={(e) => beginCropDrag("move", e)}
                      onPointerMove={moveCropDrag}
                      onPointerUp={endCropDrag}
                      onPointerCancel={endCropDrag}
                      className="absolute inset-y-0 z-[3] cursor-grab border-y border-white/60 bg-white/[0.08] active:cursor-grabbing"
                      style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
                    >
                      {/* Thin left trim line (hit area extends outward so middle stays unobstructed) */}
                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label="Crop start handle"
                        aria-valuemin={0}
                        aria-valuemax={Number(durationSec.toFixed(1))}
                        aria-valuenow={Number(startSec.toFixed(1))}
                        onPointerDown={(e) => beginCropDrag("start", e)}
                        onPointerMove={moveCropDrag}
                        onPointerUp={endCropDrag}
                        onPointerCancel={endCropDrag}
                        className="group absolute inset-y-0 -left-3 flex w-3 cursor-ew-resize justify-end"
                      >
                        <span className="h-full w-[2px] bg-white shadow-[0_0_6px_rgba(255,255,255,0.65)] transition-colors group-hover:bg-emerald-300" />
                      </div>

                      {/* Thin right trim line (hit area extends outward so middle stays unobstructed) */}
                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label="Crop end handle"
                        aria-valuemin={0}
                        aria-valuemax={Number(durationSec.toFixed(1))}
                        aria-valuenow={Number(endSec.toFixed(1))}
                        onPointerDown={(e) => beginCropDrag("end", e)}
                        onPointerMove={moveCropDrag}
                        onPointerUp={endCropDrag}
                        onPointerCancel={endCropDrag}
                        className="group absolute inset-y-0 -right-3 flex w-3 cursor-ew-resize justify-start"
                      >
                        <span className="h-full w-[2px] bg-white shadow-[0_0_6px_rgba(255,255,255,0.65)] transition-colors group-hover:bg-emerald-300" />
                      </div>
                    </div>

                    {/* Live playhead indicator */}
                    {playheadPct !== null && playheadPct >= 0 && playheadPct <= 100 && (
                      <div
                        className="pointer-events-none absolute inset-y-0 z-[4] w-[1.5px] bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,0.9)]"
                        style={{ left: `${playheadPct}%` }}
                      />
                    )}
                  </div>

                  {/* Full-song overview minimap when zoomed in */}
                  {zoom > 1 && durationSec > 0 && (
                    <div
                      ref={minimapRef}
                      onPointerDown={jumpFromMinimap}
                      title="Click anywhere to jump in the song"
                      className="relative h-2 w-full cursor-pointer overflow-hidden rounded-full bg-white/[0.08]"
                    >
                      <div
                        className="pointer-events-none absolute inset-y-0 rounded-full bg-white/20"
                        style={{
                          left: `${(computedViewStart / durationSec) * 100}%`,
                          width: `${Math.max(2, (viewSpan / durationSec) * 100)}%`,
                        }}
                      />
                      <div
                        className="pointer-events-none absolute inset-y-0 rounded-full bg-emerald-400"
                        style={{
                          left: `${fullStartPct}%`,
                          width: `${Math.max(1.5, fullEndPct - fullStartPct)}%`,
                        }}
                      />
                    </div>
                  )}

                  {/* Readouts */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-zinc-400">
                    <span>
                      Start: <b className="text-zinc-200">{formatTime(startSec)}</b>
                    </span>
                    <span className="text-zinc-500">
                      Click anywhere to jump · Drag thin lines to trim
                    </span>
                    <span>
                      End: <b className="text-zinc-200">{formatTime(endSec)}</b>
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-[72px_1fr] gap-3">
            <label className="space-y-1.5">
              <span className="text-[11.5px] font-semibold uppercase tracking-wide text-zinc-400">
                Emoji
              </span>
              <input
                type="text"
                value={emoji}
                maxLength={12}
                onChange={(e) => setEmoji(e.target.value)}
                className="w-full rounded-[var(--siq-r-xs)] border border-white/[0.08] bg-[var(--siq-sunken)] px-2 py-2 text-center text-[18px] outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-[11.5px] font-semibold uppercase tracking-wide text-zinc-400">
                Sound Name
              </span>
              <input
                type="text"
                value={name}
                maxLength={48}
                placeholder="Airhorn, Bruh, Laugh..."
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-[var(--siq-r-xs)] border border-white/[0.08] bg-[var(--siq-sunken)] px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-500"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setEmoji(em)}
                className={`grid size-7 place-items-center rounded-md text-[15px] transition-colors ${
                  emoji === em
                    ? "bg-emerald-500/20 ring-1 ring-emerald-500/60"
                    : "bg-white/[0.04] hover:bg-white/[0.09]"
                }`}
              >
                {em}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide text-zinc-400">
                <Volume2 className="size-3.5" />
                Default Volume
              </span>
              <span className="font-semibold tabular-nums text-emerald-300">{volume}%</span>
            </div>
            <CapsuleSlider
              min={0}
              max={150}
              step={5}
              value={volume}
              aria-label="Default sound volume"
              onChange={setVolume}
              className="w-full"
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-[var(--siq-r-xs)] border border-white/[0.08] bg-[var(--siq-sunken)] px-3 py-2">
            <span className="inline-flex items-center gap-2 text-[12px] text-zinc-300">
              <Keyboard className="size-3.5 text-zinc-400" />
              Hotkey (only you)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRecordingKey((v) => !v)}
                className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                  recordingKey
                    ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500"
                    : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.1]"
                }`}
              >
                {recordingKey
                  ? "Press keys…"
                  : hotkey
                    ? formatComboKeys(hotkey).join(" + ")
                    : "Assign"}
              </button>
              {hotkey && !recordingKey && (
                <button
                  type="button"
                  onClick={() => setHotkey("")}
                  className="rounded-md px-1.5 py-1 text-[11px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-[var(--siq-r-xs)] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[var(--siq-r-xs)] px-3.5 py-2 text-[12.5px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || decoding}
              className="siq-cta rounded-[var(--siq-r-xs)] px-4 py-2 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Saving..." : isEdit ? "Save Changes" : "Upload Sound"}
            </button>
          </div>
        </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    portalRoot
  );
}
