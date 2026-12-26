import type { ScreenFpsOption, ScreenResolutionOption } from "./preferences";

export const RESOLUTIONS: Array<{ id: ScreenResolutionOption; label: string }> = [
  { id: "720p", label: "720p" },
  { id: "1080p", label: "1080p" },
  { id: "1440p", label: "1440p" },
  { id: "2160p", label: "4K" },
  { id: "source", label: "Native" },
];
export const FRAME_RATES: ScreenFpsOption[] = [15, 30, 60];
/** Bitrate that keeps the picture clean for a given size and frame rate (Mbps) */
export const RECOMMENDED_MBPS: Record<ScreenResolutionOption, Record<ScreenFpsOption, number>> = {
  "720p": { 15: 2, 30: 3, 60: 5 },
  "1080p": { 15: 3, 30: 5, 60: 8 },
  "1440p": { 15: 5, 30: 8, 60: 12 },
  "2160p": { 15: 8, 30: 14, 60: 22 },
  source: { 15: 8, 30: 14, 60: 22 },
};
