"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, Repeat2, RotateCcw, AudioLines, Upload } from "lucide-react";
import { getPlaybackBus, getPlaybackContext } from "@siq/shared/lib/audio-playback";
import { SOUNDBOARD_MAX_DURATION_SEC as MAX } from "@siq/shared/lib/soundboard-audio";

const clamp = (a: number, b: number, c: number) => Math.min(c, Math.max(a, b));
const stamp = (v: number, precise = true) => {
  const n = Math.round(v * 100);
  return (
    String(Math.floor(n / 6000)).padStart(2, "0") +
    ":" +
    String(Math.floor(n / 100) % 60).padStart(2, "0") +
    (precise ? "." + String(n % 100).padStart(2, "0") : "")
  );
};
function Peaks({
  peaks,
  left,
  span,
  from,
  to,
  mini = false,
}: {
  peaks: number[];
  left: number;
  span: number;
  from: number;
  to: number;
  mini?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(devicePixelRatio, 2);
      el.width = w * dpr;
      el.height = h * dpr;
      const ctx = el.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      const n = Math.max(1, Math.floor(w / (mini ? 2 : 3))),
        step = w / n,
        accent = getComputedStyle(el).color;
      for (let i = 0; i < n; i++) {
        const frac = left + (span * i) / n,
          a = Math.floor(frac * peaks.length),
          b = Math.max(a + 1, Math.floor((frac + span / n) * peaks.length));
        let peak = 0;
        for (let j = a; j < b; j++) peak = Math.max(peak, peaks[j] || 0);
        const height = Math.max(2, Math.pow(peak, 0.78) * (h - 8));
        ctx.fillStyle = frac >= from && frac <= to ? accent : "#8b8b98";
        ctx.globalAlpha = frac >= from && frac <= to ? 1 : 0.64;
        ctx.beginPath();
        ctx.roundRect(i * step, (h - height) / 2, step * (mini ? 0.65 : 0.6), height, 1);
        ctx.fill();
      }
    };
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    draw();
    return () => ro.disconnect();
  }, [peaks, left, span, from, to, mini]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

