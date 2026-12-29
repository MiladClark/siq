"use client";

import { motion } from "motion/react";
import {
  type CSSProperties,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

export type HeaderPanelKind = "search" | "pins" | "notifications" | "invite" | "voice" | "activities";

/*
 * Header panels are glass popovers anchored to their trigger
 * (`[data-header-trigger="<kind>"]`). They render through a portal into <body>
 * so their backdrop blur samples the real page: inside the header they would sit
 * in another layer's backdrop root and the glass would go flat.
 *
 * Entrance moves with transform only (opacity on a glass element switches the
 * blur off while it animates); the content inside fades.
 */
const GAP = 8;
const MARGIN = 12;

interface Anchor {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

function findTrigger(kind: HeaderPanelKind) {
  return document.querySelector<HTMLElement>(`[data-header-trigger="${kind}"]`);
}

function readAnchor(kind: HeaderPanelKind): Anchor | null {
  const el = findTrigger(kind);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
}

export function HeaderPanel({
  kind,
  label,
  style,
  children,
}: {
  kind: HeaderPanelKind;
  label: string;
  style?: CSSProperties;
  children: ReactNode;
  /** Kept for API compatibility with the former liquid panel; no longer drawn. */
  pillContent?: ReactNode;
}) {
  const reducedMotion = false;
  const sidePanel = kind === "voice";
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const frame = useRef(0);

  useLayoutEffect(() => {
    const measure = () => {
      frame.current = 0;
      setAnchor(readAnchor(kind));
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    const schedule = () => {
      if (!frame.current) frame.current = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    const trigger = findTrigger(kind);
    const ro = trigger && typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    if (trigger) ro?.observe(trigger);
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      ro?.disconnect();
    };
  }, [kind]);

  if (typeof document === "undefined") return null;

  // Position: header panels drop below their trigger, right-aligned to it;
  // voice details use a right sidebar below the workspace bar.
  const placement: CSSProperties = {};
  if (anchor) {
    if (sidePanel) {
      placement.left = Math.max(MARGIN, anchor.left);
      placement.bottom = Math.max(MARGIN, viewport.h - anchor.top + GAP);
      placement.maxHeight = Math.max(200, anchor.top - GAP - MARGIN);
    } else {
      placement.top = anchor.bottom + GAP;
      placement.right = Math.max(MARGIN, Math.min(viewport.w - anchor.right, kind === "activities" ? viewport.w - 320 - MARGIN : viewport.w));
      placement.maxHeight = Math.max(220, viewport.h - anchor.bottom - GAP - MARGIN);
    }
  } else {
    placement.top = -9999;
    placement.left = -9999;
  }

  const offset = sidePanel ? { x: 30, y: 0 } : { x: 0, y: -6 };

  return createPortal(
    <motion.section
      id={`workspace-header-${kind}`}
      data-header-panel={kind}
      data-tauri-drag-region="false"
      role="dialog"
      aria-label={label}
      initial={reducedMotion ? false : { ...offset, scale: sidePanel ? 1 : 0.98 }}
      animate={{ x: 0, y: 0, scale: 1, transition: { type: "spring", stiffness: 520, damping: 38 } }}
      exit={
        reducedMotion
          ? { opacity: 0, transition: { duration: 0.1 } }
          : { ...offset, scale: sidePanel ? 1 : 0.985, opacity: 0, transition: { duration: 0.12, ease: "easeIn" } }
      }
      className="siq-header-panel siq-float"
      style={{ ...placement, ...style }}
    >
      <motion.div
        className="siq-header-panel-content"
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: 0.16, delay: 0.03 } }}
      >
        {children}
      </motion.div>
    </motion.section>,
    document.body
  );
}
