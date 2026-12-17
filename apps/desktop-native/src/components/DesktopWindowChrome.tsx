"use client";

import { AppWindow, Copy, LogOut, Minus, Square, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { SiqMark } from "@siq/shared/components/ui/SiqMark";
import {
  getLaunchOnStartup,
  hideDesktopWindow,
  isDesktopWindowMaximized,
  isTauriDesktop,
  minimizeDesktopWindow,
  quitDesktopApp,
  setLaunchOnStartup,
  toggleMaximizeDesktopWindow,
} from "../lib/desktop";
import { installWindowDrag } from "../lib/window-drag";
import { AppUpdatesCard } from "./AppUpdatesCard";
import { UpdateRoot } from "./UpdateRoot";

type CloseAction = "tray" | "quit";
type CloseBehavior = "ask" | CloseAction;

export interface DesktopChrome {
  controls: ReactNode;
  settings: ReactNode;
}

const CLOSE_BEHAVIOR_KEY = "siq_desktop_close_behavior";
const CLOSE_BEHAVIORS: ReadonlyArray<{ value: CloseBehavior; label: string }> = [
  { value: "ask", label: "Ask every time" },
  { value: "tray", label: "Keep in tray" },
  { value: "quit", label: "Quit" },
];

export function DesktopWindowChrome({ children }: { children: (chrome?: DesktopChrome) => ReactNode }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const behaviorRef = useRef<CloseBehavior>("ask");
  const [ready, setReady] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [behavior, setBehavior] = useState<CloseBehavior>("ask");
  const [askNextTime, setAskNextTime] = useState(true);
  const [error, setError] = useState(false);
  const [launchOnStartup, setLaunchOnStartupState] = useState(false);
  const [startupBusy, setStartupBusy] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);

  const toggleStartup = useCallback(async () => {
    setStartupBusy(true);
    setStartupError(null);
    const desired = !launchOnStartup;
    try {
      const actual = await setLaunchOnStartup(desired);
      setLaunchOnStartupState(actual);
    } catch (err) {
      setStartupError(err instanceof Error ? err.message : "Could not update Windows startup setting.");
    } finally {
      setStartupBusy(false);
    }
  }, [launchOnStartup]);

  const updateBehavior = useCallback((next: CloseBehavior) => {
    behaviorRef.current = next;
    setBehavior(next);
    try {
      localStorage.setItem(CLOSE_BEHAVIOR_KEY, next);
    } catch {
      // Keep the selection for this session if storage is unavailable.
    }
  }, []);

  const finishClose = useCallback(async (action: CloseAction, remember = false) => {
    const dialog = dialogRef.current;
    const previousBehavior = behaviorRef.current;
    if (remember) updateBehavior(action);
    try {
      if (action === "tray") {
        dialog?.close();
        await hideDesktopWindow();
      } else {
        await quitDesktopApp();
      }
    } catch {
      updateBehavior(previousBehavior);
      setError(true);
      if (dialog && !dialog.open) dialog.showModal();
    }
  }, [updateBehavior]);

  const requestClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    const choice = behaviorRef.current;
    if (choice !== "ask") {
      void finishClose(choice);
      return;
    }
    setAskNextTime(true);
    setError(false);
    dialog.showModal();
  }, [finishClose]);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    try {
      const stored = localStorage.getItem(CLOSE_BEHAVIOR_KEY);
      if (stored === "tray" || stored === "quit") {
        behaviorRef.current = stored;
        setBehavior(stored);
      }
    } catch {
      // Default to showing the close dialog.
    }
    setReady(true);
    let active = true;
    void getLaunchOnStartup().then((enabled) => {
      if (active) setLaunchOnStartupState(enabled);
    });
    const updateMaximized = () => {
      void isDesktopWindowMaximized().then((next) => {
        if (active) setMaximized(next);
      });
    };
    const listener = import("@tauri-apps/api/event").then(({ listen }) =>
      listen("siq://close-requested", requestClose),
    ).catch(() => undefined);
    updateMaximized();
    window.addEventListener("resize", updateMaximized);
    return () => {
      active = false;
      window.removeEventListener("resize", updateMaximized);
      void listener.then((unlisten) => unlisten?.());
    };
  }, [requestClose]);

  // Top bar & left rail window dragging (more robust than Tauri's default mousedown helper)
  useEffect(() => {
    if (!isTauriDesktop()) return;
    return installWindowDrag();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.siqWindowMaximized = String(maximized);
    return () => { delete root.dataset.siqWindowMaximized; };
  }, [maximized]);

  if (!ready) return children();

  const topControls = (
    <div role="group" aria-label="Window controls" className="siq-desktop-window-controls">
      <button type="button" title="Minimize" aria-label="Minimize window" onClick={() => void minimizeDesktopWindow()}>
        <Minus aria-hidden="true" size={14} />
      </button>
      <button
        type="button"
        title={maximized ? "Restore" : "Maximize"}
        aria-label={maximized ? "Restore window" : "Maximize window"}
        onClick={() => void toggleMaximizeDesktopWindow().then(setMaximized)}
      >
        {maximized ? <Copy aria-hidden="true" size={12} /> : <Square aria-hidden="true" size={12} />}
      </button>
      <button type="button" className="siq-desktop-close" title="Close" aria-label="Close siqord" onClick={requestClose}>
        <X aria-hidden="true" size={15} />
      </button>
    </div>
  );

  const chrome: DesktopChrome = {
    controls: null,
    settings: (
      <div className="space-y-4">
        <AppUpdatesCard />
        <section className="space-y-2.5 rounded-[var(--siq-r-md)] bg-white/[0.035] p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h4 className="text-[13px] font-semibold text-zinc-100">Start with Windows</h4>
              <p className="mt-0.5 text-[12px] text-zinc-500">
                Automatically launch siqord when you sign in to Windows.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={launchOnStartup}
              aria-label="Start with Windows"
              disabled={startupBusy}
              onClick={() => void toggleStartup()}
              className="siq-switch shrink-0 disabled:opacity-50"
            >
              <span aria-hidden="true" className="siq-switch-track" />
            </button>
          </div>
          {startupError && (
            <p role="alert" className="text-[12px] text-rose-300">
              {startupError}
            </p>
          )}
        </section>
        <section className="space-y-3 rounded-[var(--siq-r-md)] bg-white/[0.035] p-4">
          <div>
            <h4 className="text-[13px] font-semibold text-zinc-100">When closing siqord</h4>
            <p className="mt-0.5 text-[12px] text-zinc-500">What the window&apos;s close button does.</p>
          </div>
          <div role="radiogroup" aria-label="When closing siqord" className="siq-seg">
            {CLOSE_BEHAVIORS.map(({ value, label }) => {
              const active = behavior === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => updateBehavior(value)}
                  className="siq-seg-item"
                >
                  {active && <span aria-hidden="true" className="siq-seg-pill" />}
                  {label}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    ),
  };

  return (
    <div className="siq-desktop-shell">
      <div className="siq-desktop-titlebar">
        <div
          className="siq-desktop-titlebar-drag"
          data-tauri-drag-region="deep"
          onDoubleClick={() => void toggleMaximizeDesktopWindow().then(setMaximized)}
        >
          <SiqMark className="siq-desktop-titlebar-mark" />
          <span className="siq-desktop-titlebar-name">siqord</span>
        </div>
        {topControls}
      </div>
      <div className="siq-desktop-body">{children(chrome)}</div>
      <UpdateRoot />
      <dialog ref={dialogRef} className="siq-close-dialog" aria-labelledby="siq-close-title" aria-describedby="siq-close-details">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="siq-close-title" className="text-[16px] font-semibold tracking-tight text-zinc-100">Close siqord?</h2>
            <p id="siq-close-details" className="mt-1.5 text-[13px] leading-relaxed text-zinc-400">Keep it in the system tray to stay in voice, or quit to disconnect.</p>
          </div>
          <button type="button" autoFocus aria-label="Keep siqord open" onClick={() => dialogRef.current?.close()}
            className="siq-icon-btn shrink-0">
            <X aria-hidden="true" size={16} />
          </button>
        </div>
        <button type="button" role="switch" aria-checked={askNextTime} onClick={() => setAskNextTime(!askNextTime)}
          className="siq-switch mt-4 flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--siq-r-sm)] px-1 text-left text-[13px] font-medium text-zinc-200 focus-visible:outline-2 focus-visible:outline-emerald-400">
          Ask every time <span aria-hidden="true" className="siq-switch-track" />
        </button>
        {error && <p role="alert" className="mt-2 text-[13px] text-rose-300">siqord couldn’t close. Try again.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void finishClose("tray", !askNextTime)}
            className="siq-btn siq-btn-lg siq-btn-primary flex-1">
            <AppWindow aria-hidden="true" size={16} /> Move to tray
          </button>
          <button type="button" onClick={() => void finishClose("quit", !askNextTime)}
            className="siq-btn siq-btn-lg flex-1">
            <LogOut aria-hidden="true" size={16} /> Quit siqord
          </button>
        </div>
      </dialog>
    </div>
  );
}
