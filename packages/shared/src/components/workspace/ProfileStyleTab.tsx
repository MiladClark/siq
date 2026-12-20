"use client";

import { apiFetch, mediaUrl } from "@/lib/client-api";
import {
  Ban,
  Check,
  Image as ImageIcon,
  Palette,
  RotateCcw,
  Sparkles,
  Type,
  Wand2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "@siq/shared/components/ui/Avatar";
import {
  NameplateLayer,
  ProfileEffectLayer,
  StyledDisplayName,
} from "@siq/shared/components/ui/ProfileCosmetics";
import {
  BUILTIN_AVATAR_DECORATIONS,
  BUILTIN_NAMEPLATE_PRESETS,
  BUILTIN_PROFILE_EFFECTS,
  CARD_THEME_PRESETS,
  COSMETIC_COLOR_SWATCHES,
  DISPLAY_NAME_FONTS,
  DISPLAY_NAME_MODES,
  useUiAnimationsEnabled,
  type BankCosmeticItem,
  type CosmeticPresetMeta,
} from "@siq/shared/lib/profile-style";
import type {
  CosmeticAssetRef,
  DisplayNameFontMode,
  DisplayNameStyleMode,
  PrivateUser,
  UserProfileStyle,
} from "@siq/shared/lib/types";

type StyleSubTab = "nameplate" | "avatarDecoration" | "profileEffect" | "displayName" | "cardTheme";

interface ProfileStyleTabProps {
  user: PrivateUser;
  onUserUpdated: (user: PrivateUser) => void;
  onNotify: (msg: { kind: "success" | "error"; title: string; message: string }) => void;
}

const SUB_TABS: ReadonlyArray<{ id: StyleSubTab; label: string; icon: typeof Sparkles }> = [
  { id: "nameplate", label: "Nameplate", icon: ImageIcon },
  { id: "avatarDecoration", label: "Frame", icon: Sparkles },
  { id: "profileEffect", label: "Effect", icon: Wand2 },
  { id: "displayName", label: "Name Style", icon: Type },
  { id: "cardTheme", label: "Card Theme", icon: Palette },
];

export function ProfileStyleTab({
  user,
  onUserUpdated,
  onNotify,
}: ProfileStyleTabProps) {
  const animationsOn = useUiAnimationsEnabled();
  const [subTab, setSubTab] = useState<StyleSubTab>("nameplate");
  const [draft, setDraft] = useState<UserProfileStyle>(() => ({ ...(user.profileStyle ?? {}) }));
  const [saving, setSaving] = useState(false);
  const [hoverPreview, setHoverPreview] = useState(true);
  const [bankItems, setBankItems] = useState<BankCosmeticItem[]>([]);

  useEffect(() => {
    setDraft({ ...(user.profileStyle ?? {}) });
  }, [user.id, user.profileStyle]);

  const loadBank = useCallback(async () => {
    try {
      const res = await apiFetch("/api/cosmetics/bank", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { items?: BankCosmeticItem[] };
      if (Array.isArray(data.items)) setBankItems(data.items);
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void loadBank();
  }, [loadBank]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiFetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileStyle: draft }),
      });
      const data = (await res.json().catch(() => ({}))) as { user?: PrivateUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || "Could not save profile style.");
      }
      onUserUpdated(data.user);
      onNotify({
        kind: "success",
        title: "Profile Style Saved",
        message: "Your new look is now live across every server.",
      });
    } catch (err) {
      onNotify({
        kind: "error",
        title: "Save Failed",
        message: err instanceof Error ? err.message : "Could not save profile style.",
      });
    } finally {
      setSaving(false);
    }
  };

  const activeSlot =
    subTab === "nameplate" || subTab === "avatarDecoration" || subTab === "profileEffect"
      ? subTab
      : null;

  const builtInList: readonly CosmeticPresetMeta[] =
    subTab === "nameplate"
      ? BUILTIN_NAMEPLATE_PRESETS
      : subTab === "avatarDecoration"
        ? BUILTIN_AVATAR_DECORATIONS
        : subTab === "profileEffect"
          ? BUILTIN_PROFILE_EFFECTS
          : [];

  const bankForSlot = activeSlot ? bankItems.filter((item) => item.slot === activeSlot) : [];
  const selectedRef = activeSlot ? draft[activeSlot] : null;
  const dn = draft.displayNameStyle ?? {
    mode: "solid" as DisplayNameStyleMode,
    font: "default" as DisplayNameFontMode,
  };
  const cardTheme = draft.cardTheme ?? null;

  const isSelected = (candidate: CosmeticAssetRef) => selectedRef?.url === candidate.url;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-bold text-zinc-100">Profile Style</h3>
          <p className="text-[12px] text-zinc-400">
            Pick from the official SIQ cosmetic bank across all servers.
            {!animationsOn && (
              <span className="ml-1.5 text-amber-300">(UI Animations is currently Off)</span>
            )}
          </p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 rounded-[var(--siq-r-sm)] bg-[var(--siq-sunken)] p-1">
        {SUB_TABS.map(({ id, label, icon: Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-[var(--siq-r-xs)] px-3 text-[12px] font-semibold transition-colors ${
                active
                  ? "bg-white/[0.1] text-white"
                  : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
              }`}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* Left: Read-only Bank Pickers */}
        <div className="space-y-4">
          {activeSlot && (
            <>
              {/* Official Animated Items uploaded by Super Admin */}
              {bankForSlot.length > 0 && (
                <div className="space-y-3 rounded-[var(--siq-r-md)] bg-[var(--siq-fill-1)] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold uppercase tracking-wide text-zinc-400">
                      SIQ Official Bank
                    </span>
                    <span className="text-[10.5px] text-emerald-300">
                      {bankForSlot.length} item{bankForSlot.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {bankForSlot.map((item) => {
                      const ref: CosmeticAssetRef = {
                        kind: "upload",
                        id: item.id,
                        url: item.url,
                        staticUrl: item.staticUrl,
                        label: item.label,
                        palette: item.palette,
                      };
                      const active = isSelected(ref);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setDraft((prev) => ({ ...prev, [activeSlot]: ref }))}
                          className={`relative flex h-16 w-full flex-col items-center justify-end overflow-hidden rounded-[var(--siq-r-sm)] bg-[var(--siq-sunken)] ${
                            active ? "ring-2 ring-emerald-400" : "hover:bg-white/[0.06]"
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={mediaUrl(animationsOn ? item.url : item.staticUrl || item.url)}
                            alt={item.label}
                            className={`absolute inset-0 h-full w-full ${
                              activeSlot === "avatarDecoration"
                                ? "object-contain p-1"
                                : "object-cover"
                            }`}
                          />
                          <span className="relative z-[1] w-full truncate bg-black/60 px-1.5 py-0.5 text-center text-[10.5px] font-medium text-zinc-100">
                            {item.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Built-in SIQ Presets */}
              <div className="space-y-3 rounded-[var(--siq-r-md)] bg-[var(--siq-fill-1)] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wide text-zinc-400">
                    SIQ Built-in Presets
                  </span>
                  <span className="text-[10.5px] text-zinc-500">Zero download · Instant</span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, [activeSlot]: null }))}
                    title="None"
                    className={`flex flex-col items-center justify-center gap-1 rounded-[var(--siq-r-sm)] text-[11.5px] font-medium transition-colors ${
                      activeSlot === "avatarDecoration" ? "aspect-square" : "h-14"
                    } ${
                      !selectedRef
                        ? "bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-500"
                        : "bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200"
                    }`}
                  >
                    <Ban className="size-4" />
                    None
                  </button>

                  {builtInList.map((preset) => {
                    const active = isSelected(preset.asset);
                    const isAssetPreview = !preset.asset.url.startsWith("preset:");
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.label}
                        aria-label={preset.label}
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, [activeSlot]: preset.asset }))
                        }
                        className={`group relative flex flex-col items-center justify-center overflow-hidden rounded-[var(--siq-r-sm)] transition-colors ${
                          isAssetPreview
                            ? "aspect-square bg-white/[0.03] p-1.5 hover:bg-white/[0.07]"
                            : "h-14 p-2 hover:brightness-110"
                        } ${active ? "ring-2 ring-emerald-400" : ""}`}
                        style={isAssetPreview ? undefined : { background: preset.previewBg }}
                      >
                        {isAssetPreview ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={mediaUrl(preset.asset.url)}
                            alt={preset.label}
                            loading="lazy"
                            decoding="async"
                            className={`h-full w-full transition-transform duration-150 group-hover:scale-105 ${
                              activeSlot === "avatarDecoration" ? "object-contain" : "object-cover"
                            }`}
                          />
                        ) : (
                          <>
                            <span className="absolute inset-0 bg-black/30" />
                            <span className="relative z-[1] truncate text-[11.5px] font-semibold text-white drop-shadow">
                              {preset.label}
                            </span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {subTab === "displayName" && (
            <div className="space-y-4 rounded-[var(--siq-r-md)] bg-[var(--siq-fill-1)] p-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wide text-zinc-400">
                    Effect Mode
                  </span>
                  {draft.displayNameStyle && (
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, displayNameStyle: null }))}
                      className="text-[11px] text-zinc-400 hover:text-zinc-200"
                    >
                      Clear style
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {DISPLAY_NAME_MODES.map((m) => {
                    const active = draft.displayNameStyle?.mode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            displayNameStyle: {
                              mode: m.id,
                              font: prev.displayNameStyle?.font ?? "default",
                              primaryColor: prev.displayNameStyle?.primaryColor ?? "#38bdf8",
                              secondaryColor: prev.displayNameStyle?.secondaryColor ?? "#ec4899",
                            },
                          }))
                        }
                        className={`rounded-[var(--siq-r-sm)] py-2 text-[12px] font-semibold transition-colors ${
                          active
                            ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500"
                            : "bg-[var(--siq-sunken)] text-zinc-300 hover:bg-white/[0.06]"
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[11.5px] font-semibold uppercase tracking-wide text-zinc-400">
                  Lettering Vibe
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {DISPLAY_NAME_FONTS.map((f) => {
                    const active = (draft.displayNameStyle?.font ?? "default") === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            displayNameStyle: {
                              mode: prev.displayNameStyle?.mode ?? "solid",
                              font: f.id,
                              primaryColor: prev.displayNameStyle?.primaryColor ?? "#38bdf8",
                              secondaryColor: prev.displayNameStyle?.secondaryColor ?? "#ec4899",
                            },
                          }))
                        }
                        className={`rounded-[var(--siq-r-sm)] py-2 text-[12px] font-medium transition-colors ${
                          active
                            ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500"
                            : "bg-[var(--siq-sunken)] text-zinc-300 hover:bg-white/[0.06]"
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-semibold text-zinc-400">Primary Color</span>
                  <div className="flex flex-wrap gap-1.5">
                    {COSMETIC_COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            displayNameStyle: {
                              mode: prev.displayNameStyle?.mode ?? "solid",
                              font: prev.displayNameStyle?.font ?? "default",
                              primaryColor: hex,
                              secondaryColor: prev.displayNameStyle?.secondaryColor ?? "#ec4899",
                            },
                          }))
                        }
                        style={{ backgroundColor: hex }}
                        className={`size-6 rounded-full transition-transform ${
                          dn.primaryColor === hex
                            ? "scale-110 ring-2 ring-white"
                            : "opacity-85 hover:opacity-100"
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-semibold text-zinc-400">
                    Secondary Color (Gradient / Prism)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {COSMETIC_COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            displayNameStyle: {
                              mode: prev.displayNameStyle?.mode ?? "gradient",
                              font: prev.displayNameStyle?.font ?? "default",
                              primaryColor: prev.displayNameStyle?.primaryColor ?? "#38bdf8",
                              secondaryColor: hex,
                            },
                          }))
                        }
                        style={{ backgroundColor: hex }}
                        className={`size-6 rounded-full transition-transform ${
                          dn.secondaryColor === hex
                            ? "scale-110 ring-2 ring-white"
                            : "opacity-85 hover:opacity-100"
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {subTab === "cardTheme" && (
            <div className="space-y-4 rounded-[var(--siq-r-md)] bg-[var(--siq-fill-1)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold uppercase tracking-wide text-zinc-400">
                  Profile Card Gradient Theme
                </span>
                {cardTheme && (
                  <button
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, cardTheme: null }))}
                    className="text-[11px] text-zinc-400 hover:text-zinc-200"
                  >
                    Default
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {CARD_THEME_PRESETS.map((p) => {
                  const active =
                    cardTheme?.primaryHex === p.theme.primaryHex &&
                    cardTheme?.accentHex === p.theme.accentHex;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, cardTheme: p.theme }))}
                      style={{
                        background: `linear-gradient(135deg, ${p.theme.primaryHex}, ${p.theme.accentHex})`,
                      }}
                      className={`flex h-14 items-end rounded-[var(--siq-r-sm)] p-2 text-left text-[11px] font-semibold text-white transition-all ${
                        active ? "ring-2 ring-emerald-400" : "hover:brightness-110"
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-zinc-400">Base Color</span>
                  <input
                    type="color"
                    value={cardTheme?.primaryHex ?? "#131316"}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cardTheme: {
                          primaryHex: e.target.value,
                          accentHex: prev.cardTheme?.accentHex ?? "#10b981",
                        },
                      }))
                    }
                    className="h-9 w-full cursor-pointer rounded-[var(--siq-r-xs)] bg-[var(--siq-sunken)] p-1"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-zinc-400">Accent Color</span>
                  <input
                    type="color"
                    value={cardTheme?.accentHex ?? "#10b981"}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cardTheme: {
                          primaryHex: prev.cardTheme?.primaryHex ?? "#131316",
                          accentHex: e.target.value,
                        },
                      }))
                    }
                    className="h-9 w-full cursor-pointer rounded-[var(--siq-r-xs)] bg-[var(--siq-sunken)] p-1"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Right: Live Preview (sticky while browsing large frame libraries) */}
        <div className="space-y-3 lg:sticky lg:top-0 lg:self-start">
          <div
            className={`relative overflow-hidden rounded-[var(--siq-r-lg)] bg-[var(--siq-raised)] shadow-[0_16px_40px_rgba(0,0,0,0.5)] ${
              draft.profileEffect || cardTheme ? "siq-on-dark-cosmetic" : ""
            }`}
            style={
              cardTheme
                ? {
                    background: `linear-gradient(160deg, ${cardTheme.primaryHex} 0%, ${cardTheme.accentHex}44 100%)`,
                  }
                : undefined
            }
          >
            <ProfileEffectLayer effect={draft.profileEffect} animate />
            <div
              className="relative z-[3] h-20 w-full"
              style={
                !user.bannerUrl &&
                !(draft.profileEffect && !draft.profileEffect.url.startsWith("preset:"))
                  ? {
                      background: cardTheme
                        ? `linear-gradient(135deg, ${cardTheme.primaryHex}, ${cardTheme.accentHex})`
                        : `linear-gradient(135deg, ${user.avatarColor}66, #18181b)`,
                    }
                  : undefined
              }
            >
              {user.bannerUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={mediaUrl(user.bannerUrl)}
                  alt=""
                  className="h-full w-full object-cover"
                />
              )}
            </div>
            <div className="relative z-[3] space-y-4 px-4 pb-4">
              <div
                className={
                  draft.avatarDecoration
                    ? "-mt-8 ml-2 inline-flex"
                    : "-mt-9 inline-flex rounded-full bg-[var(--siq-raised)] p-1"
                }
              >
                <Avatar
                  name={user.displayName}
                  color={user.avatarColor}
                  avatarUrl={user.avatarUrl}
                  size="lg"
                  status="online"
                  decoration={draft.avatarDecoration}
                  animateDecoration
                />
              </div>

              <div>
                <p dir="auto" className="relative z-[1] truncate text-[16px] font-bold">
                  <StyledDisplayName
                    name={user.displayName}
                    styleConfig={draft.displayNameStyle}
                  />
                </p>
                <p className="relative z-[1] text-[11.5px] text-zinc-400">@{user.username}</p>
              </div>

              {user.bio && (
                <p dir="auto" className="line-clamp-2 text-[11.5px] text-zinc-300">
                  {user.bio}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2 rounded-[var(--siq-r-md)] bg-[var(--siq-fill-1)] p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                Member Row
              </span>
              <button
                type="button"
                onClick={() => setHoverPreview((v) => !v)}
                className="rounded px-2 py-0.5 text-[10.5px] font-medium text-emerald-300 hover:bg-white/[0.06]"
              >
                {hoverPreview ? "Hovered (Animated)" : "Idle (Static)"}
              </button>
            </div>
            <div
              className={`relative flex min-h-[52px] items-center gap-3.5 rounded-[var(--siq-r-sm)] bg-[var(--siq-sunken)] px-3 py-2 ${
                draft.nameplate || draft.profileEffect ? "siq-on-dark-cosmetic" : ""
              }`}
            >
              <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[var(--siq-r-sm)]">
                <NameplateLayer
                  nameplate={draft.nameplate ?? draft.profileEffect}
                  animate={hoverPreview}
                />
              </span>
              <div className="relative z-[1]">
                <Avatar
                  name={user.displayName}
                  color={user.avatarColor}
                  avatarUrl={user.avatarUrl}
                  size="md"
                  status="online"
                  decoration={draft.avatarDecoration}
                  animateDecoration={hoverPreview}
                />
              </div>
              <div className="relative z-[1] min-w-0 flex-1">
                <p dir="auto" className="truncate text-[12.5px] font-semibold">
                  <StyledDisplayName
                    name={user.displayName}
                    styleConfig={draft.displayNameStyle}
                  />
                </p>
                <p className="truncate text-[11px] text-zinc-400">
                  {user.customActivity || "Online"}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky bottom Save / Reset bar */}
      <div className="sticky -bottom-4 z-20 -mx-4 flex items-center justify-between gap-3 border-t border-white/[0.08] bg-[#141418]/95 px-4 py-3 shadow-[0_-8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md md:-bottom-6 md:-mx-7 md:px-7">
        <span className="truncate text-[11.5px] text-zinc-400">
          {activeSlot === "avatarDecoration"
            ? `${builtInList.length} frames available`
            : "Changes apply across all servers"}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setDraft({})}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--siq-r-sm)] bg-white/[0.06] px-3 text-[12px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.12] hover:text-white"
          >
            <RotateCcw className="size-3.5" />
            Reset
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--siq-r-sm)] bg-emerald-500 px-4 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-400 disabled:opacity-50"
          >
            <Check className="size-3.5" />
            {saving ? "Saving..." : "Save Style"}
          </button>
        </div>
      </div>
    </div>
  );
}
