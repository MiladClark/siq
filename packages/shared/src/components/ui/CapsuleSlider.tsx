"use client";

import { useRef, useState } from "react";

export interface CapsuleSliderProps {
  id?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-valuetext"?: string;
  /** Optional subtle color override; defaults to active theme accent */
  accentVar?: string;
}

function getStepDecimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const text = step.toString();
  if (text.includes("e-")) {
    const [, exp] = text.split("e-");
    return Math.max(0, Number(exp) || 0);
  }
  const dot = text.indexOf(".");
  return dot >= 0 ? text.length - dot - 1 : 0;
}

function snapValue(raw: number, min: number, max: number, step: number): number {
  const clamped = Math.max(min, Math.min(max, raw));
  if (!(step > 0)) return clamped;
  const snapped = min + Math.round((clamped - min) / step) * step;
  const bounded = Math.max(min, Math.min(max, snapped));
  const decimals = getStepDecimals(step);
  return decimals > 0 ? Number(bounded.toFixed(decimals)) : Math.round(bounded);
}

/**
 * Unified thumb-less capsule slider matching the app's slim scrollbar profile.
 * Click anywhere on the track to jump, or drag smoothly to scrub; synced with active theme accent.
 */
export function CapsuleSlider({
  id,
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  disabled = false,
  className = "",
  "aria-label": ariaLabel,
  "aria-valuetext": ariaValueText,
}: CapsuleSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const safeValue = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
  const pct = max > min ? ((safeValue - min) / (max - min)) * 100 : 0;

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || max <= min) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const next = snapValue(min + ratio * (max - min), min, max, step);
    if (next !== safeValue) onChange(next);
  };

  return (
    <div
      ref={trackRef}
      id={id}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={safeValue}
      aria-valuetext={ariaValueText}
      aria-disabled={disabled || undefined}
      data-dragging={dragging ? "true" : undefined}
      onKeyDown={(e) => {
        if (disabled) return;
        const delta = e.shiftKey ? step * 5 : step;
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          onChange(snapValue(safeValue - delta, min, max, step));
        } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          onChange(snapValue(safeValue + delta, min, max, step));
        } else if (e.key === "Home") {
          e.preventDefault();
          onChange(min);
        } else if (e.key === "End") {
          e.preventDefault();
          onChange(max);
        }
      }}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        updateFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (disabled || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        e.stopPropagation();
        updateFromClientX(e.clientX);
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        setDragging(false);
      }}
      onPointerCancel={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        setDragging(false);
      }}
      className={`siq-capsule-slider group ${disabled ? "pointer-events-none opacity-45" : "cursor-pointer"} ${className}`}
    >
      <div className="siq-capsule-track">
        <div
          className={`siq-capsule-fill ${dragging ? "transition-none" : ""}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
