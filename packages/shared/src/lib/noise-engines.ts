import type { NoiseCancellationMode } from "./noise-processor";

/**
 * One source of truth for the microphone clean-up engines shown in
 * Settings → Voice, the mic test and the connection panel. Each engine keeps its
 * real name (RNNoise, GTCRN, DeepFilterNet 3, Speex…) so people know what runs.
 */
export interface NoiseEngineMeta {
  id: NoiseCancellationMode;
  /** the engine's own name */
  name: string;
  /** short tag beside the name */
  badge: string;
  /** what it is, technically */
  tech: string;
  /** one plain sentence on when to pick it */
  desc: string;
  /** rough CPU cost and added delay */
  cpu: "none" | "very low" | "low" | "medium" | "high";
  latencyMs: number;
  /** runs only where the voice server provides it */
  serverFeature?: boolean;
}

export const NOISE_ENGINES: NoiseEngineMeta[] = [
  {
    id: "siq",
    name: "SIQ AI",
    badge: "Recommended",
    tech: "DeepFilterNet 3 (48 kHz) + Anti-Transient & Near-Field Gate + Studio Polish",
    desc: "Blocks mechanical keyboards, claps, impacts, fans, and distant voices while keeping your voice clear.",
    cpu: "high",
    latencyMs: 70,
  },
  {
    id: "dfn3",
    name: "DeepFilterNet 3",
    badge: "Full-band AI",
    tech: "DeepFilterNet 3 · 48 kHz neural model + anti-transient & near-field gate",
    desc: "Full-band neural noise removal plus anti-keyboard and distant-voice gating, without EQ or compression.",
    cpu: "high",
    latencyMs: 65,
  },
  {
    id: "gtcrn",
    name: "GTCRN",
    badge: "Light AI",
    tech: "GTCRN neural denoiser · 16 kHz voice band",
    desc: "A small neural model for older PCs that handles steady chatter and room noise.",
    cpu: "medium",
    latencyMs: 35,
  },
  {
    id: "rnnoise-gate",
    name: "RNNoise + Gate",
    badge: "Fast AI",
    tech: "RNNoise + anti-transient & near-field voice gate",
    desc: "Lightweight neural denoiser paired with an anti-click and distant-voice gate for silent pauses.",
    cpu: "low",
    latencyMs: 30,
  },
  {
    id: "rnnoise",
    name: "RNNoise",
    badge: "Classic AI",
    tech: "RNNoise recurrent network · 48 kHz, no gate",
    desc: "Tiny and efficient continuous denoiser with minimum delay and zero gating.",
    cpu: "low",
    latencyMs: 10,
  },
  {
    id: "gate",
    name: "Smart Voice Gate",
    badge: "Anti-Click",
    tech: "30 ms look-ahead anti-transient & near-field gate",
    desc: "Keeps your mic untouched when you speak and blocks sharp clicks, claps, and distant voices.",
    cpu: "very low",
    latencyMs: 30,
  },
  {
    id: "standard",
    name: "Browser",
    badge: "Built-in",
    tech: "WebRTC noise suppression from the browser",
    desc: "The browser's own light noise suppression. Works everywhere.",
    cpu: "very low",
    latencyMs: 10,
  },
  {
    id: "off",
    name: "Off",
    badge: "Raw mic",
    tech: "No processing",
    desc: "Your microphone exactly as it is. For studio mics and music.",
    cpu: "none",
    latencyMs: 0,
  },
];

export const NOISE_ENGINE_NAME: Record<NoiseCancellationMode, string> = {
  siq: "SIQ AI",
  dfn3: "DeepFilterNet 3",
  krisp: "SIQ AI",
  gtcrn: "GTCRN",
  rnnoise: "RNNoise",
  "rnnoise-gate": "RNNoise + Gate",
  speex: "RNNoise",
  gate: "Smart Voice Gate",
  standard: "Browser",
  off: "Off",
};
