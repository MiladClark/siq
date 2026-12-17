"use client";

import { MotionGlobalConfig } from "motion/react";
import type { NoiseCancellationMode } from "@siq/shared/lib/noise-processor";
import { isMobileWeb } from "@siq/shared/lib/mobile";
import { DEFAULT_SIQ_DSP_CONFIG, type SiqDspConfig } from "@siq/shared/lib/siq-audio-worklet";
import {
  DEFAULT_APP_HOTKEYS,
  normalizeHotkeyCombo,
  type AppHotkeys,
} from "@siq/shared/lib/hotkeys";

export type VoiceInputMode = "voice-activity" | "push-to-talk";
export type VoiceQualityProfile = "low-bandwidth" | "balanced" | "studio";

export interface VoiceAudioSettings {
  /** Master microphone gain percentage (0 – 250, 100 = unity 0 dB) */
  inputGainPct: number;
  /** Master headset/speaker output percentage (0 – 200, 100 = unity) */
  outputVolumePct: number;
  /** Voice Activity (open mic) or Push-to-Talk */
  inputMode: VoiceInputMode;
  /** KeyboardEvent.code bound for Push-to-Talk (e.g. "KeyV", "AltRight") */
  pttKey: string;
  /** Push-to-Talk release hold delay in ms (0 – 600) */
  pttReleaseDelayMs: number;
  /** Bandwidth & quality preset (tailored for both Iran and global routes) */
  voiceQuality: VoiceQualityProfile;
  /** Opus RED redundant packet-loss recovery (great for high-ping/lossy routes) */
  packetLossRecovery: boolean;
  /** Discontinuous Transmission — saves uplink bandwidth during silence */
  dtxEnabled: boolean;
  /** Custom SIQ Cancellation Studio DSP configuration */
  siqDsp: SiqDspConfig;
}

export const DEFAULT_VOICE_AUDIO_SETTINGS: VoiceAudioSettings = {
  inputGainPct: 100,
  outputVolumePct: 100,
  inputMode: "voice-activity",
  pttKey: "KeyV",
  pttReleaseDelayMs: 160,
  voiceQuality: "balanced",
  packetLossRecovery: true,
  dtxEnabled: true,
  siqDsp: DEFAULT_SIQ_DSP_CONFIG,
};

export type ScreenResolutionOption = "720p" | "1080p" | "1440p" | "2160p" | "source";
export type ScreenFpsOption = 15 | 30 | 60;
export type ScreenModeOption = "motion" | "detail";
export type ScreenCodecOption = "vp9" | "h264" | "vp8";

export interface ScreenShareConfig {
  resolution: ScreenResolutionOption;
  fps: ScreenFpsOption;
  mode: ScreenModeOption;
  codec: ScreenCodecOption;
  bitrateMbps: number;
  shareAudio: boolean;
}

export type MessageDensity = "comfortable" | "compact";
export type TextScale = "sm" | "md" | "lg";
export type AppColorMode = "dark" | "light";
export type AppFontPreset = "geist" | "plex" | "manrope" | "rubik";
export type AppThemeId =
  | "emerald"
  | "cobalt"
  | "teal"
  | "rose"
  | "amber"
  | "coral"
  | "silver";

export interface FontPresetMeta {
  id: AppFontPreset;
  name: string;
  subtitle: string;
  sampleEn: string;
  sampleFa: string;
  cssFamily: string;
}

export const APP_FONT_PRESETS: FontPresetMeta[] = [
  {
    id: "geist",
    name: "Geist × Milad",
    subtitle: "Studio Precision · Default",
    sampleEn: "Crystal voice · 14ms",
    sampleFa: "صدای شفاف استودیویی",
    cssFamily: "var(--font-milad), var(--font-geist-sans), sans-serif",
  },
  {
    id: "plex",
    name: "IBM Plex × Milad",
    subtitle: "Technical · Engineering",
    sampleEn: "Crystal voice · 14ms",
    sampleFa: "صدای شفاف استودیویی",
    cssFamily: "var(--font-milad), var(--font-ibm-plex), sans-serif",
  },
  {
    id: "manrope",
    name: "Manrope × Milad",
    subtitle: "Balanced · Effortless Read",
    sampleEn: "Crystal voice · 14ms",
    sampleFa: "صدای شفاف استودیویی",
    cssFamily: "var(--font-milad), var(--font-manrope), sans-serif",
  },
  {
    id: "rubik",
    name: "Rubik × Milad",
    subtitle: "Soft Geometric · Rounded",
    sampleEn: "Crystal voice · 14ms",
    sampleFa: "صدای شفاف استودیویی",
    cssFamily: "var(--font-milad), var(--font-rubik), sans-serif",
  },
];

