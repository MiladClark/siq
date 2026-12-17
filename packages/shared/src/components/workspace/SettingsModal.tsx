"use client";

import { apiFetch, ensureSystemNotificationPermission, mediaUrl } from "@/lib/client-api";
import { pwaVoiceSession } from "@siq/shared/lib/pwa-voice";
import {
  ArrowLeftRight,
  Bell,
  Camera,
  Pencil,
  Check,
  HeadphoneOff,
  Headphones,
  ImagePlus,
  KeyRound,
  Keyboard,
  Lock,
  LogOut,
  Mail,
  Mic,
  MicOff,
  Monitor,
  Palette,
  PhoneOff,
  Radio,
  RotateCcw,
  ScreenShare,
  Shield,
  ShieldCheck,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  UserCircle,
  Video,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@siq/shared/components/ui/Avatar";
import { ColorPicker } from "@siq/shared/components/ui/ColorPicker";
import { useConfirm } from "@siq/shared/components/ui/ConfirmDialog";
import { type CropMode, ImageCropModal } from "@siq/shared/components/ui/ImageCropModal";
import { useSystemNotify } from "@siq/shared/components/ui/NotificationCenter";
import { SelectDropdown } from "@siq/shared/components/ui/SelectDropdown";
import { useDialogEscape } from "@siq/shared/lib/use-dialog-escape";
import { useVoice } from "@siq/shared/components/voice/VoiceProvider";
import { LiveMicWaveform } from "@siq/shared/components/workspace/LiveMicWaveform";
import { voiceControls } from "@/lib/voice-controls";
import {
  DEFAULT_APP_HOTKEYS,
  formatComboKeys,
  HOTKEY_DEFINITIONS,
  keyboardEventToCombo,
  setHotkeyRecordingActive,
  type AppHotkeys,
  type HotkeyAction,
} from "@siq/shared/lib/hotkeys";
import type { NoiseCancellationMode } from "@siq/shared/lib/noise-processor";
import { NOISE_ENGINE_NAME, NOISE_ENGINES } from "@siq/shared/lib/noise-engines";
import {
  APP_FONT_PRESETS,
  APP_THEME_PRESETS,
  CUSTOM_ACCENT_SWATCHES,
  CUSTOM_DARK_BG_SWATCHES,
  CUSTOM_GRADIENT_PRESETS_DARK,
  CUSTOM_GRADIENT_PRESETS_LIGHT,
  CUSTOM_LIGHT_BG_SWATCHES,
  DEFAULT_APP_THEME,
  type AppPreferences,
  clearLocalWorkspaceData,
  type MessageDensity,
  type TextScale,
  type VoiceQualityProfile,
} from "@siq/shared/lib/preferences";
import {
  SIQ_DSP_PRESETS,
  type SiqAiEngine,
  type SiqHighPassHz,
  type SiqVoiceTone,
} from "@siq/shared/lib/siq-audio-worklet";
import { getSoundPrefs, playSound, setSoundPrefs } from "@siq/shared/lib/sounds";
import { AVATAR_PALETTE, type PrivateUser } from "@siq/shared/lib/types";

export type SettingsTab =
  | "account"
  | "voice"
  | "keybinds"
  | "notifications"
  | "privacy"
  | "appearance"
  /** Only shown when the host passes `desktopSettings` (the Windows app) */
  | "desktop";

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  user: PrivateUser;
  blobReady: boolean;
  appPrefs: AppPreferences;
  desktopSettings?: ReactNode;
  onUpdatePrefs: (patch: Partial<AppPreferences>) => void;
  onResetPrefs: () => void;
  onClose: () => void;
  onUserUpdated: (user: PrivateUser) => void;
  onSignOut: () => void;
}

const SIQ_AI_ENGINE_OPTIONS: Array<{
  id: SiqAiEngine;
  label: string;
  spec: string;
  tech: string;
  desc: string;
}> = [
  {
    id: "ultra",
    label: "Ultra",
    spec: "~70 ms",
    tech: "DeepFilterNet3 · full-band 48 kHz",
    desc: "Cleanest voice · uses more CPU",
  },
  {
    id: "fast",
    label: "Fast",
    spec: "~35 ms",
    tech: "GTCRN · 16 kHz voice band",
    desc: "Lighter on CPU",
  },
  {
    id: "pure",
    label: "Low latency",
    spec: "~27 ms",
    tech: "Spectral DSP (MCRA + Wiener), no AI model",
    desc: "Shortest delay · no AI model",
  },
];

const NOISE_MODE_LABEL: Record<NoiseCancellationMode, string> = NOISE_ENGINE_NAME;

function nativeDf3AttenLabel(pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  if (clamped <= 0) return "0 dB";
  if (clamped >= 88) return "Full (-100 dB)";
  const db = Math.round(8 + 78 * Math.pow(clamped / 100, 1.35));
  return `-${db} dB`;
}

function farFieldLabel(pct: number): string {
  if (pct <= 0) return "Off";
  if (pct <= 40) return `Light · ${pct}%`;
  if (pct <= 70) return `Balanced · ${pct}%`;
  if (pct <= 90) return `Strong · ${pct}%`;
  return `Strict · ${pct}%`;
}

const FAR_FIELD_PRESETS: Array<{ label: string; value: number }> = [
  { label: "Off", value: 0 },
  { label: "Light", value: 35 },
  { label: "Balanced", value: 65 },
  { label: "Strict", value: 85 },
];

const SIQ_ENGINE_LABEL: Record<SiqAiEngine, string> = {
  ultra: "Ultra",
  fast: "Fast",
  pure: "Low latency",
};

const VOICE_QUALITY_PROFILES: Array<{
  id: VoiceQualityProfile;
  title: string;
  bitrate: string;
  desc: string;
}> = [
  {
    id: "low-bandwidth",
    title: "Low-Ping",
    bitrate: "32 kbps",
    desc: "Minimal jitter for constrained or high-ping routes",
  },
  {
    id: "balanced",
    title: "Studio Voice",
    bitrate: "64 kbps",
    desc: "Recommended clarity + packet-loss recovery",
  },
  {
    id: "studio",
    title: "High-Fidelity",
    bitrate: "96 kbps",
    desc: "Full-band studio voice & music (DTX off)",
  },
];

const SIQ_TONE_OPTIONS: Array<{ id: SiqVoiceTone; label: string }> = [
  { id: "natural", label: "Natural" },
  { id: "clarity", label: "Studio Clarity" },
  { id: "warm", label: "Broadcast Warm" },
  { id: "crisp", label: "Crisp Comms" },
];

const SIQ_HPF_OPTIONS: Array<{ hz: SiqHighPassHz; label: string }> = [
  { hz: 0, label: "Off" },
  { hz: 80, label: "80 Hz" },
  { hz: 120, label: "120 Hz" },
];

function formatGainDb(pct: number): string {
  if (pct <= 0) return "-∞ dB";
  const db = 20 * Math.log10(pct / 100);
  const rounded = Math.round(db * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)} dB`;
}

function formatKeybindCode(code: string): string {
  if (!code) return "Unbound";
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  const map: Record<string, string> = {
    AltLeft: "Left Alt",
    AltRight: "Right Alt",
    ControlLeft: "Left Ctrl",
    ControlRight: "Right Ctrl",
    ShiftLeft: "Left Shift",
    ShiftRight: "Right Shift",
    Backquote: "` (Tilde)",
    CapsLock: "Caps Lock",
    Space: "Space",
    Tab: "Tab",
  };
  return map[code] ?? code;
}

// --- SIQ Nocturne visual vocabulary (presentation only) ---------------------
// One family for every control in Settings: fills, never outlines or glows.
// Radii nest: card 12 (padding 16) → option 10 → control 8 → pill inside a 2px track 6.
const CARD = "rounded-[var(--siq-r-lg)] bg-white/[0.03]";
const SUBCARD = "rounded-[var(--siq-r-md)] bg-black/20";
const FIELD =
  "block w-full min-h-9 rounded-[var(--siq-r-sm)] bg-white/[0.05] px-3 py-2 text-[13px] leading-5 text-zinc-100 placeholder:text-zinc-500 transition-colors duration-150 hover:bg-white/[0.07] focus:bg-white/[0.08] focus:outline-none";
const LABEL = "block text-[12px] font-medium text-zinc-400";
const OPTION = "rounded-[var(--siq-r-md)] text-left transition-colors duration-150";
const OPTION_ON = "bg-white/[0.09] text-zinc-50";
const OPTION_OFF = "bg-white/[0.035] hover:bg-white/[0.06]";
const CHIP = "rounded-[var(--siq-r-sm)] transition-colors duration-150";
const CHIP_ON = "bg-white/[0.1] text-zinc-50";
const CHIP_OFF = "bg-white/[0.035] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200";
const GHOST_BUTTON =
  "siq-press inline-flex items-center gap-1.5 rounded-[var(--siq-r-sm)] bg-white/[0.06] font-medium text-zinc-200 hover:bg-white/[0.1] hover:text-zinc-50 disabled:opacity-50";
const SECTION_ICON = "flex size-5 shrink-0 items-center justify-center text-zinc-400";
const SECTION_TITLE = "text-[13px] font-semibold text-zinc-100";
const VALUE_CHIP = "rounded-[var(--siq-r-xs)] bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-200";
const SEGMENT_TRACK = "inline-flex rounded-[var(--siq-r-sm)] bg-black/30 p-0.5";
const SEGMENT_PILL = "absolute inset-0 -z-10 rounded-[6px] bg-white/[0.12]";
const SEGMENT_SPRING = { type: "spring", stiffness: 520, damping: 40 } as const;

function togglePillClass(on: boolean) {
  return `siq-press inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${
    on
      ? "bg-emerald-500/15 text-emerald-300 shadow-[inset_0_0_0_1px_rgb(var(--siq-accent-rgb)/0.4),0_0_18px_-6px_rgb(var(--siq-accent-rgb)/0.8)]"
      : "bg-white/[0.05] text-zinc-400 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)] hover:text-zinc-200"
  }`;
}

function StateDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`h-1.5 w-1.5 rounded-full transition-[background-color,box-shadow] duration-200 ${
        on ? "bg-emerald-400 shadow-[0_0_8px_rgb(var(--siq-accent-rgb)/0.9)]" : "bg-zinc-600"
      }`}
    />
  );
}

function staggerIn(index: number) {
  return {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: {
      delay: 0.04 + Math.min(index, 10) * 0.035,
      type: "spring" as const,
      stiffness: 420,
      damping: 32,
    },
  };
}

function StudioSlider({
  label,
  value,
  min,
  max,
  suffix = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (next: number) => void;
}) {
  const clamped = Math.max(min, Math.min(max, Math.round(value)));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  function updateFromClientX(el: HTMLDivElement, clientX: number) {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onChange(Math.round(min + ratio * (max - min)));
  }

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 2;
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          onChange(Math.max(min, clamped - step));
        } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          onChange(Math.min(max, clamped + step));
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        updateFromClientX(e.currentTarget, e.clientX);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          updateFromClientX(e.currentTarget, e.clientX);
        }
      }}
      className="relative flex h-6 w-full cursor-pointer touch-none items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
    >
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--siq-fill-3)]">
        <div
          className="h-full rounded-full bg-emerald-500 transition-[width] duration-75"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span
        aria-hidden="true"
        style={{ left: `${pct}%` }}
        className="siq-keep-border pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-500 bg-white shadow-[0_1px_5px_rgba(0,0,0,0.55)]"
      />
      <span className="sr-only">
        {clamped}
        {suffix}
      </span>
    </div>
  );
}

