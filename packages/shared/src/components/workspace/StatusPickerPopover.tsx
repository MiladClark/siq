"use client";

import { apiFetch, mediaUrl } from "@/lib/client-api";
import { Check, Gamepad2, Settings, X } from "lucide-react";
import { motion, type Variants } from "motion/react";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "@siq/shared/components/ui/Avatar";
import { useSystemNotify } from "@siq/shared/components/ui/NotificationCenter";
import type { PresenceStatus, PrivateUser } from "@siq/shared/lib/types";

/**
 * Put `data-popover-trigger="status-picker"` on the button that toggles this popover: a
 * pointerdown on it is not treated as an outside click, so its own click closes the popover
 * instead of the popover closing and instantly re-opening.
 */
export const STATUS_PICKER_TRIGGER = "status-picker";

interface StatusPickerPopoverProps {
  user: PrivateUser;
  onClose: () => void;
  onUserUpdated: (updated: PrivateUser) => void;
  onOpenSettings: () => void;
}

const STATUS_OPTIONS: Array<{
  id: PresenceStatus;
  label: string;
  desc: string;
  dotClass: string;
  glowClass: string;
}> = [
  {
    id: "online",
    label: "Online",
    desc: "Active and visible to friends",
    dotClass: "bg-emerald-400",
    glowClass: "shadow-[0_0_10px_rgb(var(--siq-accent-rgb)/0.85)]",
  },
  {
    id: "idle",
    label: "Idle",
    desc: "Away from keyboard",
    dotClass: "bg-amber-400",
    glowClass: "shadow-[0_0_10px_rgba(251,191,36,0.75)]",
  },
  {
    id: "dnd",
    label: "Do Not Disturb",
    desc: "Show busy indicator",
    dotClass: "bg-rose-500",
    glowClass: "shadow-[0_0_10px_rgba(244,63,94,0.8)]",
  },
  {
    id: "invisible",
    label: "Invisible",
    desc: "Appear offline while using siqord",
    dotClass: "bg-zinc-500",
    glowClass: "ring-2 ring-inset ring-zinc-300/40",
  },
];

// Card springs up out of the profile dock, then its sections cascade in
const CARD_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 10, scale: 0.95 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      type: "spring",
      stiffness: 480,
      damping: 32,
      staggerChildren: 0.04,
      delayChildren: 0.04,
    },
  },
  exit: {
    opacity: 0,
    y: 8,
    scale: 0.96,
    transition: { duration: 0.14, ease: [0.4, 0, 1, 1] },
  },
};

const SECTION_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: "spring", stiffness: 420, damping: 32 },
  },
};

const LIST_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      type: "spring",
      stiffness: 420,
      damping: 32,
      staggerChildren: 0.035,
    },
  },
};

const ROW_VARIANTS: Variants = {
  hidden: { opacity: 0, x: -6 },
  visible: {
    opacity: 1,
    x: 0,
    transition: { type: "spring", stiffness: 520, damping: 34 },
  },
};

