"use client";

import { apiFetch } from "@/lib/client-api";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { Keyboard, Play, Square, Upload, Volume2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

  const stopPreviewRef = useRef<(() => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useDialogEscape(open && !recordingKey, onClose);

  useEffect(() => {
    if (!open) {
      stopPreviewRef.current?.();
      stopPreviewRef.current = null;
      setPreviewing(false);
      setRecordingKey(false);
      setHotkeyRecordingActive(false);
      return;
    }
    setError(null);
    setSubmitting(false);
    setRecordingKey(false);
    setPreviewing(false);
    if (editingSound) {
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
      setName("");
      setEmoji("🔊");
      setVolume(100);
      setHotkey("");
      setFile(null);
      setPeaks([]);
      setDurationSec(0);
      setStartSec(0);
      setEndSec(0);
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
    stopPreviewRef.current?.();
    stopPreviewRef.current = null;
    setPreviewing(false);
    setError(null);
    if (!chosen) return;

    if (chosen.size > 5 * 1024 * 1024) {
      setError("Audio file must be smaller than 5 MB.");
      return;
    }
    setFile(chosen);
    if (!name.trim()) {
      const base = chosen.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 48);
      if (base) setName(base);
    }

    setDecoding(true);
    try {
      const info = await decodeSoundForTrim(chosen);
      setDurationSec(info.durationSec);
      setPeaks(info.peaks);
      setStartSec(0);
      setEndSec(Math.min(info.durationSec, SOUNDBOARD_MAX_DURATION_SEC));
    } catch {
      setError("Could not decode that audio file. Try MP3, WAV, or OGG.");
      setFile(null);
      setPeaks([]);
      setDurationSec(0);
    } finally {
      setDecoding(false);
    }
  };

  const handlePreview = async () => {
    if (previewing) {
      stopPreviewRef.current?.();
      stopPreviewRef.current = null;
      setPreviewing(false);
      return;
    }
    if (!file) return;
    setPreviewing(true);
    try {
      const stop = await previewAudioSlice(file, startSec, endSec, volume);
      stopPreviewRef.current = stop;
      const ms = Math.max(150, Math.round((endSec - startSec) * 1000) + 120);
      window.setTimeout(() => {
        if (stopPreviewRef.current === stop) {
          stopPreviewRef.current = null;
          setPreviewing(false);
        }
      }, ms);
    } catch {
      setPreviewing(false);
    }
  };

  const handleStartChange = (nextStart: number) => {
    const clampedStart = Math.max(0, Math.min(Math.max(0, durationSec - 0.2), nextStart));
    setStartSec(clampedStart);
    if (endSec < clampedStart + 0.2) {
      setEndSec(Math.min(durationSec, clampedStart + 0.2));
    } else if (endSec - clampedStart > SOUNDBOARD_MAX_DURATION_SEC) {
      setEndSec(Math.min(durationSec, clampedStart + SOUNDBOARD_MAX_DURATION_SEC));
    }
  };

  const handleEndChange = (nextEnd: number) => {
    const clampedEnd = Math.max(0.2, Math.min(durationSec, nextEnd));
    setEndSec(clampedEnd);
    if (clampedEnd - startSec > SOUNDBOARD_MAX_DURATION_SEC) {
      setStartSec(Math.max(0, clampedEnd - SOUNDBOARD_MAX_DURATION_SEC));
    } else if (clampedEnd < startSec + 0.2) {
      setStartSec(Math.max(0, clampedEnd - 0.2));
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

      // Pre-trim, mono 24 kHz downsample, and peak-normalize on client before server ffmpeg pass
      const trimmed = await encodeTrimmedWav24k(file, startSec, endSec);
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

  if (!open || !portalRoot) return null;

  const selectedDuration = Math.max(0, endSec - startSec);
  const estMp3Kb = Math.max(3, Math.round(selectedDuration * 4)); // 32 kbps = 4 KB/s
  const startPct = durationSec > 0 ? (startSec / durationSec) * 100 : 0;
  const endPct = durationSec > 0 ? (endSec / durationSec) * 100 : 100;

  return createPortal(
    <div
      className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !recordingKey) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? "Edit Sound" : "Add Sound to Server"}
        className="w-full max-w-[440px] rounded-[var(--siq-r-md)] border border-white/[0.1] bg-[var(--siq-raised)] shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-100">
              {isEdit ? "Edit Sound" : "Add Sound"}
            </h2>
            <p className="text-[11.5px] text-zinc-400">
              {isEdit
                ? "Update name, emoji, volume, or your personal hotkey."
                : "Auto-compressed to mono 24 kHz 32 kbps MP3 (max 5s)."}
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
                    MP3, WAV, OGG, M4A · up to 5 MB raw
                  </span>
                </button>
              ) : (
                <div className="space-y-2.5 rounded-[var(--siq-r-sm)] border border-white/[0.08] bg-[var(--siq-sunken)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-medium text-zinc-100">
                        {file.name}
                      </div>
                      <div className="text-[11px] tabular-nums text-zinc-400">
                        {selectedDuration.toFixed(1)}s selected · ~{estMp3Kb} KB MP3
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handlePreview()}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.05] px-2.5 text-[11.5px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.1]"
                      >
                        {previewing ? (
                          <Square className="size-3 fill-current" />
                        ) : (
                          <Play className="size-3 fill-current" />
                        )}
                        {previewing ? "Stop" : "Preview"}
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                      >
                        Replace
                      </button>
                    </div>
                  </div>

                  {/* 48-bar visual waveform with trim selection overlay */}
                  <div className="relative flex h-12 items-center gap-[2px] overflow-hidden rounded-md bg-black/30 px-2">
                    <div
                      className="pointer-events-none absolute inset-y-0 bg-emerald-500/18 border-x border-emerald-400/80"
                      style={{ left: `${startPct}%`, width: `${Math.max(2, endPct - startPct)}%` }}
                    />
                    {peaks.map((p, idx) => {
                      const pct = ((idx + 0.5) / peaks.length) * 100;
                      const inside = pct >= startPct && pct <= endPct;
                      return (
                        <span
                          key={idx}
                          className={`relative z-10 flex-1 rounded-full transition-colors ${
                            inside ? "bg-emerald-400" : "bg-zinc-600/50"
                          }`}
                          style={{ height: `${Math.round(p * 82)}%` }}
                        />
                      );
                    })}
                  </div>

                  {durationSec > 0.25 && (
                    <div className="grid grid-cols-2 gap-3 text-[11px] text-zinc-400">
                      <label className="space-y-1">
                        <span className="flex justify-between tabular-nums">
                          <span>Start</span>
                          <span>{startSec.toFixed(1)}s</span>
                        </span>
                        <CapsuleSlider
                          min={0}
                          max={Math.max(0.1, durationSec - 0.2)}
                          step={0.1}
                          value={startSec}
                          aria-label="Trim start"
                          onChange={handleStartChange}
                          className="w-full"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="flex justify-between tabular-nums">
                          <span>End</span>
                          <span>{endSec.toFixed(1)}s</span>
                        </span>
                        <CapsuleSlider
                          min={0.2}
                          max={durationSec}
                          step={0.1}
                          value={endSec}
                          aria-label="Trim end"
                          onChange={handleEndChange}
                          className="w-full"
                        />
                      </label>
                    </div>
                  )}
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
              className="rounded-[var(--siq-r-xs)] bg-emerald-500 px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Saving..." : isEdit ? "Save Changes" : "Upload Sound"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    portalRoot
  );
}
