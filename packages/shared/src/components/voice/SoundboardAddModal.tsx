"use client";

import { apiFetch } from "@/lib/client-api";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { ArrowLeft, ChevronLeft, Keyboard, Scissors, Upload, Volume2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatComboKeys, keyboardEventToCombo, setHotkeyRecordingActive } from "@siq/shared/lib/hotkeys";
import {
  decodeSoundForTrim,
  encodeTrimmedWav24k,
  SOUNDBOARD_MAX_DURATION_SEC,
} from "@siq/shared/lib/soundboard-audio";
import type { ServerDetail, SoundboardSoundItem } from "@siq/shared/lib/types";
import { useDialogEscape } from "@siq/shared/lib/use-dialog-escape";
import { usePortalRoot } from "@siq/shared/lib/use-portal-root";

import { SoundWave } from "./SoundWave";
import { EmojiBank } from "../ui/EmojiBank";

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
  const [decoded, setDecoded] = useState<Awaited<ReturnType<typeof decodeSoundForTrim>> | null>(null);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [startSec, endSec] = range;
  const [decoding, setDecoding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);

  useDialogEscape(open && !submitting && !recordingKey, onClose);

  useEffect(() => {
    generation.current++;
    setFile(null);
    setDecoded(null);
    setDecoding(false);
    setSubmitting(false);
    setError(null);
    setRecordingKey(false);
    setName(editingSound?.name ?? "");
    setEmoji(editingSound?.emoji || "🔊");
    setVolume(editingSound?.volume ?? 100);
    setHotkey(initialHotkey);
    setRange([0, (editingSound?.durationMs ?? 0) / 1000]);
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
    if (!chosen || submitting || isEdit) return;
    setError(null);
    // Raw file stays 100% local in memory; only the <=7s cropped clip is ever uploaded.
    if (chosen.size > 100 * 1024 * 1024) {
      setError("Audio file is too large to decode locally (max 100 MB).");
      return;
    }
    const id = ++generation.current;
    setRange([0, 0]);
    setDecoded(null);
    setFile(chosen);
    if (
      !name.trim() ||
      name ===
        file?.name
          .replace(/\.[^.]+$/, "")
          .replace(/[_-]+/g, " ")
          .trim()
          .slice(0, 48)
    ) {
      const base = chosen.name
        .replace(/\.[^.]+$/, "")
        .replace(/[_-]+/g, " ")
        .trim()
        .slice(0, 48);
      if (base) setName(base);
    }

    setDecoding(true);
    try {
      const info = await decodeSoundForTrim(chosen, 10000);
      if (id !== generation.current) return;
      setDecoded(info);
      setRange([0, Math.min(info.durationSec, SOUNDBOARD_MAX_DURATION_SEC)]);
    } catch {
      if (id !== generation.current) return;
      setError("Could not decode that audio file. Try MP3, WAV, OGG, or M4A.");
      setFile(null);
    } finally {
      if (id === generation.current) setDecoding(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || decoding || recordingKey) return;
    const id = generation.current;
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
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          sound?: SoundboardSoundItem;
          error?: string;
        };
        if (!res.ok || !data.sound) {
          throw new Error(data.error || "Failed to update sound.");
        }
        if (generation.current !== id) return;
        onSaved(data.sound, hotkey, true);
        onClose();
        return;
      }

      if (!file || !decoded) {
        setError("Choose an audio file to upload.");
        setSubmitting(false);
        return;
      }

      // Pre-trim, mono 24 kHz downsample, and peak-normalize locally so only the <=7s clip uploads
      const trimmed = await encodeTrimmedWav24k(file, startSec, endSec, decoded.buffer);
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
      if (generation.current !== id) return;
      onSaved(data.sound, hotkey, false);
      onClose();
    } catch (err) {
      if (generation.current !== id) return;
      setError(err instanceof Error ? err.message : "Could not save sound.");
    } finally {
      if (generation.current === id) setSubmitting(false);
    }
  };

  if (!portalRoot) return null;

  const host = portalRoot.querySelector("#soundboard-host") ?? portalRoot;
  const choose = () => fileInputRef.current?.click();
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="sound-editor"
          className="soundPage soundEditor"
          role="dialog"
          aria-label="Sound editor"
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 20 }}
          transition={{ duration: 0.18 }}
        >
          <div className="soundBar">
            <button type="button" aria-label="Back to soundboard" disabled={submitting} onClick={onClose}>
              <ArrowLeft />
            </button>
            <h2>Soundboard</h2>
          </div>
          <div className="soundScroll">
            <form onSubmit={handleSubmit} className="soundPaper">
              <div className="editHead">
                <button type="button" disabled={submitting} onClick={onClose}>
                  <ChevronLeft />
                  All sounds
                </button>
                <small>{server?.name}</small>
              </div>
              {error && <p role="alert">{error}</p>}
              {!isEdit && (
                <>
                  <input
                    hidden
                    ref={fileInputRef}
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm,.flac,.aac"
                    onChange={(e) => {
                      void handleFileChosen(e.target.files?.[0] ?? null);
                      e.target.value = "";
                    }}
                  />
                  {file && decoded ? (
                    <SoundWave
                      decoded={decoded}
                      file={file}
                      range={range}
                      update={setRange}
                      gain={volume}
                      replace={choose}
                    />
                  ) : (
                    <button
                      type="button"
                      className="soundDrop"
                      onClick={choose}
                      disabled={decoding}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleFileChosen(e.dataTransfer.files[0]);
                      }}
                    >
                      <Upload />
                      <b>{decoding ? "Decoding audio…" : "Click or drop an audio file"}</b>
                      <small>Up to 100 MB · Select up to {SOUNDBOARD_MAX_DURATION_SEC} seconds</small>
                    </button>
                  )}
                </>
              )}
              <div className="detailsGrid">
                <section>
                  <label className="entry">
                    Sound name
                    <input
                      dir="auto"
                      value={name}
                      maxLength={48}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <div className="gain">
                    <span>
                      <Volume2 /> Default sound volume <b>{volume}%</b>
                    </span>
                    <CapsuleSlider
                      min={0}
                      max={150}
                      step={5}
                      value={volume}
                      aria-label="Default sound volume"
                      onChange={setVolume}
                    />
                  </div>
                  <div className="keyLine">
                    Hotkey
                    <div className="shortcut">
                      <button
                        type="button"
                        data-recording={recordingKey}
                        onClick={() => setRecordingKey((v) => !v)}
                      >
                        <Keyboard />
                        {recordingKey
                          ? "Press keys…"
                          : hotkey
                            ? formatComboKeys(hotkey).join(" + ")
                            : "Set shortcut"}
                      </button>
                      {hotkey && (
                        <button
                          type="button"
                          aria-label="Clear shortcut"
                          onClick={() => {
                            setHotkey("");
                            setRecordingKey(false);
                          }}
                        >
                          <X />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="resultPad">
                    <input
                      aria-label="Emoji"
                      value={emoji}
                      maxLength={16}
                      onChange={(e) => setEmoji(e.target.value)}
                    />
                    <div>
                      <b>{name || "Untitled"}</b>
                      <small>
                        {(endSec - startSec).toFixed(2)} s{" "}
                        {hotkey && " · " + formatComboKeys(hotkey).join(" + ")}
                      </small>
                    </div>
                    <button
                      type="submit"
                      className="soundPrimary"
                      disabled={
                        submitting || decoding || recordingKey || !name.trim() || (!isEdit && !decoded)
                      }
                    >
                      <Scissors />
                      {submitting ? "Saving…" : isEdit ? "Save changes" : "Save sound"}
                    </button>
                  </div>
                </section>
                <EmojiBank inline value={emoji} set={setEmoji} />
              </div>
            </form>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    host,
  );
}
