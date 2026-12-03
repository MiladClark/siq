"use client";

import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useState } from "react";

/* ============================================================================
 * 1. SlidingNumber (Motion Primitives inspired odometer digit transitions)
 * ============================================================================ */
export function SlidingNumber({
  value,
  padStart = false,
  className = "",
}: {
  value: number;
  padStart?: boolean;
  className?: string;
}) {
  const formatted = padStart && value < 10 && value >= 0 ? `0${value}` : String(value);
  const chars = formatted.split("");

  return (
    <span className={`inline-flex items-baseline overflow-hidden tabular-nums ${className}`}>
      {chars.map((char, idx) => (
        <span
          key={`${chars.length - idx}-${idx}`}
          className="relative inline-flex h-[1.15em] items-center justify-center overflow-hidden"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={char}
              initial={{ y: "65%", opacity: 0 }}
              animate={{ y: "0%", opacity: 1 }}
              exit={{ y: "-65%", opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 32, mass: 0.7 }}
              className="inline-block leading-none"
            >
              {char}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

/* ============================================================================
 * 2. FloatingDock & DockItem — icon-only glass call dock
 *    One 40px square per action, fills instead of outlines, a glass tooltip on
 *    hover. No magnification; only colour changes.
 * ============================================================================ */
export function FloatingDock({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="toolbar"
      className={`siq-float inline-flex items-center gap-1 rounded-[14px] p-1 ${className}`}
    >
      {children}
    </div>
  );
}

export function DockItem({
  children,
  label,
  onClick,
  active = false,
  danger = false,
  solidDanger = false,
  disabled = false,
  live = false,
  className = "",
}: {
  children: ReactNode;
  label: string;
  onClick?: () => void;
  active?: boolean;
  danger?: boolean;
  solidDanger?: boolean;
  disabled?: boolean;
  /** Small red dot: this action is currently broadcasting */
  live?: boolean;
  className?: string;
}) {
  const [hovered, setHovered] = useState(false);

  const surfaceClass = solidDanger
    ? "bg-rose-500 text-white hover:bg-rose-400"
    : danger
      ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
      : active
        ? "bg-emerald-500/18 text-emerald-300 hover:bg-emerald-500/25"
        : "bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] hover:text-white";

  return (
    <div className="relative flex items-center justify-center">
      <AnimatePresence>
        {hovered && (
          <motion.div
            initial={{ y: 4 }}
            animate={{ y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="siq-float siq-tooltip pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2"
          >
            {label}
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        aria-label={label}
        aria-pressed={active || danger || undefined}
        className={`relative grid size-10 place-items-center rounded-[10px] transition-[color,background-color,filter] duration-150 active:brightness-90 disabled:cursor-not-allowed disabled:opacity-40 ${
          solidDanger ? "w-12" : ""
        } ${surfaceClass} ${className}`}
      >
        {children}
        {live && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 size-2 rounded-full bg-red-500 shadow-[0_0_0_2px_rgb(24_24_28)]"
          />
        )}
      </button>
    </div>
  );
}
