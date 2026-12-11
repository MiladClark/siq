"use client";

/**
 * Reliable window dragging for the frameless desktop window.
 *
 * Tauri's built-in `data-tauri-drag-region` helper only listens for `mousedown` on `document`
 * (bubble phase). Anything that stops that event first — a handler calling `stopPropagation()`,
 * a `pointerdown` handler calling `preventDefault()` (which suppresses the compatibility mouse
 * events entirely), or a slow lazily-imported API — leaves the top bar and left rail dead.
 *
 * This installs our own handler on `pointerdown` in the capture phase on `window`, so it runs
 * before any app handler, and invokes the drag command synchronously through
 * `__TAURI_INTERNALS__` while the mouse button is still held. It honours the same attribute
 * rules as Tauri (`deep`, bare/`true`, `false`, clickable elements block dragging) and calls
 * `preventDefault()` so the compatibility `mousedown` never reaches Tauri's helper and the drag
 * is never started twice.
 */

const DRAG_ATTR = "data-tauri-drag-region";
const CLICKABLE_TAGS = new Set([
  "A",
  "BUTTON",
  "INPUT",
  "SELECT",
  "TEXTAREA",
  "LABEL",
  "SUMMARY",
  "VIDEO",
  "AUDIO",
]);
const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "menuitem",
  "tab",
  "checkbox",
  "radio",
  "switch",
  "option",
  "slider",
  "textbox",
]);
const DOUBLE_CLICK_MS = 400;
const DOUBLE_CLICK_SLOP_PX = 4;

type TauriInternals = {
  invoke: (cmd: string, payload?: Record<string, unknown>) => Promise<unknown>;
};

function getInternals(): TauriInternals | null {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
    .__TAURI_INTERNALS__;
  return internals && typeof internals.invoke === "function" ? internals : null;
}

function isClickable(el: HTMLElement): boolean {
  if (CLICKABLE_TAGS.has(el.tagName)) return true;
  const editable = el.getAttribute("contenteditable");
  if (editable !== null && editable !== "false") return true;
  const tabindex = el.getAttribute("tabindex");
  if (tabindex !== null && tabindex !== "-1") return true;
  const role = el.getAttribute("role");
  return role !== null && INTERACTIVE_ROLES.has(role);
}

function isDragRegion(path: EventTarget[]): boolean {
  for (const node of path) {
    if (!(node instanceof HTMLElement)) continue;
    const attr = node.getAttribute(DRAG_ATTR);
    if (attr === null) {
      if (isClickable(node)) return false;
      continue;
    }
    if (attr === "false") return false;
    if (attr === "deep") return true;
    if (attr === "" || attr === "true") return node === path[0];
    return false;
  }
  return false;
}

/** Installs the drag handler once; returns a cleanup function. */
export function installWindowDrag(): () => void {
  if (typeof window === "undefined") return () => {};
  const internals = getInternals();
  if (!internals) return () => {};

  let lastDown: { time: number; x: number; y: number } | null = null;

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary || e.pointerType !== "mouse") return;
    if (!isDragRegion(e.composedPath())) return;

    // Stop text selection and the compatibility mousedown (so Tauri's own helper stays idle)
    e.preventDefault();

    const now = performance.now();
    const isDouble =
      lastDown !== null &&
      now - lastDown.time <= DOUBLE_CLICK_MS &&
      Math.abs(e.screenX - lastDown.x) <= DOUBLE_CLICK_SLOP_PX &&
      Math.abs(e.screenY - lastDown.y) <= DOUBLE_CLICK_SLOP_PX;

    if (isDouble) {
      lastDown = null;
      void internals.invoke("plugin:window|toggle_maximize", { label: "main" }).catch(() => {});
      return;
    }

    lastDown = { time: now, x: e.screenX, y: e.screenY };
    void internals.invoke("plugin:window|start_dragging", { label: "main" }).catch(() => {});
  };

  window.addEventListener("pointerdown", onPointerDown, true);
  return () => window.removeEventListener("pointerdown", onPointerDown, true);
}
