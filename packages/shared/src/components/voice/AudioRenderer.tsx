"use client";

import type { RemoteAudioTrack } from "livekit-client";
import { useEffect, useRef } from "react";
import { isMobileWeb } from "@siq/shared/lib/mobile";
import {
  createVoiceLimiter,
  ensurePlaybackRunning,
  getPlaybackBus,
  getPlaybackContext,
  playbackContextSupportsSinkId,
  volumeToGain,
} from "@siq/shared/lib/audio-playback";

interface RemoteAudioPlayerProps {
  track: RemoteAudioTrack;
  volume: number; // slider value, 0 – 2 (0 % – 200 %), already multiplied by the output volume
  deafened: boolean;
  outputDeviceId?: string;
}

function targetGain(volume: number, deafened: boolean): number {
  return deafened ? 0 : volumeToGain(volume);
}

/**
 * Plays a LiveKit RemoteAudioTrack through the shared low-latency playback context:
 * source → per-user booster gain → per-voice soft limiter → shared limiter bus → speakers.
 * Output-device routing is done once on the shared context (AudioContext.setSinkId);
 * browsers without it fall back to a per-player sink element.
 */
export function RemoteAudioPlayer({ track, volume, deafened, outputDeviceId }: RemoteAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const latestGainRef = useRef(targetGain(volume, deafened));
  latestGainRef.current = targetGain(volume, deafened);
  // Keep normal mobile calls on the real WebRTC stream, independent of Web Audio.
  // Preserve the gain graph for custom volume and output routing.
  const direct = isMobileWeb() && !outputDeviceId && (volume === 1 || volume === 0);

  useEffect(() => {
    const mediaStreamTrack = track.mediaStreamTrack;
    if (!mediaStreamTrack) return;

    const stream = new MediaStream([mediaStreamTrack]);
    const el = audioRef.current;
    const ctx = direct ? null : getPlaybackContext();

    let source: MediaStreamAudioSourceNode | null = null;
    let gainNode: GainNode | null = null;
    let limiter: DynamicsCompressorNode | null = null;
    let sinkEl: HTMLAudioElement | null = null;
    let sinkDest: MediaStreamAudioDestinationNode | null = null;

    // Chromium only pulls WebRTC audio into Web Audio while a media element consumes it.
    if (el) {
      el.srcObject = stream;
      el.muted = !direct || latestGainRef.current === 0;
      void el.play().catch(() => {});
    }

    if (ctx) {
      try {
        source = ctx.createMediaStreamSource(stream);
        gainNode = ctx.createGain();
        gainNode.gain.value = latestGainRef.current;
        limiter = createVoiceLimiter(ctx);
        source.connect(gainNode);
        gainNode.connect(limiter);

        const needsSinkFallback = Boolean(outputDeviceId) && !playbackContextSupportsSinkId();
        const canSinkElement =
          typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
        if (needsSinkFallback && canSinkElement) {
          sinkDest = ctx.createMediaStreamDestination();
          limiter.connect(sinkDest);
          sinkEl = document.createElement("audio");
          sinkEl.srcObject = sinkDest.stream;
          sinkEl.autoplay = true;
          const setSink = (sinkEl as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> })
            .setSinkId;
          if (setSink && outputDeviceId) void setSink.call(sinkEl, outputDeviceId).catch(() => {});
          void sinkEl.play().catch(() => {});
        } else {
          limiter.connect(getPlaybackBus(ctx));
        }
        ensurePlaybackRunning();
        ctxRef.current = ctx;
        gainRef.current = gainNode;
      } catch {
        source = null;
        gainNode = null;
        limiter = null;
      }
    }

    if (!gainNode && el) {
      // Last-resort native playback (0–100 %)
      el.muted = latestGainRef.current === 0;
      if (!direct) el.volume = Math.min(1, latestGainRef.current);
      void el.play().catch(() => {});
    }

    const resume = () => {
      if (document.visibilityState !== "visible") return;
      if (el?.paused) void el.play().catch(() => {});
      if (sinkEl?.paused) void sinkEl.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("pointerdown", resume, true);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("pointerdown", resume, true);
      try {
        source?.disconnect();
        gainNode?.disconnect();
        limiter?.disconnect();
        sinkDest?.disconnect();
      } catch {
        // ignore cleanup errors
      }
      if (sinkEl) {
        sinkEl.pause();
        sinkEl.srcObject = null;
      }
      if (el) {
        el.pause();
        el.srcObject = null;
      }
      ctxRef.current = null;
      gainRef.current = null;
    };
  }, [track, outputDeviceId, direct]);

  // Smoothly update volume / deafen without rebuilding the graph
  useEffect(() => {
    const target = targetGain(volume, deafened);
    if (gainRef.current && ctxRef.current) {
      gainRef.current.gain.setTargetAtTime(target, ctxRef.current.currentTime, 0.02);
      ensurePlaybackRunning();
    } else if (audioRef.current && !gainRef.current) {
      audioRef.current.muted = target === 0;
      if (!direct) audioRef.current.volume = Math.min(1, target);
    }
  }, [volume, deafened, direct]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}