export function SettingsModal({
  open,
  initialTab = "account",
  user,
  blobReady,
  appPrefs,
  desktopSettings,
  onUpdatePrefs,
  onResetPrefs,
  onClose,
  onUserUpdated,
  onSignOut,
}: SettingsModalProps) {
  const voice = useVoice();
  const notify = useSystemNotify();
  const confirm = useConfirm();
  const themePreset = APP_THEME_PRESETS.find((preset) => preset.id === appPrefs.theme)
    ?? APP_THEME_PRESETS.find((preset) => preset.id === DEFAULT_APP_THEME);
  const [customPickerSlot, setCustomPickerSlot] = useState<"bgStart" | "bgEnd" | "accent" | null>(null);

  const [tab, setTab] = useState<SettingsTab>(initialTab);

  // Account state
  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email ?? "");
  const [bio, setBio] = useState(user.bio ?? "");
  const [customActivity, setCustomActivity] = useState(user.customActivity ?? "");
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl);
  const [bannerUrl, setBannerUrl] = useState<string | null>(user.bannerUrl);
  const [uploadingMedia, setUploadingMedia] = useState<CropMode | null>(null);
  const [cropRequest, setCropRequest] = useState<{ file: File; mode: CropMode } | null>(
    null
  );
  const [savingAccount, setSavingAccount] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);

  const setAccountMsg = useCallback(
    (msg: { type: "ok" | "err"; text: string } | null) => {
      if (!msg) return;
      notify({
        kind: msg.type === "err" ? "error" : "success",
        title: msg.type === "err" ? "Profile Error" : "Profile Updated",
        message: msg.text,
        source: "Settings",
      });
    },
    [notify]
  );

  const setPasswordMsg = useCallback(
    (msg: { type: "ok" | "err"; text: string } | null) => {
      if (!msg) return;
      notify({
        kind: msg.type === "err" ? "error" : "success",
        title: msg.type === "err" ? "Password Error" : "Password Updated",
        message: msg.text,
        source: "Settings",
      });
    },
    [notify]
  );

  // Sound prefs
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [systemNoticeBlocked, setSystemNoticeBlocked] = useState(false);
  const [soundVolume, setSoundVolume] = useState(0.45);
  const [recordingPtt, setRecordingPtt] = useState(false);

  useEffect(() => {
    if (!recordingPtt) {
      delete document.body.dataset.siqRecordingPtt;
      return;
    }
    document.body.dataset.siqRecordingPtt = "true";
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        setRecordingPtt(false);
        return;
      }
      void voice.updateVoiceAudio({ pttKey: e.code });
      setRecordingPtt(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      delete document.body.dataset.siqRecordingPtt;
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [recordingPtt, voice]);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const accountDraftRef = useRef<{ userId: string; initialTab: SettingsTab } | null>(null);

  // Keybind recorder state
  const [recordingHotkey, setRecordingHotkey] = useState<HotkeyAction | null>(null);
  const [hotkeyFailedIds, setHotkeyFailedIds] = useState<string[]>([]);

  useEffect(() => {
    setHotkeyRecordingActive(recordingHotkey !== null);
    if (recordingHotkey !== null) {
      // Temporarily release OS global shortcuts while recording so the user can re-bind existing combos
      void voiceControls?.syncHotkeys?.({
        toggleMute: "",
        toggleDeafen: "",
        toggleCamera: "",
        toggleScreenShare: "",
        disconnectVoice: "",
      });
    } else if (voiceControls?.syncHotkeys) {
      void voiceControls.syncHotkeys(appPrefs.hotkeys).then((res) => {
        setHotkeyFailedIds(res.failed ?? []);
      });
    }
    return () => {
      setHotkeyRecordingActive(false);
    };
  }, [recordingHotkey, appPrefs.hotkeys]);

  useEffect(() => {
    if (!recordingHotkey) return;
    const action = recordingHotkey;
    function onKeyDown(e: KeyboardEvent) {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setRecordingHotkey(null);
        return;
      }
      const combo = keyboardEventToCombo(e);
      if (!combo) return;
      const next: AppHotkeys = { ...appPrefs.hotkeys };
      // Clear any duplicate binding on another action so every hotkey stays unique
      for (const def of HOTKEY_DEFINITIONS) {
        if (def.id !== action && next[def.id].toLowerCase() === combo.toLowerCase()) {
          next[def.id] = "";
        }
      }
      next[action] = combo;
      onUpdatePrefs({ hotkeys: next });
      setRecordingHotkey(null);
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingHotkey, appPrefs.hotkeys, onUpdatePrefs]);

  useEffect(() => {
    if (!open) {
      accountDraftRef.current = null;
      setCropRequest(null);
      setRecordingPtt(false);
      setRecordingHotkey(null);
      return;
    }
    if (
      accountDraftRef.current?.userId === user.id &&
      accountDraftRef.current.initialTab === initialTab
    ) {
      return;
    }
    accountDraftRef.current = { userId: user.id, initialTab };
    setTab(initialTab);
    setDisplayName(user.displayName);
    setEmail(user.email ?? "");
    setBio(user.bio ?? "");
    setCustomActivity(user.customActivity ?? "");
    setAvatarColor(user.avatarColor);
    setAvatarUrl(user.avatarUrl);
    setBannerUrl(user.bannerUrl);
    setAccountMsg(null);
    setPasswordMsg(null);
    setCurrentPassword("");
    setNewPassword("");
    const sp = getSoundPrefs();
    setSoundEnabled(sp.enabled);
    setSoundVolume(sp.volume);
    void voice.refreshDevices();
  }, [open, initialTab, user, voice.refreshDevices]);

  // Escape closes only the topmost layer: the image cropper first, then the modal.
  // Nested dialogs that register themselves (confirm, dropdowns) consume Escape first.
  useDialogEscape(open && !recordingHotkey, () => {
    if (cropRequest) setCropRequest(null);
    else onClose();
  });

  async function handleLogOut() {
    const ok = await confirm({
      title: "Log out of siqord?",
      message: "You'll leave any voice channel you're in and need to sign in again on this device.",
      confirmLabel: "Log Out",
      danger: true,
    });
    if (!ok) return;
    onClose();
    onSignOut();
  }

  async function handleResetLocalPrefs() {
    const ok = await confirm({
      title: "Reset local preferences?",
      message:
        "This clears per-user volumes, sound settings and appearance choices saved on this device. Your account and messages aren't affected.",
      confirmLabel: "Reset",
      danger: true,
    });
    if (!ok) return;
    clearLocalWorkspaceData();
    onResetPrefs();
    notify({
      kind: "info",
      title: "Preferences Reset",
      message: "Local preferences and user volumes were restored to defaults.",
      source: "Settings",
    });
  }

  // Why the photo / banner upload buttons are disabled, so they never look broken.
  const uploadBlockedReason = !blobReady
    ? "Photo and banner uploads aren't available on this server yet."
    : uploadingMedia !== null
      ? "Wait for the current upload to finish."
      : savingAccount
        ? "Wait for your profile to finish saving."
        : null;

  function handlePickImage(file: File, mode: CropMode) {
    if (!file.type.startsWith("image/")) {
      setAccountMsg({ type: "err", text: "Please select an image file." });
      return;
    }
    setAccountMsg(null);
    setCropRequest({ file, mode });
  }

  async function persistProfileMedia(mode: CropMode, url: string | null) {
    const patch = mode === "avatar" ? { avatarUrl: url } : { bannerUrl: url };
    const response = await apiFetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await response.json();
    if (!response.ok || !data.user) {
      throw new Error(data.error ?? "Could not save the profile image.");
    }

    const updated: PrivateUser = data.user;
    if (mode === "avatar") setAvatarUrl(updated.avatarUrl);
    else setBannerUrl(updated.bannerUrl);
    onUserUpdated(updated);
  }

  async function handleCroppedImage(mode: CropMode, file: File) {
    setCropRequest(null);
    if (uploadingMedia || savingAccount) return;
    setUploadingMedia(mode);
    setAccountMsg(null);

    const setMediaUrl = mode === "avatar" ? setAvatarUrl : setBannerUrl;
    const previousUrl = mode === "avatar" ? avatarUrl : bannerUrl;
    const previewUrl = URL.createObjectURL(file);
    setMediaUrl(previewUrl);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await apiFetch("/api/upload", { method: "POST", body: formData });
      const data = await response.json();
      if (!response.ok || !data.attachment?.url) {
        throw new Error(data.error ?? "Upload failed.");
      }

      await persistProfileMedia(mode, data.attachment.url);
      setAccountMsg({
        type: "ok",
        text: mode === "avatar" ? "Profile photo updated." : "Banner updated.",
      });
    } catch (error) {
      setMediaUrl((current) => current === previewUrl ? previousUrl : current);
      setAccountMsg({
        type: "err",
        text: error instanceof Error ? error.message : "Network error uploading image.",
      });
    } finally {
      URL.revokeObjectURL(previewUrl);
      setUploadingMedia(null);
    }
  }

  async function handleRemoveMedia(mode: CropMode) {
    if (uploadingMedia || savingAccount) return;
    setUploadingMedia(mode);
    try {
      await persistProfileMedia(mode, null);
    } catch (error) {
      setAccountMsg({
        type: "err",
        text: error instanceof Error ? error.message : "Could not remove the profile image.",
      });
    } finally {
      setUploadingMedia(null);
    }
  }

  async function handleSaveAccount(e: FormEvent) {
    e.preventDefault();
    if (savingAccount || uploadingMedia) return;
    setSavingAccount(true);
    setAccountMsg(null);
    try {
      const body: Record<string, unknown> = {
        displayName,
        avatarColor,
        bio: bio.trim() || null,
        customActivity: customActivity.trim() || null,
      };
      if (avatarUrl === null || !avatarUrl.startsWith("blob:")) {
        body.avatarUrl = avatarUrl;
      }
      if (bannerUrl === null || !bannerUrl.startsWith("blob:")) {
        body.bannerUrl = bannerUrl;
      }
      if (email.trim()) body.email = email.trim();

      const res = await apiFetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setAccountMsg({ type: "err", text: data.error ?? "Failed to update profile." });
      } else {
        onUserUpdated(data.user);
        setAccountMsg({ type: "ok", text: "Profile saved." });
      }
    } catch {
      setAccountMsg({ type: "err", text: "Network error while saving profile." });
    } finally {
      setSavingAccount(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setChangingPassword(true);
    setPasswordMsg(null);
    try {
      const res = await apiFetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPasswordMsg({ type: "err", text: data.error ?? "Could not change password." });
      } else {
        if (user.hasPassword === false) onUserUpdated({ ...user, hasPassword: true });
        setCurrentPassword("");
        setNewPassword("");
        setPasswordMsg({ type: "ok", text: "Password updated successfully." });
      }
    } catch {
      setPasswordMsg({ type: "err", text: "Network error updating password." });
    } finally {
      setChangingPassword(false);
    }
  }

  const navGroups: Array<{
    title: string;
    items: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }>;
  }> = [
    {
      title: "User Settings",
      items: [
        { id: "account", label: "My Account", icon: <UserCircle className="h-4 w-4" /> },
        { id: "privacy", label: "Data & Privacy", icon: <Shield className="h-4 w-4" /> },
      ],
    },
    {
      title: "App Settings",
      items: [
        { id: "voice", label: "Voice & Video", icon: <Headphones className="h-4 w-4" /> },
        { id: "keybinds", label: "Keybinds", icon: <Keyboard className="h-4 w-4" /> },
        {
          id: "notifications",
          label: "Notifications & Audio",
          icon: <Bell className="h-4 w-4" />,
        },
        { id: "appearance", label: "Appearance", icon: <Palette className="h-4 w-4" /> },
        ...(desktopSettings
          ? [{ id: "desktop" as const, label: "Desktop App", icon: <Monitor className="h-4 w-4" /> }]
          : []),
      ],
    },
  ];
  // "desktop" only exists when the host provides desktop settings.
  const shownTab: SettingsTab = tab === "desktop" && !desktopSettings ? "appearance" : tab;
  const shownTabItem = navGroups.flatMap((group) => group.items).find((item) => item.id === shownTab);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="siq-backdrop fixed inset-0 z-[70] flex items-center justify-center md:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Application settings"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="siq-settings-dialog siq-glass siq-edge-light relative flex h-full w-full max-w-4xl flex-col overflow-hidden md:h-[min(84dvh,700px)] md:flex-row md:rounded-3xl"
          >
            {/* Left Settings Sidebar */}
            <aside className="flex shrink-0 flex-col justify-between border-b border-white/[0.06] bg-black/20 p-3 md:w-[236px] md:border-b-0 md:border-r md:px-4 md:py-5">
              <div>
                {/* Narrow layout: only Close up here; Log Out sits at the end of the content */}
                <div className="mb-2 flex items-center justify-between pl-2 md:hidden">
                  <span className="text-sm font-bold tracking-tight text-zinc-50">Settings</span>
                  <button type="button" onClick={onClose} aria-label="Close settings" className="siq-icon-btn">
                    <X className="size-4" />
                  </button>
                </div>

                <div className="flex gap-1 overflow-x-auto md:block md:space-y-6 md:overflow-visible">
                {navGroups.map((group) => (
                  <div key={group.title} className="shrink-0 space-y-1.5">
                    <p className="siq-section-label !hidden !px-2.5 md:!flex">
                      {group.title}
                    </p>
                    <div className="flex gap-1 md:flex-col md:gap-0.5">
                      {group.items.map((item) => {
                        const active = shownTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setTab(item.id)}
                            data-selected={active}
                            className="siq-nav-item !flex-none whitespace-nowrap !py-2 !text-[13px] font-medium"
                          >
                            {active && (
                              <motion.span
                                layoutId="siq-settings-nav-highlight"
                                className="siq-nav-highlight"
                                transition={{ type: "spring", stiffness: 520, damping: 42 }}
                              />
                            )}
                            <span className="siq-nav-icon">
                              {item.icon}
                            </span>
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                </div>
              </div>

              {/* Bottom Pinned Log Out */}
              <div className="mt-3 hidden border-t border-white/[0.06] pt-3 md:block">
                <button
                  type="button"
                  onClick={() => void handleLogOut()}
                  className="siq-press flex w-full items-center gap-2.5 rounded-[var(--siq-r-sm)] px-2.5 py-2 text-[13px] font-medium text-rose-400 hover:bg-rose-500/10 hover:text-rose-300"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Log Out</span>
                </button>
              </div>
            </aside>

            {/* Right Content Pane */}
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Top Content Header */}
              <div className="hidden h-16 shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] bg-gradient-to-b from-white/[0.03] to-transparent px-7 md:flex">
                <div className="flex min-w-0 items-center gap-3">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={shownTab}
                      initial={{ opacity: 0, scale: 0.6, rotate: -20 }}
                      animate={{ opacity: 1, scale: 1, rotate: 0 }}
                      exit={{ opacity: 0, scale: 0.6, rotate: 20 }}
                      transition={{ type: "spring", stiffness: 520, damping: 30 }}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400/25 to-emerald-500/[0.04] text-emerald-300 ring-1 ring-inset ring-emerald-400/30 shadow-[0_10px_24px_-10px_rgb(var(--siq-accent-rgb)/0.8),inset_0_1px_0_rgb(255_255_255/0.12)]"
                    >
                      {shownTabItem?.icon}
                    </motion.span>
                  </AnimatePresence>
                  <h2 className="truncate text-lg font-bold tracking-tight text-zinc-50">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={shownTab}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                        className="inline-block"
                      >
                        {shownTabItem?.label ?? "Settings"}
                      </motion.span>
                    </AnimatePresence>
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close settings"
                  className="siq-press flex shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs text-zinc-400 hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white"
                >
                  <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide shadow-[inset_0_-1px_0_rgb(0_0_0/0.4)]">ESC</span>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Scrollable Tab Body */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:px-7 md:py-6">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={shownTab}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="mx-auto max-w-xl space-y-7"
                  >
                    {/* ACCOUNT TAB */}
                    {shownTab === "account" && (
                      <>
                        <form onSubmit={handleSaveAccount} className="space-y-5">
                          {/* Profile Card Preview with Banner + Avatar Croppers */}
                          <div className={`${CARD} overflow-hidden`}>
                            <div
                              role="button"
                              tabIndex={uploadBlockedReason ? -1 : 0}
                              aria-label={bannerUrl ? "Change banner" : "Add banner"}
                              aria-disabled={uploadBlockedReason !== null}
                              title={uploadBlockedReason ?? (bannerUrl ? "Change banner" : "Add banner")}
                              onClick={() => {
                                if (!uploadBlockedReason) bannerInputRef.current?.click();
                              }}
                              onKeyDown={(e) => {
                                if ((e.key === "Enter" || e.key === " ") && !uploadBlockedReason) {
                                  e.preventDefault();
                                  bannerInputRef.current?.click();
                                }
                              }}
                              className={`group/banner relative h-32 w-full overflow-hidden ${
                                uploadBlockedReason ? "" : "cursor-pointer"
                              }`}
                              style={
                                !bannerUrl
                                  ? {
                                      background: `radial-gradient(120% 140% at 0% 0%, ${avatarColor}66 0%, transparent 60%), linear-gradient(135deg, ${avatarColor}38 0%, transparent 100%)`,
                                    }
                                  : undefined
                              }
                            >
                              {bannerUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={mediaUrl(bannerUrl)}
                                  alt="Profile banner"
                                  className="h-full w-full object-cover"
                                />
                              )}
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/45 to-transparent"
                              />

                              <input
                                ref={bannerInputRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handlePickImage(f, "banner");
                                  e.target.value = "";
                                }}
                              />

                              {!uploadBlockedReason && (
                                <span
                                  aria-hidden="true"
                                  className={`pointer-events-none absolute inset-0 grid place-items-center bg-black/35 transition-opacity duration-150 ${
                                    uploadingMedia === "banner" ? "opacity-100" : "opacity-0 group-hover/banner:opacity-100"
                                  }`}
                                >
                                  <span className="siq-glass-thin inline-flex h-8 items-center gap-2 rounded-[var(--siq-r-sm)] px-3 text-[12px] font-medium text-zinc-50">
                                    <ImagePlus className="size-4" />
                                    {uploadingMedia === "banner" ? "Saving…" : bannerUrl ? "Change banner" : "Add banner"}
                                  </span>
                                </span>
                              )}
                              {bannerUrl && (
                                <button
                                  type="button"
                                  disabled={uploadingMedia !== null || savingAccount}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleRemoveMedia("banner");
                                  }}
                                  title="Remove banner"
                                  aria-label="Remove banner"
                                  className="siq-glass-thin absolute right-2.5 top-2.5 grid size-8 place-items-center rounded-[var(--siq-r-sm)] text-zinc-200 opacity-0 transition-opacity duration-150 hover:text-rose-300 focus-visible:opacity-100 group-hover/banner:opacity-100"
                                >
                                  <Trash2 className="size-4" />
                                </button>
                              )}
                            </div>

                            <div className="flex flex-wrap items-end justify-between gap-4 px-4 pb-4">
                              <div className="relative z-10 -mt-8 flex items-end gap-3.5">
                                <button
                                  type="button"
                                  disabled={uploadBlockedReason !== null}
                                  onClick={() => avatarInputRef.current?.click()}
                                  title={uploadBlockedReason ?? "Change photo"}
                                  aria-label="Change photo"
                                  aria-describedby={!blobReady ? "settings-upload-note" : undefined}
                                  className="siq-keep-border group/avatar relative inline-flex rounded-full ring-4 ring-[#17171b] disabled:cursor-not-allowed"
                                >
                                  <Avatar
                                    name={displayName || user.username}
                                    color={avatarColor}
                                    avatarUrl={avatarUrl}
                                    size="xl"
                                    online
                                    ringClassName="ring-[#17171b]"
                                  />
                                  {!uploadBlockedReason && (
                                    <span
                                      aria-hidden="true"
                                      className={`absolute inset-0 grid place-items-center rounded-full bg-black/55 text-white transition-opacity duration-150 ${
                                        uploadingMedia === "avatar" ? "opacity-100" : "opacity-0 group-hover/avatar:opacity-100"
                                      }`}
                                    >
                                      {uploadingMedia === "avatar" ? (
                                        <span className="text-[11px] font-medium">Saving…</span>
                                      ) : (
                                        <Pencil className="size-5" />
                                      )}
                                    </span>
                                  )}
                                </button>
                                <div className="relative z-10 pb-1">
                                  <div className="flex items-center gap-2">
                                    <p
                                      dir="auto"
                                      className="text-base font-bold tracking-tight text-zinc-50 drop-shadow-sm"
                                    >
                                      {displayName || user.username}
                                    </p>
                                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold capitalize text-emerald-300 ring-1 ring-inset ring-emerald-500/30">
                                      {user.role}
                                    </span>
                                  </div>
                                  <p className="text-xs font-medium text-zinc-400 drop-shadow-sm">
                                    @{user.username}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <input
                                  ref={avatarInputRef}
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handlePickImage(f, "avatar");
                                    e.target.value = "";
                                  }}
                                />
                                {avatarUrl && (
                                  <button
                                    type="button"
                                    disabled={uploadingMedia !== null || savingAccount}
                                    onClick={() => void handleRemoveMedia("avatar")}
                                    title="Remove photo"
                                    className="siq-btn siq-btn-sm siq-btn-ghost hover:!text-rose-300"
                                  >
                                    <Trash2 className="size-4" />
                                    Remove photo
                                  </button>
                                )}
                              </div>
                            </div>
                            {!blobReady && (
                              <p
                                id="settings-upload-note"
                                className="border-t border-white/[0.06] px-4 py-2.5 text-[11px] leading-relaxed text-zinc-400"
                              >
                                Photo and banner uploads aren&apos;t available on this server yet. You can still
                                pick an accent color below.
                              </p>
                            )}
                          </div>

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                              <label
                                htmlFor="settings-display-name"
                                className={LABEL}
                              >
                                Display name
                              </label>
                              <input
                                id="settings-display-name"
                                type="text"
                                dir="auto"
                                required
                                maxLength={40}
                                value={displayName}
                                onChange={(e) => setDisplayName(e.target.value)}
                                className={FIELD}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label
                                htmlFor="settings-email"
                                className="flex items-center justify-between text-xs font-semibold text-zinc-300"
                              >
                                <span>Email address</span>
                                <span className="inline-flex items-center gap-1 text-[10px] font-normal text-zinc-500">
                                  <Lock className="h-2.5 w-2.5" /> Private
                                </span>
                              </label>
                              <div className="relative">
                                <Mail className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                                <input
                                  id="settings-email"
                                  type="email"
                                  value={email}
                                  onChange={(e) => setEmail(e.target.value.toLowerCase())}
                                  placeholder="you@example.com"
                                  className={`${FIELD} !pl-9`}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label
                              htmlFor="settings-activity"
                              className={LABEL}
                            >
                              Custom activity
                            </label>
                            <input
                              id="settings-activity"
                              type="text"
                              dir="auto"
                              maxLength={120}
                              value={customActivity}
                              onChange={(e) => setCustomActivity(e.target.value)}
                              placeholder="Playing Valorant, Listening to Lo-fi..."
                              className={FIELD}
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label
                              htmlFor="settings-bio"
                              className="flex items-center justify-between text-xs font-semibold text-zinc-300"
                            >
                              <span>About me (Bio)</span>
                              <span className="text-[10px] font-normal tabular-nums text-zinc-500">
                                {bio.length}/220
                              </span>
                            </label>
                            <textarea
                              id="settings-bio"
                              rows={4}
                              dir="auto"
                              maxLength={220}
                              value={bio}
                              onChange={(e) => setBio(e.target.value)}
                              placeholder="Tell your friends a bit about yourself..."
                              className={`${FIELD} min-h-[104px] resize-none !py-2.5`}
                            />
                          </div>

                          <div className="space-y-2">
                            <span className={LABEL}>
                              Avatar accent color
                            </span>
                            <div className="flex flex-wrap gap-2.5">
                              {AVATAR_PALETTE.map((hex) => {
                                const selected =
                                  avatarColor.toLowerCase() === hex.toLowerCase();
                                return (
                                  <button
                                    key={hex}
                                    type="button"
                                    onClick={() => setAvatarColor(hex)}
                                    className={`flex h-7 w-7 items-center justify-center rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.3)] outline-2 outline-offset-2 transition-[scale,outline-color] duration-200 active:scale-95 ${
                                      selected
                                        ? "scale-110 outline-white"
                                        : "outline-transparent hover:outline-white/40"
                                    }`}
                                    style={{ backgroundColor: hex }}
                                    aria-label={`Avatar color ${hex}`}
                                    aria-pressed={selected}
                                  >
                                    <AnimatePresence initial={false}>
                                      {selected && (
                                        <motion.span
                                          initial={{ opacity: 0, scale: 0.3 }}
                                          animate={{ opacity: 1, scale: 1 }}
                                          exit={{ opacity: 0, scale: 0.3 }}
                                          transition={{ type: "spring", stiffness: 600, damping: 26 }}
                                          className="flex"
                                        >
                                          <Check className="h-3.5 w-3.5 text-zinc-950" />
                                        </motion.span>
                                      )}
                                    </AnimatePresence>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={savingAccount || uploadingMedia !== null}
                              className="siq-cta !rounded-xl px-5 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {savingAccount ? "Saving..." : "Save Profile"}
                            </button>
                          </div>
                        </form>

                        {/* Change Password */}
                        <form
                          onSubmit={handleChangePassword}
                          className={`${CARD} space-y-4 p-4 sm:p-5`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span className={SECTION_ICON}>
                              <KeyRound className="h-3.5 w-3.5" />
                            </span>
                            <h3 className={SECTION_TITLE}>
                              Password &amp; Security
                            </h3>
                          </div>

                          {user.googleLinked && (
                            <p className="text-sm text-zinc-300">
                              Google is connected.{user.hasPassword === false && (desktopSettings
                                ? " To add a password, sign in with Google on the siqord website and open Password & Security."
                                : " You can set a password within 10 minutes of signing in with Google.")}
                            </p>
                          )}
                          {!(desktopSettings && user.hasPassword === false) && <>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {user.hasPassword !== false && <div className="space-y-1.5">
                              <label
                                htmlFor="curr-pass"
                                className="block text-xs font-semibold text-zinc-400"
                              >
                                Current password
                              </label>
                              <input
                                id="curr-pass"
                                type="password"
                                required
                                value={currentPassword}
                                onChange={(e) => setCurrentPassword(e.target.value)}
                                placeholder="••••••••"
                                className={FIELD}
                              />
                            </div>}
                            <div className="space-y-1.5">
                              <label
                                htmlFor="new-pass"
                                className="block text-xs font-semibold text-zinc-400"
                              >
                                New password
                              </label>
                              <input
                                id="new-pass"
                                type="password"
                                required
                                minLength={6}
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                placeholder="At least 6 characters"
                                className={FIELD}
                              />
                            </div>
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={changingPassword}
                              className={`${GHOST_BUTTON} px-4 py-2 text-xs hover:!border-emerald-500/40 hover:!text-emerald-300`}
                            >
                              {changingPassword ? "Updating..." : user.hasPassword === false ? "Set Password" : "Update Password"}
                            </button>
                          </div>
                          </>}
                        </form>
                      </>
                    )}

                    {/* VOICE & VIDEO TAB */}
                    {shownTab === "voice" && (
                      <>
                        {/* Devices & Master Volumes */}
                        <div className="space-y-4">
                          <div className="flex items-center gap-2.5">
                            <span className={SECTION_ICON}>
                              <Headphones className="h-3.5 w-3.5" />
                            </span>
                            <h3 className={SECTION_TITLE}>
                              Audio &amp; Camera Devices
                            </h3>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                              <label htmlFor="s-mic" className={LABEL}>
                                Input Device (Mic)
                              </label>
                              <SelectDropdown
                                id="s-mic"
                                ariaLabel="Input Device (Mic)"
                                value={voice.selectedAudioInput}
                                onChange={(v) => void voice.setAudioInput(v)}
                                icon={<Mic className="h-3.5 w-3.5" />}
                                options={[
                                  { value: "", label: "System Default", badge: "Auto" },
                                  ...voice.devices.audioInputs.map((d) => ({
                                    value: d.deviceId,
                                    label: d.label || `Mic ${d.deviceId.slice(0, 6)}`,
                                  })),
                                ]}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="s-out" className={LABEL}>
                                Output Device (Headset)
                              </label>
                              <SelectDropdown
                                id="s-out"
                                ariaLabel="Output Device (Headset)"
                                value={voice.selectedAudioOutput}
                                onChange={(v) => voice.setAudioOutput(v)}
                                icon={<Headphones className="h-3.5 w-3.5" />}
                                options={[
                                  { value: "", label: "System Default", badge: "Auto" },
                                  ...voice.devices.audioOutputs.map((d) => ({
                                    value: d.deviceId,
                                    label: d.label || `Speaker ${d.deviceId.slice(0, 6)}`,
                                  })),
                                ]}
                              />
                            </div>
                          </div>

                          {/* Input Gain & Master Output Volume */}
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className={`${CARD} space-y-2.5 p-3.5`}>
                              <div className="flex items-center justify-between gap-2">
                                <label htmlFor="s-input-gain" className="text-xs font-semibold text-zinc-200">
                                  Input Volume (Mic Gain)
                                </label>
                                <div className="flex items-center gap-1.5">
                                  <span className={VALUE_CHIP}>
                                    {voice.voiceAudio.inputGainPct}% · {formatGainDb(voice.voiceAudio.inputGainPct)}
                                  </span>
                                  {voice.voiceAudio.inputGainPct !== 100 && (
                                    <button
                                      type="button"
                                      onClick={() => void voice.updateVoiceAudio({ inputGainPct: 100 })}
                                      className="siq-press rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-zinc-400 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.1] hover:text-white"
                                      title="Reset to 100% (0 dB)"
                                    >
                                      0 dB
                                    </button>
                                  )}
                                </div>
                              </div>
                              <input
                                id="s-input-gain"
                                type="range"
                                min={0}
                                max={250}
                                step={5}
                                value={voice.voiceAudio.inputGainPct}
                                onChange={(e) =>
                                  void voice.updateVoiceAudio({ inputGainPct: Number(e.target.value) })
                                }
                                className="h-1.5 w-full cursor-pointer accent-emerald-400 transition-[filter] hover:brightness-110"
                              />
                              <div className="flex justify-between text-[10px] tabular-nums text-zinc-500">
                                <span>0%</span>
                                <span>100% (0 dB)</span>
                                <span>250% (+8 dB)</span>
                              </div>
                            </div>

                            <div className={`${CARD} space-y-2.5 p-3.5`}>
                              <div className="flex items-center justify-between gap-2">
                                <label htmlFor="s-output-vol" className="text-xs font-semibold text-zinc-200">
                                  Output Volume (Master)
                                </label>
                                <div className="flex items-center gap-1.5">
                                  <span className={VALUE_CHIP}>
                                    {voice.voiceAudio.outputVolumePct}%
                                  </span>
                                  {voice.voiceAudio.outputVolumePct !== 100 && (
                                    <button
                                      type="button"
                                      onClick={() => void voice.updateVoiceAudio({ outputVolumePct: 100 })}
                                      className="siq-press rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-zinc-400 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.1] hover:text-white"
                                      title="Reset to 100%"
                                    >
                                      100%
                                    </button>
                                  )}
                                </div>
                              </div>
                              <input
                                id="s-output-vol"
                                type="range"
                                min={0}
                                max={200}
                                step={5}
                                value={voice.voiceAudio.outputVolumePct}
                                onChange={(e) =>
                                  void voice.updateVoiceAudio({ outputVolumePct: Number(e.target.value) })
                                }
                                className="h-1.5 w-full cursor-pointer accent-emerald-400 transition-[filter] hover:brightness-110"
                              />
                              <div className="flex justify-between text-[10px] tabular-nums text-zinc-500">
                                <span>Mute</span>
                                <span>100%</span>
                                <span>200% Boost</span>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label htmlFor="s-cam" className={LABEL}>
                              Camera
                            </label>
                            <SelectDropdown
                              id="s-cam"
                              ariaLabel="Camera"
                              value={voice.selectedVideoInput}
                              onChange={(v) => void voice.setVideoInput(v)}
                              icon={<Camera className="h-3.5 w-3.5" />}
                              options={[
                                { value: "", label: "System Default", badge: "Auto" },
                                ...voice.devices.videoInputs.map((d) => ({
                                  value: d.deviceId,
                                  label: d.label || `Camera ${d.deviceId.slice(0, 6)}`,
                                })),
                              ]}
                            />
                          </div>

                          {/* Live Studio Mic Test + Sidetone */}
                          <LiveMicWaveform
                            deviceId={voice.selectedAudioInput}
                            outputDeviceId={voice.selectedAudioOutput}
                            echoCancellation={voice.echoCancellation}
                            autoGainControl={voice.autoGainControl}
                            noiseMode={voice.noiseMode}
                            inputGainPct={voice.voiceAudio.inputGainPct}
                            siqDsp={voice.voiceAudio.siqDsp}
                          />
                        </div>

                        {/* Noise Cancellation Selector */}
                        <div className="space-y-3.5 border-t border-white/[0.06] pt-6">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span className={SECTION_ICON}><Sparkles className="h-3.5 w-3.5" /></span>
                              <h3 className={SECTION_TITLE}>
                                Noise Cancellation Engine
                              </h3>
                            </div>
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/[0.12] px-2.5 py-0.5 text-[10px] font-bold tracking-wide tabular-nums text-emerald-300 ring-1 ring-inset ring-emerald-500/25">
                              <span aria-hidden="true" className="siq-live-dot !h-1.5 !w-1.5" />
                              Active:{" "}
                              {voice.activeNoiseEngine === "siq"
                                ? `SIQ AI · ${SIQ_ENGINE_LABEL[voice.activeSiqEngine]}${
                                    voice.activeSiqEngine === "ultra" &&
                                    (voice.siqNeuralState === "loading" || voice.siqNeuralState === "priming")
                                      ? " · loading"
                                      : ""
                                  }`
                                : NOISE_MODE_LABEL[voice.activeNoiseEngine]}
                            </span>
                          </div>

                          <div role="radiogroup" aria-label="Noise suppression engine" className="grid grid-cols-1 gap-2 md:grid-cols-2">
                            {(voiceControls?.nativeEngine?.noiseEngines ?? NOISE_ENGINES).map((m, index) => {
                              const selected = voice.noiseMode === m.id;
                              // Krisp is licensed through LiveKit Cloud only — say so instead of
                              // letting it look selectable and silently swapping in SIQ.
                              const unavailable = m.id === "krisp" && !voice.krispAvailable;
                              const running = voice.activeNoiseEngine === m.id;
                              return (
                                <motion.button
                                  key={m.id}
                                  type="button"
                                  role="radio"
                                  {...staggerIn(index)}
                                  disabled={unavailable}
                                  aria-disabled={unavailable}
                                  aria-checked={selected}
                                  title={unavailable ? "Krisp needs a LiveKit Cloud voice server." : m.tech}
                                  onClick={() => {
                                    if (!unavailable) void voice.setNoiseMode(m.id);
                                  }}
                                  className={`relative flex flex-col items-start gap-1 rounded-[var(--siq-r-md)] p-3.5 text-left transition-colors ${
                                    unavailable
                                      ? "cursor-not-allowed bg-white/[0.025] opacity-55"
                                      : selected
                                        ? "bg-white/[0.08] shadow-[inset_0_0_0_1.5px_rgb(var(--siq-accent-rgb)/0.8)]"
                                        : "bg-white/[0.035] hover:bg-white/[0.06]"
                                  }`}
                                >
                                  <div className="flex w-full items-center gap-2">
                                    <span className="text-[13px] font-semibold text-zinc-100">{m.name}</span>
                                    <span className={`siq-chip !h-5 !text-[10.5px] ${m.id === "siq" ? "siq-chip-accent" : ""}`}>
                                      {unavailable ? "Not on this server" : m.badge}
                                    </span>
                                    {selected && (
                                      <Check aria-hidden="true" className="ml-auto size-4 shrink-0 text-emerald-300" />
                                    )}
                                  </div>
                                  <p className="text-[12px] leading-relaxed text-zinc-400">
                                    {unavailable
                                      ? "Krisp is licensed through LiveKit Cloud. This server is self-hosted, so pick SIQ AI or DeepFilterNet 3 for the same kind of AI noise removal."
                                      : m.desc}
                                  </p>
                                  <p className="mt-0.5 font-mono text-[10.5px] text-zinc-500">
                                    {m.tech} · CPU {m.cpu} · ~{m.latencyMs} ms
                                    {selected && !running && voice.activeNoiseEngine
                                      ? ` · running ${NOISE_MODE_LABEL[voice.activeNoiseEngine]}`
                                      : ""}
                                  </p>
                                </motion.button>
                              );
                            })}
                          </div>

                          {/* Distant Voice Rejection (shown for standalone smart-gated engines across web & desktop) */}
                          {(voice.noiseMode === "dfn3" ||
                            voice.noiseMode === "rnnoise-gate" ||
                            voice.noiseMode === "gate") && (
                              <div className={`${SUBCARD} space-y-2.5 p-3.5`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-xs font-semibold text-zinc-200">
                                      Distant Voice Rejection
                                    </p>
                                    <p className="text-[10px] text-zinc-500">
                                      Locks onto your close-mic voice level and blocks people talking across the room, TVs, keyboards, and impacts.
                                    </p>
                                  </div>
                                  <span className={VALUE_CHIP}>
                                    {farFieldLabel(voice.voiceAudio.siqDsp.farFieldRejection ?? 65)}
                                  </span>
                                </div>
                                <div className="grid grid-cols-4 gap-1.5">
                                  {FAR_FIELD_PRESETS.map((p) => {
                                    const cur = voice.voiceAudio.siqDsp.farFieldRejection ?? 65;
                                    const active = cur === p.value;
                                    return (
                                      <button
                                        key={p.label}
                                        type="button"
                                        onClick={() => voice.updateSiqDsp({ farFieldRejection: p.value })}
                                        className={`${CHIP} px-2 py-1.5 text-[11px] font-semibold ${active ? CHIP_ON : CHIP_OFF}`}
                                      >
                                        {p.label}
                                      </button>
                                    );
                                  })}
                                </div>
                                <input
                                  id="s-far-field-standalone"
                                  aria-label="Distant Voice Rejection"
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={5}
                                  value={voice.voiceAudio.siqDsp.farFieldRejection ?? 65}
                                  onChange={(e) =>
                                    voice.updateSiqDsp({ farFieldRejection: Number(e.target.value) })
                                  }
                                  className="h-1.5 w-full cursor-pointer accent-emerald-400 transition-[filter] hover:brightness-110"
                                />
                              </div>
                            )}

                          {/* SIQ AI Studio Console */}
                          <AnimatePresence initial={false}>
                          {(voice.noiseMode === "siq" || voice.activeNoiseEngine === "siq") && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                              className="overflow-hidden"
                            >
                            <div className="siq-edge-light relative space-y-4 rounded-2xl border border-emerald-500/20 bg-gradient-to-b from-emerald-500/[0.06] to-black/20 p-4 shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <span className={SECTION_ICON}>
                                    <Sliders className="h-3.5 w-3.5" />
                                  </span>
                                  <span className="text-[13px] font-bold tracking-tight text-zinc-50">
                                    SIQ AI Studio Console
                                  </span>
                                </div>
                                {(() => {
                                  const tiers =
                                    voiceControls?.nativeEngine?.siqAiTiers ?? SIQ_AI_ENGINE_OPTIONS;
                                  const engine =
                                    tiers.find((e) => e.id === voice.voiceAudio.siqDsp.aiEngine) ??
                                    tiers[0];
                                  return (
                                    <span
                                      title={engine.tech}
                                      className="text-[10px] font-medium tabular-nums text-emerald-300/80"
                                    >
                                      {engine.label} · {engine.desc}
                                    </span>
                                  );
                                })()}
                              </div>

                              {/* 3-Tier Neural Core Selector */}
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-semibold text-zinc-300">
                                  Engine
                                </p>
                                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                                  {(voiceControls?.nativeEngine?.siqAiTiers ?? SIQ_AI_ENGINE_OPTIONS).map((eng) => {
                                    const active = voice.voiceAudio.siqDsp.aiEngine === eng.id;
                                    return (
                                      <button
                                        key={eng.id}
                                        type="button"
                                        onClick={() => voice.updateSiqDsp({ aiEngine: eng.id })}
                                        aria-pressed={active}
                                        title={`${eng.label}: ${eng.tech}`}
                                        className={`${CHIP} px-3 py-2.5 text-left ${
                                          active
                                            ? CHIP_ON
                                            : CHIP_OFF
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="text-[11px] font-semibold">
                                            {eng.label}
                                          </span>
                                          <span className="font-mono text-[9px] tabular-nums text-zinc-400">
                                            {eng.spec}
                                          </span>
                                        </div>
                                        <p className="mt-0.5 text-[10px] text-zinc-500">
                                          {eng.desc}
                                        </p>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* 4 Quick Presets */}
                              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                                {SIQ_DSP_PRESETS.map((preset) => {
                                  const isMatch =
                                    voice.voiceAudio.siqDsp.suppressionStrength ===
                                      preset.patch.suppressionStrength &&
                                    voice.voiceAudio.siqDsp.voiceTone === preset.patch.voiceTone &&
                                    voice.voiceAudio.siqDsp.highPassHz === preset.patch.highPassHz;
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() => voice.applySiqPreset(preset.id)}
                                      className={`${CHIP} px-3 py-2.5 text-left ${
                                        isMatch
                                          ? CHIP_ON
                                          : CHIP_OFF
                                      }`}
                                    >
                                      <p className="text-[11px] font-semibold">{preset.label}</p>
                                      <p className="mt-0.5 text-[10px] text-zinc-500">{preset.desc}</p>
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Suppression Strength */}
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-xs">
                                  <label htmlFor="s-siq-sup" className="text-zinc-300">
                                    AI Noise Suppression Strength
                                  </label>
                                  <span className={VALUE_CHIP}>
                                    {voice.voiceAudio.siqDsp.suppressionStrength}%
                                    {voice.voiceAudio.siqDsp.aiEngine === "ultra"
                                      ? ` · ${nativeDf3AttenLabel(voice.voiceAudio.siqDsp.suppressionStrength)}`
                                      : ""}
                                  </span>
                                </div>
                                <input
                                  id="s-siq-sup"
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={2}
                                  value={voice.voiceAudio.siqDsp.suppressionStrength}
                                  onChange={(e) =>
                                    voice.updateSiqDsp({
                                      suppressionStrength: Number(e.target.value),
                                    })
                                  }
                                  className="h-1.5 w-full cursor-pointer accent-emerald-400 transition-[filter] hover:brightness-110"
                                />
                              </div>

                              {/* Voice Gate Auto / Manual + Threshold */}
                              <div className={`${SUBCARD} space-y-2.5 p-3.5`}>
                                <div className="flex items-center justify-between gap-2">
                                  <div>
                                    <p className="text-xs font-semibold text-zinc-200">
                                      Smart Voice Gate
                                    </p>
                                    <p className="text-[10px] text-zinc-500">
                                      {voice.voiceAudio.siqDsp.aiEngine === "pure"
                                        ? "Silences background room noise between words without clipping speech."
                                        : "Look-ahead gate driven by the AI-cleaned signal — opens before your first syllable, ignores keyboard clicks and fans."}
                                    </p>
                                  </div>
                                  <div className={`${SEGMENT_TRACK} shrink-0`}>
                                    <button
                                      type="button"
                                      onClick={() => voice.updateSiqDsp({ autoGate: true })}
                                      className={`relative isolate rounded-[var(--siq-r-sm)] px-2.5 py-1 text-[11px] font-semibold transition-colors duration-200 ${
                                        voice.voiceAudio.siqDsp.autoGate
                                          ? "text-emerald-300"
                                          : "text-zinc-400 hover:text-zinc-200"
                                      }`}
                                    >
                                      {voice.voiceAudio.siqDsp.autoGate && (
                                        <motion.span
                                          layoutId="siq-settings-gate-mode"
                                          className={SEGMENT_PILL}
                                          transition={SEGMENT_SPRING}
                                        />
                                      )}
                                      Auto
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => voice.updateSiqDsp({ autoGate: false })}
                                      className={`relative isolate rounded-[var(--siq-r-sm)] px-2.5 py-1 text-[11px] font-semibold transition-colors duration-200 ${
                                        !voice.voiceAudio.siqDsp.autoGate
                                          ? "text-emerald-300"
                                          : "text-zinc-400 hover:text-zinc-200"
                                      }`}
                                    >
                                      {!voice.voiceAudio.siqDsp.autoGate && (
                                        <motion.span
                                          layoutId="siq-settings-gate-mode"
                                          className={SEGMENT_PILL}
                                          transition={SEGMENT_SPRING}
                                        />
                                      )}
                                      Manual
                                    </button>
                                  </div>
                                </div>

                                <AnimatePresence initial={false}>
                                {!voice.voiceAudio.siqDsp.autoGate && (
                                  <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto" }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                                    className="overflow-hidden"
                                  >
                                  <div className="space-y-1.5 pt-1">
                                    <div className="flex items-center justify-between text-[11px]">
                                      <label htmlFor="s-gate-db" className="font-medium text-zinc-400">
                                        Gate Open Threshold
                                      </label>
                                      <span className="rounded-full bg-amber-500/10 px-2 py-0.5 font-mono tabular-nums text-amber-300 ring-1 ring-inset ring-amber-500/25">
                                        {voice.voiceAudio.siqDsp.gateThresholdDb} dB
                                      </span>
                                    </div>
                                    <input
                                      id="s-gate-db"
                                      type="range"
                                      min={-65}
                                      max={-15}
                                      step={1}
                                      value={voice.voiceAudio.siqDsp.gateThresholdDb}
                                      onChange={(e) =>
                                        voice.updateSiqDsp({
                                          gateThresholdDb: Number(e.target.value),
                                        })
                                      }
                                      className="h-1.5 w-full cursor-pointer accent-amber-400"
                                    />
                                    <div className="flex justify-between text-[10px] tabular-nums text-zinc-500">
                                      <span>-65 dB (Sensitive)</span>
                                      <span>-40 dB</span>
                                      <span>-15 dB (Strict)</span>
                                    </div>
                                  </div>
                                  </motion.div>
                                )}
                                </AnimatePresence>
                              </div>

                              {/* Distant Voice Rejection (Near-Field Lock inside SIQ AI) */}
                              <div className={`${SUBCARD} space-y-2.5 p-3.5`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-xs font-semibold text-zinc-200">
                                      Distant Voice Rejection
                                    </p>
                                    <p className="text-[10px] text-zinc-500">
                                      Locks onto your close-mic voice level and blocks people talking across the room, TVs, keyboards, and sharp impacts.
                                    </p>
                                  </div>
                                  <span className={VALUE_CHIP}>
                                    {farFieldLabel(voice.voiceAudio.siqDsp.farFieldRejection ?? 65)}
                                  </span>
                                </div>
                                <div className="grid grid-cols-4 gap-1.5">
                                  {FAR_FIELD_PRESETS.map((p) => {
                                    const cur = voice.voiceAudio.siqDsp.farFieldRejection ?? 65;
                                    const active = cur === p.value;
                                    return (
                                      <button
                                        key={p.label}
                                        type="button"
                                        onClick={() => voice.updateSiqDsp({ farFieldRejection: p.value })}
                                        className={`${CHIP} px-2 py-1.5 text-[11px] font-semibold ${active ? CHIP_ON : CHIP_OFF}`}
                                      >
                                        {p.label}
                                      </button>
                                    );
                                  })}
                                </div>
                                <input
                                  id="s-far-field-siq"
                                  aria-label="Distant Voice Rejection"
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={5}
                                  value={voice.voiceAudio.siqDsp.farFieldRejection ?? 65}
                                  onChange={(e) =>
                                    voice.updateSiqDsp({ farFieldRejection: Number(e.target.value) })
                                  }
                                  className="h-1.5 w-full cursor-pointer accent-emerald-400 transition-[filter] hover:brightness-110"
                                />
                              </div>

                              {/* High-Pass Rumble Filter (Pre-AI) */}
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[11px]">
                                  <p className="font-medium text-zinc-300">
                                    Pre-AI High-Pass Rumble Filter
                                  </p>
                                  <span className="text-[10px] text-zinc-500">
                                    Blocks desk thumps &amp; wind before AI
                                  </span>
                                </div>
                                <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/[0.07] bg-black/30 p-1 shadow-[inset_0_1px_2px_rgb(0_0_0/0.35)]">
                                  {SIQ_HPF_OPTIONS.map((opt) => (
                                    <button
                                      key={opt.hz}
                                      type="button"
                                      onClick={() => voice.updateSiqDsp({ highPassHz: opt.hz })}
                                      className={`relative isolate rounded-[var(--siq-r-sm)] py-1.5 text-[11px] font-semibold tabular-nums transition-colors duration-200 ${
                                        voice.voiceAudio.siqDsp.highPassHz === opt.hz
                                          ? "text-emerald-300"
                                          : "text-zinc-400 hover:text-zinc-200"
                                      }`}
                                    >
                                      {voice.voiceAudio.siqDsp.highPassHz === opt.hz && (
                                        <motion.span
                                          layoutId="siq-settings-hpf"
                                          className={SEGMENT_PILL}
                                          transition={SEGMENT_SPRING}
                                        />
                                      )}
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* De-Esser + Broadcast Compressor & Limiter */}
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    voice.updateSiqDsp({
                                      deEsser: !voice.voiceAudio.siqDsp.deEsser,
                                    })
                                  }
                                  className={`${CHIP} flex w-full items-center justify-between px-3 py-2.5 text-xs font-medium ${
                                    voice.voiceAudio.siqDsp.deEsser
                                      ? CHIP_ON
                                      : "border-white/[0.07] bg-black/20 text-zinc-400 hover:border-white/[0.14]"
                                  }`}
                                >
                                  <span className="text-left">
                                    <span className="block text-[11px] font-semibold">De-Esser</span>
                                    <span className="block text-[10px] text-zinc-400">
                                      Tames harsh S / Sh peaks
                                    </span>
                                  </span>
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                                    <StateDot on={voice.voiceAudio.siqDsp.deEsser} />
                                    {voice.voiceAudio.siqDsp.deEsser ? "On" : "Off"}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    voice.updateSiqDsp({
                                      compressor: !voice.voiceAudio.siqDsp.compressor,
                                    })
                                  }
                                  className={`${CHIP} flex w-full items-center justify-between px-3 py-2.5 text-xs font-medium ${
                                    voice.voiceAudio.siqDsp.compressor
                                      ? CHIP_ON
                                      : "border-white/[0.07] bg-black/20 text-zinc-400 hover:border-white/[0.14]"
                                  }`}
                                >
                                  <span className="text-left">
                                    <span className="block text-[11px] font-semibold">
                                      Studio Comp &amp; Limiter
                                    </span>
                                    <span className="block text-[10px] text-zinc-400">
                                      Smart leveling &amp; anti-clip
                                    </span>
                                  </span>
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                                    <StateDot on={voice.voiceAudio.siqDsp.compressor} />
                                    {voice.voiceAudio.siqDsp.compressor ? "On" : "Off"}
                                  </span>
                                </button>
                              </div>

                              <div className="space-y-1.5">
                                <p className="text-[11px] font-semibold text-zinc-300">
                                  Voice Tone EQ
                                </p>
                                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                                  {SIQ_TONE_OPTIONS.map((tone) => (
                                    <button
                                      key={tone.id}
                                      type="button"
                                      onClick={() => voice.updateSiqDsp({ voiceTone: tone.id })}
                                      className={`${CHIP} px-2 py-2 text-[11px] font-semibold ${
                                        voice.voiceAudio.siqDsp.voiceTone === tone.id
                                          ? CHIP_ON
                                          : CHIP_OFF
                                      }`}
                                    >
                                      {tone.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                            </motion.div>
                          )}
                          </AnimatePresence>
                        </div>

                        {/* Input Mode: Voice Activity vs Push-to-Talk */}
                        <div className="space-y-3.5 border-t border-white/[0.06] pt-6">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <span className={SECTION_ICON}><Keyboard className="h-3.5 w-3.5" /></span>
                              <h3 className={SECTION_TITLE}>
                                Input Mode
                              </h3>
                            </div>
                            {voice.voiceAudio.inputMode === "push-to-talk" && (
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wide ring-1 ring-inset transition-[background-color,color,box-shadow] duration-150 ${
                                  voice.isPttActive
                                    ? "bg-emerald-500/25 text-emerald-300 ring-emerald-500/40 shadow-[0_0_18px_-4px_rgb(var(--siq-accent-rgb)/0.9)]"
                                    : "bg-white/[0.06] text-zinc-400 ring-white/[0.08]"
                                }`}
                              >
                                <StateDot on={voice.isPttActive} />
                                {voice.isPttActive ? "TRANSMITTING" : "PTT STANDBY"}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void voice.updateVoiceAudio({ inputMode: "voice-activity" })
                              }
                              className={`${OPTION} p-3.5 ${
                                voice.voiceAudio.inputMode === "voice-activity"
                                  ? OPTION_ON
                                  : OPTION_OFF
                              }`}
                            >
                              <p className="text-xs font-bold text-zinc-100">Voice Activity</p>
                              <p className="mt-0.5 text-[11px] text-zinc-400">
                                Open mic with smart noise gate
                              </p>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void voice.updateVoiceAudio({ inputMode: "push-to-talk" })
                              }
                              className={`${OPTION} p-3.5 ${
                                voice.voiceAudio.inputMode === "push-to-talk"
                                  ? OPTION_ON
                                  : OPTION_OFF
                              }`}
                            >
                              <p className="text-xs font-bold text-zinc-100">Push-to-Talk</p>
                              <p className="mt-0.5 text-[11px] text-zinc-400">
                                Zero-delay instant transmit key
                              </p>
                            </button>
                          </div>

                          {voice.voiceAudio.inputMode === "push-to-talk" && (
                            <div className={`${CARD} grid grid-cols-1 gap-4 p-4 sm:grid-cols-2`}>
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-semibold text-zinc-300">
                                  Push-to-Talk Shortcut
                                </p>
                                <button
                                  type="button"
                                  onClick={() => setRecordingPtt((prev) => !prev)}
                                  className={`siq-press flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                                    recordingPtt
                                      ? "border-amber-400/60 bg-amber-500/15 text-amber-200 shadow-[0_0_0_4px_rgb(245_158_11/0.12),0_0_22px_-6px_rgb(245_158_11/0.7)] animate-pulse"
                                      : "border-white/[0.09] bg-black/25 font-mono text-zinc-100 hover:border-white/[0.18]"
                                  }`}
                                >
                                  <span>
                                    {recordingPtt
                                      ? "Press any key… (Esc cancels)"
                                      : formatKeybindCode(voice.voiceAudio.pttKey)}
                                  </span>
                                  <span className="text-[10px] font-normal text-zinc-400">
                                    {recordingPtt ? "Listening" : "Edit"}
                                  </span>
                                </button>
                              </div>

                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[11px]">
                                  <label htmlFor="s-ptt-delay" className="text-zinc-300">
                                    Release Delay
                                  </label>
                                  <span className={VALUE_CHIP}>
                                    {voice.voiceAudio.pttReleaseDelayMs} ms
                                  </span>
                                </div>
                                <input
                                  id="s-ptt-delay"
                                  type="range"
                                  min={0}
                                  max={600}
                                  step={20}
                                  value={voice.voiceAudio.pttReleaseDelayMs}
                                  onChange={(e) =>
                                    void voice.updateVoiceAudio({
                                      pttReleaseDelayMs: Number(e.target.value),
                                    })
                                  }
                                  className="h-1.5 w-full cursor-pointer accent-emerald-400 transition-[filter] hover:brightness-110"
                                />
                                <p className="text-[10px] text-zinc-500">
                                  Keeps mic open briefly after release so word endings never cut off.
                                </p>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Voice Quality & Network Resilience */}
                        <div className="space-y-3.5 border-t border-white/[0.06] pt-6">
                          <div className="flex items-center gap-2.5">
                            <span className={SECTION_ICON}><Radio className="h-3.5 w-3.5" /></span>
                            <h3 className={SECTION_TITLE}>
                              Voice Quality &amp; Network Resilience
                            </h3>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            {VOICE_QUALITY_PROFILES.map((profile, index) => {
                              const selected = voice.voiceAudio.voiceQuality === profile.id;
                              return (
                                <motion.button
                                  key={profile.id}
                                  type="button"
                                  {...staggerIn(index)}
                                  onClick={() =>
                                    void voice.updateVoiceAudio({ voiceQuality: profile.id })
                                  }
                                  className={`${OPTION} p-3.5 ${
                                    selected
                                      ? OPTION_ON
                                      : OPTION_OFF
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-zinc-100">
                                      {profile.title}
                                    </span>
                                    <span
                                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] tabular-nums ring-1 ring-inset transition-colors duration-200 ${
                                        selected
                                          ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30"
                                          : "bg-white/[0.06] text-zinc-300 ring-white/[0.06]"
                                      }`}
                                    >
                                      {profile.bitrate}
                                    </span>
                                  </div>
                                  <p className="mt-1.5 text-[10px] leading-relaxed text-zinc-400">
                                    {profile.desc}
                                  </p>
                                </motion.button>
                              );
                            })}
                          </div>

                          {/* 2x2 Voice Processing Toggles */}
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5 transition-colors duration-200 hover:border-white/[0.11]`}>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-zinc-100">
                                  Echo Cancellation (AEC3)
                                </p>
                                <p className="text-[11px] text-zinc-500">
                                  Blocks speaker bleed from echoing back.
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  void voice.setEchoCancellation(!voice.echoCancellation)
                                }
                                className={togglePillClass(voice.echoCancellation)}
                              >
                                <StateDot on={voice.echoCancellation} />
                                {voice.echoCancellation ? "On" : "Off"}
                              </button>
                            </div>

                            <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5 transition-colors duration-200 hover:border-white/[0.11]`}>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-zinc-100">
                                  Auto Gain Control (AGC)
                                </p>
                                <p className="text-[11px] text-zinc-500">
                                  OS-level mic leveling (disable for manual gain).
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  void voice.setAutoGainControl(!voice.autoGainControl)
                                }
                                className={togglePillClass(voice.autoGainControl)}
                              >
                                <StateDot on={voice.autoGainControl} />
                                {voice.autoGainControl ? "On" : "Off"}
                              </button>
                            </div>

                            <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5 transition-colors duration-200 hover:border-white/[0.11]`}>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <Zap className="h-3 w-3 text-emerald-400" />
                                  <p className="text-xs font-semibold text-zinc-100">
                                    Packet-Loss Recovery (RED)
                                  </p>
                                </div>
                                <p className="text-[11px] text-zinc-500">
                                  Prevents choppy audio on high-ping / lossy routes.
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  void voice.updateVoiceAudio({
                                    packetLossRecovery: !voice.voiceAudio.packetLossRecovery,
                                  })
                                }
                                className={togglePillClass(voice.voiceAudio.packetLossRecovery)}
                              >
                                <StateDot on={voice.voiceAudio.packetLossRecovery} />
                                {voice.voiceAudio.packetLossRecovery ? "On" : "Off"}
                              </button>
                            </div>

                            <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5 transition-colors duration-200 hover:border-white/[0.11]`}>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-zinc-100">
                                  Silence Saver (DTX)
                                </p>
                                <p className="text-[11px] text-zinc-500">
                                  Saves upload bandwidth when you aren&apos;t speaking.
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  void voice.updateVoiceAudio({
                                    dtxEnabled: !voice.voiceAudio.dtxEnabled,
                                  })
                                }
                                className={togglePillClass(voice.voiceAudio.dtxEnabled)}
                              >
                                <StateDot on={voice.voiceAudio.dtxEnabled} />
                                {voice.voiceAudio.dtxEnabled ? "On" : "Off"}
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Default Screen Share Info */}
                        <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5`}>
                          <div className="flex items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/[0.12] text-emerald-300 ring-1 ring-inset ring-emerald-500/25">
                              <Monitor className="h-4 w-4" />
                            </span>
                            <div>
                              <p className="text-xs font-semibold text-zinc-100">
                                Default Stream Quality
                              </p>
                              <p className="text-[11px] font-medium tabular-nums text-zinc-400">
                                {voice.screenShareConfig.resolution} ·{" "}
                                {voice.screenShareConfig.fps}fps ·{" "}
                                {voice.screenShareConfig.codec.toUpperCase()} ·{" "}
                                {voice.screenShareConfig.bitrateMbps} Mbps
                              </p>
                            </div>
                          </div>
                          <span className="text-[11px] text-zinc-500">
                            Editable in Go Live menu
                          </span>
                        </div>
                      </>
                    )}

                    {/* KEYBINDS TAB */}
                    {shownTab === "keybinds" && (
                      <div className="space-y-4">
                        <div className={`${CARD} space-y-4 p-4 sm:p-5`}>
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <span className={`${SECTION_ICON} mt-0.5`}>
                                <Keyboard className="h-3.5 w-3.5" />
                              </span>
                              <div>
                                <p className={SECTION_TITLE}>Voice &amp; Call Hotkeys</p>
                                <p className="mt-0.5 text-[11.5px] text-zinc-500">
                                  {voiceControls?.syncHotkeys
                                    ? "System-wide shortcuts — work inside fullscreen games and when siqord is minimized."
                                    : "Shortcuts work while siqord is focused and you are connected to voice."}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setRecordingHotkey(null);
                                onUpdatePrefs({ hotkeys: { ...DEFAULT_APP_HOTKEYS } });
                              }}
                              className={`${GHOST_BUTTON} px-3 py-1.5 text-[11.5px]`}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Reset defaults</span>
                            </button>
                          </div>

                          <div className="space-y-2">
                            {HOTKEY_DEFINITIONS.map((def) => {
                              const isRecording = recordingHotkey === def.id;
                              const combo = appPrefs.hotkeys[def.id] ?? "";
                              const keys = formatComboKeys(combo);
                              const failed = hotkeyFailedIds.includes(def.id);
                              const ActionIcon =
                                def.id === "toggleMute"
                                  ? MicOff
                                  : def.id === "toggleDeafen"
                                    ? HeadphoneOff
                                    : def.id === "toggleCamera"
                                      ? Video
                                      : def.id === "toggleScreenShare"
                                        ? ScreenShare
                                        : PhoneOff;

                              return (
                                <div
                                  key={def.id}
                                  className={`${SUBCARD} flex flex-wrap items-center justify-between gap-3 px-3.5 py-3`}
                                >
                                  <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <span className="grid size-8 shrink-0 place-items-center rounded-[var(--siq-r-sm)] bg-white/[0.05] text-zinc-300">
                                      <ActionIcon className="size-4" />
                                    </span>
                                    <div className="min-w-0">
                                      <p className="truncate text-[13px] font-semibold text-zinc-100">
                                        {def.label}
                                      </p>
                                      <p className="truncate text-[11px] text-zinc-500">
                                        {def.description}
                                      </p>
                                      {failed && combo && (
                                        <p className="mt-0.5 text-[11px] text-amber-300">
                                          Already reserved by another app — pick another combination.
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRecordingHotkey((cur) => (cur === def.id ? null : def.id))
                                      }
                                      className={`siq-press inline-flex min-h-8 min-w-[126px] items-center justify-center gap-1 rounded-[var(--siq-r-sm)] px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                                        isRecording
                                          ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-inset ring-emerald-500/40"
                                          : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.1]"
                                      }`}
                                    >
                                      {isRecording ? (
                                        <span>Press keys…</span>
                                      ) : keys.length > 0 ? (
                                        <span className="inline-flex items-center gap-1">
                                          {keys.map((k, idx) => (
                                            <span key={`${k}-${idx}`} className="inline-flex items-center gap-1">
                                              {idx > 0 && <span className="text-zinc-500">+</span>}
                                              <kbd className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-zinc-100">
                                                {k}
                                              </kbd>
                                            </span>
                                          ))}
                                        </span>
                                      ) : (
                                        <span className="text-zinc-500">Unbound</span>
                                      )}
                                    </button>
                                    {combo && !isRecording && (
                                      <button
                                        type="button"
                                        title={`Clear ${def.label} shortcut`}
                                        aria-label={`Clear ${def.label} shortcut`}
                                        onClick={() =>
                                          onUpdatePrefs({
                                            hotkeys: { ...appPrefs.hotkeys, [def.id]: "" },
                                          })
                                        }
                                        className="siq-icon-btn !size-8 !text-zinc-500 hover:!bg-rose-500/15 hover:!text-rose-300"
                                      >
                                        <X className="size-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <p className="text-[11px] text-zinc-500">
                            Click any shortcut to record a new key or combination (e.g.{" "}
                            <span className="font-mono text-zinc-300">Ctrl+Shift+M</span>,{" "}
                            <span className="font-mono text-zinc-300">Alt+M</span>, or{" "}
                            <span className="font-mono text-zinc-300">F9</span>). Press{" "}
                            <span className="font-mono text-zinc-300">Esc</span> to cancel.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* NOTIFICATIONS & AUDIO TAB */}
                    {shownTab === "notifications" && (
                      <div className="space-y-4">
                        <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5`}>
                          <div>
                            <p className="text-xs font-semibold text-zinc-100">
                              In-app Popups
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              Show a card in the top-right corner for new messages and events.
                              Hover to pause.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePrefs({ toastsEnabled: !appPrefs.toastsEnabled })
                            }
                            aria-pressed={appPrefs.toastsEnabled}
                            className={togglePillClass(appPrefs.toastsEnabled)}
                          >
                            <StateDot on={appPrefs.toastsEnabled} />
                            {appPrefs.toastsEnabled ? "On" : "Off"}
                          </button>
                        </div>

                        <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5`}>
                          <div>
                            <p className="text-xs font-semibold text-zinc-100">
                              Allow Pokes
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              Play an alert sound and popup when someone pokes you to grab your attention.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePrefs({ allowPokes: !appPrefs.allowPokes })
                            }
                            aria-pressed={appPrefs.allowPokes}
                            className={togglePillClass(appPrefs.allowPokes)}
                          >
                            <StateDot on={appPrefs.allowPokes} />
                            {appPrefs.allowPokes ? "On" : "Off"}
                          </button>
                        </div>

                        <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5`}>
                          <div>
                            <p className="text-xs font-semibold text-zinc-100">
                              System Notifications
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              {systemNoticeBlocked
                                ? "Allow notifications in your device settings to turn them on."
                                : "Show a system notification for messages, calls and requests while siqord is in the background."}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !appPrefs.systemNotifications;
                              onUpdatePrefs({ systemNotifications: next });
                              if (next) {
                                void ensureSystemNotificationPermission().then((ok) => {
                                  setSystemNoticeBlocked(!ok);
                                  if (ok) pwaVoiceSession.refreshNotification();
                                });
                              }
                            }}
                            aria-pressed={appPrefs.systemNotifications}
                            className={togglePillClass(appPrefs.systemNotifications)}
                          >
                            <StateDot on={appPrefs.systemNotifications} />
                            {appPrefs.systemNotifications ? "On" : "Off"}
                          </button>
                        </div>

                        {typeof window !== "undefined" && window.SiqAndroid && (
                          <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5`}>
                            <div>
                              <p className="text-xs font-semibold text-zinc-100">Calls when closed</p>
                              <p className="text-[11px] text-zinc-400">
                                {window.SiqAndroid.hasSession()
                                  ? "Check for calls every 6 seconds with a persistent notification. Uses extra battery and data. Paused during Do Not Disturb."
                                  : "Sign in with Remember me to receive calls when the app is closed."}
                              </p>
                            </div>
                            <button type="button" aria-pressed={appPrefs.androidCallAlerts}
                              disabled={!appPrefs.androidCallAlerts && !window.SiqAndroid.hasSession()}
                              className={togglePillClass(appPrefs.androidCallAlerts)}
                              onClick={async () => {
                                if (appPrefs.androidCallAlerts) return onUpdatePrefs({ androidCallAlerts: false });
                                const ok = await ensureSystemNotificationPermission();
                                setSystemNoticeBlocked(!ok);
                                if (ok) onUpdatePrefs({ androidCallAlerts: true, systemNotifications: true });
                              }}>
                              <StateDot on={appPrefs.androidCallAlerts} />
                              {appPrefs.androidCallAlerts ? "On" : "Off"}
                            </button>
                          </div>
                        )}

                        <div className={`${CARD} space-y-4 p-4`}>
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <span
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors duration-300 ${
                                  soundEnabled ? "bg-emerald-500/[0.14]" : "bg-white/[0.05]"
                                }`}
                              >
                                {soundEnabled ? (
                                  <Volume2 className="h-4 w-4 text-emerald-400" />
                                ) : (
                                  <VolumeX className="h-4 w-4 text-zinc-500" />
                                )}
                              </span>
                              <div>
                                <p className="text-xs font-semibold text-zinc-100">
                                  Interface Sound Effects
                                </p>
                                <p className="text-[11px] text-zinc-500">
                                  Soft tones for voice join/leave, mute, live stream, and
                                  messages.
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const next = !soundEnabled;
                                setSoundEnabled(next);
                                setSoundPrefs({ enabled: next });
                                if (next) playSound("unmute");
                              }}
                              className={togglePillClass(soundEnabled)}
                            >
                              <StateDot on={soundEnabled} />
                              {soundEnabled ? "On" : "Off"}
                            </button>
                          </div>

                          <AnimatePresence initial={false}>
                          {soundEnabled && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                              className="space-y-4 overflow-hidden"
                            >
                              <div className="flex items-center gap-3">
                                <span className="text-xs font-semibold text-zinc-400">Volume</span>
                                <input
                                  type="range"
                                  min={0.05}
                                  max={1}
                                  step={0.05}
                                  value={soundVolume}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    setSoundVolume(v);
                                    setSoundPrefs({ volume: v });
                                  }}
                                  className="h-1.5 flex-1 cursor-pointer accent-emerald-400"
                                />
                                <span className="w-11 rounded-full bg-emerald-500/10 py-0.5 text-center font-mono text-[11px] font-semibold tabular-nums text-emerald-300 ring-1 ring-inset ring-emerald-500/20">
                                  {Math.round(soundVolume * 100)}%
                                </span>
                              </div>

                              <div className="flex flex-wrap gap-2 border-t border-white/[0.06] pt-3">
                                {(
                                  [
                                    ["join", "Join"],
                                    ["leave", "Leave"],
                                    ["mute", "Mute"],
                                    ["unmute", "Unmute"],
                                    ["deafen", "Deafen"],
                                    ["stream-start", "Go live"],
                                    ["stream-stop", "End live"],
                                    ["notification", "Message"],
                                    ["message-sent", "Sent"],
                                  ] as const
                                ).map(([key, label]) => (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => playSound(key)}
                                    className={`${GHOST_BUTTON} rounded-full px-3 py-1 text-[11px] hover:!border-emerald-500/40 hover:!text-emerald-300`}
                                  >
                                    Test {label}
                                  </button>
                                ))}
                              </div>
                            </motion.div>
                          )}
                          </AnimatePresence>
                        </div>
                      </div>
                    )}

                    {/* PRIVACY & DATA TAB */}
                    {shownTab === "privacy" && (
                      <div className="space-y-4">
                        <div className="siq-edge-light relative rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.1] via-emerald-500/[0.03] to-transparent p-4 shadow-[0_18px_40px_-28px_rgb(var(--siq-accent-rgb)/0.9)]">
                          <div className="flex items-center gap-2.5 text-xs font-bold text-emerald-300">
                            <span className={SECTION_ICON}>
                              <ShieldCheck className="h-3.5 w-3.5" />
                            </span>
                            <span>Private Instance Protection</span>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                            Your email address is stored strictly server-side and is never
                            exposed to other members in chat, presence, or profile popovers.
                          </p>
                        </div>

                        <div className={`${CARD} p-4 text-xs leading-relaxed text-zinc-400`}>
                          <p className="font-semibold text-zinc-200">
                            Call Encryption
                          </p>
                          <p className="mt-1">
                            Voice, camera and screen share are encrypted in transit between
                            your app and the voice server. Nothing is recorded by this server.
                          </p>
                        </div>

                        <div className={`${CARD} flex items-center justify-between gap-3 p-4`}>
                          <div>
                            <p className="text-xs font-semibold text-zinc-100">
                              Reset Local Preferences
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              Clears saved per-user volumes, sound settings, and UI
                              preferences on this device.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleResetLocalPrefs()}
                            className={`${GHOST_BUTTON} shrink-0 px-3 py-1.5 text-xs hover:!border-rose-500/40 hover:!bg-rose-500/10 hover:!text-rose-300`}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Reset</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* APPEARANCE TAB */}
                    {/* DESKTOP APP TAB (Windows app only) */}
                    {shownTab === "desktop" && desktopSettings && (
                      <div className="space-y-5">{desktopSettings}</div>
                    )}

                    {shownTab === "appearance" && (() => {
                      const isLight = (appPrefs.colorMode ?? "dark") === "light";
                      const activeModePalette = themePreset
                        ? isLight
                          ? themePreset.lightMode
                          : themePreset.dark
                        : null;
                      const isCustomActive = Boolean(
                        appPrefs.customAccentHex || appPrefs.customBgHex || appPrefs.customBgSecondaryHex
                      );
                      const fallbackAccent = isLight
                        ? themePreset?.lightPrimary ?? "#5865F2"
                        : themePreset?.primary ?? "#5865F2";
                      const customStart =
                        appPrefs.customBgHex ?? activeModePalette?.sidebar ?? (isLight ? "#E6EEFC" : "#111A4D");
                      const customEnd =
                        appPrefs.customBgSecondaryHex ?? activeModePalette?.content ?? (isLight ? "#F3F7FE" : "#070A1C");
                      const customAccent = appPrefs.customAccentHex ?? fallbackAccent;
                      const gradientPresets = isLight
                        ? CUSTOM_GRADIENT_PRESETS_LIGHT
                        : CUSTOM_GRADIENT_PRESETS_DARK;
                      const customPresetsForSlot =
                        customPickerSlot === "accent"
                          ? CUSTOM_ACCENT_SWATCHES
                          : isLight
                            ? CUSTOM_LIGHT_BG_SWATCHES
                            : CUSTOM_DARK_BG_SWATCHES;

                      return (
                      <div className="space-y-5">
                        {/* Live Mini Workspace Preview + Dark / Light Mode Switch */}
                        <div className={`${CARD} space-y-4 p-4 sm:p-5`}>
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="text-[13px] font-bold tracking-tight text-zinc-50">
                                Color Mode
                              </p>
                              <p className="mt-0.5 text-[11px] text-zinc-500">
                                Every theme ships with dedicated Dark &amp; Light multi-layer gradients.
                              </p>
                            </div>
                            <div role="radiogroup" aria-label="Color mode" className="siq-seg">
                              {(["dark", "light"] as const).map((m) => {
                                const active = (appPrefs.colorMode ?? "dark") === m;
                                return (
                                  <button
                                    key={m}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    onClick={() => onUpdatePrefs({ colorMode: m })}
                                    className="siq-seg-item px-4"
                                  >
                                    {active && <span aria-hidden="true" className="siq-seg-pill" />}
                                    {m === "dark" ? "Dark" : "Light"}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Live Mini Workspace Preview */}
                          <div
                            aria-hidden="true"
                            className="overflow-hidden rounded-xl p-1.5 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]"
                            style={{ background: "var(--siq-frame-bg, var(--siq-frame))" }}
                          >
                            <div className="flex h-24 gap-1.5">
                              {/* Mini Rail */}
                              <div className="flex w-7 shrink-0 flex-col items-center gap-1.5 pt-1">
                                <span
                                  className="size-4 rounded-md"
                                  style={{ backgroundColor: "var(--color-emerald-500)" }}
                                />
                                <span className="h-0.5 w-3 rounded-full bg-[var(--siq-fill-3)]" />
                                <span className="size-4 rounded-md bg-[var(--siq-fill-3)]" />
                                <span className="size-4 rounded-md bg-[var(--siq-fill-2)]" />
                              </div>

                              {/* Mini Sidebar + Voice Dock */}
                              <div
                                className="flex w-32 shrink-0 flex-col justify-between rounded-l-lg p-2"
                                style={{ background: "var(--siq-sidebar-bg, var(--siq-sidebar))" }}
                              >
                                <div className="space-y-1.5">
                                  <div className="h-2.5 w-16 rounded bg-[var(--siq-fill-3)]" />
                                  <div className="h-2 w-24 rounded bg-[var(--siq-fill-2)]" />
                                  <div className="h-2 w-20 rounded bg-[var(--siq-fill-1)]" />
                                </div>
                                <div
                                  className="flex items-center justify-between rounded-md px-1.5 py-1"
                                  style={{ background: "var(--siq-dock-bg, var(--siq-dock))" }}
                                >
                                  <div className="flex items-center gap-1">
                                    <span className="size-3 rounded-full bg-emerald-400" />
                                    <span className="h-1.5 w-10 rounded bg-[var(--siq-fill-4)]" />
                                  </div>
                                  <span
                                    className="h-2.5 w-4 rounded"
                                    style={{ backgroundColor: "var(--color-emerald-500)" }}
                                  />
                                </div>
                              </div>

                              {/* Mini Main Content */}
                              <div
                                className="flex min-w-0 flex-1 flex-col justify-between rounded-r-lg p-2.5"
                                style={{ background: "var(--siq-content-bg, var(--siq-content))" }}
                              >
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-1.5">
                                    <span className="h-2 w-12 rounded bg-[var(--siq-fill-4)]" />
                                    <span className="h-2 w-8 rounded bg-[var(--siq-fill-2)]" />
                                  </div>
                                  <span
                                    className="rounded px-2 py-0.5 text-[9px] font-bold"
                                    style={{
                                      backgroundColor: "var(--color-emerald-500)",
                                      color: "var(--siq-accent-fg)",
                                    }}
                                  >
                                    {isCustomActive ? "Custom" : themePreset?.name}
                                  </span>
                                </div>
                                <div className="space-y-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="size-3.5 rounded-full bg-[var(--siq-fill-3)]" />
                                    <span className="h-2 w-28 rounded bg-[var(--siq-fill-3)]" />
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <span className="size-3.5 rounded-full bg-[var(--siq-fill-3)]" />
                                    <span className="h-2 w-36 rounded bg-[var(--siq-fill-2)]" />
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* 10 Discord-Inspired Gradient Themes */}
                        <div className={`${CARD} space-y-4 p-4 sm:p-5`}>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-start gap-3">
                              <span className={`${SECTION_ICON} mt-0.5`}>
                                <Palette className="h-3.5 w-3.5" />
                              </span>
                              <div>
                                <p className="text-[13px] font-bold tracking-tight text-zinc-50">
                                  Color Themes
                                </p>
                                <p className="mt-0.5 text-[11px] text-zinc-500">
                                  10 Discord-inspired multi-layer gradient themes — tailored for both Dark &amp; Light mode.
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                              {isCustomActive ? "Custom Gradient" : themePreset?.name}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                            {APP_THEME_PRESETS.map((themeItem, index) => {
                              const active = !isCustomActive && appPrefs.theme === themeItem.id;
                              const palette = isLight ? themeItem.lightMode : themeItem.dark;
                              const accentHex = isLight ? themeItem.lightPrimary : themeItem.primary;
                              return (
                                <motion.div key={themeItem.id} {...staggerIn(index)} className="h-full">
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.96 }}
                                    aria-pressed={active}
                                    onClick={() => {
                                      setCustomPickerSlot(null);
                                      onUpdatePrefs({
                                        theme: themeItem.id,
                                        customAccentHex: null,
                                        customBgHex: null,
                                        customBgSecondaryHex: null,
                                      });
                                    }}
                                    className={`group relative flex h-full w-full flex-col rounded-[var(--siq-r-md)] p-2 text-left transition-colors duration-150 ${
                                      active ? OPTION_ON : OPTION_OFF
                                    }`}
                                  >
                                    {/* Gradient Swatch Preview Tile */}
                                    <div
                                      className="siq-keep-border relative h-14 w-full overflow-hidden rounded-lg border transition-transform duration-200 group-hover:scale-[1.02]"
                                      style={{
                                        background: palette.swatchGradient,
                                        borderColor: active
                                          ? accentHex
                                          : isLight
                                            ? "rgba(15,23,42,0.12)"
                                            : "rgba(255,255,255,0.1)",
                                      }}
                                    >
                                      {/* Mini Dock + Accent indicator inside swatch */}
                                      <span
                                        aria-hidden="true"
                                        className="absolute bottom-1.5 left-1.5 h-3 w-7 rounded-[4px] shadow-sm"
                                        style={{ backgroundColor: palette.dock }}
                                      />
                                      <span
                                        aria-hidden="true"
                                        className="siq-keep-border absolute bottom-1.5 right-1.5 size-3 rounded-full border border-white/40 shadow-sm"
                                        style={{ backgroundColor: accentHex }}
                                      />

                                      <AnimatePresence initial={false}>
                                        {active && (
                                          <motion.span
                                            initial={{ opacity: 0, scale: 0.3 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            exit={{ opacity: 0, scale: 0.3 }}
                                            transition={{ type: "spring", stiffness: 600, damping: 26 }}
                                            className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full shadow-md"
                                            style={{
                                              backgroundColor: accentHex,
                                              color: palette.accentFg,
                                            }}
                                          >
                                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                                          </motion.span>
                                        )}
                                      </AnimatePresence>
                                    </div>

                                    <div className="mt-2 px-0.5">
                                      <p className="truncate text-[11px] font-bold text-zinc-100">
                                        {themeItem.name}
                                      </p>
                                      <p className="truncate text-[9.5px] text-zinc-500">
                                        {themeItem.vibe}
                                      </p>
                                    </div>
                                  </motion.button>
                                </motion.div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Rebuilt Custom Gradient Studio */}
                        <div className={`${CARD} space-y-4 p-4 sm:p-5`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-start gap-3">
                              <span className={`${SECTION_ICON} mt-0.5`}>
                                <Sparkles className="h-3.5 w-3.5" />
                              </span>
                              <div>
                                <p className="text-[13px] font-bold tracking-tight text-zinc-50">
                                  Custom Gradient Studio
                                </p>
                                <p className="mt-0.5 text-[11px] text-zinc-500">
                                  Craft your own multi-layer gradient background, accent, intensity, and flow angle.
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const pick =
                                    gradientPresets[Math.floor(Math.random() * gradientPresets.length)];
                                  onUpdatePrefs({
                                    customBgHex: pick.start,
                                    customBgSecondaryHex: pick.end,
                                    customAccentHex: pick.accent,
                                    customGradientAngle: pick.angle,
                                    surfaceTintStrength: appPrefs.surfaceTintStrength || 75,
                                  });
                                }}
                                className={`${GHOST_BUTTON} px-2.5 py-1.5 text-[11px]`}
                              >
                                <Shuffle className="h-3 w-3" />
                                Shuffle
                              </button>
                              {isCustomActive && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCustomPickerSlot(null);
                                    onUpdatePrefs({
                                      customAccentHex: null,
                                      customBgHex: null,
                                      customBgSecondaryHex: null,
                                      customGradientAngle: 135,
                                      surfaceTintStrength: 65,
                                    });
                                  }}
                                  className={`${GHOST_BUTTON} px-2.5 py-1.5 text-[11px]`}
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Reset
                                </button>
                              )}
                            </div>
                          </div>

                          {/* One-Click Curated Gradient Combos */}
                          <div className="flex flex-wrap gap-1.5">
                            {gradientPresets.map((combo) => {
                              const selected =
                                appPrefs.customBgHex?.toUpperCase() === combo.start.toUpperCase() &&
                                appPrefs.customBgSecondaryHex?.toUpperCase() === combo.end.toUpperCase();
                              return (
                                <button
                                  key={combo.name}
                                  type="button"
                                  onClick={() =>
                                    onUpdatePrefs({
                                      customBgHex: combo.start,
                                      customBgSecondaryHex: combo.end,
                                      customAccentHex: combo.accent,
                                      customGradientAngle: combo.angle,
                                      surfaceTintStrength:
                                        appPrefs.surfaceTintStrength === 0
                                          ? 70
                                          : appPrefs.surfaceTintStrength ?? 70,
                                    })
                                  }
                                  className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                    selected ? CHIP_ON : CHIP_OFF
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="siq-keep-border size-3.5 rounded-full border border-white/25"
                                    style={{
                                      background: `linear-gradient(${combo.angle}deg, ${combo.start}, ${combo.end})`,
                                    }}
                                  />
                                  {combo.name}
                                </button>
                              );
                            })}
                          </div>

                          {/* 3 Color Slot Cards + Swap */}
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_1fr_1fr]">
                            {(
                              [
                                {
                                  slot: "bgStart" as const,
                                  title: "Gradient Start",
                                  hex: customStart,
                                },
                                {
                                  slot: "bgEnd" as const,
                                  title: "Gradient End",
                                  hex: customEnd,
                                },
                                {
                                  slot: "accent" as const,
                                  title: "Accent Color",
                                  hex: customAccent,
                                },
                              ] as const
                            ).map((item, idx) => {
                              const openSlot = customPickerSlot === item.slot;
                              return (
                                <div key={item.slot} className="contents">
                                  {idx === 1 && (
                                    <button
                                      type="button"
                                      title="Swap start and end colors"
                                      aria-label="Swap gradient start and end colors"
                                      onClick={() =>
                                        onUpdatePrefs({
                                          customBgHex: customEnd,
                                          customBgSecondaryHex: customStart,
                                        })
                                      }
                                      className="hidden h-full items-center justify-center rounded-[var(--siq-r-md)] bg-white/[0.04] px-2 text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100 sm:flex"
                                    >
                                      <ArrowLeftRight className="size-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    aria-expanded={openSlot}
                                    onClick={() =>
                                      setCustomPickerSlot((prev) =>
                                        prev === item.slot ? null : item.slot
                                      )
                                    }
                                    className={`flex items-center gap-2.5 rounded-[var(--siq-r-md)] p-2.5 text-left transition-colors ${
                                      openSlot ? OPTION_ON : OPTION_OFF
                                    }`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      style={{ backgroundColor: item.hex }}
                                      className="siq-keep-border size-7 shrink-0 rounded-lg border border-white/20 shadow-sm"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-[11px] font-bold text-zinc-100">
                                        {item.title}
                                      </p>
                                      <p className="font-mono text-[10px] text-zinc-400">
                                        {item.hex.toUpperCase()}
                                      </p>
                                    </div>
                                  </button>
                                </div>
                              );
                            })}
                          </div>

                          {/* Expanded HSV ColorPicker Tray for the Selected Slot */}
                          <AnimatePresence initial={false}>
                            {customPickerSlot && (
                              <motion.div
                                key={customPickerSlot}
                                initial={{ opacity: 0, y: -6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -6 }}
                                transition={{ duration: 0.16 }}
                                className="rounded-xl bg-black/20 p-3"
                              >
                                <div className="mb-2.5 flex items-center justify-between">
                                  <span className="text-xs font-bold text-zinc-100">
                                    {customPickerSlot === "bgStart"
                                      ? "Editing Gradient Start"
                                      : customPickerSlot === "bgEnd"
                                        ? "Editing Gradient End"
                                        : "Editing Accent Color"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setCustomPickerSlot(null)}
                                    className="siq-icon-btn siq-icon-btn-sm"
                                    aria-label="Close color picker"
                                  >
                                    <X className="size-3.5" />
                                  </button>
                                </div>
                                <ColorPicker
                                  label={
                                    customPickerSlot === "bgStart"
                                      ? "Gradient Start"
                                      : customPickerSlot === "bgEnd"
                                        ? "Gradient End"
                                        : "Accent Color"
                                  }
                                  value={
                                    customPickerSlot === "bgStart"
                                      ? customStart
                                      : customPickerSlot === "bgEnd"
                                        ? customEnd
                                        : customAccent
                                  }
                                  onChange={(hex) => {
                                    if (customPickerSlot === "bgStart") {
                                      onUpdatePrefs({
                                        customBgHex: hex,
                                        customBgSecondaryHex: appPrefs.customBgSecondaryHex ?? customEnd,
                                      });
                                    } else if (customPickerSlot === "bgEnd") {
                                      onUpdatePrefs({
                                        customBgHex: appPrefs.customBgHex ?? customStart,
                                        customBgSecondaryHex: hex,
                                      });
                                    } else {
                                      onUpdatePrefs({ customAccentHex: hex });
                                    }
                                  }}
                                  presets={customPresetsForSlot}
                                  hideHeaderToggle
                                />
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* Working Gradient Intensity & Angle Sliders */}
                          <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                            <div className="space-y-1.5 rounded-[var(--siq-r-md)] bg-black/20 p-3">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-zinc-200">
                                  Gradient Intensity
                                </span>
                                <span className={VALUE_CHIP}>
                                  {Math.round(appPrefs.surfaceTintStrength ?? 65)}%
                                </span>
                              </div>
                              <StudioSlider
                                label="Gradient Intensity"
                                min={0}
                                max={100}
                                suffix="%"
                                value={appPrefs.surfaceTintStrength ?? 65}
                                onChange={(val) =>
                                  onUpdatePrefs({
                                    surfaceTintStrength: val,
                                    ...(isCustomActive
                                      ? {}
                                      : {
                                          customBgHex: customStart,
                                          customBgSecondaryHex: customEnd,
                                          customAccentHex: customAccent,
                                        }),
                                  })
                                }
                              />
                              <div className="flex justify-between text-[10px] text-zinc-500">
                                <span>Neutral</span>
                                <span>Balanced</span>
                                <span>Vivid</span>
                              </div>
                            </div>

                            <div className="space-y-1.5 rounded-[var(--siq-r-md)] bg-black/20 p-3">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-zinc-200">
                                  Gradient Angle
                                </span>
                                <span className={VALUE_CHIP}>
                                  {Math.round(appPrefs.customGradientAngle ?? 135)}°
                                </span>
                              </div>
                              <StudioSlider
                                label="Gradient Angle"
                                min={0}
                                max={360}
                                suffix="°"
                                value={appPrefs.customGradientAngle ?? 135}
                                onChange={(val) =>
                                  onUpdatePrefs({
                                    customGradientAngle: val,
                                    ...(isCustomActive
                                      ? {}
                                      : {
                                          customBgHex: customStart,
                                          customBgSecondaryHex: customEnd,
                                          customAccentHex: customAccent,
                                        }),
                                  })
                                }
                              />
                              <div className="flex items-center justify-between gap-1 pt-0.5">
                                {[45, 135, 180, 225, 315].map((deg) => (
                                  <button
                                    key={deg}
                                    type="button"
                                    onClick={() =>
                                      onUpdatePrefs({
                                        customGradientAngle: deg,
                                        ...(isCustomActive
                                          ? {}
                                          : {
                                              customBgHex: customStart,
                                              customBgSecondaryHex: customEnd,
                                              customAccentHex: customAccent,
                                            }),
                                      })
                                    }
                                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                                      Math.round(appPrefs.customGradientAngle ?? 135) === deg
                                        ? "bg-emerald-500/20 text-emerald-300"
                                        : "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-300"
                                    }`}
                                  >
                                    {deg}°
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* 4 Local Self-Hosted Typography Presets */}
                        <div className={`${CARD} space-y-4 p-4 sm:p-5`}>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-start gap-3">
                              <span className={`${SECTION_ICON} mt-0.5`}>
                                <Type className="h-3.5 w-3.5" />
                              </span>
                              <div>
                                <p className="text-[13px] font-bold tracking-tight text-zinc-50">
                                  Typography
                                </p>
                                <p className="mt-0.5 text-[11px] text-zinc-500">
                                  4 bilingual English + فارسی font pairings bundled locally inside the app.
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-400">
                              LOCAL WOFF2
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            {APP_FONT_PRESETS.map((preset, index) => {
                              const active = appPrefs.fontPreset === preset.id;
                              return (
                                <motion.div key={preset.id} {...staggerIn(index)} className="h-full">
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.985 }}
                                  aria-pressed={active}
                                  onClick={() => onUpdatePrefs({ fontPreset: preset.id })}
                                  style={{ fontFamily: preset.cssFamily }}
                                  className={`relative flex h-full w-full flex-col justify-between rounded-2xl border p-3.5 text-left transition-[border-color,background-color,box-shadow] duration-200 ${
                                    active
                                      ? OPTION_ON
                                      : OPTION_OFF
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <p className="text-xs font-bold text-zinc-100">
                                        {preset.name}
                                      </p>
                                      <p className="mt-0.5 text-[10px] text-zinc-500">
                                        {preset.subtitle}
                                      </p>
                                    </div>
                                    <AnimatePresence initial={false}>
                                      {active && (
                                        <motion.span
                                          initial={{ opacity: 0, scale: 0.3 }}
                                          animate={{ opacity: 1, scale: 1 }}
                                          exit={{ opacity: 0, scale: 0.3 }}
                                          transition={{ type: "spring", stiffness: 600, damping: 26 }}
                                          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow-[0_0_12px_-2px_rgb(var(--siq-accent-rgb)/0.9)]"
                                        >
                                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                                        </motion.span>
                                      )}
                                    </AnimatePresence>
                                  </div>

                                  <div className="mt-3 space-y-1 rounded-xl border border-white/[0.06] bg-black/30 px-3 py-2.5 shadow-[inset_0_1px_2px_rgb(0_0_0/0.3)]">
                                    <p className="truncate text-xs font-medium text-zinc-200">
                                      {preset.sampleEn}
                                    </p>
                                    <p
                                      dir="rtl"
                                      className="truncate text-xs font-medium text-zinc-400"
                                    >
                                      {preset.sampleFa}
                                    </p>
                                  </div>
                                </motion.button>
                                </motion.div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Layout Density & Text Scale */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className={`${CARD} space-y-2.5 p-4`}>
                            <p className="text-xs font-bold text-zinc-200">
                              Message Density
                            </p>
                            <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.07] bg-black/30 p-1 shadow-[inset_0_1px_2px_rgb(0_0_0/0.35)]">
                              {(["comfortable", "compact"] as MessageDensity[]).map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => onUpdatePrefs({ messageDensity: d })}
                                  className={`relative isolate rounded-[var(--siq-r-sm)] px-3 py-2 text-xs font-semibold capitalize transition-colors duration-200 ${
                                    appPrefs.messageDensity === d
                                      ? "text-emerald-300"
                                      : "text-zinc-400 hover:text-zinc-200"
                                  }`}
                                >
                                  {appPrefs.messageDensity === d && (
                                    <motion.span
                                      layoutId="siq-settings-density"
                                      className={SEGMENT_PILL}
                                      transition={SEGMENT_SPRING}
                                    />
                                  )}
                                  {d}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className={`${CARD} space-y-2.5 p-4`}>
                            <p className="text-xs font-bold text-zinc-200">
                              Chat Text Size
                            </p>
                            <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/[0.07] bg-black/30 p-1 shadow-[inset_0_1px_2px_rgb(0_0_0/0.35)]">
                              {(
                                [
                                  ["sm", "Small"],
                                  ["md", "Default"],
                                  ["lg", "Large"],
                                ] as Array<[TextScale, string]>
                              ).map(([scale, label]) => (
                                <button
                                  key={scale}
                                  type="button"
                                  onClick={() => onUpdatePrefs({ textScale: scale })}
                                  className={`relative isolate rounded-[var(--siq-r-sm)] px-2.5 py-2 text-xs font-semibold transition-colors duration-200 ${
                                    appPrefs.textScale === scale
                                      ? "text-emerald-300"
                                      : "text-zinc-400 hover:text-zinc-200"
                                  }`}
                                >
                                  {appPrefs.textScale === scale && (
                                    <motion.span
                                      layoutId="siq-settings-text-scale"
                                      className={SEGMENT_PILL}
                                      transition={SEGMENT_SPRING}
                                    />
                                  )}
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5`}>
                          <div>
                            <p className="text-xs font-semibold text-zinc-100">
                              UI Animations
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              Smooth transitions for dropdowns, search, modals, and menus. Turn off for lower CPU &amp; GPU usage.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePrefs({
                                reduceMotion: !appPrefs.reduceMotion,
                              })
                            }
                            className={togglePillClass(!appPrefs.reduceMotion)}
                          >
                            <StateDot on={!appPrefs.reduceMotion} />
                            {appPrefs.reduceMotion ? "Off" : "On"}
                          </button>
                        </div>

                        <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-3.5`}>
                          <div>
                            <p className="text-xs font-semibold text-zinc-100">
                              Show Members Sidebar
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              Display the right-hand online/offline member rail on desktop.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePrefs({
                                showMembersSidebar: !appPrefs.showMembersSidebar,
                              })
                            }
                            className={togglePillClass(appPrefs.showMembersSidebar)}
                          >
                            <StateDot on={appPrefs.showMembersSidebar} />
                            {appPrefs.showMembersSidebar ? "Visible" : "Hidden"}
                          </button>
                        </div>
                      </div>
                      );
                    })()}

                    {/* Narrow layout Log Out: end of content, never next to Close */}
                    <div className="border-t border-white/[0.06] pt-4 md:hidden">
                      <button
                        type="button"
                        onClick={() => void handleLogOut()}
                        className="siq-press flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 py-3 text-xs font-bold text-rose-300 hover:bg-rose-500/15"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>Log Out</span>
                      </button>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </motion.div>

          {/* Interactive Avatar / Banner Cropper */}
          <ImageCropModal
            file={cropRequest?.file ?? null}
            mode={cropRequest?.mode ?? "avatar"}
            onCancel={() => setCropRequest(null)}
            onCropped={(file) => {
              if (cropRequest) {
                void handleCroppedImage(cropRequest.mode, file);
              }
            }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
