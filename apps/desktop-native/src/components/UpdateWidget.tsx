"use client";

import {
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatBytes,
  type UpdateAvailablePayload,
  type UpdateProgress,
} from "@siq/shared/lib/update-types";

export const UPDATE_FOCUS_EVENT = "siq:update-focus";

interface UpdateWidgetProps {
  progress: UpdateProgress;
  available: UpdateAvailablePayload | null;
  onDownload: () => void;
  onPause: () => void;
  onResume: () => void;
  onInstall: () => void;
  onCancel: () => void;
  onRetry: () => void;
}

const TITLE: Record<UpdateProgress["phase"], string> = {
  idle: "New update available",
  downloading: "Downloading update…",
  paused: "Update paused",
  verifying: "Verifying update…",
  ready: "Ready to install",
  applying: "Installing update…",
  restarting: "Restarting siqord…",
  error: "Update failed",
  cancelled: "Update cancelled",
};

/**
 * Compact glass card in the bottom-right corner that drives the whole siqord
 * update flow (download → pause/resume → verify → install & restart) without
 * interrupting voice or chat. Collapses into a pill the user can reopen; a click
 * on the "update available" system notification reopens it too.
 */
export function UpdateWidget({
  progress,
  available,
  onDownload,
  onPause,
  onResume,
  onInstall,
  onCancel,
  onRetry,
}: UpdateWidgetProps) {
  const [collapsed, setCollapsed] = useState(false);

  // the Windows notification for a new version brings the card back open
  useEffect(() => {
    const open = () => setCollapsed(false);
    window.addEventListener(UPDATE_FOCUS_EVENT, open);
    return () => window.removeEventListener(UPDATE_FOCUS_EVENT, open);
  }, []);

  if (typeof document === "undefined") return null;

  const phase = progress.phase;
  const version = progress.version ?? available?.version;
  const required = Boolean(available?.required);

  const indeterminate =
    phase === "verifying" || phase === "applying" || phase === "restarting";
  const showBar = phase === "downloading" || phase === "paused" || indeterminate;
  const percent = Math.max(2, Math.min(100, progress.percent || 0));

  if (collapsed) {
    return createPortal(
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        className="siq-float fixed bottom-4 right-4 z-[200] flex h-9 items-center gap-2 rounded-full px-3.5 text-xs font-medium text-[var(--siq-text-1)] transition-colors hover:text-white"
      >
        {phase === "downloading" && (
          <Loader2 className="size-3.5 animate-spin text-emerald-400" />
        )}
        <span className="tabular-nums">
          {phase === "downloading"
            ? `Updating… ${progress.percent || 0}%`
            : phase === "ready"
              ? "Update ready"
              : phase === "paused"
                ? "Update paused"
                : "Update available"}
        </span>
        <ChevronUp className="size-4 text-[var(--siq-text-3)]" />
      </button>,
      document.body
    );
  }

  const card = (
    <div className="siq-float fixed bottom-4 right-4 z-[200] w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[var(--siq-r-lg)] text-[var(--siq-text-1)]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold leading-5">
            {TITLE[phase]}
            {version && phase === "idle" && (
              <span className="ml-2 font-mono text-xs font-normal text-[var(--siq-text-3)]">
                v{version}
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className="siq-icon-btn !size-7 shrink-0"
          aria-label="Collapse update panel"
        >
          <ChevronDown className="size-4" />
        </button>
      </div>

      <div className="px-4 pb-4 pt-2">
        {/* Available — waiting for user approval */}
        {phase === "idle" && (
          <>
            <p className="text-[12.5px] leading-[18px] text-[var(--siq-text-2)]">
              A new version of siqord is out. It downloads in the background without
              dropping your voice call.
            </p>
            {available?.releaseNotes && (
              <pre className="mt-2.5 max-h-28 overflow-y-auto rounded-[var(--siq-r-sm)] bg-[var(--siq-fill-1)] p-2.5 font-sans text-[11.5px] leading-[17px] whitespace-pre-wrap text-[var(--siq-text-2)]">
                {available.releaseNotes}
              </pre>
            )}
            <div className="mt-3 flex items-center justify-between gap-2">
              {available?.sizeBytes ? (
                <span className="text-[11px] tabular-nums text-[var(--siq-text-3)]">
                  {formatBytes(available.sizeBytes)}
                </span>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                {!required && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="siq-btn siq-btn-sm siq-btn-ghost"
                  >
                    Later
                  </button>
                )}
                <button
                  type="button"
                  onClick={onDownload}
                  className="siq-btn siq-btn-sm siq-btn-primary"
                >
                  <Download className="size-3.5" /> Download
                </button>
              </div>
            </div>
          </>
        )}

        {/* Downloading / Paused / Verifying / Applying / Restarting */}
        {showBar && (
          <>
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--siq-fill-2)]">
              {indeterminate ? (
                <div className="h-full w-1/3 animate-pulse rounded-full bg-emerald-400" />
              ) : (
                <div
                  className="h-full rounded-full bg-emerald-400 transition-[width] duration-150"
                  style={{ width: `${percent}%` }}
                />
              )}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs tabular-nums text-[var(--siq-text-2)]">
                {phase === "downloading" && Boolean(progress.bytesTotal) ? (
                  <>
                    <span>
                      {formatBytes(progress.bytesReceived ?? 0)} /{" "}
                      {formatBytes(progress.bytesTotal ?? 0)}
                    </span>
                    {Boolean(progress.bytesPerSec) && (
                      <>
                        <span className="text-[var(--siq-text-4)]">•</span>
                        <span>{formatBytes(progress.bytesPerSec ?? 0)}/s</span>
                      </>
                    )}
                  </>
                ) : (
                  <span>{progress.message || TITLE[phase]}</span>
                )}
              </p>

              {(phase === "downloading" || phase === "paused") && (
                <div className="flex shrink-0 items-center gap-1">
                  {phase === "downloading" ? (
                    <button
                      type="button"
                      onClick={onPause}
                      className="siq-icon-btn !size-7"
                      aria-label="Pause download"
                      title="Pause"
                    >
                      <Pause className="size-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onResume}
                      className="siq-icon-btn !size-7 !text-emerald-400"
                      aria-label="Resume download"
                      title="Resume"
                    >
                      <Play className="size-3.5" />
                    </button>
                  )}
                  {!required && (
                    <button
                      type="button"
                      onClick={onCancel}
                      className="siq-icon-btn !size-7 hover:!text-rose-300"
                      aria-label="Cancel update"
                      title="Cancel"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* Verified and ready to install */}
        {phase === "ready" && (
          <>
            <p className="text-[12.5px] leading-[18px] text-[var(--siq-text-2)]">
              siqord{version ? ` ${version}` : ""} is downloaded and verified. The app closes for a
              moment to update itself and reopens on its own.
            </p>
            <div className="mt-3 flex justify-end gap-2">
              {!required && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="siq-btn siq-btn-sm siq-btn-ghost"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={onInstall}
                className="siq-btn siq-btn-sm siq-btn-primary"
              >
                <Rocket className="size-3.5" /> Install &amp; restart
              </button>
            </div>
          </>
        )}

        {/* Error */}
        {phase === "error" && (
          <>
            <p className="text-[12.5px] leading-[18px] text-rose-300">
              {progress.error || "Something went wrong while updating siqord."}
            </p>
            <div className="mt-3 flex justify-end gap-2">
              {!required && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="siq-btn siq-btn-sm siq-btn-ghost"
                >
                  Dismiss
                </button>
              )}
              <button
                type="button"
                onClick={onRetry}
                className="siq-btn siq-btn-sm siq-btn-primary"
              >
                <RefreshCw className="size-3.5" /> Retry
              </button>
            </div>
          </>
        )}

        {required && phase !== "idle" && phase !== "error" && (
          <p className="mt-2 text-[11px] text-rose-300/80">This update is required.</p>
        )}
      </div>
    </div>
  );

  return createPortal(card, document.body);
}
