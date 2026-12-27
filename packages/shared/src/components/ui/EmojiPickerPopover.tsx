"use client";

import { motion } from "motion/react";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";

import { DeferredEmojiBank as EmojiBank } from "./DeferredEmojiBank";

export const QUICK_REACTION_EMOJIS = ["👍", "😂", "🔥", "✅"] as const;

/**
 * Put `data-popover-trigger="emoji-picker"` on every button that opens this picker: a
 * pointerdown on a trigger is not treated as an outside click, so the trigger's own click
 * can toggle the picker instead of it closing and instantly re-opening.
 */
export const EMOJI_PICKER_TRIGGER = "emoji-picker";

interface EmojiPickerPopoverProps {
  anchorRect: {
    top: number;
    left: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

export function EmojiPickerPopover(props: EmojiPickerPopoverProps) {
  // Position only after the bank has rendered at its full height.
  return <Suspense fallback={null}><Picker {...props} /></Suspense>;
}

function Picker({ anchorRect, onSelect, onClose }: EmojiPickerPopoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: anchorRect.top,
    left: anchorRect.left,
  });

  // Latest onClose without re-binding listeners (or re-focusing search) on every parent render
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    function handleOutside(e: PointerEvent) {
      const node = e.target as Node | null;
      if (!ref.current || (node && ref.current.contains(node))) return;
      if (
        e.target instanceof Element &&
        e.target.closest(`[data-popover-trigger="${EMOJI_PICKER_TRIGGER}"]`)
      ) {
        return;
      }
      onCloseRef.current();
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation(); // close only the picker, never what sits underneath it
      onCloseRef.current();
    }
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    const width = el?.offsetWidth || 292;
    const height = el?.offsetHeight || 320;
    const pad = 12;

    let left = anchorRect.right - width;
    if (left < pad) left = anchorRect.left;
    if (left + width > window.innerWidth - pad) {
      left = window.innerWidth - width - pad;
    }
    if (left < pad) left = pad;

    let top = anchorRect.bottom + 8;
    if (top + height > window.innerHeight - pad) {
      top = anchorRect.top - height - 8;
    }
    if (top < pad) top = pad;

    setCoords({ top, left });
  }, [anchorRect]);

  // Grow out of the corner nearest the trigger (picker sits below/above, right-aligned)
  const originY = coords.top >= anchorRect.bottom ? "top" : "bottom";
  const originX = coords.left < anchorRect.left ? "right" : "left";

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{
        opacity: 0,
        scale: 0.95,
        transition: { duration: 0.12, ease: [0.4, 0, 1, 1] },
      }}
      transition={{ type: "spring", stiffness: 480, damping: 32 }}
      style={{
        top: coords.top,
        left: coords.left,
        transformOrigin: `${originY} ${originX}`,
      }}
      role="dialog"
      aria-label="Emoji picker"
      className="siq-float fixed z-[95] flex w-[356px] max-w-[94vw] max-h-[85dvh] p-3 flex-col overflow-hidden rounded-[var(--siq-r-lg)]"
    >
      <EmojiBank
        set={(emoji) => {
          onSelect(emoji);
          onClose();
        }}
      />
    </motion.div>
  );
}
