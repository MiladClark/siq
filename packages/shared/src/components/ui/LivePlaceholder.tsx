/** A status card only. Neither profiles nor hover cards accept a media track. */
export function LivePlaceholder() {
  return (
    <div
      className="grid aspect-video w-full place-items-center overflow-hidden rounded-xl ring-1 ring-inset ring-white/[0.07]"
      style={{ background: "radial-gradient(ellipse at center, #ff465e29, transparent 75%), #101013" }}
    >
      <span className="pl-[0.12em] text-4xl font-black tracking-[0.12em] text-rose-400">
        LIVE
      </span>
    </div>
  );
}
