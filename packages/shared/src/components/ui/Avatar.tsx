"use client";

import { mediaUrl } from "@/lib/client-api";
import { AvatarDecorationLayer } from "@siq/shared/components/ui/ProfileCosmetics";
import { useCosmeticsEnabled } from "@siq/shared/lib/plugins";
import { useUiAnimationsEnabled } from "@siq/shared/lib/profile-style";
import type { CosmeticAssetRef, PresenceStatus } from "@siq/shared/lib/types";

export type AvatarStatus = Exclude<PresenceStatus, "invisible"> | "offline";

interface AvatarProps {
  name: string;
  color: string;
  avatarUrl?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  online?: boolean;
  status?: AvatarStatus;
  speaking?: boolean;
  speakingOffsetClassName?: string;
  ringClassName?: string;
  decoration?: CosmeticAssetRef | null;
  animateDecoration?: boolean;
}

const SIZE_CLASSES = {
  xs: "h-6 w-6 text-[10px]",
  sm: "h-7 w-7 text-[11px]",
  md: "h-8 w-8 text-xs",
  lg: "h-14 w-14 text-lg",
  xl: "h-16 w-16 text-xl",
} as const;

const DOT_CLASSES = {
  xs: "h-2 w-2",
  sm: "h-2.5 w-2.5",
  md: "h-2.5 w-2.5",
  lg: "h-3.5 w-3.5",
  xl: "h-4 w-4",
} as const;

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function resolveDisplayStatus(
  isRecentlyActive: boolean,
  presenceStatus?: PresenceStatus | null
): AvatarStatus {
  if (!isRecentlyActive || presenceStatus === "invisible") return "offline";
  if (presenceStatus === "idle") return "idle";
  if (presenceStatus === "dnd") return "dnd";
  return "online";
}

export function Avatar({
  name,
  color,
  avatarUrl,
  size = "md",
  online,
  status,
  speaking = false,
  speakingOffsetClassName = "ring-offset-[#0E0F12]",
  ringClassName = "ring-[#0E0F12]",
  decoration = null,
  animateDecoration = false,
}: AvatarProps) {
  const cosmeticsEnabled = useCosmeticsEnabled();
  const animationsOn = useUiAnimationsEnabled();
  const showFrameScale = Boolean(
    cosmeticsEnabled && animationsOn && decoration && /\/frame-\d+\.webp$/i.test(decoration.url)
  );
  const resolvedStatus: AvatarStatus | undefined =
    status !== undefined ? status : online !== undefined ? (online ? "online" : "offline") : undefined;

  const statusTitle =
    resolvedStatus === "online"
      ? "Online"
      : resolvedStatus === "idle"
        ? "Idle"
        : resolvedStatus === "dnd"
          ? "Do Not Disturb"
          : "Offline";

  return (
    <span
      className={`relative inline-flex aspect-square shrink-0 items-center justify-center rounded-full leading-none ${
        SIZE_CLASSES[size]
      } ${
        speaking
          ? `siq-keep-border transition-none ring-2 ring-[#22c55e] ring-offset-2 ${speakingOffsetClassName}`
          : "transition-shadow duration-75"
      }`}
    >
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={mediaUrl(avatarUrl)}
          alt={name}
          className={`block h-full w-full rounded-full object-cover select-none ${
            showFrameScale ? "scale-[0.86]" : ""
          }`}
          style={{ backgroundColor: color }}
        />
      ) : (
        <span
          className={`flex h-full w-full items-center justify-center rounded-full font-semibold tracking-tight text-zinc-950 select-none ${
            showFrameScale ? "scale-[0.86]" : ""
          }`}
          style={{ backgroundColor: color }}
          aria-hidden="true"
        >
          {getInitials(name)}
        </span>
      )}
      {decoration && cosmeticsEnabled && animationsOn && (
        <AvatarDecorationLayer decoration={decoration} animate={animateDecoration} />
      )}
      {resolvedStatus !== undefined && (
        <span
          title={statusTitle}
          className={`absolute -bottom-0.5 -right-0.5 z-20 flex items-center justify-center ${DOT_CLASSES[size]} rounded-full ring-2 ${ringClassName} ${
            resolvedStatus === "online"
              ? "bg-green-500"
              : resolvedStatus === "idle"
                ? "bg-amber-400"
                : resolvedStatus === "dnd"
                  ? "bg-rose-500"
                  : "bg-zinc-600"
          }`}
        >
          {resolvedStatus === "dnd" && (
            <span className="h-[2px] w-[55%] rounded-full bg-[#0E0F12]" />
          )}
          {resolvedStatus === "offline" && (
            <span className="h-[46%] w-[46%] rounded-full bg-[#0E0F12]" />
          )}
        </span>
      )}
    </span>
  );
}
