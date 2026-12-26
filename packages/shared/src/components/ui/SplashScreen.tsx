"use client";

import { applyAppearancePreferences, loadAppPreferences } from "../../lib/preferences";
import { useEffect, useLayoutEffect, useState } from "react";

/** "siqord" in the logo's own letterforms (Q keeps the accent, like the siq mark). */
export function SiqordWordmark({ className }: { className?: string }) {
  return (
    <span role="img" aria-label="siqord" className={`siq-mark ${className ?? ""}`}>
      <span aria-hidden="true" className="siq-mark-s" />
      <span aria-hidden="true" className="siq-mark-i" />
      <span aria-hidden="true" className="siq-mark-q" />
      <span aria-hidden="true" className="siq-mark-o" />
      <span aria-hidden="true" className="siq-mark-r" />
      <span aria-hidden="true" className="siq-mark-d" />
    </span>
  );
}

const READY_EVENT = "siq:app-ready";

/**
 * Called by the first real screen (workspace, sign-in, a connection error) once it
 * has mounted. The start-up screen stays until this has happened.
 */
export function markAppReady(): void {
  if (typeof window === "undefined") return;
  (window as unknown as { __siqAppReady?: boolean }).__siqAppReady = true;
  window.dispatchEvent(new Event(READY_EVENT));
}

/** the wordmark finishes writing at about 1.1 s; hold it a beat after that */
const WRITE_DONE_MS = 1450;
/** never keep someone out of the app because a screen forgot to report in */
const MAX_WAIT_MS = 12_000;
const LEAVE_MS = 400;

/**
 * Covers the app from the first paint until the wordmark has finished writing AND
 * the app reports it is ready, then lifts away. The app underneath is never seen
 * half-loaded.
 */
export function SplashScreen() {
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const sync = () => applyAppearancePreferences(loadAppPreferences());
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const [phase, setPhase] = useState<"show" | "leave" | "gone">("show");

  useEffect(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    let left = false;

    const leave = () => {
      if (left) return;
      left = true;
      setPhase("leave");
      timers.push(setTimeout(() => setPhase("gone"), LEAVE_MS));
    };

    // performance.now() counts from the start of the page load
    const writeDone = new Promise<void>((resolve) =>
      timers.push(setTimeout(resolve, Math.max(0, WRITE_DONE_MS - performance.now())))
    );
    const appReady = new Promise<void>((resolve) => {
      if ((window as unknown as { __siqAppReady?: boolean }).__siqAppReady) resolve();
      else window.addEventListener(READY_EVENT, () => resolve(), { once: true });
    });

    void Promise.all([writeDone, appReady]).then(() => {
      // one frame so the app has painted under the cover before it lifts
      requestAnimationFrame(() => requestAnimationFrame(leave));
    });
    timers.push(setTimeout(leave, Math.max(0, MAX_WAIT_MS - performance.now())));

    return () => timers.forEach(clearTimeout);
  }, []);

  if (phase === "gone") return null;
  return (
    <div className="siq-splash" data-leaving={phase === "leave"} aria-hidden="true">
      <div className="siq-splash-inner">
        <SiqordWordmark />
        <span className="siq-splash-bar" />
      </div>
    </div>
  );
}
