import { useEffect, useState } from "react";

// Offline feeds share the same playback and PiP path as WebRTC video.
export function useScenes(id, reduced) {
  const [videos, set] = useState({});
  useEffect(() => {
    if (!id) return;
    let dead = false;
    const image = new Image();
    image.src = id === 2 ? "ronin.png" : "art.png";
    let stream, timer;
    image
      .decode()
      .then(() => {
        if (dead) return;
        const w = 960,
          h = 540;
        const base = document.createElement("canvas"),
          canvas = document.createElement("canvas");
        canvas.width = base.width = w;
        canvas.height = base.height = h;
        const c = canvas.getContext("2d", { alpha: false }),
          crop = id !== 2;
        const sw = image.width / (crop ? 2 : 1),
          sh = image.height / (crop ? 2 : 1);
        const scale = Math.max(w / sw, h / sh) * 1.01;
        base
          .getContext("2d")
          .drawImage(
            image,
            id === 3 ? sw : 0,
            crop ? sh : 0,
            sw,
            sh,
            (w - sw * scale) / 2,
            (h - sh * scale) / 2,
            sw * scale,
            sh * scale,
          );
        function paint(t) {
          c.drawImage(base, 0, 0);
          if (reduced) return;
          c.fillStyle = id === 1 ? "#e4faff80" : id === 2 ? "#ffba61bf" : "#bafff9ad";
          for (let i = 0; i < 60; i++) {
            const x = ((i * 173 + t * (id === 2 ? 18 : 5) + 30 * Math.sin(t * 0.6 + i) + 1000) % 1000) - 20;
            const y =
              ((i * 193 + t * (id === 1 ? 188 : id === 2 ? 19 : -13) * (1 + (i % 4) * 0.18) + 5600000) %
                560) -
              10;
            c.fillRect(x, y, 1 + (i % 2), id === 1 ? 8 : 1 + (i % 3));
          }
        }
        paint(0);
        stream = canvas.captureStream(12);
        timer = setInterval(() => {
          if (!document.hidden && !reduced) paint(performance.now() / 1000);
        }, 84);
        set({ [id]: stream });
      })
      .catch(() => {});
    return () => {
      dead = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [id, reduced]);
  return id && videos[id]?.active ? videos : {};
}

export function useSceneAudio(id) {
  const [media, set] = useState(null);
  useEffect(() => {
    if (!id) return;
    const ctx = new AudioContext(),
      out = ctx.createMediaStreamDestination();
    const notes = [0, 7, 12, 16, 14, 7, 12, 19];
    let tick = 0;
    function play() {
      const t = ctx.currentTime,
        osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.frequency.value = [0, 164.81, 130.81, 196][id] * 2 ** (notes[tick++ % 8] / 12);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.046, t + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + 1.7);
    }
    play();
    const timer = setInterval(play, 320 + id * 110);
    set({ id, stream: out.stream });
    return () => {
      clearInterval(timer);
      out.stream.getTracks().forEach((t) => t.stop());
      ctx.close();
    };
  }, [id]);
  return id && media?.id === id ? media.stream : null;
}
