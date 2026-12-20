"use client";

import {
  Clipboard,
  Copy,
  Scissors,
  TextSelect,
  Volume2,
} from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { playSound } from "@siq/shared/lib/sounds";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";

// Glass menu pops out of the exact cursor point, then its rows cascade in
const MENU_VARIANTS: Variants = {
  hidden: { opacity: 0, scale: 0.9 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: {
      type: "spring",
      stiffness: 480,
      damping: 32,
      staggerChildren: 0.016,
      delayChildren: 0.02,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    transition: { duration: 0.12, ease: [0.4, 0, 1, 1] },
  },
};

const MENU_ROW_VARIANTS: Variants = {
  hidden: { opacity: 0, x: -6 },
  visible: {
    opacity: 1,
    x: 0,
    transition: { type: "spring", stiffness: 560, damping: 36 },
  },
};

export type ContextMenuEntry =
  | {
      type: "item";
      id: string;
      label: string;
      icon?: ReactNode;
      danger?: boolean;
      disabled?: boolean;
      shortcut?: string;
      onSelect: () => void;
    }
  | {
      type: "divider";
      id: string;
    }
  | {
      type: "header";
      id: string;
      label: string;
    }
  | {
      type: "slider";
      id: string;
      label: string;
      value: number; // 0..2
      min?: number;
      max?: number;
      step?: number;
      onChange: (value: number) => void;
    };

interface ContextMenuState {
  x: number;
  y: number;
  entries: ContextMenuEntry[];
}

interface ContextMenuContextValue {
  openMenu: (
    event: React.MouseEvent | MouseEvent,
    entries: ContextMenuEntry[]
  ) => void;
  closeMenu: () => void;
}

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

/**
 * True when `candidate` looks like another item of the same list as `source`
 * (another user row, another voice tile…): same tag, sharing a parent or grandparent.
 */
function isSiblingItem(candidate: Element, source: Element): boolean {
  if (candidate === source || candidate.contains(source) || source.contains(candidate)) return false;
  if (candidate.tagName !== source.tagName) return false;
  const sp = source.parentElement;
  const cp = candidate.parentElement;
  if (!sp || !cp) return false;
  return cp === sp || (cp.parentElement !== null && cp.parentElement === sp.parentElement);
}

export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hovered, setHovered] = useState<{ menuKey: string; id: string } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  // The element that was right-clicked, so hovering a *different* item of its list closes the menu
  const sourceRef = useRef<Element | null>(null);
  const hoverCloseTimer = useRef<number | null>(null);
  /** a menu left alone outside its own area closes by itself after this long */
  const MENU_IDLE_CLOSE_MS = 2000;

  const cancelHoverClose = useCallback(() => {
    if (hoverCloseTimer.current !== null) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  }, []);

  const closeMenu = useCallback(() => {
    cancelHoverClose();
    sourceRef.current = null;
    setMenu(null);
  }, [cancelHoverClose]);

  const showMenu = useCallback(
    (x: number, y: number, entries: ContextMenuEntry[], source: Element | null) => {
      cancelHoverClose();
      sourceRef.current = source;
      setPos({ x, y });
      setMenu({ x, y, entries });
    },
    [cancelHoverClose]
  );

  const openMenu = useCallback(
    (event: React.MouseEvent | MouseEvent, entries: ContextMenuEntry[]) => {
      event.preventDefault();
      event.stopPropagation();
      if (entries.length === 0) {
        closeMenu();
        return;
      }
      const source = event.currentTarget instanceof Element ? event.currentTarget : null;
      showMenu(event.clientX, event.clientY, entries, source);
    },
    [closeMenu, showMenu]
  );

  // Globally suppress browser context menu anywhere in the app
  useEffect(() => {
    function handleGlobalContextMenu(e: MouseEvent) {
      if (e.defaultPrevented) return;
      e.preventDefault();

      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);

      if (isEditable && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
        const hasSelection =
          (target.selectionStart ?? 0) !== (target.selectionEnd ?? 0);
        const selectedText = hasSelection
          ? target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0)
          : "";

        const editableEntries: ContextMenuEntry[] = [
          {
            type: "item",
            id: "edit-cut",
            label: "Cut",
            icon: <Scissors className="h-3.5 w-3.5" />,
            disabled: !hasSelection,
            shortcut: "Ctrl+X",
            onSelect: () => {
              if (!hasSelection) return;
              void navigator.clipboard.writeText(selectedText);
              const start = target.selectionStart ?? 0;
              const end = target.selectionEnd ?? 0;
              const nativeSetter = Object.getOwnPropertyDescriptor(
                Object.getPrototypeOf(target),
                "value"
              )?.set;
              const nextVal = target.value.slice(0, start) + target.value.slice(end);
              nativeSetter?.call(target, nextVal);
              target.dispatchEvent(new Event("input", { bubbles: true }));
              target.setSelectionRange(start, start);
              playSound("copy");
            },
          },
          {
            type: "item",
            id: "edit-copy",
            label: "Copy",
            icon: <Copy className="h-3.5 w-3.5" />,
            disabled: !hasSelection,
            shortcut: "Ctrl+C",
            onSelect: () => {
              if (!hasSelection) return;
              void navigator.clipboard.writeText(selectedText);
              playSound("copy");
            },
          },
          {
            type: "item",
            id: "edit-paste",
            label: "Paste",
            icon: <Clipboard className="h-3.5 w-3.5" />,
            shortcut: "Ctrl+V",
            onSelect: async () => {
              try {
                const clip = await navigator.clipboard.readText();
                const start = target.selectionStart ?? target.value.length;
                const end = target.selectionEnd ?? target.value.length;
                const nativeSetter = Object.getOwnPropertyDescriptor(
                  Object.getPrototypeOf(target),
                  "value"
                )?.set;
                const nextVal =
                  target.value.slice(0, start) + clip + target.value.slice(end);
                nativeSetter?.call(target, nextVal);
                target.dispatchEvent(new Event("input", { bubbles: true }));
                const caret = start + clip.length;
                target.setSelectionRange(caret, caret);
              } catch {
                // clipboard read denied
              }
            },
          },
          { type: "divider", id: "edit-div" },
          {
            type: "item",
            id: "edit-select-all",
            label: "Select All",
            icon: <TextSelect className="h-3.5 w-3.5" />,
            shortcut: "Ctrl+A",
            onSelect: () => {
              target.focus();
              target.select();
            },
          },
        ];

        showMenu(e.clientX, e.clientY, editableEntries, target);
        return;
      }

      // Plain areas only get a menu when there is selected text to copy; otherwise a
      // right-click on empty space simply closes whatever menu is open.
      const selectedWindowText = window.getSelection()?.toString().trim() ?? "";
      if (selectedWindowText) {
        showMenu(
          e.clientX,
          e.clientY,
          [
            {
              type: "item",
              id: "selection-copy",
              label: "Copy selection",
              icon: <Copy className="h-3.5 w-3.5" />,
              shortcut: "Ctrl+C",
              onSelect: () => {
                void navigator.clipboard.writeText(selectedWindowText);
                playSound("copy");
              },
            },
          ],
          null
        );
      } else {
        closeMenu();
      }
    }

    const insideMenu = (node: EventTarget | null) =>
      Boolean(menuRef.current && node instanceof Node && menuRef.current.contains(node));

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") closeMenu();
    }

    // Capture phase + pointerdown: fires even when a component stops propagation or
    // prevents the compatibility mousedown (sliders, drag regions, motion gestures).
    function handlePointerDown(e: PointerEvent) {
      if (!insideMenu(e.target)) closeMenu();
    }

    function handleWheel(e: WheelEvent) {
      if (!insideMenu(e.target)) closeMenu();
    }

    // Hovering a different item of the same list (another user, another tile) closes the menu.
    function handlePointerOver(e: PointerEvent) {
      const source = sourceRef.current;
      if (!source) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || insideMenu(target) || source.contains(target)) {
        cancelHoverClose();
        return;
      }
      let node: Element | null = target;
      for (let depth = 0; node && depth < 10; depth++, node = node.parentElement) {
        if (isSiblingItem(node, source)) {
          // moved onto a neighbouring row: this menu no longer belongs to the pointer
          cancelHoverClose();
          hoverCloseTimer.current = window.setTimeout(closeMenu, 140);
          return;
        }
      }
      // anywhere else on the page: close after a short grace period (re-entering keeps it)
      if (hoverCloseTimer.current === null) {
        hoverCloseTimer.current = window.setTimeout(closeMenu, MENU_IDLE_CLOSE_MS);
      }
    }

    function handleVisibility() {
      if (document.visibilityState === "hidden") closeMenu();
    }

    document.addEventListener("contextmenu", handleGlobalContextMenu);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("wheel", handleWheel, { capture: true, passive: true });
    document.addEventListener("pointerover", handlePointerOver, true);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);

    return () => {
      document.removeEventListener("contextmenu", handleGlobalContextMenu);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("wheel", handleWheel, true);
      document.removeEventListener("pointerover", handlePointerOver, true);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, [cancelHoverClose, closeMenu, showMenu]);

  // Clamp menu within viewport bounds after measuring unscaled layout dimensions
  // (getBoundingClientRect() is shrunk by the initial scale: 0.9 animation variant).
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const el = menuRef.current;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const pad = 10;
    const nextX = Math.min(menu.x, window.innerWidth - width - pad);
    const nextY = Math.min(menu.y, window.innerHeight - height - pad);
    setPos({ x: Math.max(pad, nextX), y: Math.max(pad, nextY) });
  }, [menu]);

  const menuKey = menu ? `${menu.x}-${menu.y}` : null;
  const hoveredId = hovered && hovered.menuKey === menuKey ? hovered.id : null;

  return (
    <ContextMenuContext.Provider value={{ openMenu, closeMenu }}>
      {children}

      <AnimatePresence>
        {menu && (
          <motion.div
            ref={menuRef}
            key={`${menu.x}-${menu.y}`}
            variants={MENU_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onMouseLeave={() => setHovered(null)}
            style={{
              left: pos.x,
              top: pos.y,
              maxHeight: "calc(100vh - 20px)",
              // Grow out of the cursor point, even when the menu was clamped into view
              transformOrigin: `${menu.x - pos.x}px ${menu.y - pos.y}px`,
            }}
            role="menu"
            className="siq-float fixed z-[90] min-w-[210px] max-w-[270px] overflow-y-auto rounded-[var(--siq-r-lg)] p-1"
          >
            {menu.entries.map((entry) => {
              if (entry.type === "divider") {
                return (
                  <motion.div
                    key={entry.id}
                    variants={MENU_ROW_VARIANTS}
                    className="siq-menu-sep"
                    role="separator"
                  />
                );
              }

              if (entry.type === "header") {
                return (
                  <motion.div
                    key={entry.id}
                    variants={MENU_ROW_VARIANTS}
                    dir="auto"
                    className="siq-menu-label flex min-w-0 items-center"
                  >
                    <span className="truncate">{entry.label}</span>
                  </motion.div>
                );
              }

              if (entry.type === "slider") {
                return (
                  <motion.div key={entry.id} variants={MENU_ROW_VARIANTS}>
                    <ContextMenuSliderRow entry={entry} />
                  </motion.div>
                );
              }

              const isHovered = hoveredId === entry.id && !entry.disabled;

              return (
                <motion.button
                  key={entry.id}
                  variants={MENU_ROW_VARIANTS}
                  type="button"
                  role="menuitem"
                  disabled={entry.disabled}
                  onMouseEnter={() => {
                    if (menuKey) setHovered({ menuKey, id: entry.id });
                  }}
                  onFocus={() => {
                    if (menuKey) setHovered({ menuKey, id: entry.id });
                  }}
                  onClick={() => {
                    entry.onSelect();
                    closeMenu();
                  }}
                  className={`group relative isolate flex min-h-8 w-full items-center justify-between gap-3 rounded-[var(--siq-r-xs)] px-2.5 py-1 text-left text-[13px] font-medium outline-none transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40 ${
                    entry.danger
                      ? "text-rose-400 hover:text-rose-300"
                      : "text-zinc-200 hover:text-white"
                  }`}
                >
                  {isHovered && (
                    <motion.span
                      layoutId={`siq-context-menu-hl-${menuKey}`}
                      aria-hidden="true"
                      transition={{ type: "spring", stiffness: 640, damping: 44, mass: 0.6 }}
                      className={`absolute inset-0 -z-10 rounded-[inherit] ${
                        entry.danger ? "bg-rose-500/[0.16]" : "bg-white/[0.09]"
                      }`}
                    />
                  )}
                  <span className="flex min-w-0 items-center gap-2.5">
                    {entry.icon && (
                      <span
                        className={`grid size-4 shrink-0 place-items-center transition-colors duration-150 [&_svg]:size-4 ${
                          entry.danger ? "text-rose-400" : "text-zinc-400 group-hover:text-zinc-200"
                        }`}
                      >
                        {entry.icon}
                      </span>
                    )}
                    <span className="truncate">{entry.label}</span>
                  </span>
                  {entry.shortcut && (
                    <span className="siq-kbd shrink-0">
                      {entry.shortcut}
                    </span>
                  )}
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </ContextMenuContext.Provider>
  );
}

function ContextMenuSliderRow({
  entry,
}: {
  entry: Extract<ContextMenuEntry, { type: "slider" }>;
}) {
  const [val, setVal] = useState(entry.value);
  return (
    // Same flat row as the menu items — no box around it
    <div className="space-y-2 px-2 py-1.5">
      <div className="flex items-center justify-between text-[12.5px]">
        <span className="flex items-center gap-2.5 font-medium text-zinc-300">
          <span className="grid size-4 shrink-0 place-items-center text-zinc-400">
            <Volume2 className="size-4" />
          </span>
          {entry.label}
        </span>
        <span className="text-[11.5px] font-semibold tabular-nums text-emerald-300">
          {Math.round(val * 100)}%
        </span>
      </div>
      <CapsuleSlider
        value={val}
        min={entry.min ?? 0}
        max={entry.max ?? 2}
        step={entry.step ?? 0.05}
        aria-label={entry.label}
        onChange={(next) => {
          setVal(next);
          entry.onChange(next);
        }}
        className="w-full"
      />
    </div>
  );
}

export function useContextMenu(): ContextMenuContextValue {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    throw new Error("useContextMenu must be used inside ContextMenuProvider.");
  }
  return ctx;
}
