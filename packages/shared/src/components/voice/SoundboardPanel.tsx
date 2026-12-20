"use client";

import { mediaUrl } from "@/lib/client-api";
import {
  ChevronDown,
  Clock,
  Headphones,
  Keyboard,
  Pencil,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useConfirm } from "@siq/shared/components/ui/ConfirmDialog";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { type ContextMenuEntry, useContextMenu } from "@siq/shared/components/ui/ContextMenu";
import {
  formatComboKeys,
  keyboardEventToCombo,
  setHotkeyRecordingActive,
} from "@siq/shared/lib/hotkeys";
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

  const left = anchorRect
    ? Math.max(12, Math.min(window.innerWidth - 360, anchorRect.left))
    : 0;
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
    portalRoot
  );
}

interface SoundboardPanelProps {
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [query, setQuery] = useState("");
  const [selectedRail, setSelectedRail] = useState<string>("server");
  const [showVolBar, setShowVolBar] = useState(false);
  const [flashingId, setFlashingId] = useState<string | null>(null);
  const [hotkeyModalSound, setHotkeyModalSound] = useState<SoundboardSoundItem | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [pos, setPos] = useState<{ left: number; bottom: number; width: number; height: number } | null>(null);

  // Strictly scope all sounds to the single active server (no cross-server shared library)
  const serverSounds = useMemo(
    () => (server ? sounds.filter((s) => s.serverId === server.id) : []),
    [sounds, server]
  );

  useLayoutEffect(() => {
    if (!open || !anchorEl) return;
    const update = () => {
      const rect = anchorEl.getBoundingClientRect();
      const width = Math.min(500, window.innerWidth - 20);
      const height = Math.min(460, window.innerHeight - 92);
      const left = Math.max(10, Math.min(window.innerWidth - width - 10, rect.left));
      const bottom = Math.max(12, Math.min(window.innerHeight - height - 10, window.innerHeight - rect.top + 10));
      setPos({ left, bottom, width, height });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [open, anchorEl]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setShowVolBar(false);
      setHotkeyModalSound(null);
      return;
    }
    const timer = window.setTimeout(() => searchRef.current?.focus(), 40);
    const onPointerDown = (e: PointerEvent) => {
      if (hotkeyModalSound) return;
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      if ((target as Element).closest?.("[role='menu'], [role='dialog']")) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !hotkeyModalSound) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, anchorEl, onClose, hotkeyModalSound]);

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
  const filteredAll = useMemo(() => {
    if (!q) return [];
    return serverSounds.filter(
      (s) => s.name.toLowerCase().includes(q) || s.emoji.toLowerCase().includes(q)
    );
  }, [serverSounds, q]);

