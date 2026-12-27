"use client";

import { IdentityImage } from "../ui/IdentityImage";

import {
  ArrowLeft,
  MoreHorizontal,
  Star,
  AudioLines,
  Clock,
  Headphones,
  Keyboard,
  Pencil,
  Play,
  Plus,
  Search,
  Upload,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useConfirm } from "@siq/shared/components/ui/ConfirmDialog";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { type ContextMenuEntry, useContextMenu } from "@siq/shared/components/ui/ContextMenu";
import { formatComboKeys, keyboardEventToCombo, setHotkeyRecordingActive } from "@siq/shared/lib/hotkeys";
import { computeEffectivePermissions } from "@siq/shared/lib/permissions";
import type { SoundboardRecentEntry } from "@siq/shared/lib/preferences";
import type { PublicUser, ServerDetail, SoundboardSoundItem } from "@siq/shared/lib/types";
import { usePortalRoot } from "@siq/shared/lib/use-portal-root";

interface SoundboardHoverBarProps {
  sounds: SoundboardSoundItem[];
  recents: SoundboardRecentEntry[];
  muted: boolean;
  anchorRect: DOMRect | null;
  onPlay: (sound: SoundboardSoundItem) => void;
  onOpenFull: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

export function SoundboardHoverBar({
  sounds,
  recents,
  muted,
  anchorRect,
  onPlay,
  onOpenFull,
  onMouseEnter,
  onMouseLeave,
}: SoundboardHoverBarProps) {
  const portalRoot = usePortalRoot();

  const quickItems = useMemo(() => {
    const byId = new Map(sounds.map((s) => [s.id, s]));
    const picked: SoundboardSoundItem[] = [];
    const seen = new Set<string>();
    for (const entry of recents) {
      const s = byId.get(entry.id);
      if (s && !seen.has(s.id)) {
        picked.push(s);
        seen.add(s.id);
      }
      if (picked.length >= 4) break;
    }
    if (picked.length < 4) {
      const sorted = [...sounds].sort((a, b) => b.playCount - a.playCount);
      for (const s of sorted) {
        if (!seen.has(s.id)) {
          picked.push(s);
          seen.add(s.id);
        }
        if (picked.length >= 4) break;
      }
    }
    return picked;
  }, [sounds, recents]);

  if (!portalRoot) return null;

  const left = anchorRect ? Math.max(12, Math.min(window.innerWidth - 360, anchorRect.left)) : 0;
  const bottom = anchorRect
    ? Math.max(12, Math.min(window.innerHeight - 60, window.innerHeight - anchorRect.top + 8))
    : 0;

  return createPortal(
    <AnimatePresence>
      {anchorRect && quickItems.length > 0 && (
        <motion.div
          key="soundboard-hover-bar"
          initial={{ opacity: 0, y: 6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.97 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          style={{ left, bottom }}
          className="siq-glass fixed z-[1190] flex max-w-[348px] items-center gap-1 rounded-[var(--siq-r-sm)] border border-[var(--siq-hairline-strong)] bg-[var(--siq-raised)] p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.55)]"
        >
          {quickItems.map((sound) => (
            <button
              key={sound.id}
              type="button"
              onClick={() => onPlay(sound)}
              title={sound.name}
              className="inline-flex h-8 max-w-[110px] items-center gap-1.5 rounded-[var(--siq-r-xs)] border border-[var(--siq-hairline)] bg-[var(--siq-sunken)] px-2.5 text-[12px] font-medium text-[var(--siq-text-1)] transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/15"
            >
              <span className="shrink-0 text-[14px] leading-none">{sound.emoji || "🔊"}</span>
              <span className="truncate">{sound.name}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={onOpenFull}
            title={muted ? "Soundboard muted (only you)" : "Open full soundboard"}
            className={`grid size-8 shrink-0 place-items-center rounded-[var(--siq-r-xs)] border border-[var(--siq-hairline)] transition-colors ${
              muted
                ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
                : "bg-[var(--siq-sunken)] text-[var(--siq-text-2)] hover:text-[var(--siq-text-1)]"
            }`}
          >
            {muted ? <VolumeX className="size-3.5" /> : <Plus className="size-3.5" />}
          </button>
        </motion.div>
      )}
    </AnimatePresence>,
    portalRoot,
  );
}

interface SoundboardPanelProps {
  editing: boolean;
  open: boolean;
  anchorEl: HTMLElement | null;
  server: ServerDetail | null;
  currentUser: PublicUser;
  sounds: SoundboardSoundItem[];
  inVoice: boolean;
  localVolume: number;
  localMuted: boolean;
  hotkeys: Record<string, string>;
  recents: SoundboardRecentEntry[];
  onClose: () => void;
  onPlay: (sound: SoundboardSoundItem, localOnly?: boolean) => void;
  onSetLocalVolume: (volumePct: number) => void;
  onToggleLocalMute: () => void;
  onSetHotkey: (soundId: string, combo: string) => void;
  onAddClick: () => void;
  onEditClick: (sound: SoundboardSoundItem) => void;
  onDeleteSound: (sound: SoundboardSoundItem) => Promise<void>;
}

export function SoundboardPanel({
  editing,
  open,
  anchorEl,
  server,
  currentUser,
  sounds,
  inVoice,
  localVolume,
  localMuted,
  hotkeys,
  recents,
  onClose,
  onPlay,
  onSetLocalVolume,
  onToggleLocalMute,
  onSetHotkey,
  onAddClick,
  onEditClick,
  onDeleteSound,
}: SoundboardPanelProps) {
  const portalRoot = usePortalRoot();
  const { openMenu } = useContextMenu();
  const confirm = useConfirm();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("All");
  const [saved, setSaved] = useState<string[]>([]);
  const savedKey = "siq:saved-sounds:" + currentUser.id + ":" + server?.id;
  useEffect(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(savedKey) || "[]");
      setSaved(Array.isArray(ids) ? ids : []);
    } catch {
      setSaved([]);
    }
  }, [savedKey]);
  function toggleSaved(id: string) {
    const next = saved.includes(id) ? saved.filter((v) => v !== id) : [...saved, id];
    setSaved(next);
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
    } catch {
      /* Session only */
    }
  }
  const [flashingId, setFlashingId] = useState<string | null>(null);
  const [hotkeyModalSound, setHotkeyModalSound] = useState<SoundboardSoundItem | null>(null);
  // Strictly scope all sounds to the single active server (no cross-server shared library)
  const serverSounds = useMemo(
    () => (server ? sounds.filter((s) => s.serverId === server.id) : []),
    [sounds, server],
  );

  useEffect(() => {
    if (!open) {
      setQuery("");
      setTab("All");
      setHotkeyModalSound(null);
      return;
    }
    if (editing) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 40);
    const onPointerDown = (e: PointerEvent) => {
      if (hotkeyModalSound) return;
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      if ((target as Element).closest?.("[role='menu'], [role='dialog']")) return;
      closeRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !hotkeyModalSound) {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, editing, anchorEl, hotkeyModalSound]);

  useEffect(() => {
    if (!hotkeyModalSound) {
      setHotkeyRecordingActive(false);
      return;
    }
    setHotkeyRecordingActive(true);
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setHotkeyModalSound(null);
        return;
      }
      const combo = keyboardEventToCombo(e);
      if (combo) {
        onSetHotkey(hotkeyModalSound.id, combo);
        setHotkeyModalSound(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      setHotkeyRecordingActive(false);
    };
  }, [hotkeyModalSound, onSetHotkey]);

  const topSounds = useMemo(() => {
    return [...serverSounds]
      .filter((s) => s.playCount > 0)
      .sort((a, b) => b.playCount - a.playCount)
      .slice(0, 3);
  }, [serverSounds]);

  const frequentSounds = useMemo(() => {
    const byId = new Map(serverSounds.map((s) => [s.id, s]));
    return recents
      .map((r) => ({ entry: r, sound: byId.get(r.id) }))
      .filter((x): x is { entry: SoundboardRecentEntry; sound: SoundboardSoundItem } => Boolean(x.sound))
      .sort((a, b) => b.entry.count - a.entry.count || b.entry.lastAt - a.entry.lastAt)
      .slice(0, 6)
      .map((x) => x.sound);
  }, [serverSounds, recents]);

  const q = query.trim().toLowerCase();
  const recent = [...recents]
    .sort((a, b) => b.lastAt - a.lastAt)
    .flatMap((item) => serverSounds.filter((sound) => sound.id === item.id));
  const groups: Record<string, SoundboardSoundItem[]> = {
    All: serverSounds,
    Recent: recent,
    Saved: serverSounds.filter((sound) => saved.includes(sound.id)),
    Top: topSounds,
    Frequent: frequentSounds,
  };
  const visible = groups[tab].filter(
    (sound) => !q || sound.name.toLowerCase().includes(q) || sound.emoji.includes(q),
  );
  const canManageSound = (sound: SoundboardSoundItem): boolean => {
    if (sound.uploadedById === currentUser.id) return true;
    if (!server || server.id !== sound.serverId) return false;
    const perms = computeEffectivePermissions({
      userId: currentUser.id,
      ownerId: server.ownerId,
      serverRoles: server.roles,
      assignedRoleIds: server.memberRoleIds[currentUser.id] ?? [],
    });
    return perms.manageServer;
  };

  const triggerPad = (sound: SoundboardSoundItem, localOnly = false) => {
    setFlashingId(sound.id);
    window.setTimeout(() => setFlashingId((cur) => (cur === sound.id ? null : cur)), 450);
    onPlay(sound, localOnly);
  };

  const openSpeakerContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const entries: ContextMenuEntry[] = [
      {
        type: "header",
        id: "sb-header",
        label: "Soundboard (Only You)",
      },
      {
        type: "item",
        id: "sb-mute",
        label: localMuted ? "Unmute Soundboard" : "Mute Soundboard",
        icon: localMuted ? <Volume2 /> : <VolumeX />,
        onSelect: onToggleLocalMute,
      },
      {
        type: "slider",
        id: "sb-vol",
        label: "Volume",
        value: localMuted ? 0 : localVolume / 100,
        min: 0,
        max: 1,
        step: 0.05,
        onChange: (val) => onSetLocalVolume(Math.round(val * 100)),
      },
    ];
    openMenu(e, entries);
  };

  const openPadContextMenu = (e: React.MouseEvent, sound: SoundboardSoundItem) => {
    e.preventDefault();
    e.stopPropagation();
    const bound = hotkeys[sound.id] || "";
    const manageable = canManageSound(sound);

    const entries: ContextMenuEntry[] = [
      {
        type: "header",
        id: `hdr-${sound.id}`,
        label: `${sound.emoji} ${sound.name}`,
      },
      {
        type: "item",
        id: `play-${sound.id}`,
        label: inVoice ? "Play in Channel" : "Play (Not in voice)",
        icon: <Play />,
        disabled: !inVoice,
        onSelect: () => triggerPad(sound, false),
      },
      {
        type: "item",
        id: `prev-${sound.id}`,
        label: "Preview (Only You)",
        icon: <Headphones />,
        onSelect: () => triggerPad(sound, true),
      },
      {
        type: "item",
        id: "save",
        icon: <Star />,
        label: saved.includes(sound.id) ? "Remove from saved" : "Save sound",
        onSelect: () => toggleSaved(sound.id),
      },
      { type: "divider", id: `d1-${sound.id}` },
      {
        type: "item",
        id: `hk-${sound.id}`,
        label: bound ? "Change Hotkey" : "Set Hotkey",
        shortcut: bound ? formatComboKeys(bound).join("+") : undefined,
        icon: <Keyboard />,
        onSelect: () => setHotkeyModalSound(sound),
      },
      ...(bound
        ? [
            {
              type: "item" as const,
              id: `hk-clear-${sound.id}`,
              label: "Clear Hotkey",
              icon: <X />,
              onSelect: () => onSetHotkey(sound.id, ""),
            },
          ]
        : []),
      ...(manageable
        ? [
            { type: "divider" as const, id: `d2-${sound.id}` },
            {
              type: "item" as const,
              id: `edit-${sound.id}`,
              label: "Edit Sound",
              icon: <Pencil />,
              onSelect: () => onEditClick(sound),
            },
            {
              type: "item" as const,
              id: `del-${sound.id}`,
              label: "Delete Sound",
              icon: <Trash2 />,
              danger: true,
              onSelect: () => {
                void confirm({
                  title: "Delete sound?",
                  message: `Remove "${sound.name}" from this server for everyone?`,
                  confirmLabel: "Delete",
                  danger: true,
                }).then((ok) => {
                  if (ok) void onDeleteSound(sound);
                });
              },
            },
          ]
        : []),
      { type: "divider", id: `d3-${sound.id}` },
      {
        type: "item",
        id: `sb-mute-${sound.id}`,
        label: localMuted ? "Unmute Soundboard" : "Mute Soundboard (Only You)",
        icon: localMuted ? <Volume2 /> : <VolumeX />,
        onSelect: onToggleLocalMute,
      },
      {
        type: "slider",
        id: `sb-vol-${sound.id}`,
        label: "Soundboard Volume",
        value: localMuted ? 0 : localVolume / 100,
        min: 0,
        max: 1,
        step: 0.05,
        onChange: (val) => onSetLocalVolume(Math.round(val * 100)),
      },
    ];
    openMenu(e, entries);
  };

  if (!portalRoot) return null;
  const host = portalRoot.querySelector("#soundboard-host") ?? portalRoot;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="soundboard-panel"
          className="soundPage"
          ref={panelRef}
          aria-label="Soundboard"
          role="region"
          inert={editing}
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 14 }}
          transition={{ duration: 0.18 }}
        >
          <div className="soundBar">
            <button type="button" aria-label="Close soundboard" onClick={onClose}>
              <ArrowLeft />
            </button>
            <h2>Soundboard</h2>
          </div>
          <div className="soundScroll">
            <div className="soundPaper">
              <div className="soundHead">
                {server?.iconUrl ? <IdentityImage alt={server.name} url={server.iconUrl} className="size-8 rounded-md object-cover" /> : <AudioLines />}
                <div>
                  <h3>{server?.name ?? "Soundboard"}</h3>
                  <small>
                    {inVoice ? "Connected to voice" : "Local playback"} · {serverSounds.length} sounds
                  </small>
                </div>
                <div className="soundVolume" onContextMenu={openSpeakerContextMenu}>
                  <button
                    type="button"
                    aria-label={localMuted ? "Unmute soundboard" : "Mute soundboard"}
                    onClick={onToggleLocalMute}
                  >
                    {localMuted ? <VolumeX /> : <Volume2 />}
                  </button>
                  <CapsuleSlider
                    aria-label="My soundboard volume"
                    min={0}
                    max={100}
                    step={5}
                    value={localMuted ? 0 : localVolume}
                    onChange={onSetLocalVolume}
                  />
                  <small>{localMuted ? 0 : localVolume}%</small>
                </div>
                {server && (
                  <button className="soundPrimary" onClick={onAddClick}>
                    <Upload />
                    Add sound
                  </button>
                )}
              </div>
              <div className="soundTools">
                <div className="soundTabs">
                  {Object.keys(groups).map((key) => (
                    <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
                      {key === "Top" && <Trophy />}
                      {key === "Recent" && <Clock />}
                      {key}
                    </button>
                  ))}
                </div>
                <label className="soundSearch">
                  <Search />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    type="search"
                    placeholder="Find a sound"
                    aria-label="Find a sound"
                  />
                </label>
              </div>
              <div className="soundPads">
                {visible.map((sound) => (
                  <div key={sound.id} className="soundPad" data-playing={flashingId === sound.id}>
                    <button
                      type="button"
                      className="soundPlay"
                      onClick={() => triggerPad(sound, !inVoice)}
                      onContextMenu={(e) => openPadContextMenu(e, sound)}
                      title={sound.name}
                    >
                      <span>{sound.emoji || "🔊"}</span>
                      <b>{sound.name}</b>
                      <small>
                        {hotkeys[sound.id]
                          ? formatComboKeys(hotkeys[sound.id]).join(" + ")
                          : (sound.durationMs / 1000).toFixed(2) + "s"}
                      </small>
                      <Play />
                    </button>
                    <button
                      type="button"
                      aria-label={"Save " + sound.name}
                      aria-pressed={saved.includes(sound.id)}
                      onClick={() => toggleSaved(sound.id)}
                    >
                      <Star />
                    </button>
                    <button
                      type="button"
                      aria-label={"Options for " + sound.name}
                      onClick={(e) => openPadContextMenu(e, sound)}
                    >
                      <MoreHorizontal />
                    </button>
                  </div>
                ))}
                {!visible.length && (
                  <div className="soundEmpty">
                    <AudioLines />
                    <h3>
                      {q
                        ? "No matching sounds"
                        : tab === "All"
                          ? "No sounds yet"
                          : "No " + tab.toLowerCase() + " sounds yet"}
                    </h3>
                    {tab === "All" && !q && server && (
                      <button className="soundPrimary" onClick={onAddClick}>
                        <Plus />
                        Add a sound to {server.name}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
          {/* Inline Hotkey Capture Overlay */}
          {hotkeyModalSound && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/75 p-4">
              <div className="w-full max-w-[300px] space-y-3 rounded-[var(--siq-r-md)] border border-white/[0.12] bg-[var(--siq-raised)] p-4 text-center shadow-[0_18px_40px_rgba(0,0,0,0.65)]">
                <div className="text-[22px]">{hotkeyModalSound.emoji || "🔊"}</div>
                <div className="space-y-1">
                  <div className="text-[13.5px] font-semibold text-zinc-100">
                    Press shortcut for &ldquo;{hotkeyModalSound.name}&rdquo;
                  </div>
                  <div className="text-[11.5px] text-zinc-400">
                    Press any key combination (e.g. Ctrl+Alt+1). Esc to cancel.
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {hotkeys[hotkeyModalSound.id] && (
                    <button
                      type="button"
                      onClick={() => {
                        onSetHotkey(hotkeyModalSound.id, "");
                        setHotkeyModalSound(null);
                      }}
                      className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11.5px] font-medium text-rose-300 hover:bg-rose-500/20"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setHotkeyModalSound(null)}
                    className="rounded-md bg-white/[0.08] px-3 py-1.5 text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.14]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    host,
  );
}