export interface ThemePresetMeta {
  id: AppThemeId;
  name: string;
  vibe: string;
  primary: string;
  light: string;
  deep: string;
  darkBg: string;
  lightBg: string;
}

export const APP_THEME_PRESETS: ThemePresetMeta[] = [
  {
    id: "emerald",
    name: "Obsidian Emerald",
    vibe: "Signature Studio",
    primary: "#10B981",
    light: "#34D399",
    deep: "#059669",
    darkBg: "#0c1512",
    lightBg: "#ebf6f1",
  },
  {
    id: "cobalt",
    name: "Electric Cobalt",
    vibe: "Midnight Precision",
    primary: "#4C9AFF",
    light: "#79B6FF",
    deep: "#2563EB",
    darkBg: "#0d1320",
    lightBg: "#ecf2fc",
  },
  {
    id: "teal",
    name: "Glacial Teal",
    vibe: "Nordic Fjord",
    primary: "#14B8A6",
    light: "#2DD4BF",
    deep: "#0D9488",
    darkBg: "#0a1617",
    lightBg: "#e9f7f6",
  },
  {
    id: "rose",
    name: "Crimson Rose",
    vibe: "Velvet Charcoal",
    primary: "#F43F5E",
    light: "#FB7185",
    deep: "#E11D48",
    darkBg: "#190e13",
    lightBg: "#fceef1",
  },
  {
    id: "amber",
    name: "Analog Gold",
    vibe: "Warm Espresso",
    primary: "#F59E0B",
    light: "#FBBF24",
    deep: "#D97706",
    darkBg: "#17130b",
    lightBg: "#fbf5e7",
  },
  {
    id: "coral",
    name: "Burnt Coral",
    vibe: "Smoked Terracotta",
    primary: "#F97316",
    light: "#FB923C",
    deep: "#EA580C",
    darkBg: "#1a110d",
    lightBg: "#fcf1ea",
  },
  {
    id: "silver",
    name: "Swiss Monochrome",
    vibe: "Pure Graphite",
    primary: "#D4D4DA",
    light: "#FAFAFA",
    deep: "#9CA3AF",
    darkBg: "#111114",
    lightBg: "#f2f3f5",
  },
];

export const CUSTOM_ACCENT_SWATCHES: readonly string[] = [
  "#10B981",
  "#14B8A6",
  "#06B6D4",
  "#3B82F6",
  "#6366F1",
  "#8B5CF6",
  "#EC4899",
  "#F43F5E",
  "#F97316",
  "#F59E0B",
  "#84CC16",
  "#E4E4E7",
];

export const CUSTOM_DARK_BG_SWATCHES: readonly string[] = [
  "#09090B",
  "#0B101B",
  "#0A1412",
  "#0C1519",
  "#120D1A",
  "#1A0E13",
  "#18120C",
  "#13151A",
  "#0D140E",
  "#171110",
];

export const CUSTOM_LIGHT_BG_SWATCHES: readonly string[] = [
  "#F4F5F7",
  "#EDF2FC",
  "#ECF7F2",
  "#EAF6F8",
  "#F3EFFB",
  "#FCEEF2",
  "#FBF5EA",
  "#F6F1EB",
  "#EEF5EE",
  "#FFFFFF",
];

export interface LastVoiceChannelRef {
  id: string;
  name: string;
  slug: string;
  serverId?: string | null;
  dmConversationId?: string | null;
}

