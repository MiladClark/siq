export function parseHexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  weightB: number
): string {
  const w = Math.max(0, Math.min(1, weightB));
  const r = Math.round(a[0] * (1 - w) + b[0] * w);
  const g = Math.round(a[1] * (1 - w) + b[1] * w);
  const bl = Math.round(a[2] * (1 - w) + b[2] * w);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${bl.toString(16).padStart(2, "0")}`;
}

export function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function mixRgbTuple(
  a: [number, number, number],
  b: [number, number, number],
  weightB: number
): [number, number, number] {
  const w = Math.max(0, Math.min(1, weightB));
  return [
    Math.round(a[0] * (1 - w) + b[0] * w),
    Math.round(a[1] * (1 - w) + b[1] * w),
    Math.round(a[2] * (1 - w) + b[2] * w),
  ];
}

function rgbTupleToHex(rgb: [number, number, number]): string {
  return `#${rgb[0].toString(16).padStart(2, "0")}${rgb[1].toString(16).padStart(2, "0")}${rgb[2].toString(16).padStart(2, "0")}`;
}

export interface ComputedSurfaceTokens {
  tone: "light" | "dark";
  frame: string;
  sidebar: string;
  content: string;
  raised: string;
  sunken: string;
  dock: string;
  frameBg: string;
  sidebarBg: string;
  contentBg: string;
  dockBg: string;
}

export function computeCustomSurfaceTokens(opts: {
  mode: "light" | "dark";
  primaryHex: string | null;
  secondaryHex: string | null;
  accentHex: string | null;
  strengthPct: number;
  angleDeg: number;
}): ComputedSurfaceTokens | null {
  const primaryRgb = opts.primaryHex ? parseHexToRgb(opts.primaryHex) : null;
  const secondaryRgb = opts.secondaryHex ? parseHexToRgb(opts.secondaryHex) : null;
  const start = primaryRgb ?? secondaryRgb;
  if (!start) return null; // An accent change must not replace the chosen theme.
  const strength = Math.max(0, Math.min(100, opts.strengthPct)) / 100;
  const angle = ((Math.round(opts.angleDeg) % 360) + 360) % 360;
  const end = mixRgbTuple(start, secondaryRgb ?? start, strength);
  const mid = mixRgbTuple(start, end, 0.5);
  const tone = relativeLuminance(mid) > 0.179 ? "light" : "dark";
  const a = rgbTupleToHex(start);
  const b = rgbTupleToHex(end);
  const bg = a === b ? a : `linear-gradient(${angle}deg, ${a}, ${b})`;
  return {
    tone, frame: a, sidebar: a, content: rgbTupleToHex(mid), dock: b, sunken: a,
    raised: mixRgb(mid, tone === "dark" ? [255, 255, 255] : [0, 0, 0], 0.08),
    frameBg: bg, sidebarBg: bg, contentBg: bg, dockBg: bg,
  };
}