  const canManageSound = (sound: SoundboardSoundItem): boolean => {
    if (sound.uploadedById === currentUser.id || currentUser.role === "admin") return true;
    if (!server || server.id !== sound.serverId) return false;
    const perms = computeEffectivePermissions({
      userId: currentUser.id,
      ownerId: server.ownerId,
      serverRoles: server.roles,
      assignedRoleIds: server.memberRoleIds[currentUser.id] ?? [],
    });
    return perms.administrator || perms.manageServer;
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

  const scrollToSection = (key: string) => {
    setSelectedRail(key);
    setCollapsed((prev) => ({ ...prev, [key]: false }));
    const el = sectionRefs.current[key];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const toggleSection = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderPad = (sound: SoundboardSoundItem) => {
    const bound = hotkeys[sound.id];
    const isFlashing = flashingId === sound.id;
    return (
      <button
        key={sound.id}
        type="button"
        onClick={() => triggerPad(sound, !inVoice)}
        onContextMenu={(e) => openPadContextMenu(e, sound)}
        title={`${sound.name}${bound ? ` (${bound})` : ""} · Right-click for options`}
        className={`group relative flex h-[44px] items-center justify-center gap-2 rounded-[var(--siq-r-sm)] border px-2.5 text-center transition-colors ${
          isFlashing
            ? "border-emerald-400 bg-emerald-500/20 text-white"
            : "border-white/[0.06] bg-white/[0.045] text-zinc-100 hover:border-white/[0.14] hover:bg-white/[0.09]"
        }`}
      >
        <span className="shrink-0 text-[18px] leading-none">{sound.emoji || "🔊"}</span>
        <span className="min-w-0 truncate text-[12.5px] font-medium">{sound.name}</span>
        {bound && (
          <span className="pointer-events-none absolute right-1 top-1 rounded bg-black/55 px-1 text-[9px] font-semibold uppercase tracking-tight text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100">
            {formatComboKeys(bound).join("+")}
          </span>
        )}
      </button>
    );
  };

  if (!portalRoot) return null;

  return createPortal(
    <AnimatePresence>
      {open && pos && (
        <motion.div
          key="soundboard-panel"
          ref={panelRef}
          initial={{ opacity: 0, y: 10, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.97 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          style={{
            left: pos.left,
            bottom: pos.bottom,
            width: pos.width,
            height: pos.height,
          }}
          className="siq-glass fixed z-[1200] flex flex-col overflow-hidden rounded-[var(--siq-r-md)] border border-[var(--siq-hairline-strong)] bg-[var(--siq-raised)] shadow-[0_24px_64px_rgba(0,0,0,0.65)]"
        >
        {/* Top Search + Speaker Controls */}
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--siq-hairline)] bg-[var(--siq-content)] px-3 py-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--siq-text-3)]" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find the perfect sound"
              className="h-9 w-full rounded-[var(--siq-r-xs)] border border-[var(--siq-hairline)] bg-[var(--siq-sunken)] pl-9 pr-8 text-[13px] text-[var(--siq-text-1)] placeholder:text-[var(--siq-text-3)] outline-none transition-colors focus:border-emerald-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowVolBar((v) => !v)}
            title="Adjust Soundboard Volume (only you)"
            className={`grid size-9 shrink-0 place-items-center rounded-[var(--siq-r-xs)] border transition-colors ${
              showVolBar
                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                : "border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            <SlidersHorizontal className="size-4" />
          </button>

          <button
            type="button"
            onClick={onToggleLocalMute}
            onContextMenu={openSpeakerContextMenu}
            title={
              localMuted
                ? "Unmute Soundboard (only you) · Right-click for volume"
                : "Mute Soundboard (only you) · Right-click for volume"
            }
            className={`grid size-9 shrink-0 place-items-center rounded-[var(--siq-r-xs)] transition-colors ${
              localMuted
                ? "bg-rose-500/15 text-rose-400 hover:bg-rose-500/25"
                : "text-zinc-300 hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            {localMuted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
        </div>

        {/* Optional Local-Only Volume Strip */}
        <AnimatePresence initial={false}>
          {showVolBar && (
            <motion.div
              key="soundboard-vol-bar"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="shrink-0 overflow-hidden"
            >
              <div className="flex items-center gap-3 border-b border-[var(--siq-hairline)] bg-[var(--siq-sunken)] px-3.5 py-2">
                <span className="text-[11.5px] font-medium text-[var(--siq-text-2)]">
                  My Soundboard Volume
                </span>
                <CapsuleSlider
                  min={0}
                  max={100}
                  step={5}
                  value={localMuted ? 0 : localVolume}
                  aria-label="My soundboard volume"
                  onChange={onSetLocalVolume}
                  className="flex-1"
                />
                <span className="w-9 text-right text-[11.5px] font-semibold tabular-nums text-emerald-300">
                  {localMuted ? "0%" : `${localVolume}%`}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Body: Left Rail + Scrollable Sound Grid */}
        <div className="flex min-h-0 flex-1 bg-[var(--siq-content)]">
          {/* Left Icon Rail */}
          <div className="flex w-[50px] shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r border-[var(--siq-hairline)] bg-[var(--siq-sunken)] py-2.5">
            <button
              type="button"
              onClick={() => scrollToSection("top")}
              title="Top Sounds"
              className={`relative grid size-9 place-items-center rounded-[10px] transition-colors ${
                selectedRail === "top"
                  ? "bg-white/[0.12] text-white"
                  : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              }`}
            >
              {selectedRail === "top" && (
                <span className="absolute -left-[7px] h-5 w-[3px] rounded-r-full bg-white" />
              )}
              <Trophy className="size-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => scrollToSection("frequent")}
              title="Frequently Used"
              className={`relative grid size-9 place-items-center rounded-[10px] transition-colors ${
                selectedRail === "frequent"
                  ? "bg-white/[0.12] text-white"
                  : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              }`}
            >
              {selectedRail === "frequent" && (
                <span className="absolute -left-[7px] h-5 w-[3px] rounded-r-full bg-white" />
              )}
              <Clock className="size-[18px]" />
            </button>

            {server && (
              <>
                <span className="my-0.5 h-px w-6 bg-white/[0.08]" />
                <button
                  type="button"
                  onClick={() => scrollToSection("server")}
                  title={server.name}
                  className={`relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-[10px] text-[12px] font-bold transition-colors ${
                    selectedRail === "server"
                      ? "ring-2 ring-emerald-400/80"
                      : "opacity-85 hover:opacity-100"
                  }`}
                  style={
                    server.iconUrl
                      ? undefined
                      : { backgroundColor: server.accentColor || "#27272a", color: "#fff" }
                  }
                >
                  {server.iconUrl ? (
                    <img
                      src={mediaUrl(server.iconUrl)}
                      alt={server.name}
                      className="size-full object-cover"
                    />
                  ) : (
                    server.name.slice(0, 2).toUpperCase()
                  )}
                </button>
              </>
            )}
          </div>

          {/* Right Scrollable Sections */}
          <div ref={scrollRef} className="min-w-0 flex-1 space-y-4 overflow-y-auto p-3.5">
            {!server ? (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center">
                <span className="text-[13.5px] font-semibold text-zinc-200">
                  Server Soundboard Only
                </span>
                <span className="max-w-[260px] text-[12px] text-zinc-500">
                  Join a server voice channel to use or upload sounds for that server.
                </span>
              </div>
            ) : (
              <>
            {!inVoice && (
              <div className="rounded-[var(--siq-r-xs)] border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11.5px] text-zinc-400">
                Not in a voice channel — clicking plays locally for you.
              </div>
            )}

            {q ? (
              <div className="space-y-2.5">
                <div className="text-[11.5px] font-semibold text-zinc-400">
                  {filteredAll.length} match{filteredAll.length === 1 ? "" : "es"} in {server.name}
                </div>
                {filteredAll.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2">{filteredAll.map(renderPad)}</div>
                ) : (
                  <div className="py-10 text-center text-[12.5px] text-zinc-500">
                    No sounds match &ldquo;{query}&rdquo;.
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Top Sounds */}
                {topSounds.length > 0 && (
                  <div
                    ref={(el) => {
                      sectionRefs.current.top = el;
                    }}
                    className="space-y-2"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSection("top")}
                      className="flex items-center gap-1.5 text-[12px] font-semibold text-zinc-300 hover:text-white"
                    >
                      <Trophy className="size-3.5 text-amber-400" />
                      <span>Top Sounds in {server.name}</span>
                      <ChevronDown
                        className={`size-3.5 text-zinc-500 transition-transform ${
                          collapsed.top ? "-rotate-90" : ""
                        }`}
                      />
                    </button>
                    {!collapsed.top && (
                      <div className="grid grid-cols-3 gap-2">{topSounds.map(renderPad)}</div>
                    )}
                  </div>
                )}

                {/* Frequently Used */}
                {frequentSounds.length > 0 && (
                  <div
                    ref={(el) => {
                      sectionRefs.current.frequent = el;
                    }}
                    className="space-y-2"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSection("frequent")}
                      className="flex items-center gap-1.5 text-[12px] font-semibold text-zinc-300 hover:text-white"
                    >
                      <Clock className="size-3.5 text-zinc-400" />
                      <span>Frequently Used</span>
                      <ChevronDown
                        className={`size-3.5 text-zinc-500 transition-transform ${
                          collapsed.frequent ? "-rotate-90" : ""
                        }`}
                      />
                    </button>
                    {!collapsed.frequent && (
                      <div className="grid grid-cols-3 gap-2">
                        {frequentSounds.map(renderPad)}
                      </div>
                    )}
                  </div>
                )}

                {/* Current Server Sounds */}
                <div
                  ref={(el) => {
                    sectionRefs.current.server = el;
                  }}
                  className="space-y-2"
                >
                  <button
                    type="button"
                    onClick={() => toggleSection("server")}
                    className="flex items-center gap-1.5 text-[12px] font-semibold text-zinc-300 hover:text-white"
                  >
                    <span
                      className="grid size-4 shrink-0 place-items-center overflow-hidden rounded-[4px] text-[8px] font-bold text-white"
                      style={
                        server.iconUrl
                          ? undefined
                          : { backgroundColor: server.accentColor || "#3f3f46" }
                      }
                    >
                      {server.iconUrl ? (
                        <img
                          src={mediaUrl(server.iconUrl)}
                          alt=""
                          className="size-full object-cover"
                        />
                      ) : (
                        server.name.slice(0, 1).toUpperCase()
                      )}
                    </span>
                    <span className="truncate">{server.name}</span>
                    <ChevronDown
                      className={`size-3.5 shrink-0 text-zinc-500 transition-transform ${
                        collapsed.server ? "-rotate-90" : ""
                      }`}
                    />
                  </button>

                  {!collapsed.server && (
                    <div className="grid grid-cols-3 gap-2">
                      {serverSounds.map(renderPad)}
                      <button
                        type="button"
                        onClick={onAddClick}
                        className="flex h-[44px] items-center justify-center gap-1.5 rounded-[var(--siq-r-sm)] border border-dashed border-white/[0.14] bg-white/[0.02] px-2.5 text-[12.5px] font-medium text-zinc-400 transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/10 hover:text-emerald-200"
                      >
                        <Plus className="size-3.5" />
                        <span>Add Sound</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
              </>
            )}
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
    portalRoot
  );
}
