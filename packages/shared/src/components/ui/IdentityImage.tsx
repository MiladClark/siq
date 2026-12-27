"use client";

import type { CSSProperties } from "react";
import { mediaUrl } from "@/lib/client-api";
import { imagePreviewProps } from "@siq/shared/lib/image-preview";
import { isAnimatedIdentity } from "@siq/shared/lib/cosmetic-playback";
import { CosmeticImage } from "./CosmeticImage";

type Props = {
  url: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
};

// Ordinary avatar and server photos are independent of the effects plugin.
// Legacy GIFs use a text fallback until a viewer requests motion.
export function IdentityImage({ url, alt, className, style }: Props) {
  if (isAnimatedIdentity(url)) {
    return (
      <span data-siq-effect="" style={style}
        className={"relative inline-grid place-items-center overflow-hidden " + (className ?? "")}>
        <span aria-hidden="true">{alt.slice(0, 2)}</span>
        <CosmeticImage url={url} alt={alt} className="absolute inset-0 object-cover [&:has(img)]:bg-[var(--siq-sunken)]" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img {...imagePreviewProps(url, mediaUrl(url), 128)}
      loading="lazy" decoding="async" draggable={false} alt={alt} className={className} style={style} />
  );
}
