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
    tech: "DeepFilterNet 3 + SIQ voice polish",
    desc: "The cleanest result. Neural noise removal plus a voice gate, tone shaping and leveling, all on your device.",
    cpu: "high",
    latencyMs: 70,
  },
  {
    id: "dfn3",
    name: "DeepFilterNet 3",
    badge: "Full-band AI",
    tech: "DeepFilterNet 3 · 48 kHz neural model, nothing else",
    desc: "The same neural model as SIQ AI without the polish. Removes noise and keeps your voice untouched.",
    cpu: "high",
    latencyMs: 60,
  },
  {
    id: "krisp",
    name: "Krisp",
    badge: "LiveKit Cloud",
    tech: "Krisp voice isolation, licensed through LiveKit Cloud",
    desc: "Only runs when the voice server is LiveKit Cloud. On self-hosted servers SIQ AI takes its place.",
    cpu: "medium",
    latencyMs: 30,
    serverFeature: true,
  },
  {
    id: "gtcrn",
    name: "GTCRN",
    badge: "Light AI",
    tech: "GTCRN neural denoiser · 16 kHz voice band",
    desc: "A small neural model that handles voices and chatter well. Good middle ground for older PCs.",
    cpu: "medium",
    latencyMs: 35,
  },
  {
    id: "rnnoise",
    name: "RNNoise",
    badge: "Classic AI",
    tech: "RNNoise recurrent network · 48 kHz",
    desc: "Tiny and efficient. Great for steady noise like fans, hum and keyboard clatter.",
    cpu: "low",
    latencyMs: 10,
  },
  {
    id: "rnnoise-gate",
    name: "RNNoise + Gate",
    badge: "Silent pauses",
    tech: "RNNoise followed by the SIQ smooth gate",
    desc: "RNNoise, then a soft gate that hushes what's left between your sentences.",
    cpu: "low",
    latencyMs: 12,
  },
  {
    id: "speex",
    name: "Speex DSP",
    badge: "No AI",
    tech: "Speex preprocessor · spectral noise suppression",
    desc: "Classic signal processing, no neural model. Gentle on steady background noise.",
    cpu: "very low",
    latencyMs: 5,
  },
  {
    id: "gate",
    name: "Noise gate",
    badge: "Gate only",
    tech: "SIQ smooth gate · adaptive threshold, soft attack and release",
    desc: "Lets your voice through and quietens the mic when you're not talking. Best with a quiet room.",
    cpu: "none",
    latencyMs: 3,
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

export const NOISE_ENGINE_NAME: Record<NoiseCancellationMode, string> = Object.fromEntries(
  NOISE_ENGINES.map((e) => [e.id, e.name])
) as Record<NoiseCancellationMode, string>;

export function noiseEngineMeta(id: NoiseCancellationMode): NoiseEngineMeta {
  return NOISE_ENGINES.find((e) => e.id === id) ?? NOISE_ENGINES[0];
}
