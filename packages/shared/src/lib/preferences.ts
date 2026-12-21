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
export type AppThemeId =
  | "studio"
  | "onyx"
  | "cobalt"
  | "chroma"
  | "ocean"
  | "raincloud"
  | "crimson"
  | "forest"
  | "sunset"
  | "cotton"
  | "aurora";

export interface ThemeModePalette {
  frame: string;
  sidebar: string;
  content: string;
  raised: string;
  sunken: string;
  dock: string;
  swatchGradient: string;
  accentFg: string;
}

export interface ThemePresetMeta {
  id: AppThemeId;
  name: string;
  vibe: string;
  primary: string;
  light: string;
  deep: string;
  lightPrimary: string;
  dark: ThemeModePalette;
  lightMode: ThemeModePalette;
}

export const APP_THEME_PRESETS: ThemePresetMeta[] = [
  {
    id: "studio", name: "Siqord Studio", vibe: "Warm graphite",
    primary: "#FF9159", light: "#FFB58C", deep: "#EB783E", lightPrimary: "#B94713",
    dark: {
      frame: "#121214", sidebar: "#18181A", content: "#101012", raised: "#222225",
      sunken: "#101012", dock: "#1A1A1D", accentFg: "#211510",
      swatchGradient: "linear-gradient(130deg, #503326, #201b1a 53%, #101012)",
    },
    lightMode: {
      frame: "#F5EDE8", sidebar: "#FCF8F5", content: "#FFFFFF", raised: "#FFFFFF",
      sunken: "#F4EFEB", dock: "#FFE9DB", accentFg: "#FFFFFF",
      swatchGradient: "linear-gradient(130deg, #FFD3B9, #FFF7F2 60%, white)",
    },
  },
  {
    id: "onyx",
    name: "Discord Onyx",
    vibe: "Classic Blurple",
    primary: "#5865F2",
    light: "#7983F5",
    deep: "#4752C4",
    lightPrimary: "#5865F2",
    dark: {
      frame: "#121214",
      sidebar: "#17171A",
      content: "#1B1B1F",
      raised: "#232329",
      sunken: "#0F0F12",
      dock: "#1F2029",
      swatchGradient: "linear-gradient(135deg, #272833 0%, #17171B 52%, #111114 100%)",
      accentFg: "#FFFFFF",
    },
    lightMode: {
      frame: "#E3E5E8",
      sidebar: "#F2F3F5",
      content: "#FFFFFF",
      raised: "#FFFFFF",
      sunken: "#EBEDEF",
      dock: "#E7E9F8",
      swatchGradient: "linear-gradient(135deg, #FFFFFF 0%, #ECEEF4 55%, #DFE3EE 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "cobalt",
    name: "Midnight Cobalt",
    vibe: "Sapphire Depth",
    primary: "#5865F2",
    light: "#818CF8",
    deep: "#3B49DF",
    lightPrimary: "#4752C4",
    dark: {
      frame: "#080B1C",
      sidebar: "#0E1538",
      content: "#0D1333",
      raised: "#162052",
      sunken: "#060917",
      dock: "#21308A",
      swatchGradient: "linear-gradient(135deg, #25389E 0%, #111A4D 52%, #070A1C 100%)",
      accentFg: "#FFFFFF",
    },
    lightMode: {
      frame: "#DCE6FA",
      sidebar: "#E7EFFC",
      content: "#F3F7FE",
      raised: "#FFFFFF",
      sunken: "#D4E0F8",
      dock: "#C7D4FA",
      swatchGradient: "linear-gradient(135deg, #F4F7FF 0%, #DCE6FC 55%, #B9CBF9 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "chroma",
    name: "Chroma Glow",
    vibe: "Neon Violet",
    primary: "#9D6BFF",
    light: "#C084FC",
    deep: "#7C3AED",
    lightPrimary: "#7C3AED",
    dark: {
      frame: "#12091C",
      sidebar: "#1D102E",
      content: "#170C26",
      raised: "#26153D",
      sunken: "#0D0615",
      dock: "#3D278C",
      swatchGradient: "linear-gradient(135deg, #43C6AC 0%, #7C3AED 48%, #DB2777 100%)",
      accentFg: "#FFFFFF",
    },
    lightMode: {
      frame: "#EBE4FA",
      sidebar: "#F1ECFC",
      content: "#F9F5FE",
      raised: "#FFFFFF",
      sunken: "#E3DAF8",
      dock: "#D3C8FA",
      swatchGradient: "linear-gradient(135deg, #D8F5EE 0%, #E7DDFC 50%, #FADCEF 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "ocean",
    name: "Under the Sea",
    vibe: "Deep Ocean",
    primary: "#2DD4BF",
    light: "#5EEAD4",
    deep: "#0D9488",
    lightPrimary: "#0D9488",
    dark: {
      frame: "#06121A",
      sidebar: "#0B1E2A",
      content: "#091B26",
      raised: "#112D3E",
      sunken: "#040E14",
      dock: "#173F63",
      swatchGradient: "linear-gradient(135deg, #16989D 0%, #0D354A 52%, #06131C 100%)",
      accentFg: "#041614",
    },
    lightMode: {
      frame: "#D8EFF2",
      sidebar: "#E4F4F6",
      content: "#F3FAFB",
      raised: "#FFFFFF",
      sunken: "#CEEAF0",
      dock: "#BDE5EC",
      swatchGradient: "linear-gradient(135deg, #E8FAFA 0%, #CBEFF2 55%, #AEDEE8 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "raincloud",
    name: "Raincloud Slate",
    vibe: "Smoky Indigo",
    primary: "#7986CB",
    light: "#9FA8DA",
    deep: "#5C6BC0",
    lightPrimary: "#4F5BD5",
    dark: {
      frame: "#0E1019",
      sidebar: "#141827",
      content: "#131522",
      raised: "#1E2235",
      sunken: "#0A0C13",
      dock: "#27326D",
      swatchGradient: "linear-gradient(135deg, #546089 0%, #24293F 55%, #0E1019 100%)",
      accentFg: "#FFFFFF",
    },
    lightMode: {
      frame: "#E2E6F0",
      sidebar: "#ECF0F7",
      content: "#F6F8FC",
      raised: "#FFFFFF",
      sunken: "#D8DFED",
      dock: "#CCD4EC",
      swatchGradient: "linear-gradient(135deg, #F8FAFE 0%, #E3E9F5 55%, #C8D2EA 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "crimson",
    name: "Crimson Velvet",
    vibe: "Midnight Plum",
    primary: "#F43F5E",
    light: "#FB7185",
    deep: "#E11D48",
    lightPrimary: "#E11D48",
    dark: {
      frame: "#0B0614",
      sidebar: "#150A22",
      content: "#11081D",
      raised: "#201133",
      sunken: "#07040E",
      dock: "#2D1E6E",
      swatchGradient: "linear-gradient(135deg, #9F1239 0%, #2E1042 52%, #090512 100%)",
      accentFg: "#FFFFFF",
    },
    lightMode: {
      frame: "#F6E2E8",
      sidebar: "#F9ECF0",
      content: "#FDF6F8",
      raised: "#FFFFFF",
      sunken: "#F1D6DF",
      dock: "#E8CBE4",
      swatchGradient: "linear-gradient(135deg, #FFF5F8 0%, #F8DFE9 55%, #EBD5F2 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "forest",
    name: "Pine Forest",
    vibe: "Dark Pine · Mint",
    primary: "#10B981",
    light: "#34D399",
    deep: "#059669",
    lightPrimary: "#059669",
    dark: {
      frame: "#0B140E",
      sidebar: "#122117",
      content: "#101D14",
      raised: "#1A2E20",
      sunken: "#08100A",
      dock: "#1E3B2B",
      swatchGradient: "linear-gradient(135deg, #2B593B 0%, #162B1D 52%, #0A130C 100%)",
      accentFg: "#04160E",
    },
    lightMode: {
      frame: "#DCF0E5",
      sidebar: "#E6F5EC",
      content: "#F3FBF6",
      raised: "#FFFFFF",
      sunken: "#D1EAD9",
      dock: "#C6CEFA",
      swatchGradient: "linear-gradient(135deg, #F0FAF4 0%, #D4F0E0 55%, #B8E4CB 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "sunset",
    name: "Sunset Dusk",
    vibe: "Mocha · Citrus",
    primary: "#F59E0B",
    light: "#FBBF24",
    deep: "#D97706",
    lightPrimary: "#D97706",
    dark: {
      frame: "#150C14",
      sidebar: "#211316",
      content: "#1D1113",
      raised: "#2D1C1C",
      sunken: "#10080D",
      dock: "#36224E",
      swatchGradient: "linear-gradient(135deg, #B45309 0%, #431B1C 52%, #140A14 100%)",
      accentFg: "#1A1002",
    },
    lightMode: {
      frame: "#F3EAE2",
      sidebar: "#F7EFE8",
      content: "#FCF7F1",
      raised: "#FFFFFF",
      sunken: "#EADFD5",
      dock: "#C7CEFA",
      swatchGradient: "linear-gradient(135deg, #E2F4E9 0%, #FBF0E4 55%, #F8DCC6 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "cotton",
    name: "Cotton Candy",
    vibe: "Lilac Rose",
    primary: "#EC4899",
    light: "#F472B6",
    deep: "#DB2777",
    lightPrimary: "#DB2777",
    dark: {
      frame: "#150C1D",
      sidebar: "#1E112B",
      content: "#191025",
      raised: "#28193B",
      sunken: "#0F0817",
      dock: "#3D245E",
      swatchGradient: "linear-gradient(135deg, #BE185D 0%, #4C1D95 54%, #140B1F 100%)",
      accentFg: "#FFFFFF",
    },
    lightMode: {
      frame: "#EAE4FA",
      sidebar: "#F2ECFC",
      content: "#FAF6FE",
      raised: "#FFFFFF",
      sunken: "#E1D9F7",
      dock: "#C7CEFC",
      swatchGradient: "linear-gradient(135deg, #FDEAF5 0%, #ECE6FC 55%, #DCE2FD 100%)",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "aurora",
    name: "Mint Aurora",
    vibe: "Nordic Cyan",
    primary: "#06B6D4",
    light: "#22D3EE",
    deep: "#0891B2",
    lightPrimary: "#0891B2",
    dark: {
      frame: "#071316",
      sidebar: "#0B1F26",
      content: "#0B1A22",
      raised: "#142B37",
      sunken: "#050E11",
      dock: "#164454",
      swatchGradient: "linear-gradient(135deg, #10B981 0%, #0E7490 52%, #1E1B4B 100%)",
      accentFg: "#031619",
    },
    lightMode: {
      frame: "#DAF2F0",
      sidebar: "#E6F6F5",
      content: "#F3FAFA",
      raised: "#FFFFFF",
      sunken: "#CFEAE9",
      dock: "#BCE7EA",
      swatchGradient: "linear-gradient(135deg, #E8FBF6 0%, #D9F2F7 55%, #DCE5FD 100%)",
      accentFg: "#FFFFFF",
    },
  },
];

export interface CustomGradientPreset {
  name: string;
  start: string;
  end: string;
  accent: string;
  angle: number;
}

export const CUSTOM_GRADIENT_PRESETS_DARK: readonly CustomGradientPreset[] = [
  { name: "Cyber Indigo", start: "#121A4B", end: "#090B1A", accent: "#5865F2", angle: 135 },
  { name: "Velvet Neon", start: "#2E1242", end: "#0E132B", accent: "#A855F7", angle: 140 },
  { name: "Abyssal Teal", start: "#0D3242", end: "#061118", accent: "#2DD4BF", angle: 135 },
  { name: "Blood Moon", start: "#3B1020", end: "#100816", accent: "#F43F5E", angle: 130 },
  { name: "Amber Noir", start: "#382112", end: "#140D12", accent: "#F59E0B", angle: 145 },
  { name: "Jade Canopy", start: "#122E1E", end: "#0A120E", accent: "#10B981", angle: 135 },
];

export const CUSTOM_GRADIENT_PRESETS_LIGHT: readonly CustomGradientPreset[] = [
  { name: "Mint Breeze", start: "#DFF5EA", end: "#EEF7FE", accent: "#10B981", angle: 135 },
  { name: "Lavender Milk", start: "#ECE4FD", end: "#FCEBF5", accent: "#7C3AED", angle: 140 },
  { name: "Citrus Cream", start: "#E4F4EC", end: "#FDEEE0", accent: "#F59E0B", angle: 135 },
  { name: "Sky Glacier", start: "#DDEAFE", end: "#F2F6FF", accent: "#3B82F6", angle: 130 },
  { name: "Rose Cloud", start: "#FBE5EE", end: "#F3EAFC", accent: "#F43F5E", angle: 145 },
  { name: "Aqua Mist", start: "#D9F3F4", end: "#EEF6FA", accent: "#06B6D4", angle: 135 },
];

export const CUSTOM_ACCENT_SWATCHES: readonly string[] = [
  "#5865F2",
  "#7C3AED",
  "#EC4899",
  "#F43F5E",
  "#F97316",
  "#F59E0B",
  "#10B981",
  "#14B8A6",
  "#06B6D4",
  "#3B82F6",
];

export const CUSTOM_DARK_BG_SWATCHES: readonly string[] = [
  "#0F1538",
  "#1F1033",
  "#0B2634",
  "#112619",
  "#2B1320",
  "#2B1B11",
  "#181B2C",
  "#121216",
  "#261642",
  "#081B1D",
];

export const CUSTOM_LIGHT_BG_SWATCHES: readonly string[] = [
  "#DCE8FC",
  "#EAE2FB",
  "#DBF4E7",
  "#DAF1F4",
  "#FCE4EE",
  "#FBECE0",
  "#E5E9F5",
  "#F2F3F5",
  "#E4F6EC",
  "#F8F2FC",
];

export interface LastVoiceChannelRef {
  id: string;
  name: string;
  slug: string;
  serverId?: string | null;
  dmConversationId?: string | null;
}

export interface SoundboardRecentEntry {
  id: string;
  count: number;
  lastAt: number;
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
  theme: AppThemeId;
  customAccentHex: string | null;
  /** Optional custom gradient start background color */
  customBgHex: string | null;
  /** Optional custom gradient end background color */
  customBgSecondaryHex: string | null;
  /** Custom gradient angle in degrees (0..360) */
  customGradientAngle: number;
  /** Surface gradient / tint intensity when custom studio is active (0..100) */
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
  /** Local-only Soundboard volume (0 – 100) */
  soundboardVolume: number;
  /** Local-only Soundboard mute toggle (does not mute others) */
  soundboardMuted: boolean;
  /** Per-sound hotkeys: soundId -> normalized shortcut combo */
  soundboardHotkeys: Record<string, string>;
  /** Local usage stats powering Hover quick-pick & Frequently Used section */
  soundboardRecents: SoundboardRecentEntry[];
}

export const DEFAULT_SCREEN_SHARE_CONFIG: ScreenShareConfig = {
  resolution: "1080p",
  fps: 60,
  mode: "motion",
  codec: "vp9",
  bitrateMbps: 8,
  shareAudio: true,
};

export const DEFAULT_APP_THEME: AppThemeId = "studio";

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
  theme: DEFAULT_APP_THEME,
  customAccentHex: null,
  customBgHex: null,
  customBgSecondaryHex: null,
  customGradientAngle: 135,
  surfaceTintStrength: 65,
  reduceMotion: false,
  lastVoiceChannel: null,
  selectedAudioInputId: "",
  selectedAudioOutputId: "",
  selectedVideoInputId: "",
  showMembersSidebar: true,
  screenShareConfig: DEFAULT_SCREEN_SHARE_CONFIG,
  hotkeys: DEFAULT_APP_HOTKEYS,
  soundboardVolume: 80,
  soundboardMuted: false,
  soundboardHotkeys: {},
  soundboardRecents: [],
};

const STORAGE_KEY = "siq_app_prefs_v1";
const VALID_THEME_IDS: readonly AppThemeId[] = [
  "studio",
  "onyx",
  "cobalt",
  "chroma",
  "ocean",
  "raincloud",
  "crimson",
  "forest",
  "sunset",
  "cotton",
  "aurora",
];

function normalizeThemeId(raw: unknown): AppThemeId {
  if (typeof raw !== "string") return DEFAULT_APP_THEME;
  if ((VALID_THEME_IDS as readonly string[]).includes(raw)) {
    return raw as AppThemeId;
  }
  switch (raw) {
    case "emerald":
      return "forest";
    case "cyan":
    case "teal":
      return "ocean";
    case "rose":
      return "crimson";
    case "mocha":
    case "amber":
    case "coral":
      return "sunset";
    case "silver":
      return "onyx";
    case "indigo":
    case "violet":
      return "chroma";
    case "slate":
      return "raincloud";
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
    const angle =
      typeof parsed.customGradientAngle === "number" && Number.isFinite(parsed.customGradientAngle)
        ? ((Math.round(parsed.customGradientAngle) % 360) + 360) % 360
        : defaults.customGradientAngle;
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
      customBgSecondaryHex: normalizeHex(parsed.customBgSecondaryHex),
      customGradientAngle: angle,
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
      soundboardVolume:
        typeof parsed.soundboardVolume === "number" && Number.isFinite(parsed.soundboardVolume)
          ? Math.max(0, Math.min(100, Math.round(parsed.soundboardVolume)))
          : defaults.soundboardVolume,
      soundboardMuted: parsed.soundboardMuted === true,
      soundboardHotkeys:
        parsed.soundboardHotkeys && typeof parsed.soundboardHotkeys === "object"
          ? Object.fromEntries(
              Object.entries(parsed.soundboardHotkeys)
                .filter((entry): entry is [string, string] => typeof entry[0] === "string" && typeof entry[1] === "string")
                .map(([k, v]) => [k, normalizeHotkeyCombo(v)])
                .filter(([, v]) => v.length > 0)
            )
          : {},
      soundboardRecents: Array.isArray(parsed.soundboardRecents)
        ? parsed.soundboardRecents
            .filter(
              (r): r is SoundboardRecentEntry =>
                Boolean(r) &&
                typeof r === "object" &&
                typeof r.id === "string" &&
                r.id.length > 0 &&
                typeof r.count === "number" &&
                Number.isFinite(r.count) &&
                typeof r.lastAt === "number" &&
                Number.isFinite(r.lastAt)
            )
            .slice(0, 24)
        : [],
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

function mixRgbTuple(
  a: [number, number, number],
  b: [number, number, number],
  weightB: number
): [number, number, number] {
  const w = Math.max(0, Math.min(1, weightB));
  return [
    Math.round(a[0] * (1 - w) + b[0] * w),
    Math.round(a[1] * (1 - w) + b[1] * w),
    Math.round(a[2] * (1 - w) + b[2] * w),
  ];
}

function rgbTupleToHex(rgb: [number, number, number]): string {
  return `#${rgb[0].toString(16).padStart(2, "0")}${rgb[1].toString(16).padStart(2, "0")}${rgb[2].toString(16).padStart(2, "0")}`;
}

export interface ComputedSurfaceTokens {
  frame: string;
  sidebar: string;
  content: string;
  raised: string;
  sunken: string;
  dock: string;
  frameBg: string;
  sidebarBg: string;
  contentBg: string;
  dockBg: string;
}

export function computeCustomSurfaceTokens(opts: {
  mode: AppColorMode;
  primaryHex: string | null;
  secondaryHex: string | null;
  accentHex: string | null;
  strengthPct: number;
  angleDeg: number;
}): ComputedSurfaceTokens | null {
  const primaryRgb = opts.primaryHex ? parseHexToRgb(opts.primaryHex) : null;
  const secondaryRgb = opts.secondaryHex ? parseHexToRgb(opts.secondaryHex) : null;
  const accentRgb = opts.accentHex ? parseHexToRgb(opts.accentHex) : null;

  if (!primaryRgb && !secondaryRgb && !accentRgb) return null;

  const strength = Math.max(0, Math.min(100, opts.strengthPct)) / 100;
  const angle = ((Math.round(opts.angleDeg) % 360) + 360) % 360;

  const rawA = primaryRgb ?? secondaryRgb ?? accentRgb!;
  const rawB = secondaryRgb ?? (primaryRgb ? mixRgbTuple(primaryRgb, accentRgb ?? [12, 14, 24], 0.35) : accentRgb!);

  const normalizeSurfaceRgb = (rgb: [number, number, number]): [number, number, number] => {
    const lum = relativeLuminance(rgb);
    if (opts.mode === "light") {
      // Keep light surfaces airy and readable even if user picks deep tones
      const target = lum < 0.5 ? mixRgbTuple(rgb, [246, 248, 252], 0.72) : rgb;
      return mixRgbTuple([244, 246, 249], target, strength);
    }
    // Keep dark surfaces comfortable and readable even if user picks bright tones
    const target = lum > 0.16 ? mixRgbTuple(rgb, [11, 12, 17], 0.56) : rgb;
    return mixRgbTuple([18, 19, 24], target, strength);
  };

  const stopA = normalizeSurfaceRgb(rawA);
  const stopB = normalizeSurfaceRgb(rawB);
  const mid = mixRgbTuple(stopA, stopB, 0.5);

  if (opts.mode === "light") {
    const frame = mixRgbTuple(stopA, [15, 23, 42], 0.045);
    const frameEnd = mixRgbTuple(stopB, [15, 23, 42], 0.03);
    const sidebarStart = mixRgbTuple(stopA, [255, 255, 255], 0.28);
    const sidebarEnd = mixRgbTuple(stopB, [255, 255, 255], 0.38);
    const contentStart = mixRgbTuple(stopA, [255, 255, 255], 0.58);
    const contentMid = mixRgbTuple(mid, [255, 255, 255], 0.68);
    const contentEnd = mixRgbTuple(stopB, [255, 255, 255], 0.78);
    const raised = mixRgbTuple(mid, [255, 255, 255], 0.9);
    const sunken = mixRgbTuple(stopA, [15, 23, 42], 0.08);
    const dockA = mixRgbTuple(stopA, accentRgb ?? stopB, 0.22 + 0.16 * strength);
    const dockB = mixRgbTuple(stopB, [255, 255, 255], 0.35);

    return {
      frame: rgbTupleToHex(frame),
      sidebar: rgbTupleToHex(sidebarStart),
      content: rgbTupleToHex(contentMid),
      raised: rgbTupleToHex(raised),
      sunken: rgbTupleToHex(sunken),
      dock: rgbTupleToHex(dockA),
      frameBg: `linear-gradient(180deg, ${rgbTupleToHex(frame)} 0%, ${rgbTupleToHex(frameEnd)} 100%)`,
      sidebarBg: `linear-gradient(180deg, ${rgbTupleToHex(sidebarStart)} 0%, ${rgbTupleToHex(sidebarEnd)} 100%)`,
      contentBg: `linear-gradient(${angle}deg, ${rgbTupleToHex(contentStart)} 0%, ${rgbTupleToHex(contentMid)} 52%, ${rgbTupleToHex(contentEnd)} 100%)`,
      dockBg: `linear-gradient(135deg, ${rgbTupleToHex(dockA)} 0%, ${rgbTupleToHex(dockB)} 100%)`,
    };
  }

  const frameStart = mixRgbTuple(stopA, [0, 0, 0], 0.28);
  const frameEnd = mixRgbTuple(stopB, [0, 0, 0], 0.34);
  const sidebarStart = mixRgbTuple(stopA, [255, 255, 255], 0.035);
  const sidebarEnd = mixRgbTuple(stopB, [0, 0, 0], 0.12);
  const contentStart = mixRgbTuple(stopA, [255, 255, 255], 0.02);
  const contentMid = mixRgbTuple(mid, [255, 255, 255], 0.04);
  const contentEnd = mixRgbTuple(stopB, [0, 0, 0], 0.2);
  const raised = mixRgbTuple(mid, [255, 255, 255], 0.1);
  const sunken = mixRgbTuple(stopA, [0, 0, 0], 0.32);
  const dockTint = accentRgb ?? rawA;
  const dockA = mixRgbTuple(stopA, dockTint, 0.26 * strength + 0.12);
  const dockB = mixRgbTuple(stopB, [255, 255, 255], 0.04);
  const glowAlpha = (0.04 + 0.18 * strength).toFixed(2);
  const glowRgb = accentRgb ?? rawA;

  return {
    frame: rgbTupleToHex(frameStart),
    sidebar: rgbTupleToHex(sidebarStart),
    content: rgbTupleToHex(contentMid),
    raised: rgbTupleToHex(raised),
    sunken: rgbTupleToHex(sunken),
    dock: rgbTupleToHex(dockA),
    frameBg: `linear-gradient(180deg, ${rgbTupleToHex(frameStart)} 0%, ${rgbTupleToHex(frameEnd)} 100%)`,
    sidebarBg: `linear-gradient(180deg, ${rgbTupleToHex(sidebarStart)} 0%, ${rgbTupleToHex(sidebarEnd)} 100%)`,
    contentBg: `radial-gradient(95% 85% at 85% 15%, rgb(${glowRgb[0]} ${glowRgb[1]} ${glowRgb[2]} / ${glowAlpha}) 0%, transparent 58%), linear-gradient(${angle}deg, ${rgbTupleToHex(contentStart)} 0%, ${rgbTupleToHex(contentMid)} 50%, ${rgbTupleToHex(contentEnd)} 100%)`,
    dockBg: `linear-gradient(135deg, ${rgbTupleToHex(dockA)} 0%, ${rgbTupleToHex(dockB)} 100%)`,
  };
}

export function isMotionDisabled(prefs?: { reduceMotion?: boolean }): boolean {
  if (prefs?.reduceMotion) return true;
  if (typeof window === "undefined") return false;
  try {
    return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
}

export function applyAppearancePreferences(
  prefs: Pick<
    AppPreferences,
    | "colorMode"
    | "theme"
    | "customAccentHex"
    | "customBgHex"
    | "customBgSecondaryHex"
    | "customGradientAngle"
    | "surfaceTintStrength"
  > & { reduceMotion?: boolean }
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const mode: AppColorMode = prefs.colorMode === "light" ? "light" : "dark";
  root.dataset.mode = mode;
  root.classList.toggle("dark", mode === "dark");
  root.classList.toggle("light", mode === "light");
  root.dataset.theme = prefs.theme || DEFAULT_APP_THEME;
  const reduceMotion = isMotionDisabled(prefs);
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

  const customSurfaces = computeCustomSurfaceTokens({
    mode,
    primaryHex: prefs.customBgHex,
    secondaryHex: prefs.customBgSecondaryHex,
    accentHex: prefs.customAccentHex,
    strengthPct: prefs.surfaceTintStrength ?? 65,
    angleDeg: prefs.customGradientAngle ?? 135,
  });

  if (customSurfaces) {
    root.style.setProperty("--siq-frame", customSurfaces.frame);
    root.style.setProperty("--siq-sidebar", customSurfaces.sidebar);
    root.style.setProperty("--siq-content", customSurfaces.content);
    root.style.setProperty("--siq-raised", customSurfaces.raised);
    root.style.setProperty("--siq-sunken", customSurfaces.sunken);
    root.style.setProperty("--siq-dock", customSurfaces.dock);
    root.style.setProperty("--siq-frame-bg", customSurfaces.frameBg);
    root.style.setProperty("--siq-sidebar-bg", customSurfaces.sidebarBg);
    root.style.setProperty("--siq-content-bg", customSurfaces.contentBg);
    root.style.setProperty("--siq-dock-bg", customSurfaces.dockBg);
  } else {
    root.style.removeProperty("--siq-frame");
    root.style.removeProperty("--siq-sidebar");
    root.style.removeProperty("--siq-content");
    root.style.removeProperty("--siq-raised");
    root.style.removeProperty("--siq-sunken");
    root.style.removeProperty("--siq-dock");
    root.style.removeProperty("--siq-frame-bg");
    root.style.removeProperty("--siq-sidebar-bg");
    root.style.removeProperty("--siq-content-bg");
    root.style.removeProperty("--siq-dock-bg");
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
    soundboardHotkeys: patch.soundboardHotkeys
      ? Object.fromEntries(
          Object.entries(patch.soundboardHotkeys).filter(([, v]) => typeof v === "string" && v.trim().length > 0)
        )
      : latest.soundboardHotkeys,
  };
  saveAppPreferences(next);
  return next;
}

export function recordSoundboardUse(soundId: string): AppPreferences {
  const latest = loadAppPreferences();
  const now = Date.now();
  const existing = latest.soundboardRecents.find((r) => r.id === soundId);
  const rest = latest.soundboardRecents.filter((r) => r.id !== soundId);
  const nextEntry: SoundboardRecentEntry = {
    id: soundId,
    count: (existing?.count ?? 0) + 1,
    lastAt: now,
  };
  const nextRecents = [nextEntry, ...rest]
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, 24);
  return patchAppPreferences({ soundboardRecents: nextRecents });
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
