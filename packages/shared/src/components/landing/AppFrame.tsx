"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import s from "./preview.module.css";

type Props = {
  view: "chat" | "lounge" | "voice" | "roles" | "share" | "music" | "profile" | "appearance";
  width: number;
  height: number;
  title: string;
  fa: boolean;
  className?: string;
  eager?: boolean;
};

export function AppFrame({ view, width, height, title, fa, className, eager }: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const expand = fa ? "بزرگ کردن" : "Expand";
  const shrink = fa ? "کوچک کردن" : "Minimize";

  useEffect(() => {
    const node = surface.current!;
    const resize = new ResizeObserver(([entry]) => {
      node.style.setProperty("--scale", String(entry.contentRect.width / width));
    });
    resize.observe(node);
    function collapse() {
      if (!node.matches(":popover-open")) {
        node.removeAttribute("popover");
        setExpanded(false);
      }
    }
    node.addEventListener("toggle", collapse);
    return () => {
      resize.disconnect();
      node.removeEventListener("toggle", collapse);
    };
  }, [width]);

  function toggle() {
    const node = surface.current!;
    if (expanded) node.hidePopover();
    else {
      // Promote the same browsing context into the top layer, keeping the user's session.
      node.setAttribute("popover", "auto");
      node.showPopover();
      setExpanded(true);
    }
  }

  return <div dir="ltr" className={`${s.frame} ${className ?? ""}`}
    style={{ "--aspect": width / height } as CSSProperties}>
    <div ref={surface} className={s.surface}>
      <iframe src={`/live-preview/index.html?view=${view}`} title={title}
        loading={eager ? "eager" : "lazy"} sandbox="allow-scripts" referrerPolicy="no-referrer"
        allow="camera 'none'; microphone 'none'; display-capture 'none'; geolocation 'none'"
        width={width} height={height} />
      <button type="button" className={s.zoom} onClick={toggle}
        aria-label={`${expanded ? shrink : expand} ${title}`} aria-expanded={expanded}>
        {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
    </div>
  </div>;
}
