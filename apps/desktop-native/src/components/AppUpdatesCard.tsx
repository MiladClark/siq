"use client";

import { AlertTriangle, CheckCircle2, Download, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatBytes, type UpdateCheckResult } from "@siq/shared/lib/update-types";
import { desktopServerOrigin } from "../lib/client-api";
import {
  checkDesktopUpdates,
  fetchDesktopUpdate,
  startDesktopUpdate,
} from "../lib/desktop-updater";

export function AppUpdatesCard() {
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const check = useCallback(async (forceRefresh = false) => {
    setChecking(true);
    setActionError(null);
    try {
      const res = await checkDesktopUpdates(forceRefresh);
      setResult(res);
    } catch (err) {
      setResult({
        ok: false,
        currentVersion: "0.2.0",
        error: err instanceof Error ? err.message : "Could not check for updates.",
      });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check(false);
  }, [check]);

  async function updateNow() {
    if (!result?.latest?.version) return;
    setUpdating(true);
    setActionError(null);
    try {
      await fetchDesktopUpdate(true);
      const res = await startDesktopUpdate(result.latest.version, Boolean(result.required));
      if (!res.ok && res.error && res.error !== "paused" && res.error !== "Update cancelled") {
        setActionError(res.error);
      }
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div className="space-y-3 rounded-[var(--siq-r-md)] bg-white/[0.035] p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-[13px] font-semibold text-zinc-100">Updates</h4>
          <p className="mt-0.5 text-[12px] text-zinc-500">
            Verified in-place updates from {desktopServerOrigin ? new URL(desktopServerOrigin).host : "siqord"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void check(true)}
          disabled={checking}
          className="siq-btn siq-btn-sm"
        >
          <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
          Check now
        </button>
      </div>

      {!result ? (
        <p className="text-[12.5px] text-zinc-400">Checking for updates…</p>
      ) : !result.ok ? (
        <p className="flex items-center gap-2 text-[12.5px] text-amber-300">
          <AlertTriangle size={14} className="shrink-0" />
          <span>{result.error}</span>
        </p>
      ) : result.updateAvailable && result.latest ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-zinc-100">
            <Download size={16} className="text-emerald-300" />
            <span>
              Version <b className="font-mono">v{result.latest.version}</b> is available (you have{" "}
              <span className="font-mono text-zinc-400">v{result.currentVersion}</span>)
            </span>
            {result.required && (
              <span className="siq-chip !bg-rose-500/15 !text-rose-300">
                Required
              </span>
            )}
          </div>
          {result.latest.releaseNotes && (
            <pre className="max-h-28 overflow-y-auto rounded-[var(--siq-r-sm)] bg-black/25 p-3 font-sans text-[12px] leading-relaxed whitespace-pre-wrap text-zinc-400">
              {result.latest.releaseNotes}
            </pre>
          )}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void updateNow()}
              disabled={updating || !result.latest.downloadUrl}
              className="siq-btn siq-btn-primary"
            >
              {updating ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              Update now
            </button>
            {result.latest.sizeBytes != null && (
              <span className="text-[12px] tabular-nums text-zinc-500">
                {formatBytes(result.latest.sizeBytes)}
              </span>
            )}
          </div>
          {actionError && <p className="text-[12.5px] text-rose-300">{actionError}</p>}
        </div>
      ) : (
        <p className="flex items-center gap-2 text-[12.5px] text-zinc-300">
          <CheckCircle2 size={16} className="text-green-400" />
          <span>
            You are up to date (<span className="font-mono">v{result.currentVersion}</span>).
          </span>
        </p>
      )}
    </div>
  );
}
