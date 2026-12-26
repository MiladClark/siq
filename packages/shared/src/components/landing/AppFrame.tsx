"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import s from "./preview.module.css";

type Props = {
  view: "chat" | "lounge" | "voice" | "roles" | "share" | "music" | "profile" | "appearance";
  width: number;
  height: number;
  title: string;
  className?: string;
  eager?: boolean;
  decorative?: boolean;
};

export function AppFrame({ view, width, height, title, className, eager, decorative }: Props) {
  const surface = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (CSS.supports("transform", "scale(calc(1cqw / 1px))")) return;
    const node = surface.current!;
    const resize = new ResizeObserver(([entry]) => {
      node.style.setProperty("--scale", String(entry.contentRect.width / width));
    });
    resize.observe(node);
    return () => resize.disconnect();
  }, [width]);

  return <div ref={surface} dir="ltr" inert={decorative} aria-hidden={decorative} className={`${s.frame} ${className ?? ""}`}
    style={{ "--aspect": width / height, "--native-width": width + "px" } as CSSProperties}>
    <iframe src={`/live-preview/index.html?view=${view}`} title={title}
      loading={eager ? "eager" : "lazy"} sandbox="allow-scripts" referrerPolicy="no-referrer"
      allow="fullscreen 'none'; camera 'none'; microphone 'none'; display-capture 'none'; geolocation 'none'"
      width={width} height={height} />
  </div>;
}
