// Shared look for every control around a screen-share view (server voice stage and DM calls):
// same height, radius and glass surface. No hover scaling — colour and border only.
export const STREAM_BTN =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[11.5px] font-medium backdrop-blur-md transition-colors duration-150 disabled:pointer-events-none disabled:opacity-35";
export const STREAM_BTN_IDLE =
  "border-white/[0.1] bg-white/[0.06] text-zinc-200 hover:border-white/[0.2] hover:bg-white/[0.1] hover:text-white";
export const STREAM_BTN_OVERLAY =
  "border-white/[0.14] bg-black/55 text-zinc-100 hover:border-white/[0.24] hover:bg-black/70 hover:text-white";
export const STREAM_BTN_ACTIVE =
  "border-emerald-400/45 bg-emerald-500/[0.18] text-emerald-200 hover:bg-emerald-500/25";
export const STREAM_BTN_DANGER =
  "border-rose-500/35 bg-rose-500/15 text-rose-200 hover:border-rose-400/60 hover:bg-rose-500/80 hover:text-white";
export const STREAM_ICON_BTN = "w-8 !px-0";
export const STREAM_GROUP =
  "inline-flex h-8 shrink-0 items-center gap-0.5 rounded-xl border border-white/[0.1] bg-white/[0.06] p-0.5 backdrop-blur-md";
export const STREAM_GROUP_BTN =
  "flex h-[26px] min-w-[26px] items-center justify-center rounded-[9px] px-1.5 text-zinc-300 transition-colors duration-150 hover:bg-white/[0.1] hover:text-white disabled:pointer-events-none disabled:opacity-35";