export interface AppPreferences {
  noiseMode: NoiseCancellationMode;
  echoCancellation: boolean;
  autoGainControl: boolean;
  voiceAudio: VoiceAudioSettings;
  toastsEnabled: boolean;
  /** OS notifications (Windows toast / browser) while the app is in the background */
  systemNotifications: boolean;
  /** Allow members to poke you with a sound & toast alert */
  allowPokes: boolean;
  androidCallAlerts: boolean;
  messageDensity: MessageDensity;
  textScale: TextScale;
  colorMode: AppColorMode;
  fontPreset: AppFontPreset;
  theme: AppThemeId;
  customAccentHex: string | null;
  /** Optional custom base background color (overrides theme surface background) */
  customBgHex: string | null;
  /** Surface tint intensity when custom accent/background is active (0..100) */
  surfaceTintStrength: number;
  /** Disable all CSS & JS UI animations (dropdowns, search, modals, hover springs) for lower CPU/GPU usage */
  reduceMotion: boolean;
  /** Last joined voice channel — powers the Discord-style header Reconnect button across disconnects & restarts */
  lastVoiceChannel: LastVoiceChannelRef | null;
  /** Persisted audio/video hardware device selections */
  selectedAudioInputId: string;
  selectedAudioOutputId: string;
  selectedVideoInputId: string;
  showMembersSidebar: boolean;
  screenShareConfig: ScreenShareConfig;
  hotkeys: AppHotkeys;
}

export const DEFAULT_SCREEN_SHARE_CONFIG: ScreenShareConfig = {
  resolution: "1080p",
  fps: 60,
  mode: "motion",
  codec: "vp9",
  bitrateMbps: 8,
  shareAudio: true,
};

export const DEFAULT_APP_THEME: AppThemeId = "cobalt";

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  noiseMode: "siq",
  echoCancellation: true,
  autoGainControl: true,
  voiceAudio: DEFAULT_VOICE_AUDIO_SETTINGS,
  toastsEnabled: true,
  systemNotifications: true,
  allowPokes: true,
  androidCallAlerts: false,
  messageDensity: "comfortable",
  textScale: "md",
  colorMode: "dark",
  fontPreset: "geist",
  theme: DEFAULT_APP_THEME,
  customAccentHex: null,
  customBgHex: null,
  surfaceTintStrength: 55,
  reduceMotion: false,
  lastVoiceChannel: null,
  selectedAudioInputId: "",
  selectedAudioOutputId: "",
  selectedVideoInputId: "",
  showMembersSidebar: true,
  screenShareConfig: DEFAULT_SCREEN_SHARE_CONFIG,
  hotkeys: DEFAULT_APP_HOTKEYS,
};

const STORAGE_KEY = "siq_app_prefs_v1";
const VALID_THEME_IDS: readonly AppThemeId[] = [
  "emerald",
  "cobalt",
  "teal",
  "rose",
  "amber",
  "coral",
  "silver",
];

function normalizeThemeId(raw: unknown): AppThemeId {
  if (typeof raw !== "string") return DEFAULT_APP_THEME;
  if ((VALID_THEME_IDS as readonly string[]).includes(raw)) {
    return raw as AppThemeId;
  }
  switch (raw) {
    case "cyan":
      return "teal";
    case "forest":
      return "emerald";
    case "crimson":
      return "rose";
    case "mocha":
      return "amber";
    case "indigo":
    case "violet":
    case "slate":
      return "cobalt";
    default:
      return DEFAULT_APP_THEME;
  }
}

function normalizeHex(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : null;
}

export interface PreferencesDiskBridge {
  load: () => Promise<string | null>;
  save: (json: string | null) => Promise<void>;
}

let diskBridge: PreferencesDiskBridge | null = null;

export function registerPreferencesDiskBridge(bridge: PreferencesDiskBridge | null): void {
  diskBridge = bridge;
}

type StoredPreferencesPayload = Partial<AppPreferences> & { _updatedAt?: number };

