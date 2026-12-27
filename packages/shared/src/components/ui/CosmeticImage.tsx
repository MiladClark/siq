"use client";

import { useEffect, useRef, useState } from "react";
import { mediaUrl } from "@/lib/client-api";
import { cosmeticSource } from "@siq/shared/lib/cosmetic-playback";
import { useCosmeticsEnabled } from "@siq/shared/lib/plugins";
import { useUiAnimationsEnabled } from "@siq/shared/lib/profile-style";

type Props = {
  url: string;
  staticUrl?: string | null;
  previewOnly?: boolean;
  stillOnly?: boolean;
  alt?: string;
  className?: string;
};

const watchers = new Map<Element, (intersecting?: boolean) => void>();
let observer: IntersectionObserver | undefined;
function onVisibilityChange() {
  watchers.forEach(refresh => refresh());
}

function observe(node: Element, refresh: (intersecting?: boolean) => void) {
  if (!watchers.size) {
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        watchers.get(entry.target)?.(entry.isIntersecting && entry.intersectionRatio > 0);
      }
    }, { threshold: [0, 0.00001] });
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", onVisibilityChange);
  }
  watchers.set(node, refresh);
  observer?.observe(node);
  return () => {
    watchers.delete(node);
    observer?.unobserve(node);
    if (!watchers.size) {
      observer?.disconnect();
      observer = undefined;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", onVisibilityChange);
    }
  };
}

export function CosmeticImage(props: Props) {
  const installed = useCosmeticsEnabled();
  return installed ? <VisibleImage key={props.url} {...props} /> : null;
}

function VisibleImage({ url, staticUrl, alt = "", className, stillOnly, previewOnly = false }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const motion = useUiAnimationsEnabled();
  const [state, setState] = useState<"hidden" | "idle" | "hover">("hidden");
  useEffect(() => {
    const node = ref.current;
    const target = node?.closest<HTMLElement>("[data-siq-effect]") ?? node?.closest("button") ?? node?.parentElement;
    if (!node || !target) return;
    let visible = false;
    let hovered = false;
    const reset = (intersecting?: boolean) => {
      if (!intersecting || document.hidden) hovered = false;
      visible = intersecting ?? visible;
      setState(!visible || document.hidden ? "hidden" : hovered ? "hover" : "idle");
    };
    const enter = (event: PointerEvent) => {
      if (event.pointerType === "touch" || document.hidden) return;
      hovered = true;
      if (visible) setState("hover");
    };
    const leave = () => reset();
    const unobserve = observe(node, reset);
    target.addEventListener("pointerenter", enter);
    target.addEventListener("pointerleave", leave);
    target.addEventListener("pointercancel", leave);
    return () => {
      unobserve();
      target.removeEventListener("pointerenter", enter);
      target.removeEventListener("pointerleave", leave);
      target.removeEventListener("pointercancel", leave);
    };
  }, []);
  const src = cosmeticSource(url, staticUrl, state !== "hidden", state === "hover", motion && !stillOnly, previewOnly);
  return (
    <span ref={ref} className={className}>
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={mediaUrl(src)} alt={alt} decoding="async" referrerPolicy="no-referrer"
          style={{ objectFit: "inherit", objectPosition: "inherit" }} className="block h-full w-full" />
      )}
    </span>
  );
}
