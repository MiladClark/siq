"use client";

import { AlertTriangle } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button and Cancel focused by default (Enter never destroys by accident) */
  danger?: boolean;
  /** When set, the confirm button stays disabled until the user types this exact text */
  requireText?: string;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

interface PendingConfirm extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

/**
 * One in-app, glass confirm dialog for every destructive or surprising action
 * (replaces the unstyled browser window.confirm). Escape / outside click cancel,
 * focus returns to whatever was focused before.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [typed, setTyped] = useState("");
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      returnFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setTyped("");
      setPending((prev) => {
        prev?.resolve(false);
        return { ...options, resolve };
      });
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    setPending((prev) => {
      prev?.resolve(value);
      return null;
    });
    const back = returnFocusRef.current;
    returnFocusRef.current = null;
    if (back && document.contains(back)) window.setTimeout(() => back.focus(), 0);
  }, []);

  const textOk = !pending?.requireText || typed.trim() === pending.requireText;

  useEffect(() => {
    if (!pending) return;
    const target = pending.requireText ? null : pending.danger ? cancelRef.current : confirmRef.current;
    target?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // never also close the modal underneath
        settle(false);
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pending, settle]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AnimatePresence>
        {pending && (
          <motion.div
            key="siq-confirm"
            className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) settle(false);
            }}
          >
            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="siq-confirm-title"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: { type: "spring", stiffness: 520, damping: 36 } }}
              exit={{ opacity: 0, y: 4, transition: { duration: 0.12 } }}
              className="siq-float w-full max-w-[400px] rounded-[var(--siq-r-xl)] p-5"
            >
              <div className="flex items-start gap-3">
                {pending.danger && (
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-500/15 text-rose-300 ring-1 ring-inset ring-rose-500/25">
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <h2 id="siq-confirm-title" dir="auto" className="text-sm font-semibold text-zinc-100">
                    {pending.title}
                  </h2>
                  {pending.message && (
                    <div dir="auto" className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-400">
                      {pending.message}
                    </div>
                  )}
                </div>
              </div>

              {pending.requireText && (
                <label className="mt-4 block text-[11.5px] text-zinc-400">
                  Type <span className="font-semibold text-zinc-200">{pending.requireText}</span> to confirm
                  <input
                    autoFocus
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && textOk) settle(true);
                    }}
                    className="mt-1.5 h-9 w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 text-sm text-zinc-100 outline-none focus:border-rose-400/50"
                  />
                </label>
              )}

              <div className="mt-5 flex justify-end gap-2">
                <button
                  ref={cancelRef}
                  type="button"
                  onClick={() => settle(false)}
                  className="h-9 rounded-xl border border-white/[0.1] bg-white/[0.06] px-4 text-[12.5px] font-medium text-zinc-200 transition-colors hover:border-white/[0.2] hover:bg-white/[0.1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                >
                  {pending.cancelLabel ?? "Cancel"}
                </button>
                <button
                  ref={confirmRef}
                  type="button"
                  disabled={!textOk}
                  onClick={() => settle(true)}
                  className={`h-9 rounded-xl px-4 text-[12.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${
                    pending.danger
                      ? "bg-rose-500 text-white hover:bg-rose-400 focus-visible:outline-rose-300"
                      : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400 focus-visible:outline-emerald-300"
                  }`}
                >
                  {pending.confirmLabel ?? "Confirm"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </ConfirmContext.Provider>
  );
}

/** Returns an async confirm(); falls back to window.confirm outside the provider. */
export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  return (
    ctx ??
    (async (o: ConfirmOptions) =>
      typeof window !== "undefined" ? window.confirm(o.title) : false)
  );
}