function parsePreferencesJson(raw: string | null): { prefs: AppPreferences; updatedAt: number } | null {
  if (!raw) return null;
  const defaults: AppPreferences = isMobileWeb()
    ? { ...DEFAULT_APP_PREFERENCES, noiseMode: "standard" }
    : DEFAULT_APP_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as StoredPreferencesPayload;
    if (!parsed || typeof parsed !== "object") return null;
    const knownModes: readonly string[] = [
      "siq", "dfn3", "krisp", "gtcrn", "rnnoise", "rnnoise-gate", "speex", "gate", "standard", "off",
    ];
    const tint =
      typeof parsed.surfaceTintStrength === "number" && Number.isFinite(parsed.surfaceTintStrength)
        ? Math.max(0, Math.min(100, Math.round(parsed.surfaceTintStrength)))
        : defaults.surfaceTintStrength;
    const rawLast = parsed.lastVoiceChannel;
    const lastVoiceChannel: LastVoiceChannelRef | null =
      rawLast &&
      typeof rawLast === "object" &&
      typeof rawLast.id === "string" &&
      rawLast.id.length > 0 &&
      typeof rawLast.name === "string" &&
      rawLast.name.length > 0 &&
      typeof rawLast.slug === "string" &&
      rawLast.slug.length > 0
        ? {
            id: rawLast.id,
            name: rawLast.name,
            slug: rawLast.slug,
            serverId: typeof rawLast.serverId === "string" ? rawLast.serverId : null,
            dmConversationId:
              typeof rawLast.dmConversationId === "string" ? rawLast.dmConversationId : null,
          }
        : null;
    const prefs: AppPreferences = {
      ...DEFAULT_APP_PREFERENCES,
      ...parsed,
      colorMode: parsed.colorMode === "light" ? "light" : "dark",
      theme: normalizeThemeId(parsed.theme),
      customAccentHex: normalizeHex(parsed.customAccentHex),
      customBgHex: normalizeHex(parsed.customBgHex),
      surfaceTintStrength: tint,
      reduceMotion: parsed.reduceMotion === true,
      lastVoiceChannel,
      allowPokes: typeof parsed.allowPokes === "boolean" ? parsed.allowPokes : defaults.allowPokes,
      selectedAudioInputId:
        typeof parsed.selectedAudioInputId === "string" ? parsed.selectedAudioInputId : "",
      selectedAudioOutputId:
        typeof parsed.selectedAudioOutputId === "string" ? parsed.selectedAudioOutputId : "",
      selectedVideoInputId:
        typeof parsed.selectedVideoInputId === "string" ? parsed.selectedVideoInputId : "",
      noiseMode:
        typeof parsed.noiseMode === "string" && knownModes.includes(parsed.noiseMode)
          ? parsed.noiseMode
          : defaults.noiseMode,
      voiceAudio: {
        ...DEFAULT_VOICE_AUDIO_SETTINGS,
        ...(parsed.voiceAudio ?? {}),
        siqDsp: {
          ...DEFAULT_SIQ_DSP_CONFIG,
          ...(parsed.voiceAudio?.siqDsp ?? {}),
        },
      },
      screenShareConfig: {
        ...DEFAULT_SCREEN_SHARE_CONFIG,
        ...(parsed.screenShareConfig ?? {}),
      },
      hotkeys: {
        toggleMute:
          parsed.hotkeys && typeof parsed.hotkeys.toggleMute === "string"
            ? normalizeHotkeyCombo(parsed.hotkeys.toggleMute)
            : DEFAULT_APP_HOTKEYS.toggleMute,
        toggleDeafen:
          parsed.hotkeys && typeof parsed.hotkeys.toggleDeafen === "string"
            ? normalizeHotkeyCombo(parsed.hotkeys.toggleDeafen)
            : DEFAULT_APP_HOTKEYS.toggleDeafen,
        toggleCamera:
          parsed.hotkeys && typeof parsed.hotkeys.toggleCamera === "string"
            ? normalizeHotkeyCombo(parsed.hotkeys.toggleCamera)
            : DEFAULT_APP_HOTKEYS.toggleCamera,
        toggleScreenShare:
          parsed.hotkeys && typeof parsed.hotkeys.toggleScreenShare === "string"
            ? normalizeHotkeyCombo(parsed.hotkeys.toggleScreenShare)
            : DEFAULT_APP_HOTKEYS.toggleScreenShare,
        disconnectVoice:
          parsed.hotkeys && typeof parsed.hotkeys.disconnectVoice === "string"
            ? normalizeHotkeyCombo(parsed.hotkeys.disconnectVoice)
            : DEFAULT_APP_HOTKEYS.disconnectVoice,
      },
    };
    const updatedAt =
      typeof parsed._updatedAt === "number" && Number.isFinite(parsed._updatedAt)
        ? parsed._updatedAt
        : 0;
    return { prefs, updatedAt };
  } catch {
    return null;
  }
}

function parseHexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  weightB: number
): string {
  const w = Math.max(0, Math.min(1, weightB));
  const r = Math.round(a[0] * (1 - w) + b[0] * w);
  const g = Math.round(a[1] * (1 - w) + b[1] * w);
  const bl = Math.round(a[2] * (1 - w) + b[2] * w);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${bl.toString(16).padStart(2, "0")}`;
}

export const PREFS_UPDATED_EVENT = "siq:prefs-updated";

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function applyAppearancePreferences(
  prefs: Pick<
    AppPreferences,
    "colorMode" | "fontPreset" | "theme" | "customAccentHex" | "customBgHex" | "surfaceTintStrength"
  > & { reduceMotion?: boolean }
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const mode: AppColorMode = prefs.colorMode === "light" ? "light" : "dark";
  root.dataset.mode = mode;
  root.classList.toggle("dark", mode === "dark");
  root.classList.toggle("light", mode === "light");
  root.dataset.font = prefs.fontPreset || "geist";
  root.dataset.theme = prefs.theme || DEFAULT_APP_THEME;
  const reduceMotion = Boolean(prefs.reduceMotion);
  root.dataset.motion = reduceMotion ? "reduced" : "full";
  MotionGlobalConfig.skipAnimations = reduceMotion;

  const accentRgb = prefs.customAccentHex ? parseHexToRgb(prefs.customAccentHex) : null;
  if (accentRgb) {
    const primary = `#${accentRgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    const lighter200 = mixRgb(accentRgb, [255, 255, 255], 0.62);
    const lighter300 = mixRgb(accentRgb, [255, 255, 255], 0.42);
    const light400 = mixRgb(accentRgb, [255, 255, 255], 0.22);
    const deep600 = mixRgb(accentRgb, [0, 0, 0], 0.18);
    const accentFg = relativeLuminance(accentRgb) > 0.42 ? "#09090b" : "#ffffff";
    root.style.setProperty("--color-emerald-200", lighter200);
    root.style.setProperty("--color-emerald-300", lighter300);
    root.style.setProperty("--color-emerald-400", light400);
    root.style.setProperty("--color-emerald-500", primary);
    root.style.setProperty("--color-emerald-600", deep600);
    root.style.setProperty("--siq-accent-rgb", `${accentRgb[0]} ${accentRgb[1]} ${accentRgb[2]}`);
    root.style.setProperty("--siq-accent-fg", accentFg);
  } else {
    root.style.removeProperty("--color-emerald-200");
    root.style.removeProperty("--color-emerald-300");
    root.style.removeProperty("--color-emerald-400");
    root.style.removeProperty("--color-emerald-500");
    root.style.removeProperty("--color-emerald-600");
    root.style.removeProperty("--siq-accent-rgb");
    root.style.removeProperty("--siq-accent-fg");
  }

  const bgRgb = prefs.customBgHex ? parseHexToRgb(prefs.customBgHex) : null;
  const strength = Math.max(0, Math.min(100, prefs.surfaceTintStrength ?? 55)) / 100;

  if (bgRgb) {
    // User chose an explicit custom background base color: derive 5 crisp solid tone steps
    if (mode === "light") {
      // Keep light surfaces crisp & legible even if user picks a deep color
      const baseRgb: [number, number, number] =
        relativeLuminance(bgRgb) < 0.45
          ? [
              Math.round(246 * (1 - 0.16 * strength) + bgRgb[0] * (0.16 * strength)),
              Math.round(248 * (1 - 0.16 * strength) + bgRgb[1] * (0.16 * strength)),
              Math.round(251 * (1 - 0.16 * strength) + bgRgb[2] * (0.16 * strength)),
            ]
          : bgRgb;
      root.style.setProperty("--siq-frame", mixRgb(baseRgb, [15, 23, 42], 0.06));
      root.style.setProperty("--siq-sidebar", mixRgb(baseRgb, [15, 23, 42], 0.025));
      root.style.setProperty("--siq-content", mixRgb(baseRgb, [255, 255, 255], 0.55));
      root.style.setProperty("--siq-raised", mixRgb(baseRgb, [255, 255, 255], 0.85));
      root.style.setProperty("--siq-sunken", mixRgb(baseRgb, [15, 23, 42], 0.09));
    } else {
      // Keep dark surfaces comfortable & readable even if user picks a bright color
      const baseRgb: [number, number, number] =
        relativeLuminance(bgRgb) > 0.12
          ? [
              Math.round(13 * (1 - 0.24 * strength) + bgRgb[0] * (0.24 * strength)),
              Math.round(14 * (1 - 0.24 * strength) + bgRgb[1] * (0.24 * strength)),
              Math.round(18 * (1 - 0.24 * strength) + bgRgb[2] * (0.24 * strength)),
            ]
          : bgRgb;
      root.style.setProperty("--siq-frame", mixRgb(baseRgb, [0, 0, 0], 0.28));
      root.style.setProperty("--siq-sidebar", baseRgb.length ? mixRgb(baseRgb, [255, 255, 255], 0.02) : "#101014");
      root.style.setProperty("--siq-content", mixRgb(baseRgb, [255, 255, 255], 0.055));
      root.style.setProperty("--siq-raised", mixRgb(baseRgb, [255, 255, 255], 0.105));
      root.style.setProperty("--siq-sunken", mixRgb(baseRgb, [0, 0, 0], 0.18));
    }
  } else if (accentRgb) {
    // Derive subtle-to-bold tinted surfaces from custom accent + strength slider
    const wFrame = (mode === "light" ? 0.18 : 0.11) * strength;
    const wSide = (mode === "light" ? 0.12 : 0.13) * strength;
    const wContent = (mode === "light" ? 0.05 : 0.13) * strength;
    const wRaised = (mode === "light" ? 0.02 : 0.16) * strength;
    const wSunken = (mode === "light" ? 0.15 : 0.11) * strength;
    if (mode === "light") {
      root.style.setProperty("--siq-frame", mixRgb([236, 239, 244], accentRgb, wFrame));
      root.style.setProperty("--siq-sidebar", mixRgb([244, 246, 250], accentRgb, wSide));
      root.style.setProperty("--siq-content", mixRgb([252, 253, 255], accentRgb, wContent));
      root.style.setProperty("--siq-raised", mixRgb([255, 255, 255], accentRgb, wRaised));
      root.style.setProperty("--siq-sunken", mixRgb([230, 234, 241], accentRgb, wSunken));
    } else {
      root.style.setProperty("--siq-frame", mixRgb([9, 10, 13], accentRgb, wFrame));
      root.style.setProperty("--siq-sidebar", mixRgb([15, 16, 21], accentRgb, wSide));
      root.style.setProperty("--siq-content", mixRgb([19, 21, 26], accentRgb, wContent));
      root.style.setProperty("--siq-raised", mixRgb([26, 28, 35], accentRgb, wRaised));
      root.style.setProperty("--siq-sunken", mixRgb([11, 12, 16], accentRgb, wSunken));
    }
  } else {
    root.style.removeProperty("--siq-frame");
    root.style.removeProperty("--siq-sidebar");
    root.style.removeProperty("--siq-content");
    root.style.removeProperty("--siq-raised");
    root.style.removeProperty("--siq-sunken");
  }
}

