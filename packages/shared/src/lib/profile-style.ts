"use client";

import { useEffect, useState } from "react";
import { loadAppPreferences, PREFS_UPDATED_EVENT, type AppPreferences } from "@siq/shared/lib/preferences";
import type {
  CosmeticAssetRef,
  DisplayNameFontMode,
  DisplayNameStyleMode,
  ProfileCardThemeConfig,
} from "@siq/shared/lib/types";

export interface CosmeticPresetMeta {
  id: string;
  label: string;
  palette: string;
  previewBg: string;
  asset: CosmeticAssetRef;
}

export const BUILTIN_NAMEPLATE_PRESETS: readonly CosmeticPresetMeta[] = [
  {
    id: "aurora-wave",
    label: "Aurora Wave",
    palette: "#0d9488",
    previewBg: "linear-gradient(120deg, #06283d 0%, #0d9488 45%, #38bdf8 80%, #1e1b4b 100%)",
    asset: { kind: "preset", id: "aurora-wave", url: "preset:nameplate:aurora-wave", label: "Aurora Wave", palette: "#0d9488" },
  },
  {
    id: "cosmic-drift",
    label: "Cosmic Drift",
    palette: "#6366f1",
    previewBg: "linear-gradient(120deg, #090d24 0%, #3730a3 40%, #9333ea 78%, #0f172a 100%)",
    asset: { kind: "preset", id: "cosmic-drift", url: "preset:nameplate:cosmic-drift", label: "Cosmic Drift", palette: "#6366f1" },
  },
  {
    id: "ember-pulse",
    label: "Ember Pulse",
    palette: "#ea580c",
    previewBg: "linear-gradient(120deg, #1f0a06 0%, #9a3412 45%, #f59e0b 85%, #270e07 100%)",
    asset: { kind: "preset", id: "ember-pulse", url: "preset:nameplate:ember-pulse", label: "Ember Pulse", palette: "#ea580c" },
  },
  {
    id: "crimson-mist",
    label: "Crimson Mist",
    palette: "#e11d48",
    previewBg: "linear-gradient(120deg, #180614 0%, #9f1239 48%, #fb7185 88%, #1e0b2e 100%)",
    asset: { kind: "preset", id: "crimson-mist", url: "preset:nameplate:crimson-mist", label: "Crimson Mist", palette: "#e11d48" },
  },
  {
    id: "cyber-grid",
    label: "Cyber Grid",
    palette: "#10b981",
    previewBg: "linear-gradient(120deg, #061812 0%, #065f46 52%, #10b981 95%)",
    asset: { kind: "preset", id: "cyber-grid", url: "preset:nameplate:cyber-grid", label: "Cyber Grid", palette: "#10b981" },
  },
  {
    id: "sakura-sheen",
    label: "Sakura Sheen",
    palette: "#ec4899",
    previewBg: "linear-gradient(120deg, #1e0b1f 0%, #831843 45%, #f472b6 88%, #2e1065 100%)",
    asset: { kind: "preset", id: "sakura-sheen", url: "preset:nameplate:sakura-sheen", label: "Sakura Sheen", palette: "#ec4899" },
  },
  {
    id: "solar-flare",
    label: "Solar Flare",
    palette: "#f59e0b",
    previewBg: "linear-gradient(120deg, #181002 0%, #b45309 42%, #fbbf24 80%, #7c2d12 100%)",
    asset: { kind: "preset", id: "solar-flare", url: "preset:nameplate:solar-flare", label: "Solar Flare", palette: "#f59e0b" },
  },
  {
    id: "void-ripple",
    label: "Void Ripple",
    palette: "#64748b",
    previewBg: "linear-gradient(120deg, #09090b 0%, #27272a 48%, #52525b 82%, #09090b 100%)",
    asset: { kind: "preset", id: "void-ripple", url: "preset:nameplate:void-ripple", label: "Void Ripple", palette: "#64748b" },
  },
  {
    id: "mint-frost",
    label: "Mint Frost",
    palette: "#2dd4bf",
    previewBg: "linear-gradient(120deg, #042f2e 0%, #0f766e 45%, #5eead4 88%, #0c4a6e 100%)",
    asset: { kind: "preset", id: "mint-frost", url: "preset:nameplate:mint-frost", label: "Mint Frost", palette: "#2dd4bf" },
  },
  {
    id: "retro-synth",
    label: "Retro Synth",
    palette: "#06b6d4",
    previewBg: "linear-gradient(120deg, #0c1445 0%, #db2777 50%, #06b6d4 96%)",
    asset: { kind: "preset", id: "retro-synth", url: "preset:nameplate:retro-synth", label: "Retro Synth", palette: "#06b6d4" },
  },
];

