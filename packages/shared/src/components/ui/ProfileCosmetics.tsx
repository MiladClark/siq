"use client";

import { mediaUrl } from "@/lib/client-api";
import type { CSSProperties } from "react";
import { useCosmeticsEnabled } from "@siq/shared/lib/plugins";
import { getPresetId, useUiAnimationsEnabled } from "@siq/shared/lib/profile-style";
import type { CosmeticAssetRef, DisplayNameStyleConfig } from "@siq/shared/lib/types";

/**
 * Animated nameplate background rendered behind Member rows, Profile Dock, and DM rows.
 * Renders NOTHING (zero network, zero decode, zero RAM) unless the `cosmetics-pack` plugin
 * is installed AND UI Animations is enabled.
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
  const cosmeticsEnabled = useCosmeticsEnabled();
  const animationsOn = useUiAnimationsEnabled();
  if (!nameplate || !cosmeticsEnabled || !animationsOn) return null;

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

  const effectPresetId = getPresetId(nameplate, "preset:effect");
  if (effectPresetId) {
    return (
      <span
        aria-hidden="true"
        data-animated={shouldAnimate ? "true" : "false"}
        className={`siq-fx-layer siq-fx-${effectPresetId} pointer-events-none absolute inset-0 overflow-hidden bg-[#12131a] ${className}`}
      >
        <span className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0e0f12]/80 via-[#0e0f12]/40 to-transparent" />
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
        decoding="async"
        referrerPolicy="no-referrer"
        className={`h-full w-full object-cover ${shouldAnimate ? "opacity-100" : "opacity-85"} transition-opacity duration-200`}
      />
      <span className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0e0f12]/78 via-[#0e0f12]/38 to-transparent" />
    </span>
  );
}

/**
 * Overlay decoration orbiting/framing the Avatar circle.
 * Renders NOTHING (zero network, zero decode, zero RAM) unless `cosmetics-pack` is installed
 * AND UI Animations is enabled.
 */
export function AvatarDecorationLayer({
  decoration,
  animate = false,
}: {
  decoration?: CosmeticAssetRef | null;
  animate?: boolean;
}) {
  const cosmeticsEnabled = useCosmeticsEnabled();
  const animationsOn = useUiAnimationsEnabled();
  if (!decoration || !cosmeticsEnabled || !animationsOn) return null;

  const shouldAnimate = animate && animationsOn;
  const presetId = getPresetId(decoration, "preset:deco");

  if (presetId) {
    return (
      <span
        aria-hidden="true"
        data-animated={shouldAnimate ? "true" : "false"}
        className={`siq-deco-layer siq-deco-${presetId} pointer-events-none absolute -inset-[3px] z-10 rounded-full`}
      />
    );
  }

  const src = shouldAnimate
    ? mediaUrl(decoration.url)
    : mediaUrl(decoration.staticUrl || decoration.url);

  const isNormalizedSvgFrame = /\/frame-\d+\.webp$/i.test(src);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={
        isNormalizedSvgFrame
          ? "pointer-events-none absolute -inset-[46%] z-10 h-[192%] w-[192%] max-w-none object-contain"
          : "pointer-events-none absolute -inset-[10%] z-10 h-[120%] w-[120%] max-w-none object-contain"
      }
    />
  );
}

/**
 * Full-card Profile Effect overlay — mounted ONLY inside an open UserProfilePopover
 * (or Settings live preview) AND strictly requires `cosmetics-pack` + UI Animations ON.
 */
export function ProfileEffectLayer({
  effect,
  animate = true,
}: {
  effect?: CosmeticAssetRef | null;
  animate?: boolean;
}) {
  const cosmeticsEnabled = useCosmeticsEnabled();
  const animationsOn = useUiAnimationsEnabled();
  if (!effect || !cosmeticsEnabled || !animationsOn) return null;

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
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover opacity-100"
      />
      {/* Frosted dark body scrim starting smoothly right below the banner area */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 top-[56px] bg-gradient-to-b from-[#0e0f12]/0 via-[#0e0f12]/78 to-[#0e0f12]/94"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/35 to-transparent"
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
 * Strictly gated on `cosmetics-pack` plugin and disables animations when UI Animations is Off.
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
  const cosmeticsEnabled = useCosmeticsEnabled();
  const animationsOn = useUiAnimationsEnabled();

  if (!styleConfig || !cosmeticsEnabled) {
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
