"use client";

import { mediaUrl } from "@/lib/client-api";
import type { CSSProperties } from "react";
import { getPresetId, useUiAnimationsEnabled } from "@siq/shared/lib/profile-style";
import type { CosmeticAssetRef, DisplayNameStyleConfig } from "@siq/shared/lib/types";

/**
 * Animated nameplate background rendered behind Member rows, Profile Dock, and DM rows.
 * Renders the static single-frame image at rest (`animate={false}`) and ONLY animates on
 * hover / dock / open profile — and freezes completely when UI Animations is turned off.
 */
export function NameplateLayer({
  nameplate,
  animate = false,
  className = "",
}: {
  nameplate?: CosmeticAssetRef | null;
  animate?: boolean;
  className?: string;
}) {
  const animationsOn = useUiAnimationsEnabled();
  if (!nameplate) return null;

  const shouldAnimate = animate && animationsOn;
  const presetId = getPresetId(nameplate, "preset:nameplate");

  if (presetId) {
    return (
      <span
        aria-hidden="true"
        data-animated={shouldAnimate ? "true" : "false"}
        className={`siq-nameplate-layer siq-np-${presetId} pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      >
        <span className="siq-nameplate-scrim" />
      </span>
    );
  }

  const src = shouldAnimate
    ? mediaUrl(nameplate.url)
    : mediaUrl(nameplate.staticUrl || nameplate.url);

  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        className={`h-full w-full object-cover ${shouldAnimate ? "opacity-100" : "opacity-80"} transition-opacity duration-200`}
      />
      <span className="siq-nameplate-scrim" />
    </span>
  );
}

/**
 * Overlay decoration orbiting/framing the Avatar circle.
 * Frozen to static preset / staticUrl whenever `animate={false}` or UI Animations is Off.
 */
export function AvatarDecorationLayer({
  decoration,
  animate = false,
}: {
  decoration?: CosmeticAssetRef | null;
  animate?: boolean;
}) {
  const animationsOn = useUiAnimationsEnabled();
  if (!decoration) return null;

  const shouldAnimate = animate && animationsOn;
  const presetId = getPresetId(decoration, "preset:deco");

  if (presetId) {
    return (
      <span
        aria-hidden="true"
        data-animated={shouldAnimate ? "true" : "false"}
        className={`siq-deco-layer siq-deco-${presetId} pointer-events-none absolute -inset-[18%] z-10 rounded-full`}
      />
    );
  }

  const src = shouldAnimate
    ? mediaUrl(decoration.url)
    : mediaUrl(decoration.staticUrl || decoration.url);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      referrerPolicy="no-referrer"
      className="pointer-events-none absolute -inset-[18%] z-10 h-[136%] w-[136%] max-w-none object-contain"
    />
  );
}

/**
 * Full-card Profile Effect overlay — mounted ONLY inside an open UserProfilePopover
 * (or Settings live preview), consuming zero RAM during normal chat/voice browsing.
 */
export function ProfileEffectLayer({
  effect,
  animate = true,
}: {
  effect?: CosmeticAssetRef | null;
  animate?: boolean;
}) {
  const animationsOn = useUiAnimationsEnabled();
  if (!effect) return null;

  const shouldAnimate = animate && animationsOn;
  const presetId = getPresetId(effect, "preset:effect");

  if (presetId) {
    return (
      <div
        aria-hidden="true"
        data-animated={shouldAnimate ? "true" : "false"}
        className={`siq-fx-layer siq-fx-${presetId} pointer-events-none absolute inset-0 z-[2] overflow-hidden rounded-[inherit]`}
      />
    );
  }

  const src = shouldAnimate ? mediaUrl(effect.url) : mediaUrl(effect.staticUrl || effect.url);
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[2] overflow-hidden rounded-[inherit]"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover opacity-100"
      />
    </div>
  );
}

const FONT_CLASS: Record<string, string> = {
  default: "",
  mono: "font-mono tracking-tight",
  serif: "font-serif tracking-wide",
  display: "font-extrabold tracking-wider uppercase text-[0.94em]",
};

/**
 * Pure-CSS Display Name Styler (zero media bytes, zero RAM).
 * Respects role color fallback and disables prism/neon animations when UI Animations is Off.
 */
export function StyledDisplayName({
  name,
  styleConfig,
  fallbackColor,
  className = "",
}: {
  name: string;
  styleConfig?: DisplayNameStyleConfig | null;
  fallbackColor?: string;
  className?: string;
}) {
  const animationsOn = useUiAnimationsEnabled();

  if (!styleConfig) {
    return (
      <span
        dir="auto"
        style={fallbackColor ? { color: fallbackColor } : undefined}
        className={className}
      >
        {name}
      </span>
    );
  }

  const primary = styleConfig.primaryColor || fallbackColor || "#f4f4f5";
  const secondary = styleConfig.secondaryColor || "#38bdf8";
  const fontCls = FONT_CLASS[styleConfig.font ?? "default"] ?? "";
  const mode = styleConfig.mode;

  const cssVars = {
    "--dn-a": primary,
    "--dn-b": secondary,
  } as CSSProperties;

  return (
    <span
      dir="auto"
      style={cssVars}
      data-animated={animationsOn ? "true" : "false"}
      className={`siq-dname siq-dname-${mode} ${fontCls} ${className}`}
    >
      {name}
    </span>
  );
}
