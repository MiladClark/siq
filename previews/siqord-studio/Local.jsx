import { device, micOptions, audioChain } from "./Voice";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
const me = crypto.randomUUID();
const stop = (s) => {
  if (!s) return;
  s.getTracks().forEach((t) => t.stop());
  if (s.disposeMic) {
    s.disposeMic();
    return;
  }
  if (s.input) {
    s.input.getTracks().forEach((t) => t.stop());
    s.ctx.close();
    s.input = null;
  }
};

function constraints(p) {
  const h = parseInt(p.resolution);
  return {
    frameRate: { ideal: +p.fps, max: +p.fps },
    ...(h
      ? {
          height: { ideal: h, max: h },
          width: { ideal: Math.round((h * 16) / 9), max: Math.round((h * 16) / 9) },
        }
      : {}),
  };
}
async function sampleScreen(p) {
  const image = new Image(),
    torii = p.sourceImage !== "Valley";
  image.src = torii ? "art.png" : "ronin.png";
  await image.decode();
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d");
  canvas.width = 1280;
  canvas.height = 720;
  const scale = Math.max(((torii ? 2.01 : 1) * 1280) / image.width, 720 / image.height);
  const w = image.width * scale,
    h = image.height * scale;
  function draw() {
    ctx.drawImage(image, (1280 - w) * (torii ? 1 : 0.5), (720 - h) * (torii ? 0.87 : 0.5), w, h);
    ctx.fillStyle = "#111119bf";
    ctx.fillRect(30, 518, 320, 48);
    ctx.font = "500 22px system-ui";
    ctx.fillStyle = "#fff";
    ctx.fillText("SIQ   /   Sample    " + new Date().toLocaleTimeString("en-GB"), 47, 550);
  }
  draw();
  const stream = canvas.captureStream(5);
  const timer = setInterval(() => {
    if (!stream.active) {
      clearInterval(timer);
      return;
    }
    draw();
  }, 200);
  stream.sample = true;
  stream.redraw = draw;
  return stream;
}
async function tune(sender, p) {
  try {
    const args = sender.getParameters();
    if (!args.encodings?.length) return;
    args.encodings[0].maxBitrate = p.bitrateMbps * 1e6;
    args.encodings[0].maxFramerate = +p.fps;
    await sender.setParameters(args);
  } catch {}
}
export function useLink(room, name, mute, notify, receive, settings) {
  const [peers, set] = useState([]),
    [devices, change] = useState({}),
    [status, statusSet] = useState("Ready");
  const current = useRef({}),
    port = useRef();
  current.current = { name, receive, devices, room, settings, mute, notify, capture };
  const viewing = useRef(null);
  const send = (message) =>
    port.current?.postMessage({
      ...message,
      view: viewing.current,
      muted: current.current.mute,
      sharing: !!current.current.devices.screen,
      from: me,
      name: current.current.name,
    });

  const requests = useRef({});
  function drop(key) {
    requests.current[key] = null;
    stop(current.current.devices[key]);
    change((d) => (d[key] ? { ...d, [key]: null } : d));
  }
  async function apply(settings = current.current.settings) {
    const stream = devices.screen;
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    track.contentHint = settings.mode;
    if (!stream.sample)
      try {
        await track.applyConstraints(constraints(settings));
      } catch {
        notify("Capture limits depend on the selected source");
      }
    for (const peer of peers)
      for (const sender of peer.pc.getSenders()) if (sender.track === track) await tune(sender, settings);
  }
  async function capture(key, sample = false, settings = current.current.settings, replace = false) {
    if (!replace && devices[key] && key !== "screen") {
      drop(key);
      return;
    }
    const request = (requests.current[key] = Symbol());
    let stream;
    try {
      if (key === "screen") {
        const all = settings.source === "Entire screen" || settings.audioSource?.startsWith("All");
        stream = sample
          ? await sampleScreen(settings)
          : await navigator.mediaDevices.getDisplayMedia({
              video: {
                displaySurface: settings.source === "A window" ? "window" : "monitor",
                frameRate: { ideal: +settings.fps },
              },
              audio: settings.shareAudio
                ? { suppressLocalAudioPlayback: false, restrictOwnAudio: true }
                : false,
              systemAudio: all ? "include" : "exclude",
              windowAudio: all ? "system" : "window",
              surfaceSwitching: "include",
            });
        const track = stream.getVideoTracks()[0];
        track.contentHint = settings.mode;
        if (!sample)
          try {
            await track.applyConstraints(constraints(settings));
          } catch {
            notify("Using native source size");
          }
      } else
        stream = await navigator.mediaDevices.getUserMedia(
          key === "mic"
            ? { audio: settings.micFactory ? settings.micFactory.options(settings) : micOptions(settings) }
            : { video: { deviceId: device(settings.camera) } },
        );
      if (requests.current[key] !== request || (key === "screen" && room !== current.current.room)) {
        stop(stream);
        return;
      }
      const track = stream.getTracks().find((t) => t.kind === (key === "mic" ? "audio" : "video"));
      if (track.readyState === "ended") {
        stop(stream);
        return;
      }
      if (key === "mic" && settings.micFactory) {
        stream = await settings.micFactory(stream, settings, notify);
        if (requests.current[key] !== request || room !== current.current.room) {
          stop(stream);
          return;
        }
        stream.getAudioTracks()[0].enabled = !current.current.mute;
      } else if (key === "mic") {
        const ctx = new AudioContext(),
          chain = audioChain(ctx, stream),
          output = ctx.createMediaStreamDestination();
        chain.update(settings);
        chain.node.connect(output);
        const input = stream;
        stream = output.stream;
        Object.assign(stream, { input, ctx, chain, selected: settings.microphone });
        stream.getAudioTracks()[0].enabled = !mute;
        await ctx.resume();
        if (requests.current[key] !== request || !current.current.room) {
          stop(stream);
          return;
        }
      }
      if (key === "screen" || replace) stop(devices[key]);
      track.onended = () => {
        if (current.current.devices[key] === stream) {
          stop(stream);
          change((d) => ({ ...d, [key]: null }));
        }
      };
      change((d) => ({ ...d, [key]: stream }));
      return stream;
    } catch (err) {
      stop(stream);
      notify(
        err.name === "NotAllowedError"
          ? "Device access cancelled"
          : key === "screen"
            ? "Screen capture unavailable in this browser"
            : "Device unavailable in this browser",
      );
    }
  }
  useEffect(() => {
    const options = micOptions({
      engine: settings.engine,
      echoCancellation: settings.echoCancellation,
      autoGainControl: settings.autoGainControl,
      microphone: settings.microphone,
    });
    const mic = devices.mic;
    if (!mic?.input || mic.disposeMic) return;
    const previous = mic.input.getAudioTracks()[0];
    if (mic.selected === settings.microphone) {
      previous
        .applyConstraints(options)
        .catch(() => current.current.notify("Reconnect the microphone to apply changes"));
      return;
    }
    let dead = false;
    navigator.mediaDevices
      .getUserMedia({ audio: options })
      .then((next) => {
        if (dead || !mic.active || current.current.devices.mic !== mic) {
          stop(next);
          return;
        }
        const track = next.getAudioTracks()[0];
        track.enabled = !current.current.mute;
        mic.chain.switchInput(next);
        track.onended = previous.onended;
        previous.onended = null;
        stop(mic.input);
        mic.input = next;
        mic.selected = settings.microphone;
      })
      .catch(() => {
        if (!dead) current.current.notify("Could not switch input. Previous microphone retained.");
      });
    return () => {
      dead = true;
    };
  }, [
    devices.mic,
    settings.engine,
    settings.echoCancellation,
    settings.autoGainControl,
    settings.microphone,
  ]);
  // Only device or DSP changes should restart capture, not each transport render.
  useEffect(() => {
    const { settings, capture } = current.current;
    const mic = devices.mic;
    if (!mic?.disposeMic) return;
    if (mic.sourceKey !== settings.micFactory.key(settings)) {
      void capture("mic", false, settings, true);
      return () => {
        requests.current.mic = null;
      };
    }
    mic.configure(settings);
  }, [
    devices.mic,
    settings.microphone,
    settings.noiseMode,
    settings.autoGainControl,
    settings.echoCancellation,
    settings.inputGainPct,
    settings.siqDsp,
  ]);
  useEffect(() => {
    if (!devices.mic?.disposeMic) devices.mic?.chain.update({
      inputGainPct: settings.inputGainPct,
      voiceTone: settings.voiceTone,
      highPassHz: settings.highPassHz,
      compressor: settings.compressor,
      engine: settings.engine,
    });
  }, [
    devices.mic,
    settings.inputGainPct,
    settings.voiceTone,
    settings.highPassHz,
    settings.compressor,
    settings.engine,
  ]);
  useEffect(() => {
    for (const s of [devices.mic, devices.mic?.input])
      s?.getAudioTracks().forEach((t) => (t.enabled = !mute));
  }, [devices, mute]);
  useEffect(() => {
    if (!room) {
      Object.values(current.current.devices).forEach(stop);
      requests.current = {};
      change({});
    }
  }, [room]);
  useEffect(() => {
    const bus = new BroadcastChannel("siq-studio-chat");
    bus.onmessage = ({ data }) => current.current.receive(data);
    return () => {
      bus.close();
      Object.values(current.current.devices).forEach(stop);
    };
  }, []);
  useEffect(() => {
    set([]);
    statusSet(room ? "Local session" : "Offline");
    if (!room) return;
    const bus = (port.current = new BroadcastChannel("siq-studio-link-" + room)),
      links = new Map();
    const render = () => {
      const v = [...links.values()];
      set(v);
      statusSet(
        v.some((x) => x.pc.connectionState === "connected")
          ? "Connected"
          : v.length
            ? "Connecting…"
            : "Local session",
      );
    };
    function remove(id) {
      const p = links.get(id);
      links.delete(id);
      p?.pc.close();
      render();
    }
    const start = (id, n) => {
      const pc = new RTCPeerConnection({ iceServers: [] }),
        p = { pc, id, name: n, time: Date.now(), tracks: {}, pending: [], screenSenders: [] };
      links.set(id, p);
      const tell = (patch) => send({ to: id, ...patch });
      pc.onicecandidate = (ev) => {
        if (ev.candidate) tell({ ice: ev.candidate.toJSON() });
      };
      pc.onconnectionstatechange = () => {
        if (links.get(id) !== p) return;
        if (pc.connectionState === "connected" && p.screen) tune(p.screen, current.current.settings);
        render();
      };
      pc.ontrack = (ev) => {
        const k = p.kinds?.[ev.streams[0]?.id] || ev.track.kind;
        p.tracks[k] = ev.streams[0];
        render();
      };
      pc.onnegotiationneeded = async () => {
        try {
          p.busy = true;
          await pc.setLocalDescription();
          tell({ description: pc.localDescription.toJSON(), kinds: p.localKinds });
        } catch {
        } finally {
          p.busy = false;
        }
      };
      p.localKinds = {};
      for (const [k, s] of Object.entries(devices))
        if (s) {
          p.localKinds[s.id] = k;
          for (const t of s.getTracks()) {
            if (k !== "screen") {
              pc.addTrack(t, s);
              continue;
            }
            // Negotiate the screen transceivers once. Attach media only on demand.
            const sender = pc.addTransceiver(t.kind, { direction: "sendonly", streams: [s] }).sender;
            p.screenSenders.push({ sender, track: t });
            if (t.kind !== "video") continue;
            p.screen = sender;
            const tx = pc.getTransceivers().find((x) => x.sender === sender);
            const codecs = RTCRtpReceiver.getCapabilities?.("video")?.codecs || [];
            const pref = "video/" + current.current.settings.codec;
            const first = (c) => c.mimeType.toLowerCase() === pref;
            if (codecs.some(first))
              try {
                tx.setCodecPreferences([...codecs.filter(first), ...codecs.filter((c) => !first(c))]);
              } catch {}
          }
        }
      if (me < id) pc.createDataChannel("presence");
      render();
      return p;
    };
    bus.onmessage = async ({ data: d }) => {
      if (d.to && d.to !== me) return;
      const id = d.from;
      if (d.bye) {
        remove(id);
        return;
      }
      let p = links.get(id);
      if (!p) {
        if (!d.hello) return;
        p = start(id, d.name);
        send({ to: id, hello: true });
      }
      p.muted = d.muted;
      p.view = d.view;
      p.sharing = !!d.sharing;
      p.name = d.name;
      p.time = Date.now();
      const watching = p.view === me;
      for (const slot of p.screenSenders) {
        const wanted = watching;
        if (slot.wanted === wanted) continue;
        slot.wanted = wanted;
        slot.sender
          .replaceTrack(wanted ? slot.track : null)
          .then(() => {
            if (wanted && slot.sender === p.screen) {
              devices.screen?.redraw?.();
              tune(slot.sender, current.current.settings);
            }
          })
          .catch(() => {
            if (links.get(id) === p) slot.wanted = undefined;
          });
      }
      const { pc } = p;
      try {
        if (d.description) {
          const conflict = d.description.type === "offer" && (p.busy || pc.signalingState !== "stable");
          if (conflict && me < id) return;
          p.kinds = d.kinds;
          await pc.setRemoteDescription(d.description);
          for (const i of p.pending) await pc.addIceCandidate(i);
          p.pending = [];
          if (d.description.type === "offer") {
            await pc.setLocalDescription();
            send({ to: id, description: pc.localDescription.toJSON(), kinds: p.localKinds });
          }
        } else if (d.ice) {
          if (pc.remoteDescription) await pc.addIceCandidate(d.ice);
          else p.pending.push(d.ice);
        }
      } catch {
        if (pc.connectionState === "failed") statusSet("Connection failed");
      }
      render();
    };
    const bye = () => send({ bye: true });
    window.addEventListener("pagehide", bye);
    send({ hello: true });
    const pulse = setInterval(() => {
      send({ hello: true });
      for (let p of links.values()) if (Date.now() - p.time > 16000) remove(p.id);
    }, 4500);
    return () => {
      clearInterval(pulse);
      window.removeEventListener("pagehide", bye);
      bye();
      bus.close();
      port.current = null;
      for (const p of links.values()) p.pc.close();
      links.clear();
    };
  }, [room, devices]);
  return {
    ...devices,
    watchStream: (id) => {
      viewing.current = id;
      send({});
    },
    peers,
    status,
    drop,
    apply,
    capture,
    sendChat: (key, msg) => {
      const bus = new BroadcastChannel("siq-studio-chat");
      bus.postMessage({ id: me, key, msg, name });
      bus.close();
    },
    me,
  };
}
export function Feed({ stream, output, muted = true, level = 1 }) {
  const ref = useRef(),
    amp = useRef();
  const initialLevel = useRef(level);
  useLayoutEffect(() => { initialLevel.current = level; }, [level]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    el.srcObject = stream;
    if (stream.getVideoTracks().length || !stream.getAudioTracks().length)
      return () => {
        if (document.pictureInPictureElement === el) document.exitPictureInPicture().catch(() => {});
        el.srcObject = null;
      };
    let ctx, pipe;
    try {
      ctx = new AudioContext();
      const gain = ctx.createGain(),
        source = ctx.createMediaStreamSource(stream);
      pipe = ctx.createMediaStreamDestination();
      source.connect(gain).connect(pipe);
      gain.gain.value = initialLevel.current;
      el.srcObject = pipe.stream;
      amp.current = { ctx, gain };
      const resume = () => {
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
      };
      resume();
      window.addEventListener("pointerdown", resume);
      return () => {
        window.removeEventListener("pointerdown", resume);
        amp.current = null;
        el.srcObject = null;
        stop(pipe.stream);
        ctx.close();
      };
    } catch {
      ctx?.close();
      el.srcObject = stream;
      return () => {
        el.srcObject = null;
      };
    }
  }, [stream]);
  useEffect(() => {
    if (!ref.current) return;
    const boost = amp.current;
    if (boost) {
      boost.gain.gain.setTargetAtTime(level, boost.ctx.currentTime, 0.01);
      ref.current.volume = 1;
    } else ref.current.volume = Math.min(1, level);
  }, [stream, level]);
  useEffect(() => {
    const el = ref.current;
    if (el?.setSinkId) el.setSinkId(device(output)?.ideal || "").catch(() => {});
  }, [output, stream]);
  if (!stream) return null;
  return stream.getVideoTracks().length ? (
    <video ref={ref} autoPlay muted={muted} playsInline />
  ) : (
    <audio ref={ref} autoPlay muted={muted} />
  );
}
