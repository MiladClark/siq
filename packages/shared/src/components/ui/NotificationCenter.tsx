"use client";

import {
  AlertCircle,
  AlertTriangle,
  AtSign,
  Bell,
  CheckCheck,
  CheckCircle2,
  Hash,
  Info,
  Paperclip,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAnimatedIconHover } from "@siq/shared/components/ui/AnimatedIcon";
import { BellIcon } from "@siq/shared/components/ui/animated-icons";
import { Avatar } from "@siq/shared/components/ui/Avatar";
import { HeaderPanel } from "@siq/shared/components/ui/HeaderPanel";
import type { NotificationItem, NotificationKind } from "@siq/shared/lib/types";

export interface SystemNotifyPayload {
  kind: Exclude<NotificationKind, "message">;
  title: string;
  message: string;
  source?: string;
  /** play the notification sound (default: on for everything except clipboard confirmations) */
  sound?: boolean;
  /** also keep it in the notification inbox (errors and warnings always are) */
  inbox?: boolean;
  /** also raise an OS notification when the app is in the background; the string is the click route */
  os?: string;
}

const SystemNotifyContext = createContext<(payload: SystemNotifyPayload) => void>(() => {});

export const SystemNotifyProvider = SystemNotifyContext.Provider;

export function useSystemNotify() {
  return useContext(SystemNotifyContext);
}

function formatShortTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function truncatePreview(text: string, maxChars = 46): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars).trimEnd()}…`;
}

function isSystemKind(kind?: NotificationKind): kind is Exclude<NotificationKind, "message"> {
  return Boolean(kind && kind !== "message");
}

function SystemKindBadge({
  kind,
  size,
}: {
  kind: Exclude<NotificationKind, "message">;
  size: "sm" | "md";
}) {
  const boxSize = size === "sm" ? "h-7 w-7" : "h-8 w-8";
  const iconSize = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";

  switch (kind) {
    case "error":
      return (
        <span
          className={`inline-flex ${boxSize} shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-400`}
        >
          <AlertCircle className={iconSize} />
        </span>
      );
    case "warning":
      return (
        <span
          className={`inline-flex ${boxSize} shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400`}
        >
          <AlertTriangle className={iconSize} />
        </span>
      );
    case "info":
      return (
        <span
          className={`inline-flex ${boxSize} shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-sky-400`}
        >
          <Info className={iconSize} />
        </span>
      );
    case "success":
      return (
        <span
          className={`inline-flex ${boxSize} shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400`}
        >
          <CheckCircle2 className={iconSize} />
        </span>
      );
  }
}

function getUnreadTintClass(kind?: NotificationKind): string {
  switch (kind) {
    case "error":
      return "bg-rose-500/[0.05]";
    case "warning":
      return "bg-amber-500/[0.05]";
    case "info":
      return "bg-sky-500/[0.05]";
    default:
      return "bg-emerald-500/[0.04]";
  }
}

export function NotificationBell({
  open,
  onToggle,
  onClose,
  notifications,
  onSelectChannel,
  onSelectNotification,
  onMarkItemRead,
  onMarkAllRead,
}: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  notifications: NotificationItem[];
  onSelectChannel: (channelId: string) => void;
  onSelectNotification?: (item: NotificationItem) => void;
  onMarkItemRead?: (id: string) => void;
  onMarkAllRead: () => void;
}) {
  const bellHover = useAnimatedIconHover();

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="siq-header-slot">
      <motion.button
        type="button"
        onClick={onToggle}
        {...bellHover.hoverProps}
        aria-label="Notifications"
        aria-expanded={open}
        aria-controls={open ? "workspace-header-notifications" : undefined}
        aria-haspopup="dialog"
        data-header-trigger="notifications"
        title="Notifications"
        className={`siq-header-trigger flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
          open
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
            : "border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white"
        }`}
      >
        <BellIcon
          ref={bellHover.iconRef}
          size={16}
          className="pointer-events-none inline-flex items-center justify-center"
        />
        {unreadCount > 0 && (
          <span
            aria-label={`${unreadCount} unread notifications`}
            className="pointer-events-none absolute right-1.5 top-1.5 flex h-2 w-2 md:-right-[3px] md:-top-[3px]"
          >
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500 ring-2 ring-[#16171D]" />
          </span>
        )}
      </motion.button>

      <AnimatePresence>
        {open && (
          <HeaderPanel kind="notifications" label="Notifications">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="grid h-7 w-7 place-items-center rounded-[var(--siq-r-sm)] bg-emerald-500/10 text-emerald-300 shadow-[0_0_18px_-6px_rgb(var(--siq-accent-rgb)/0.75)] ring-1 ring-inset ring-emerald-500/25"
                >
                  <Bell className="h-3.5 w-3.5" />
                </span>
                <span className="text-[13px] font-semibold tracking-tight text-zinc-50">Notifications</span>
                {unreadCount > 0 && (
                  <motion.span
                    key={unreadCount}
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 520, damping: 20 }}
                    className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-rose-300 ring-1 ring-inset ring-rose-500/30"
                  >
                    {unreadCount}
                  </motion.span>
                )}
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="siq-press inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-400 hover:bg-emerald-500/10 hover:text-emerald-300"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>Mark read</span>
                </button>
              )}
            </div>

            <NotificationPanelList
              items={notifications}
              onClose={onClose}
              onSelectChannel={onSelectChannel}
              onSelectNotification={onSelectNotification}
              onMarkItemRead={onMarkItemRead}
            />
          </HeaderPanel>
        )}
      </AnimatePresence>
    </div>
  );
}

// Every notification, in a scrollable list (the panel keeps a fixed max height)
function NotificationPanelList({
  items,
  onClose,
  onSelectChannel,
  onSelectNotification,
  onMarkItemRead,
}: {
  items: NotificationItem[];
  onClose: () => void;
  onSelectChannel: (channelId: string) => void;
  onSelectNotification?: (item: NotificationItem) => void;
  onMarkItemRead?: (id: string) => void;
}) {
  return (
    <div className="max-h-[min(440px,calc(100dvh-170px))] min-h-0 space-y-0.5 overflow-y-auto overscroll-contain p-1.5">
      {items.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 30, delay: 0.08 }}
          className="flex flex-col items-center gap-3 px-4 py-7 text-center text-xs text-zinc-500"
        >
          <span aria-hidden="true" className="siq-hero-tile h-12 w-12 !rounded-2xl">
            <CheckCheck className="h-5 w-5" />
          </span>
          <span>You&apos;re all caught up.</span>
        </motion.div>
      ) : (
        items.map((item, index) => {
          const sysKind = isSystemKind(item.kind) ? item.kind : null;
          return (
            <motion.button
              key={item.id}
              type="button"
              onClick={() => {
                if (sysKind) {
                  onMarkItemRead?.(item.id);
                } else if (onSelectNotification) {
                  onSelectNotification(item);
                } else if (item.channelId) {
                  onSelectChannel(item.channelId);
                }
                onClose();
              }}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                type: "spring",
                stiffness: 460,
                damping: 32,
                // Only the first rows cascade; a long list must not take seconds to appear
                delay: 0.06 + Math.min(index, 6) * 0.045,
              }}
              className={`group relative isolate flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-emerald-400/50 ${
                !item.read ? getUnreadTintClass(item.kind) : ""
              }`}
            >
              <span
                aria-hidden="true"
                className="absolute inset-0 -z-10 rounded-[inherit] bg-white/[0.05] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
              />
              {!item.read && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-3 left-0 w-[2px] rounded-r-full bg-rose-400/80 shadow-[0_0_8px_rgba(244,63,94,0.8)]"
                />
              )}
              {sysKind ? (
                <SystemKindBadge kind={sysKind} size="sm" />
              ) : (
                <Avatar
                  name={item.authorDisplayName}
                  color={item.authorAvatarColor}
                  avatarUrl={item.authorAvatarUrl}
                  size="sm"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    dir="auto"
                    className="truncate text-xs font-semibold text-zinc-100"
                  >
                    {item.authorDisplayName}
                  </span>
                  <span className="shrink-0 text-[10px] font-medium tabular-nums text-zinc-500">
                    {formatShortTime(item.createdAt)}
                  </span>
                </div>
                <p
                  dir="auto"
                  className={`mt-0.5 text-xs text-zinc-400 ${
                    sysKind ? "line-clamp-2 leading-relaxed" : "truncate"
                  }`}
                >
                  {item.mentioned && <span className="mr-1 font-medium text-emerald-300">Mentioned you</span>}
                  {sysKind
                    ? item.content
                    : item.content
                      ? truncatePreview(item.content, 44)
                      : item.hasAttachments
                        ? "Sent an attachment"
                        : "New message"}
                </p>
                {item.channelName && (
                  <span className="mt-1.5 inline-flex items-center gap-0.5 rounded-md bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 ring-1 ring-inset ring-white/[0.05]">
                    {!sysKind &&
                      (item.dmConversationId ? (
                        <AtSign className="h-2.5 w-2.5" />
                      ) : (
                        <Hash className="h-2.5 w-2.5" />
                      ))}
                    <span dir="auto">{item.channelName}</span>
                  </span>
                )}
              </div>
              {!item.read && (
                <span className="relative mt-1.5 flex h-1.5 w-1.5 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-60" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)]" />
                </span>
              )}
            </motion.button>
          );
        })
      )}
    </div>
  );
}

const TOAST_DURATION_MS = 6000;
const MAX_VISIBLE_TOASTS = 4;

/*
 * In-app toasts: a column of glass cards pinned top-right, under the header,
 * newest on top. They render through a portal so the blur samples the page.
 * Hovering the column pauses every timer. Entrance moves with transform only
 * (opacity on a glass element switches its blur off while it animates).
 */
export function NotificationToasts({
  toasts,
  topOffset = 64,
  onDismiss,
  onOpenChannel,
  onOpenNotification,
}: {
  toasts: NotificationItem[];
  /** distance from the top of the window, so the column clears the header and an incoming-call card */
  topOffset?: number;
  onDismiss: (id: string) => void;
  onOpenChannel: (channelId: string, toastId: string) => void;
  onOpenNotification?: (item: NotificationItem) => void;
}) {
  const [paused, setPaused] = useState(false);
  const [mounted, setMounted] = useState(false);
  const visibleToasts = toasts.slice(-MAX_VISIBLE_TOASTS).reverse();

  useEffect(() => setMounted(true), []);

  // a fresh toast never starts paused because the last one was dismissed under the pointer
  useEffect(() => {
    if (visibleToasts.length === 0) setPaused(false);
  }, [visibleToasts.length]);

  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const onOpenChannelRef = useRef(onOpenChannel);
  onOpenChannelRef.current = onOpenChannel;
  const onOpenNotificationRef = useRef(onOpenNotification);
  onOpenNotificationRef.current = onOpenNotification;

  if (!mounted) return null;

  return createPortal(
    <div
      aria-live="polite"
      aria-label="Notifications"
      onPointerEnter={() => {
        if (visibleToasts.length > 0) setPaused(true);
      }}
      onPointerLeave={() => setPaused(false)}
      className="siq-toast-stack"
      style={{ top: topOffset }}
    >
      <AnimatePresence initial={false}>
        {visibleToasts.map((toast) => (
          <ToastCard
            key={toast.id}
            toast={toast}
            paused={paused}
            onDismiss={() => onDismissRef.current(toast.id)}
            onOpen={() => {
              if (isSystemKind(toast.kind) || (!toast.channelId && !toast.dmConversationId)) {
                onDismissRef.current(toast.id);
              } else if (onOpenNotificationRef.current) {
                onOpenNotificationRef.current(toast);
                onDismissRef.current(toast.id);
              } else {
                onOpenChannelRef.current(toast.channelId, toast.id);
              }
            }}
          />
        ))}
      </AnimatePresence>
    </div>,
    document.body
  );
}

function ToastCard({
  toast,
  paused,
  onDismiss,
  onOpen,
}: {
  toast: NotificationItem;
  paused: boolean;
  onDismiss: () => void;
  onOpen: () => void;
}) {
  const sysKind = isSystemKind(toast.kind) ? toast.kind : null;

  // latest callback in a ref so parent re-renders never restart the timer
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const remainingMsRef = useRef<number>(TOAST_DURATION_MS);
  const dismissedRef = useRef<boolean>(false);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (paused || dismissedRef.current) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTs));
      lastTs = now;
      remainingMsRef.current = Math.max(0, remainingMsRef.current - dt);

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${remainingMsRef.current / TOAST_DURATION_MS})`;
      }

      if (remainingMsRef.current <= 0) {
        if (!dismissedRef.current) {
          dismissedRef.current = true;
          onDismissRef.current();
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [paused]);

  const where = toast.channelName
    ? sysKind
      ? toast.channelName
      : toast.dmConversationId
        ? "Direct message"
        : `#${toast.channelName}`
    : null;

  const body = sysKind ? (
    toast.content
  ) : toast.content ? (
    truncatePreview(toast.content, 140)
  ) : (
    <span className="inline-flex items-center gap-1">
      <Paperclip className="size-3" />
      Sent an attachment
    </span>
  );

  return (
    <motion.div
      layout="position"
      initial={{ x: 32, scale: 0.98 }}
      animate={{ x: 0, scale: 1, opacity: 1 }}
      exit={{ x: 32, opacity: 0, transition: { duration: 0.16, ease: "easeIn" } }}
      transition={{ type: "spring", stiffness: 520, damping: 38 }}
      className="siq-toast siq-float"
      data-kind={sysKind ?? "message"}
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: 0.18, delay: 0.04 } }}
      >
        <button type="button" onClick={onOpen} className="siq-toast-body">
          {sysKind ? (
            <SystemKindBadge kind={sysKind} size="md" />
          ) : (
            <Avatar
              name={toast.authorDisplayName}
              color={toast.authorAvatarColor}
              avatarUrl={toast.authorAvatarUrl}
              size="md"
            />
          )}
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span dir="auto" className="truncate text-[13px] font-semibold leading-5 text-[var(--siq-text-1)]">
                {toast.authorDisplayName}
              </span>
              {where && (
                <span dir="auto" className="min-w-0 shrink truncate text-[11px] leading-5 text-[var(--siq-text-3)]">
                  {where}
                </span>
              )}
            </span>
            <span
              dir="auto"
              className="mt-0.5 line-clamp-2 block break-words text-[12.5px] leading-[18px] text-[var(--siq-text-2)]"
            >
              {toast.mentioned && <span className="mr-1 font-medium text-emerald-300">Mentioned you</span>}
              {body}
            </span>
          </span>
        </button>
      </motion.div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          dismissedRef.current = true;
          onDismissRef.current();
        }}
        aria-label="Dismiss notification"
        className="siq-icon-btn siq-toast-close"
      >
        <X className="size-3.5" />
      </button>

      <div className="siq-toast-progress" aria-hidden="true">
        <div ref={progressBarRef} style={{ transform: "scaleX(1)" }} />
      </div>
    </motion.div>
  );
}
