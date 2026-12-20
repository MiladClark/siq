import { useEffect } from "react";

// Smooth coarse mouse-wheel steps. Trackpads, touch, keyboard and nested panels stay native.
export function useSmoothScroll() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let target = 0;
    let last = 0;
    const stop = () => { cancelAnimationFrame(frame); frame = 0; };
    const tick = (time: number) => {
      const remaining = target - window.scrollY;
      const weight = 1 - Math.exp(-Math.min(time - last, 48) / 85);
      last = time;
      window.scrollTo({ top: Math.abs(remaining) < 1 ? target : window.scrollY + remaining * weight, behavior: "instant" });
      frame = Math.abs(remaining) < 1 ? 0 : requestAnimationFrame(tick);
    };
    function wheel(event: WheelEvent) {
      if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.shiftKey ||
        event.deltaX || reduced.matches || event.deltaMode === 2 ||
        (event.deltaMode === 0 && (Math.abs(event.deltaY) < 80 || !Number.isInteger(event.deltaY))) ||
        document.querySelector("dialog[open]")) return stop();
      let el = event.target instanceof Element ? event.target : null;
      while (el && el !== document.body) {
        if (el.scrollHeight > el.clientHeight && /^(auto|scroll)$/.test(getComputedStyle(el).overflowY)) return stop();
        el = el.parentElement;
      }
      event.preventDefault();
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const delta = event.deltaY * (event.deltaMode === 1 ? 32 : 1);
      const start = frame && Math.sign(target - window.scrollY) === Math.sign(delta) ? target : window.scrollY;
      target = Math.min(max, Math.max(0, start + delta));
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }
    window.addEventListener("wheel", wheel, { passive: false });
    const interrupts = ["pointerdown", "keydown", "touchstart", "resize", "hashchange"];
    interrupts.forEach(name => window.addEventListener(name, stop));
    return () => {
      stop();
      interrupts.forEach(name => window.removeEventListener(name, stop));
      window.removeEventListener("wheel", wheel);
    };
  }, []);
}