export const BUILTIN_AVATAR_DECORATIONS: readonly CosmeticPresetMeta[] = [
  {
    id: "prism-ring",
    label: "Prism Orbit",
    palette: "#38bdf8",
    previewBg: "conic-gradient(from 0deg, #38bdf8, #818cf8, #ec4899, #38bdf8)",
    asset: { kind: "preset", id: "prism-ring", url: "preset:deco:prism-ring", label: "Prism Orbit", palette: "#38bdf8" },
  },
  {
    id: "emerald-pulse",
    label: "Neon Pulse",
    palette: "#10b981",
    previewBg: "conic-gradient(from 0deg, #10b981, #2dd4bf, transparent, #10b981)",
    asset: { kind: "preset", id: "emerald-pulse", url: "preset:deco:emerald-pulse", label: "Neon Pulse", palette: "#10b981" },
  },
  {
    id: "ember-halo",
    label: "Solar Ring",
    palette: "#f59e0b",
    previewBg: "conic-gradient(from 0deg, #fbbf24, #ef4444, #f59e0b, #fbbf24)",
    asset: { kind: "preset", id: "ember-halo", url: "preset:deco:ember-halo", label: "Solar Ring", palette: "#f59e0b" },
  },
  {
    id: "cyber-hex",
    label: "Cyber Trace",
    palette: "#06b6d4",
    previewBg: "radial-gradient(circle, transparent 58%, #06b6d4 80%, transparent 100%)",
    asset: { kind: "preset", id: "cyber-hex", url: "preset:deco:cyber-hex", label: "Cyber Trace", palette: "#06b6d4" },
  },
  {
    id: "rose-glint",
    label: "Crimson Arc",
    palette: "#f43f5e",
    previewBg: "conic-gradient(from 45deg, #f43f5e, #fb7185, transparent 60%, #f43f5e)",
    asset: { kind: "preset", id: "rose-glint", url: "preset:deco:rose-glint", label: "Crimson Arc", palette: "#f43f5e" },
  },
  {
    id: "starlight",
    label: "Starlight",
    palette: "#e2e8f0",
    previewBg: "conic-gradient(from 0deg, #e2e8f0, #64748b, #f8fafc, transparent 70%, #e2e8f0)",
    asset: { kind: "preset", id: "starlight", url: "preset:deco:starlight", label: "Starlight", palette: "#e2e8f0" },
  },
  {
    id: "glitch-double",
    label: "Glitch Duo",
    palette: "#06b6d4",
    previewBg: "conic-gradient(from 90deg, #06b6d4, #f43f5e, transparent 45%, #06b6d4, #f43f5e, transparent)",
    asset: { kind: "preset", id: "glitch-double", url: "preset:deco:glitch-double", label: "Glitch Duo", palette: "#06b6d4" },
  },
  {
    id: "golden-crown",
    label: "Gold Shimmer",
    palette: "#eab308",
    previewBg: "conic-gradient(from 0deg, #fef08a, #ca8a04, #fde047, #854d0e, #fef08a)",
    asset: { kind: "preset", id: "golden-crown", url: "preset:deco:golden-crown", label: "Gold Shimmer", palette: "#eab308" },
  },
  {
    id: "frost-halo",
    label: "Frost Halo",
    palette: "#38bdf8",
    previewBg: "conic-gradient(from 0deg, #e0f2fe, #38bdf8, #0284c7, #e0f2fe)",
    asset: { kind: "preset", id: "frost-halo", url: "preset:deco:frost-halo", label: "Frost Halo", palette: "#38bdf8" },
  },
  {
    id: "plasma-wave",
    label: "Plasma Arc",
    palette: "#ec4899",
    previewBg: "conic-gradient(from 180deg, #ec4899, #a855f7, #38bdf8, transparent 72%, #ec4899)",
    asset: { kind: "preset", id: "plasma-wave", url: "preset:deco:plasma-wave", label: "Plasma Arc", palette: "#ec4899" },
  },
];