export function StatusPickerPopover({
  user,
  onClose,
  onUserUpdated,
  onOpenSettings,
}: StatusPickerPopoverProps) {
  const notify = useSystemNotify();
  const ref = useRef<HTMLDivElement | null>(null);
  const [activityDraft, setActivityDraft] = useState(user.customActivity ?? "");
  const [saving, setSaving] = useState(false);
  const [placement, setPlacement] = useState<CSSProperties>({ left: 12, bottom: 72 });

  // Anchor above the profile card that opened it (portalled, so the glass blurs the page)
  useLayoutEffect(() => {
    function place() {
      const trigger = document.querySelector<HTMLElement>(`[data-popover-trigger="${STATUS_PICKER_TRIGGER}"]`);
      if (!trigger) return;
      const r = trigger.getBoundingClientRect();
      setPlacement({ left: Math.max(8, r.left - 4), bottom: Math.max(8, window.innerHeight - r.top + 10) });
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);

  useEffect(() => {
    function handleOutside(e: PointerEvent) {
      const node = e.target as Node | null;
      if (!ref.current || (node && ref.current.contains(node))) return;
      if (
        e.target instanceof Element &&
        e.target.closest(`[data-popover-trigger="${STATUS_PICKER_TRIGGER}"]`)
      ) {
        return;
      }
      onClose();
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation(); // close only this popover, never what sits underneath it
      onClose();
    }
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  async function savePatch(patch: {
    presenceStatus?: PresenceStatus;
    customActivity?: string | null;
  }) {
    setSaving(true);
    // Instant optimistic update
    onUserUpdated({
      ...user,
      presenceStatus: patch.presenceStatus ?? user.presenceStatus,
      customActivity:
        patch.customActivity !== undefined ? patch.customActivity : user.customActivity,
    });

    try {
      const res = await apiFetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUserUpdated(data.user);
      } else {
        notify({
          kind: "error",
          title: "Status Update Failed",
          message: data.error ?? "Could not save your status.",
          source: "Profile",
        });
      }
    } catch {
      notify({
        kind: "error",
        title: "Status Update Failed",
        message: "Network error saving status.",
        source: "Profile",
      });
    } finally {
      setSaving(false);
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <motion.div
      ref={ref}
      style={placement}
      variants={CARD_VARIANTS}
      initial="hidden"
      animate="visible"
      exit="exit"
      role="dialog"
      aria-label="Status & activity"
      className="siq-float fixed z-[95] w-[288px] max-w-[calc(100vw-24px)] origin-bottom-left overflow-hidden rounded-[var(--siq-r-lg)]"
    >
      {/* Mini Banner + Header */}
      <div
        className="relative h-16 w-full [mask-image:linear-gradient(to_bottom,black_45%,transparent)]"
        style={
          !user.bannerUrl
            ? {
                background: `radial-gradient(90% 120% at 0% 0%, ${user.avatarColor}66 0%, transparent 70%), linear-gradient(135deg, ${user.avatarColor}40 0%, transparent 100%)`,
              }
            : {
                backgroundImage: `url(${mediaUrl(user.bannerUrl)})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
              }
        }
      />

      <div className="space-y-3 px-3.5 pb-3.5">
        <motion.div variants={SECTION_VARIANTS} className="-mt-7 flex items-end justify-between">
          {/* Accent glow ring: gradient halo, then a glass-coloured cut-out gap around the avatar */}
          <div className="relative inline-flex rounded-full">
            <div className="inline-flex rounded-full ring-4 ring-[#1d1d22]">
              <Avatar
                name={user.displayName}
                color={user.avatarColor}
                avatarUrl={user.avatarUrl}
                size="lg"
                status={user.presenceStatus === "invisible" ? "offline" : user.presenceStatus}
                ringClassName="ring-[#1d1d22]"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
            className="siq-btn siq-btn-sm"
          >
            <Settings className="size-3.5" />
            <span>Edit Profile</span>
          </button>
        </motion.div>

        <motion.div variants={SECTION_VARIANTS}>
          <p dir="auto" className="truncate text-[15px] font-semibold tracking-tight text-zinc-50">
            {user.displayName}
          </p>
          <p className="text-[11px] text-zinc-500">@{user.username}</p>
        </motion.div>

        {/* Custom Activity Editor */}
        <motion.form
          variants={SECTION_VARIANTS}
          onSubmit={(e) => {
            e.preventDefault();
            const val = activityDraft.trim();
            void savePatch({ customActivity: val || null });
          }}
          className="space-y-1.5 pt-1"
        >
          <label
            htmlFor="quick-activity"
            className="flex items-center justify-between text-[11px] font-medium text-zinc-500"
          >
            <span>Activity</span>
            {user.customActivity && (
              <button
                type="button"
                onClick={() => {
                  setActivityDraft("");
                  void savePatch({ customActivity: null });
                }}
                className="inline-flex items-center gap-0.5 rounded-md px-1 py-px text-[10px] font-medium normal-case tracking-normal text-zinc-400 transition-colors hover:bg-rose-500/10 hover:text-rose-400"
              >
                <X className="h-2.5 w-2.5" /> Clear
              </button>
            )}
          </label>
          <div className="flex items-center gap-1.5">
            <div className="group relative flex-1">
              <Gamepad2 className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                id="quick-activity"
                type="text"
                dir="auto"
                maxLength={120}
                value={activityDraft}
                onChange={(e) => setActivityDraft(e.target.value)}
                placeholder="Playing Valorant, Chilling..."
                className="siq-field !h-8 !pl-8 !text-[12.5px]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              title="Save activity"
              className="siq-btn siq-btn-primary !size-8 !px-0 disabled:opacity-50"
            >
              <Check className="size-4" />
            </button>
          </div>
        </motion.form>

        {/* Presence Status Options */}
        <motion.div
          variants={LIST_VARIANTS}
          className="space-y-0.5 pt-1"
        >
          {STATUS_OPTIONS.map((opt) => {
            const active = user.presenceStatus === opt.id;
            return (
              <motion.button
                key={opt.id}
                variants={ROW_VARIANTS}
                type="button"
                disabled={saving}
                aria-pressed={active}
                onClick={() => {
                  void savePatch({ presenceStatus: opt.id });
                  onClose();
                }}
                className={`group relative isolate flex w-full items-center justify-between gap-2 rounded-[var(--siq-r-sm)] px-2 py-1.5 text-left outline-none transition-colors duration-150 ${
                  active ? "text-white" : "text-zinc-300 hover:text-zinc-100"
                }`}
              >
                {active ? (
                  <span aria-hidden="true" className="siq-nav-highlight" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 -z-10 rounded-[inherit] bg-white/[0.06] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                  />
                )}
                <div className="flex items-center gap-2.5">
                  <span className="grid size-6 shrink-0 place-items-center">
                    <span className={`size-2.5 rounded-full ${opt.dotClass}`} />
                  </span>
                  <div>
                    <p className="text-xs font-medium">{opt.label}</p>
                    <p className="text-[10px] text-zinc-500">{opt.desc}</p>
                  </div>
                </div>
                {active && (
                  <motion.span
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 500, damping: 22, delay: 0.18 }}
                    className="inline-flex"
                  >
                    <Check className="size-4 text-zinc-200" />
                  </motion.span>
                )}
              </motion.button>
            );
          })}
        </motion.div>
      </div>
    </motion.div>,
    document.body
  );
}
