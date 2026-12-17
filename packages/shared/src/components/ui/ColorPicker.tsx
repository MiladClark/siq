"use client";

import { Check, Pipette, SlidersHorizontal, X } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useId, useState } from "react";

type Hsv = { h: number; s: number; v: number };
type Format = "HEX" | "RGB" | "HSL";
type EyeDropperConstructor = new () => { open(): Promise<{ sRGBHex: string }> };

function normalizeHex(input: string): string | null {
  const hex = input.trim().replace(/^#/, "");
  if (/^[\da-f]{3}$/i.test(hex)) {
    return `#${[...hex].map((d) => d.repeat(2)).join("")}`.toUpperCase();
  }
  return /^[\da-f]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : null;
}

function readRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function isLightHex(hex: string): boolean {
  const [r, g, b] = readRgb(hex).map((c) => {
    const n = c / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
}

function hexToHsv(hex: string): Hsv {
  const [r, g, b] = readRgb(hex).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const v = max * 100;
  const s = max === 0 ? 0 : (d / max) * 100;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, v };
}

function hsvToHex({ h, s, v }: Hsv): string {
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const vn = Math.max(0, Math.min(100, v)) / 100;
  const c = vn * sn;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = vn - c;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hp >= 0 && hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function hsvToHsl({ h, s, v }: Hsv): { h: number; s: number; l: number } {
  const sn = s / 100;
  const vn = v / 100;
  const l = vn * (1 - sn / 2);
  const sl = l === 0 || l === 1 ? 0 : (vn - l) / Math.min(l, 1 - l);
  return { h, s: sl * 100, l: l * 100 };
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, value));
}

export function ColorPicker({
  value,
  onChange,
  label,
  presets,
  disabled = false,
  defaultExpanded = false,
  hideHeaderToggle = false,
}: {
  value: string;
  onChange: (hex: string) => void;
  label: string;
  presets: readonly string[];
  disabled?: boolean;
  defaultExpanded?: boolean;
  hideHeaderToggle?: boolean;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [format, setFormat] = useState<Format>("HEX");
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ hex: string; hsv: Hsv } | null>(null);
  const [eyeDropper, setEyeDropper] = useState<EyeDropperConstructor | null>(null);

  const hex = normalizeHex(value) ?? "#5865F2";
  const hsv = selection?.hex === hex ? selection.hsv : hexToHsv(hex);
  const hsl = hsvToHsl(hsv);
  const lightCheck = isLightHex(hex);

  useEffect(() => {
    const ctor = (window as Window & { EyeDropper?: EyeDropperConstructor }).EyeDropper;
    if (ctor) setEyeDropper(() => ctor);
  }, []);

  function commitColor(nextHex: string, coords = hexToHsv(nextHex)) {
    setSelection({ hex: nextHex, hsv: coords });
    if (nextHex !== hex) onChange(nextHex);
  }

  function updateHsv(next: Hsv) {
    setHexDraft(null);
    commitColor(hsvToHex(next), next);
  }

  function movePlane(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const s = clampPercent(((event.clientX - rect.left) / rect.width) * 100);
    const v = clampPercent(100 - ((event.clientY - rect.top) / rect.height) * 100);
    updateHsv({ h: hsv.h, s, v });
  }

  function moveHue(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    updateHsv({ h: Math.round(ratio * 359), s: hsv.s, v: hsv.v });
  }

  function handlePlaneKeys(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 10 : 2;
    const changes: Record<string, [number, number]> = {
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
    };
    const delta = changes[event.key];
    if (!delta) return;
    event.preventDefault();
    updateHsv({
      h: hsv.h,
      s: clampPercent(hsv.s + delta[0]),
      v: clampPercent(hsv.v + delta[1]),
    });
  }

  function handleHueKeys(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 18 : 4;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      updateHsv({ ...hsv, h: (hsv.h - step + 360) % 360 });
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      updateHsv({ ...hsv, h: (hsv.h + step) % 360 });
    }
  }

  async function sampleColor() {
    if (!eyeDropper) return;
    try {
      const sampled = normalizeHex((await new eyeDropper().open()).sRGBHex);
      if (sampled) {
        setHexDraft(null);
        commitColor(sampled);
      }
    } catch {
      // User pressed Escape
    }
  }

  const isOpen = (hideHeaderToggle || expanded) && !disabled;

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2.5 disabled:opacity-60">
      {!hideHeaderToggle && (
        <div className="flex items-center justify-between gap-2">
          <legend className="text-xs font-semibold text-zinc-200">{label}</legend>
          <span className="font-mono text-[11px] text-zinc-400">{hex}</span>
        </div>
      )}

      {/* Curated Swatches Row */}
      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((preset) => {
          const color = normalizeHex(preset) ?? preset;
          const active = color === hex;
          const swatchLight = isLightHex(color);
          return (
            <button
              key={preset}
              type="button"
              aria-label={`Choose ${preset}`}
              aria-pressed={active}
              onClick={() => {
                setHexDraft(null);
                commitColor(color);
              }}
              style={{ backgroundColor: color }}
              className={`siq-keep-border relative grid size-7 shrink-0 place-items-center rounded-lg border transition-transform duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-200 ${
                active
                  ? "border-white/90 ring-2 ring-white/30"
                  : "border-white/15 hover:border-white/45"
              }`}
            >
              {active && (
                <Check
                  aria-hidden="true"
                  className={`size-3.5 stroke-[2.75] ${swatchLight ? "text-zinc-950" : "text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]"}`}
                />
              )}
            </button>
          );
        })}

        {!hideHeaderToggle && (
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={`${id}-editor`}
            onClick={() => setExpanded((open) => !open)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
              isOpen
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1] hover:text-zinc-100"
            }`}
          >
            <span
              aria-hidden="true"
              style={{ backgroundColor: hex }}
              className="siq-keep-border size-3 rounded-full border border-white/30"
            />
            {isOpen ? (
              <>
                <X className="size-3" />
                Close
              </>
            ) : (
              <>
                <SlidersHorizontal className="size-3" />
                Pick
              </>
            )}
          </button>
        )}
      </div>

      {/* Studio HSV Picker Panel */}
      {isOpen && (
        <div
          id={`${id}-editor`}
          className="w-full space-y-3 rounded-xl bg-[var(--siq-sunken)] p-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]"
        >
          {/* 2D Saturation / Value Plane */}
          <div
            tabIndex={0}
            aria-label={`${label} saturation and brightness`}
            aria-roledescription="two-dimensional color control"
            role="group"
            onKeyDown={handlePlaneKeys}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.focus({ preventScroll: true });
              event.currentTarget.setPointerCapture(event.pointerId);
              movePlane(event);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) movePlane(event);
            }}
            style={{
              backgroundColor: `hsl(${Math.round(hsv.h)} 100% 50%)`,
              backgroundImage:
                "linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, transparent)",
            }}
            className="relative h-36 w-full cursor-crosshair touch-none overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <span
              aria-hidden="true"
              style={{
                left: `${hsv.s}%`,
                top: `${100 - hsv.v}%`,
                backgroundColor: hex,
              }}
              className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.65),0_2px_6px_rgba(0,0,0,0.5)]"
            />
          </div>

          {/* Custom Pointer-Capture Hue Spectrum Track */}
          <div className="flex items-center gap-2.5">
            <div
              role="slider"
              tabIndex={0}
              aria-label={`${label} hue`}
              aria-valuemin={0}
              aria-valuemax={359}
              aria-valuenow={Math.round(hsv.h)}
              onKeyDown={handleHueKeys}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.focus({ preventScroll: true });
                event.currentTarget.setPointerCapture(event.pointerId);
                moveHue(event);
              }}
              onPointerMove={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) moveHue(event);
              }}
              style={{
                background:
                  "linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)",
              }}
              className="relative h-3.5 flex-1 cursor-pointer touch-none rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              <span
                aria-hidden="true"
                style={{
                  left: `${(hsv.h / 359) * 100}%`,
                  backgroundColor: `hsl(${Math.round(hsv.h)} 100% 50%)`,
                }}
                className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_4px_rgba(0,0,0,0.65)]"
              />
            </div>

            {eyeDropper && (
              <button
                type="button"
                title="Pick color from screen"
                aria-label="Pick color from screen"
                onClick={() => void sampleColor()}
                className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.07] text-zinc-200 transition-colors hover:bg-white/[0.12]"
              >
                <Pipette aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>

          {/* Format Segmented Switcher + Input */}
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              style={{ backgroundColor: hex }}
              className="siq-keep-border grid size-8 shrink-0 place-items-center rounded-lg border border-white/15 shadow-inner"
            >
              <span
                className={`size-1.5 rounded-full ${lightCheck ? "bg-black/40" : "bg-white/60"}`}
              />
            </span>

            <div className="siq-seg shrink-0">
              {(["HEX", "RGB", "HSL"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  aria-pressed={format === fmt}
                  onClick={() => {
                    setHexDraft(null);
                    setFormat(fmt);
                  }}
                  className="siq-seg-item relative px-2 text-[10px]"
                >
                  {format === fmt && <span aria-hidden="true" className="siq-seg-pill" />}
                  {fmt}
                </button>
              ))}
            </div>

            {format === "HEX" ? (
              <input
                aria-label={`${label} HEX`}
                aria-invalid={hexDraft !== null && !normalizeHex(hexDraft)}
                autoComplete="off"
                spellCheck={false}
                maxLength={7}
                value={hexDraft ?? hex}
                onChange={(event) => {
                  const draft = event.target.value;
                  setHexDraft(draft);
                  const parsed = normalizeHex(draft);
                  if (parsed && draft.replace(/^#/, "").length === 6) {
                    commitColor(parsed);
                  }
                }}
                onBlur={() => {
                  const parsed = hexDraft === null ? null : normalizeHex(hexDraft);
                  if (parsed && parsed !== hex) commitColor(parsed);
                  setHexDraft(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
                className="h-8 min-w-0 flex-1 rounded-lg bg-white/[0.06] px-2.5 font-mono text-xs text-zinc-100 focus:bg-white/[0.09] focus:outline-none aria-invalid:ring-1 aria-invalid:ring-rose-400"
              />
            ) : (
              <div className="flex h-8 min-w-0 flex-1 items-center rounded-lg bg-white/[0.05] px-2.5 font-mono text-[11px] text-zinc-200">
                {format === "RGB"
                  ? readRgb(hex).join(", ")
                  : `${Math.round(hsl.h)}°, ${Math.round(hsl.s)}%, ${Math.round(hsl.l)}%`}
              </div>
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
}
