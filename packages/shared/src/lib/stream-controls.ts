// Shared look for every control around a screen-share view (server voice stage and DM calls):
// one height, one radius, fills instead of outlines. No hover scaling — colour only.
export const STREAM_BTN =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[var(--siq-r-sm)] px-2.5 text-[12px] font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-35";
export const STREAM_BTN_IDLE =
  "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.11] hover:text-white";
export const STREAM_BTN_OVERLAY =
  "siq-glass-thin text-zinc-100 hover:text-white";
export const STREAM_BTN_ACTIVE =
  "bg-white/[0.14] text-white hover:bg-white/[0.18]";
export const STREAM_BTN_DANGER =
  "bg-rose-500/15 text-rose-300 hover:bg-rose-500 hover:text-white";
export const STREAM_ICON_BTN = "w-8 !px-0";
export const STREAM_GROUP =
  "inline-flex h-8 shrink-0 items-center gap-0.5 rounded-[var(--siq-r-sm)] bg-white/[0.06] p-0.5";
export const STREAM_GROUP_BTN =
  "flex h-7 min-w-7 items-center justify-center rounded-[var(--siq-r-xs)] px-1.5 text-zinc-300 transition-colors duration-150 hover:bg-white/[0.1] hover:text-white disabled:pointer-events-none disabled:opacity-35";
