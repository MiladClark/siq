"use client";

import {
  type ButtonHTMLAttributes,
  type ForwardRefExoticComponent,
  forwardRef,
  type HTMLAttributes,
  type RefAttributes,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { cn } from "@siq/shared/lib/cn";

export interface AnimatedIconHandle {
  startAnimation: () => void;
  stopAnimation: () => void;
}

export type AnimatedIconComponent = ForwardRefExoticComponent<
  HTMLAttributes<HTMLDivElement> & { size?: number } & RefAttributes<AnimatedIconHandle>
>;

/**
 * Drives a lucide-animated icon from a larger hover target (the whole button / row)
 * instead of only the tiny icon box.
 */
export function useAnimatedIconHover() {
  const iconRef = useRef<AnimatedIconHandle | null>(null);
  const start = useCallback(() => {
    if (typeof document === "undefined" || document.hidden ||
        document.documentElement.dataset.motion === "reduced" ||
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    iconRef.current?.startAnimation();
  }, []);
  const stop = useCallback(() => {
    iconRef.current?.stopAnimation();
  }, []);
  const hoverProps = useMemo(
    () => ({
      onMouseEnter: start,
      onMouseLeave: stop,
      onBlur: stop,
    }),
    [start, stop]
  );
  return { iconRef, hoverProps, start, stop };
}

interface AnimatedIconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: AnimatedIconComponent;
  iconSize?: number;
  iconClassName?: string;
}

/** A button whose whole surface triggers the embedded animated icon. */
export const AnimatedIconButton = forwardRef<HTMLButtonElement, AnimatedIconButtonProps>(
  function AnimatedIconButton(
    {
      icon: Icon,
      iconSize = 16,
      iconClassName,
      children,
      onMouseEnter,
      onMouseLeave,
      onBlur,
      type = "button",
      ...props
    },
    ref
  ) {
    const { iconRef, start, stop } = useAnimatedIconHover();
    return (
      <button
        ref={ref}
        type={type}
        onMouseEnter={(e) => {
          start();
          onMouseEnter?.(e);
        }}
        onMouseLeave={(e) => {
          stop();
          onMouseLeave?.(e);
        }}
        onBlur={(e) => {
          stop();
          onBlur?.(e);
        }}
        {...props}
      >
        <Icon
          ref={iconRef}
          size={iconSize}
          className={cn("pointer-events-none inline-flex shrink-0 items-center justify-center", iconClassName)}
        />
        {children}
      </button>
    );
  }
);