export const BUILTIN_PROFILE_EFFECTS: readonly CosmeticPresetMeta[] = [
  {
    id: "starfall",
    label: "Starfall",
    palette: "#e2e8f0",
    previewBg: "radial-gradient(circle at 20% 25%, #fff 1px, transparent 2px), radial-gradient(circle at 75% 40%, #bae6fd 1.5px, transparent 3px), linear-gradient(180deg, #090d1a, #111827)",
    asset: { kind: "preset", id: "starfall", url: "preset:effect:starfall", label: "Starfall", palette: "#e2e8f0" },
  },
  {
    id: "aurora-veil",
    label: "Aurora Veil",
    palette: "#2dd4bf",
    previewBg: "radial-gradient(80% 60% at 30% 10%, rgba(45,212,191,0.45), transparent 65%), radial-gradient(80% 60% at 80% 20%, rgba(56,189,248,0.35), transparent 65%), #071318",
    asset: { kind: "preset", id: "aurora-veil", url: "preset:effect:aurora-veil", label: "Aurora Veil", palette: "#2dd4bf" },
  },
  {
    id: "ember-sparks",
    label: "Ember Sparks",
    palette: "#fb923c",
    previewBg: "radial-gradient(80% 60% at 50% 90%, rgba(249,115,22,0.42), transparent 65%), #140905",
    asset: { kind: "preset", id: "ember-sparks", url: "preset:effect:ember-sparks", label: "Ember Sparks", palette: "#fb923c" },
  },
  {
    id: "neon-scan",
    label: "Prism Sweep",
    palette: "#38bdf8",
    previewBg: "linear-gradient(125deg, rgba(56,189,248,0.12), rgba(236,72,153,0.3), rgba(56,189,248,0.12))",
    asset: { kind: "preset", id: "neon-scan", url: "preset:effect:neon-scan", label: "Prism Sweep", palette: "#38bdf8" },
  },
  {
    id: "rain-streaks",
    label: "Night Rain",
    palette: "#60a5fa",
    previewBg: "repeating-linear-gradient(108deg, transparent 0 18px, rgba(148,163,184,0.22) 19px, transparent 20px), #0a101d",
    asset: { kind: "preset", id: "rain-streaks", url: "preset:effect:rain-streaks", label: "Night Rain", palette: "#60a5fa" },
  },
  {
    id: "matrix-drift",
    label: "Signal Lines",
    palette: "#10b981",
    previewBg: "repeating-linear-gradient(90deg, transparent 0 22px, rgba(16,185,129,0.24) 23px, transparent 24px), #051610",
    asset: { kind: "preset", id: "matrix-drift", url: "preset:effect:matrix-drift", label: "Signal Lines", palette: "#10b981" },
  },
  {
    id: "soft-snow",
    label: "Soft Snow",
    palette: "#f1f5f9",
    previewBg: "radial-gradient(circle at 30% 25%, #fff 2px, transparent 3px), radial-gradient(circle at 70% 55%, #e2e8f0 2px, transparent 3px), #0f172a",
    asset: { kind: "preset", id: "soft-snow", url: "preset:effect:soft-snow", label: "Soft Snow", palette: "#f1f5f9" },
  },
  {
    id: "nebula-pulse",
    label: "Nebula Pulse",
    palette: "#ec4899",
    previewBg: "radial-gradient(70% 60% at 20% 20%, rgba(236,72,153,0.36), transparent 65%), radial-gradient(70% 60% at 80% 80%, rgba(56,189,248,0.32), transparent 65%), #0c0a18",
    asset: { kind: "preset", id: "nebula-pulse", url: "preset:effect:nebula-pulse", label: "Nebula Pulse", palette: "#ec4899" },
  },
];