export function loadAppPreferences(): AppPreferences {
  if (typeof window === "undefined") return DEFAULT_APP_PREFERENCES;
  // Publish the browser's own WebRTC mic track on phones by default. A suspended
  // AudioWorklet can otherwise silence capture while WebRTC is still connected.
  const defaults: AppPreferences = isMobileWeb()
    ? { ...DEFAULT_APP_PREFERENCES, noiseMode: "standard" }
    : DEFAULT_APP_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = parsePreferencesJson(raw);
    return parsed ? parsed.prefs : defaults;
  } catch {
    return defaults;
  }
}

export function saveAppPreferences(prefs: AppPreferences): void {
  applyAppearancePreferences(prefs);
  if (typeof window === "undefined") return;
  const serialized = JSON.stringify({ ...prefs, _updatedAt: Date.now() });
  try {
    window.localStorage.setItem(STORAGE_KEY, serialized);
    window.dispatchEvent(new CustomEvent<AppPreferences>(PREFS_UPDATED_EVENT, { detail: prefs }));
  } catch {
    // ignore quota errors
  }
  if (diskBridge) {
    void diskBridge.save(serialized).catch(() => {});
  }
}

/**
 * Desktop startup sync: reconciles WebView2 localStorage with the atomic JSON file
 * stored in %APPDATA% so preferences never reset across WebView2 cache wipes or fast quits.
 */
