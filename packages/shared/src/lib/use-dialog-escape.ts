"use client";

import { useEffect, useRef } from "react";

/**
 * Module-level stack of open dialogs (most recently opened last). Escape only
 * ever closes the top entry, so a nested dialog (crop, invite manager, ...)
 * closes before the modal underneath it.
 */
const openDialogs: symbol[] = [];
/** Bumped on every open, so a dialog that closed can tell another one opened since. */
let openSequence = 0;

function currentFocus(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/**
 * Close a dialog on Escape, but only while it is the topmost open dialog, and
 * give focus back to whatever was focused before it opened.
 *
 * Escape presses already handled elsewhere (preventDefault, e.g. the confirm
 * dialog or an open dropdown) are ignored.
 */
export function useDialogEscape(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Captured during render: an autoFocus field inside the dialog takes focus
  // during commit, before any effect could read the original trigger.
  const returnFocusRef = useRef<HTMLElement | null | undefined>(undefined);
  if (!open) returnFocusRef.current = undefined;
  else if (returnFocusRef.current === undefined) returnFocusRef.current = currentFocus();

  const pendingRestoreRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;

    // StrictMode re-runs the effect right after its cleanup: keep the dialog's focus.
    if (pendingRestoreRef.current !== null) {
      window.clearTimeout(pendingRestoreRef.current);
      pendingRestoreRef.current = null;
    }

    const id = Symbol("siq-dialog");
    openDialogs.push(id);
    openSequence += 1;
    const returnTo = returnFocusRef.current ?? null;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (openDialogs[openDialogs.length - 1] !== id) return;
      // A native <dialog> (e.g. the desktop close prompt) handles its own Escape.
      if (e.target instanceof Element && e.target.closest("dialog[open]")) return;
      e.preventDefault();
      onCloseRef.current();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      const index = openDialogs.lastIndexOf(id);
      if (index >= 0) openDialogs.splice(index, 1);

      if (!returnTo) return;
      const sequenceAtClose = openSequence;
      pendingRestoreRef.current = window.setTimeout(() => {
        pendingRestoreRef.current = null;
        // Another dialog opened in the meantime: it owns focus now.
        if (openSequence !== sequenceAtClose) return;
        if (returnTo.isConnected) returnTo.focus({ preventScroll: true });
      }, 0);
    };
  }, [open]);
}