export const DISPLAY_NAME_MODES: ReadonlyArray<{
  id: DisplayNameStyleMode;
  label: string;
}> = [
  { id: "solid", label: "Solid" },
  { id: "gradient", label: "Gradient" },
  { id: "neon", label: "Neon" },
  { id: "toon", label: "Toon" },
  { id: "prism", label: "Prism" },
];

export const DISPLAY_NAME_FONTS: ReadonlyArray<{
  id: DisplayNameFontMode;
  label: string;
}> = [
  { id: "default", label: "Default" },
  { id: "mono", label: "Mono" },
  { id: "serif", label: "Serif" },
  { id: "display", label: "Bold Wide" },
];

export const CARD_THEME_PRESETS: ReadonlyArray<{
  label: string;
  theme: ProfileCardThemeConfig;
}> = [
  { label: "Deep Ocean", theme: { primaryHex: "#0b2533", accentHex: "#0f766e" } },
  { label: "Midnight Indigo", theme: { primaryHex: "#0f1538", accentHex: "#4338ca" } },
  { label: "Crimson Velvet", theme: { primaryHex: "#2a0b1a", accentHex: "#be123c" } },
  { label: "Amber Dusk", theme: { primaryHex: "#261409", accentHex: "#b45309" } },
  { label: "Pine Shadow", theme: { primaryHex: "#0a1f14", accentHex: "#047857" } },
  { label: "Rose Plum", theme: { primaryHex: "#210e24", accentHex: "#be185d" } },
  { label: "Slate Carbon", theme: { primaryHex: "#111827", accentHex: "#475569" } },
  { label: "Electric Cyan", theme: { primaryHex: "#081c24", accentHex: "#0891b2" } },
];

export const COSMETIC_COLOR_SWATCHES: readonly string[] = [
  "#f4f4f5",
  "#38bdf8",
  "#10b981",
  "#2dd4bf",
  "#818cf8",
  "#ec4899",
  "#f43f5e",
  "#f59e0b",
  "#fb7185",
  "#a3e635",
];

/**
 * Tracks the user's "UI Animations" setting live (`!appPrefs.reduceMotion`).
 * Every cosmetic animation across the app respects this flag.
 */
export function useUiAnimationsEnabled(): boolean {
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return !loadAppPreferences().reduceMotion;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    setEnabled(!loadAppPreferences().reduceMotion);
    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<AppPreferences>).detail;
      setEnabled(!(detail ?? loadAppPreferences()).reduceMotion);
    };
    window.addEventListener(PREFS_UPDATED_EVENT, onUpdate);
    return () => window.removeEventListener(PREFS_UPDATED_EVENT, onUpdate);
  }, []);

  return enabled;
}

export function getPresetId(ref: CosmeticAssetRef | null | undefined, prefix: string): string | null {
  if (!ref || ref.kind !== "preset") return null;
  if (ref.id) return ref.id;
  if (ref.url.startsWith(`${prefix}:`)) return ref.url.slice(prefix.length + 1);
  return null;
}

export interface BankCosmeticItem {
  id: string;
  slot: "nameplate" | "avatarDecoration" | "profileEffect";
  label: string;
  url: string;
  staticUrl: string | null;
  palette: string | null;
  sizeBytes: number;
  createdAt: string;
}