type Mode = "clip" | "all";
type Handle = "start" | "end" | "window";
type Drag = { which: Handle; start: number; end: number; x: number; w: number; at: number; moved: boolean };
interface Props {
  decoded: { durationSec: number; buffer: AudioBuffer; peaks: number[] };
  file: File;
  gain: number;
  range: [number, number];
  update: (range: [number, number]) => void;
  replace: () => void;
}
export function SoundWave({ decoded, file, range, update, gain, replace }: Props) {
  const [start, end] = range,
    [head, seek] = useState(0),
    [zoom, setZoom] = useState(decoded.durationSec > 45 ? 4 : 1),
    [viewport, pan] = useState(0),
    [mode, play] = useState<Mode | "">(""),
    [loop, repeat] = useState(false);
  const line = useRef<HTMLDivElement>(null),
    drag = useRef<Drag | null>(null),
    segment = useRef<AudioBufferSourceNode | null>(null),
    frame = useRef(0),
    out = useRef<GainNode | null>(null);
  const d = decoded.durationSec,
    span = d / zoom,
    len = end - start,
    min = Math.min(0.2, d),
    pct = (t: number) => (100 * (t - viewport)) / span + "%";
  function stop(reset = true) {
    cancelAnimationFrame(frame.current);
    if (segment.current) {
      segment.current.onended = null;
      try {
        segment.current.stop();
      } catch {}
      segment.current.disconnect();
      out.current?.disconnect();
      segment.current = null;
    }
    if (reset) play("");
  }
  useEffect(
    () => () => {
      stop(false);
    },
    [],
  );
  useEffect(() => {
    if (out.current) out.current.gain.value = gain / 100;
  }, [gain]);
  function startPlay(type: Mode, at = -1, looping = loop) {
    stop(false);
    const first = type === "clip" ? start : 0,
      last = type === "clip" ? end : d,
      pos = at >= first && at < last - 0.005 ? at : first;
    const ctx = getPlaybackContext();
    if (!ctx) return;
    void ctx.resume().catch(() => {});
    const node = (segment.current = ctx.createBufferSource()),
      g = (out.current = ctx.createGain());
    node.buffer = decoded.buffer;
    node.connect(g);
    g.gain.value = gain / 100;
    g.connect(getPlaybackBus(ctx));
    const began = ctx.currentTime;
    node.loop = type === "clip" && looping;
    node.loopStart = first;
    node.loopEnd = last;
    node.onended = () => {
      cancelAnimationFrame(frame.current);
      play("");
      seek(first);
      node.disconnect();
      g.disconnect();
      segment.current = null;
    };
    if (node.loop) node.start(0, pos);
    else node.start(0, pos, last - pos);
    play(type);
    function draw() {
      const t = node.context.currentTime - began + pos;
      seek(node.loop ? first + ((t - first) % (last - first)) : Math.min(last, t));
      frame.current = requestAnimationFrame(draw);
    }
    draw();
  }
  function toggle(type: Mode) {
    if (mode === type) stop();
    else startPlay(type, mode && mode !== type ? undefined : head);
  }
  function jump(t: number) {
    seek(t);
    if (mode) startPlay(mode === "clip" && (t < start || t > end) ? "all" : mode, t);
  }
  function moveStart(at: number, l = len) {
    const s = clamp(at, 0, d - l);
    update([s, s + l]);
    seek(s);
  }
  function change(which: Handle, t: number, s = start, b = end) {
    if (which === "start") {
      const v = clamp(t, Math.max(viewport, b - MAX), b - min);
      update([v, b]);
      seek(v);
    } else if (which === "end") {
      const v = clamp(t, s + min, Math.min(d, s + MAX, viewport + span));
      update([s, v]);
      seek(s);
    } else moveStart(clamp(t, viewport, viewport + span - (b - s)), b - s);
  }
  function pointer(ev: React.PointerEvent<HTMLElement>, which: Handle | "seek") {
    if (ev.button !== 0 || (d <= min && which !== "seek")) return;
    ev.preventDefault();
    ev.stopPropagation();
    const box = line.current!.getBoundingClientRect(),
      at = viewport + ((ev.clientX - box.left) * span) / box.width;
    if (which === "seek") {
      jump(clamp(at, 0, d));
      return;
    }
    stop();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    drag.current = { which, start, end, x: ev.clientX, w: box.width, at, moved: false };
  }
  function move(ev: React.PointerEvent<HTMLElement>) {
    const k = drag.current;
    if (!k || !ev.currentTarget.hasPointerCapture(ev.pointerId)) return;
    if (!k.moved && Math.abs(ev.clientX - k.x) < 2) return;
    k.moved = true;
    change(
      k.which,
      (k.which === "end" ? k.end : k.start) + ((ev.clientX - k.x) * span) / k.w,
      k.start,
      k.end,
    );
  }
  function handle(which: Handle, label: string, at: number): React.HTMLAttributes<HTMLElement> {
    return {
      tabIndex: 0,
      role: "slider",
      "aria-label": label,
      "aria-valuemin":
        which === "end" ? start + min : which === "start" ? Math.max(viewport, end - MAX) : viewport,
      "aria-valuemax":
        which === "start"
          ? end - min
          : which === "end"
            ? Math.min(viewport + span, start + MAX)
            : viewport + span - len,
      "aria-valuenow": at,
      "aria-valuetext": stamp(at),
      onPointerDown: (ev) => pointer(ev, which),
      onPointerMove: move,
      onPointerUp: () => {
        if (drag.current?.which === "window" && !drag.current.moved)
          seek(clamp(drag.current.at, start, end));
        drag.current = null;
      },
      onPointerCancel: () => (drag.current = null),
      onKeyDown: (ev) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) return;
        ev.preventDefault();
        ev.stopPropagation();
        stop();
        change(
          which,
          ev.key === "Home"
            ? 0
            : ev.key === "End"
              ? d
              : at + (ev.key === "ArrowRight" ? 1 : -1) * (ev.shiftKey ? 0.1 : 0.01),
        );
      },
    };
  }
  function zoomTo(z: number) {
    if (d / z < len) return;
    setZoom(z);
    pan(clamp((start + end) / 2 - d / (2 * z), 0, d - d / z));
  }
  return (
    <section className="audioPanel">
      <div className="fileInfo">
        <span>
          <AudioLines />
        </span>
        <div>
          <h2 title={file.name}>{file.name}</h2>
          <small>
            {stamp(d)} · {decoded.buffer.sampleRate / 1000} kHz ·{" "}
            {decoded.buffer.numberOfChannels === 1 ? "Mono" : "Stereo"}
          </small>
        </div>
        <div className="grow" />
        <div className="zooms">
          <button type="button" aria-label="Replace file" onClick={replace}>
            <Upload />
          </button>
          {[...new Set([1, 4, 10, ...(d > 70 ? [Math.min(128, Math.ceil(d / 28))] : [])])]
            .sort((a, b) => a - b)
            .map((z) => (
              <button
                type="button"
                key={z}
                disabled={d / z < len}
                title={d / z < len ? "Shorten the selection to zoom further" : undefined}
                aria-pressed={z === zoom}
                onClick={() => zoomTo(z)}
              >
                {z === 1 ? "Full" : z + "×"}
              </button>
            ))}
        </div>
      </div>
      <div className="editorWave">
        <div className="ruler">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{stamp(viewport + (span * i) / 6, span < 8)}</span>
          ))}
        </div>
        <div className="waveform" ref={line} onPointerDown={(ev) => pointer(ev, "seek")}>
          <Peaks peaks={decoded.peaks} left={viewport / d} span={span / d} from={start / d} to={end / d} />
          <div
            className="chosenAudio"
            style={{ left: pct(start), width: (len / span) * 100 + "%" }}
            {...handle("window", "Crop selection window", start)}
          >
            <span className="grip leftGrip" {...handle("start", "Crop start handle", start)} />
            <span className="grip rightGrip" {...handle("end", "Crop end handle", end)} />
          </div>
          {head >= viewport && head <= viewport + span && (
            <i className="needle" style={{ left: pct(head) }} />
          )}
        </div>
        <div
          className="waveMap"
          title="Move selection along the full track"
          onPointerDown={(ev) => {
            ev.currentTarget.setPointerCapture(ev.pointerId);
            overview(ev);
          }}
          onPointerMove={(ev) => {
            if (ev.currentTarget.hasPointerCapture(ev.pointerId)) overview(ev);
          }}
        >
          <Peaks peaks={decoded.peaks} left={0} span={1} from={start / d} to={end / d} mini />
          <div style={{ left: (viewport / d) * 100 + "%", width: (span / d) * 100 + "%" }} />
          <b style={{ left: (start / d) * 100 + "%", width: (len / d) * 100 + "%" }} />
          <i style={{ left: (head / d) * 100 + "%" }} />
        </div>
      </div>
      <div className="timeInfo">
        <span>
          In <b>{stamp(start)}</b>
        </span>
        <strong>
          {len.toFixed(2)} s <small>/ {MAX} s</small>
        </strong>
        <span>
          Out <b>{stamp(end)}</b>
        </span>
      </div>
      <div className="editTransport">
        <button
          type="button"
          className="roundPlay"
          aria-label={mode === "all" ? "Pause track" : "Play track"}
          onClick={() => toggle("all")}
        >
          {mode === "all" ? <Pause /> : <Play />}
        </button>
        <b>{stamp(head)}</b>
        <button
          type="button"
          className="icon"
          aria-label="Reset selection"
          title="Reset selection"
          onClick={() => {
            stop();
            moveStart(0, Math.min(MAX, d));
            setZoom(1);
            pan(0);
          }}
        >
          <RotateCcw />
        </button>
        <div className="grow" />
        <button
          type="button"
          className={"icon " + (loop ? "active" : "")}
          aria-label="Loop selection"
          aria-pressed={loop}
          onClick={() => {
            repeat(!loop);
            if (mode === "clip") startPlay("clip", head, !loop);
          }}
        >
          <Repeat2 />
        </button>
        <button type="button" className="playSlice" onClick={() => toggle("clip")}>
          {mode === "clip" ? <Pause /> : <Play />}
          {mode === "clip" ? "Pause" : "Play selection"}
        </button>
      </div>
    </section>
  );
  function overview(ev: React.PointerEvent<HTMLDivElement>) {
    stop();
    const rect = ev.currentTarget.getBoundingClientRect(),
      t = clamp((ev.clientX - rect.left) / rect.width, 0, 1) * d;
    moveStart(t - len / 2);
    pan(clamp(t - span / 2, 0, d - span));
  }
}
