/**
 * Minimal desktop-only stub for `@siq/shared/lib/noise-processor`.
 *
 * All noise suppression (DeepFilterNet 3, RNNoise v0.2, WebRTC NS2, Neural VAD Gate)
 * runs natively in Rust on Windows desktop, so the WebView2 bundle never needs the
 * ~6 MB Krisp module, WASM worklets, or neural worker source strings.
 */

export type NoiseCancellationMode =
  | "siq"
  | "dfn3"
  | "krisp"
  | "gtcrn"
  | "rnnoise"
  | "rnnoise-gate"
  | "speex"
  | "gate"
  | "standard"
  | "off";

export interface SiqEngineStatus {
  effectiveMode: NoiseCancellationMode;
  notice?: string;
}

export interface LiveConfigurableAudioProcessor {
  name: string;
  init: () => Promise<void>;
  restart: () => Promise<void>;
  destroy: () => Promise<void>;
}

export interface CreateNoiseProcessorOptions {
  livekitCloud?: boolean;
  inputGainPct?: number;
  siqDsp?: unknown;
  onTelemetry?: (t: unknown) => void;
  onNeuralState?: (s: unknown) => void;
}

export function isSiqNeuralSupported(): boolean {
  return false;
}

export function prewarmSiqNeural(): void {}

export async function createNoiseProcessor(): Promise<{
  processor: LiveConfigurableAudioProcessor | null;
  effectiveMode: NoiseCancellationMode;
  notice?: string;
}> {
  return { processor: null, effectiveMode: "off" };
}