export async function hydratePreferencesFromDisk(): Promise<AppPreferences | null> {
  if (typeof window === "undefined" || !diskBridge) return null;
  try {
    const diskRaw = await diskBridge.load();
    const localRaw = window.localStorage.getItem(STORAGE_KEY);
    const diskParsed = parsePreferencesJson(diskRaw);
    const localParsed = parsePreferencesJson(localRaw);

    if (diskParsed && (!localParsed || diskParsed.updatedAt > localParsed.updatedAt)) {
      const normalized = JSON.stringify({
        ...diskParsed.prefs,
        _updatedAt: diskParsed.updatedAt || Date.now(),
      });
      window.localStorage.setItem(STORAGE_KEY, normalized);
      applyAppearancePreferences(diskParsed.prefs);
      window.dispatchEvent(
        new CustomEvent<AppPreferences>(PREFS_UPDATED_EVENT, { detail: diskParsed.prefs })
      );
      return diskParsed.prefs;
    }

    if (localParsed && !diskParsed) {
      // Back up existing WebView2 preferences to disk immediately
      const backup = JSON.stringify({
        ...localParsed.prefs,
        _updatedAt: localParsed.updatedAt || Date.now(),
      });
      void diskBridge.save(backup).catch(() => {});
      return localParsed.prefs;
    }
    return localParsed?.prefs ?? null;
  } catch {
    return null;
  }
}

/**
 * Atomically merges a partial update onto the LATEST persisted preferences in localStorage
 * so separate owners (WorkspaceShell & VoiceProvider) can never clobber each other's settings.
 */
export function patchAppPreferences(patch: Partial<AppPreferences>): AppPreferences {
  const latest = loadAppPreferences();
  const next: AppPreferences = {
    ...latest,
    ...patch,
    voiceAudio: patch.voiceAudio
      ? {
          ...latest.voiceAudio,
          ...patch.voiceAudio,
          siqDsp: {
            ...latest.voiceAudio.siqDsp,
            ...(patch.voiceAudio.siqDsp ?? {}),
          },
        }
      : latest.voiceAudio,
    screenShareConfig: patch.screenShareConfig
      ? { ...latest.screenShareConfig, ...patch.screenShareConfig }
      : latest.screenShareConfig,
    hotkeys: patch.hotkeys ? { ...latest.hotkeys, ...patch.hotkeys } : latest.hotkeys,
  };
  saveAppPreferences(next);
  return next;
}

export function clearLocalWorkspaceData(): void {
  applyAppearancePreferences(DEFAULT_APP_PREFERENCES);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem("siq_user_volumes_v1");
    window.localStorage.removeItem("siq_ui_sounds_v1");
    window.dispatchEvent(
      new CustomEvent<AppPreferences>(PREFS_UPDATED_EVENT, { detail: DEFAULT_APP_PREFERENCES })
    );
  } catch {
    // ignore
  }
  if (diskBridge) {
    void diskBridge.save(null).catch(() => {});
  }
}
