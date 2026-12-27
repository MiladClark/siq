import { useEffect, useRef, useState, useMemo } from "react";
import { createNoiseProcessor, InputGainTrackProcessor } from "@siq/shared/lib/noise-processor";
import { useLink, Feed } from "./Local";
import { useScenes, useSceneAudio } from "./Streams";
// Same processor and device constraints as the shared web mic test.
async function micFactory(input, cfg, notify) {
  const context = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
  let processor,
    closed = false;
  const disposeMic = () => {
    if (closed) return;
    closed = true;
    input.getTracks().forEach((t) => t.stop());
    processor?.processedTrack?.stop();
    processor?.destroy().catch(() => {});
    context.close().catch(() => {});
  };
  try {
    const result = await createNoiseProcessor(cfg.noiseMode, {
      isLiveKitCloud: false,
      siqConfig: cfg.siqDsp,
      inputGainPct: cfg.inputGainPct,
    });
    if (result.notice) notify(result.notice);
    processor = result.processor || new InputGainTrackProcessor(cfg.inputGainPct);
    await processor.init({ kind: "audio", track: input.getAudioTracks()[0], audioContext: context });
    await context.resume();
    return Object.assign(new MediaStream([processor.processedTrack]), {
      input,
      disposeMic,
      sourceKey: micFactory.key(cfg),
      configure(p) {
        processor.updateSiqConfig?.(p.siqDsp);
        processor.setInputGainPct?.(p.inputGainPct);
      },
    });
  } catch (e) {
    disposeMic();
    throw e;
  }
}
micFactory.options = (p) => ({
  deviceId: p.microphone ? { exact: p.microphone } : undefined,
  noiseSuppression: p.noiseMode === "standard",
  autoGainControl: p.autoGainControl,
  echoCancellation: p.echoCancellation,
  channelCount: 1,
});
micFactory.key = (p) => JSON.stringify([p.microphone, p.noiseMode, p.autoGainControl, p.echoCancellation]);
const noop = async () => {};
const tracks = new Map(),
  listeners = new Set(),
  speaking = new Set();
function VoiceMeter({ id, local = false, stream }) {
  useEffect(() => {
    if (!stream?.getAudioTracks().length || !id) return;
    const ctx = new AudioContext({ sampleRate: 48000 });
    const analyser = ctx.createAnalyser(),
      src = ctx.createMediaStreamSource(stream);
    analyser.fftSize = 512;
    src.connect(analyser);
    const frame = new Float32Array(512),
      s = STUDIO_SPEECH;
    const open = local ? s.LOCAL_SPEAK_OPEN_RMS : s.REMOTE_SPEAK_OPEN_RMS;
    const close = local ? s.LOCAL_SPEAK_CLOSE_RMS : s.REMOTE_SPEAK_CLOSE_RMS;
    let count = 0,
      last = 0;
    function report(on) {
      if (speaking.has(id) === on) return;
      if (on) speaking.add(id);
      else speaking.delete(id);
      handlers?.onSpeakers([...speaking]);
    }
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(frame);
      let energy = 0;
      for (let i = 32; i < 512; i++) energy += frame[i] * frame[i];
      const rms = Math.sqrt(energy / 480),
        now = performance.now();
      if (speaking.has(id)) {
        if (rms >= close) last = now;
        else if (now - last > s.SPEAK_HOLD_MS) {
          count = 0;
          report(false);
        }
      } else {
        count = rms >= open ? count + 1 : 0;
        if (rms >= open * 3 || count >= s.SPEAK_ONSET_FRAMES) {
          last = now;
          report(true);
        }
      }
    }, 10);
    return () => {
      clearInterval(timer);
      report(false);
      src.disconnect();
      ctx.close();
    };
  }, [id, local, stream]);
  return null;
}
let session = null,
  engine = {},
  handlers = null,
  link,
  rooms = {},
  target = null,
  level = {},
  epoch = 0;
function update(patch = {}) {
  engine = { ...engine, ...patch };
  listeners.forEach((f) => f(engine));
}
function video(key, stream) {
  const t = stream?.getVideoTracks()[0];
  if (!t) {
    tracks.delete(key);
    return null;
  }
  if (tracks.get(key)?.mediaStreamTrack === t) return key;
  const attached = new Set();
  tracks.set(key, {
    kind: "video",
    sid: t.id,
    mediaStreamTrack: t,
    attach(el = document.createElement("video")) {
      el.srcObject = new MediaStream([t]);
      el.muted = true;
      el.playsInline = true;
      attached.add(el);
      el.play().catch(() => {});
      return el;
    },
    detach(el) {
      const all = el ? [el] : [...attached];
      for (const v of all) {
        if (v.srcObject?.getVideoTracks()[0] === t) v.srcObject = null;
        attached.delete(v);
      }
      return all;
    },
  });
  return key;
}
async function syncRooms() {
  const before = performance.now(),
    current = session;
  const next = await (await fetch("/studio/rooms")).json();
  if (current && session === current) {
    const peer = link?.peers.find((x) => x.pc.connectionState === "connected");
    let pingMs = performance.now() - before,
      hasIcePing = false,
      transport = "HTTP",
      lost = 0,
      total = 0;
    if (peer) {
      const stats = await peer.pc.getStats();
      stats.forEach((r) => {
        if (
          r.type === "candidate-pair" &&
          r.nominated &&
          r.state === "succeeded" &&
          r.currentRoundTripTime != null
        ) {
          pingMs = r.currentRoundTripTime * 1000;
          hasIcePing = true;
          transport = stats.get(r.localCandidateId)?.protocol?.toUpperCase() || "WebRTC";
        }
        if (r.type === "inbound-rtp") {
          lost += Math.max(0, r.packetsLost || 0);
          total += r.packetsReceived || 0;
        }
      });
    }
    if (session === current)
      handlers?.onStats({
        pingMs: Math.round(pingMs),
        hasIcePing,
        transport,
        packetLossPct: total + lost ? (100 * lost) / (total + lost) : null,
      });
  }
  if (JSON.stringify(next) !== JSON.stringify(rooms)) {
    rooms = next;
    update();
  }
}
function participant(u, local = false) {
  return {
    identity: u.identity,
    name: u.name,
    metadata: JSON.stringify(u),
    attributes: {},
    isLocal: local,
    isSpeaking: speaking.has(u.identity),
    isMuted: !!u.isMuted,
    isDeafened: !!u.isDeafened,
    isCameraOn: !!u.isCameraOn,
    isScreenSharing: !!u.isScreenSharing,
    hasMicAudio: false,
    hasScreenAudio: false,
    cameraTrackKey: null,
    screenTrackKey: null,
  };
}
function snapshot(scenes) {
  if (!session || !handlers || !link) return;
  const { roomName, user } = session;
  const own = participant(
    {
      ...user,
      identity: user.userId,
      name: user.displayName,
      isMuted: engine.muted,
      isDeafened: engine.deaf,
      isCameraOn: !!link.camera,
      isScreenSharing: !!link.screen,
    },
    true,
  );
  own.cameraTrackKey = video("camera", link.camera);
  own.screenTrackKey = video("local:screen", link.screen);
  const sample = (rooms[roomName] || [])
    .filter((u) => u.identity !== own.identity)
    .map((u) => {
      const p = participant(u);
      p.hasScreenAudio = target === u.identity && !!(p.isScreenSharing && sceneId(u));
      p.screenTrackKey = video(u.identity, target === u.identity && p.isScreenSharing ? scenes[sceneId(u)] : null);
      return p;
    });
  const peers = link.peers.map((peer) => ({
    ...participant({
      identity: peer.id,
      name: peer.name,
      isScreenSharing: peer.sharing,
      isCameraOn: !!peer.tracks.camera,
    }),
    isMuted: !!peer.muted,
    hasMicAudio: !!peer.tracks.mic,
    hasScreenAudio: target === peer.id && !!peer.tracks.screen?.getAudioTracks().length,
    attributes: { watchingStream: peer.view },
    screenTrackKey: video(peer.id, target === peer.id ? peer.tracks.screen : null),
    cameraTrackKey: video(peer.id + "-cam", peer.tracks.camera),
  }));
  handlers.onSnapshot({
    connectionState: "connected",
    participants: [own, ...sample, ...peers],
    isMuted: own.isMuted,
    isDeafened: own.isDeafened,
    isCameraOn: own.isCameraOn,
    isScreenSharing: own.isScreenSharing,
  });
}
const sceneId = (u) => ({ aria: 1, kian: 2, mochi: 3 })[u?.username];
export function Transport() {
  const [s, set] = useState(engine);
  useEffect(() => {
    listeners.add(set);
    return () => listeners.delete(set);
  }, []);
  const cfg = {
    ...s,
    ...s.siqDsp,
    micFactory,
    engine: s.noiseMode,
    microphone: s.audioInputId,
    camera: s.videoInputId,
  };
  const room = session?.roomName,
    who = target;
  const scene = sceneId(rooms[room]?.find((u) => u.identity === who && u.isScreenSharing));
  const scenes = useScenes(scene, matchMedia("(prefers-reduced-motion: reduce)").matches);
  const l = useLink(
    room,
    session?.user?.displayName,
    s.muted || s.deaf,
    (t) => handlers?.onNotice(t),
    (packet) => {
      if (packet.id === link.me || packet.key !== "native:" + room) return;
      if (packet.msg.pcm) {
        if (!engine.deaf)
          playPcm(packet.msg.pcm, (packet.msg.gain * (engine.outputVolumePct ?? 100)) / 100);
      } else {
        try {
          const data = JSON.parse(packet.msg);
          if (data.type === "siq-reaction") data.sender = packet.id;
          handlers?.onData(JSON.stringify(data));
        } catch { /* Ignore non-JSON packets. */ }
      }
    },
    cfg,
  );
  link = l;
  const latest = useRef();
  latest.current = { transport: l, muted: s.muted || s.deaf };
  useEffect(() => {
    if (!room || !session) return;
    const active = session;
    const { transport, muted } = latest.current;
    if (!muted && !transport.mic)
      void transport.capture("mic").then((stream) => {
        if (session === active && !stream && !link.mic) update({ muted: true });
      });
  }, [room]);
  useEffect(() => {
    if (!room) return;
    const t = setInterval(() => syncRooms().catch(() => {}), 1500);
    return () => clearInterval(t);
  }, [room]);
  useEffect(() => snapshot(scenes), [room, s, l.peers, l.camera, l.screen, l.mic, scenes]);
  useEffect(() => {
    latest.current.transport.watchStream(who);
  }, [room, who]);
  const sceneAudio = useSceneAudio(target && scene && scenes[scene] ? scene : null);
  const audio = l.peers.find((x) => x.id === target)?.tracks.screen;
  const audioTrackCount = audio?.getAudioTracks().length;
  const output = useMemo(
    () => (audioTrackCount ? new MediaStream(audio.getAudioTracks()) : null),
    [audio, audioTrackCount],
  );
  return (
    <>
      {room && <VoiceMeter id={session.user.userId} local stream={!s.muted && !s.deaf ? l.mic : null} />}
      {l.peers.map((p) => (
        <VoiceMeter key={"mic-" + p.id} id={p.id} stream={p.muted ? null : p.tracks.mic} />
      ))}
      {l.peers.map((p) => (
        <Feed
          key={p.id}
          stream={p.tracks.mic}
          muted={s.deaf}
          level={((s.outputVolumePct ?? 100) / 100) * (level[p.id] ?? 1)}
          output={s.audioOutputId}
        />
      ))}
      {(output || sceneAudio) && (
        <Feed
          key={target}
          stream={output || sceneAudio}
          muted={s.deaf}
          level={((s.outputVolumePct ?? 100) / 100) * (level[target + ":screen"] ?? 1)}
          output={s.audioOutputId}
        />
      )}
    </>
  );
}
function playPcm(bytes, gain) {
  const ctx = new AudioContext(),
    samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  if (ctx.setSinkId) ctx.setSinkId(engine.audioOutputId || "").catch(() => {});
  const buf = ctx.createBuffer(1, samples.length, 24000);
  buf.copyToChannel(
    Float32Array.from(samples, (v) => (gain * v) / 32768),
    0,
  );
  const source = ctx.createBufferSource();
  source.buffer = buf;
  source.connect(ctx.destination);
  source.onended = () => ctx.close();
  source.start();
}
async function camera(on, id) {
  if (!on) link.drop("camera");
  else if (!link.camera)
    return !!(await link.capture("camera", false, { camera: id || engine.videoInputId }));
  return true;
}
const nativeEngine = {
  async subscribeEvents(h) {
    handlers = h;
    return () => {
      handlers = null;
    };
  },
  async enumerateDevices() {
    return Array.from(await navigator.mediaDevices.enumerateDevices());
  },
  async joinRoom(p) {
    const n = ++epoch,
      start = performance.now();
    await syncRooms();
    if (n !== epoch) throw Error("Room changed");
    const user = JSON.parse(p.token);
    target = null;
    level = p.userVolumes || {};
    session = { roomName: user.roomName, user };
    update({ ...p, muted: p.startMuted, deaf: p.deafened });
    snapshot({});
    if (p.startWithVideo && n === epoch) await camera(true, p.videoInputId);
    return { connectMs: performance.now() - start };
  },
  async leaveRoom() {
    epoch++;
    session = null;
    speaking.clear();
    target = null;
    tracks.clear();
    link?.watchStream(null);
    for (const key of ["mic", "camera", "screen"]) link?.drop(key);
    update();
    handlers?.onSnapshot({ connectionState: "disconnected", participants: [] });
  },
  async setMicMuted(muted) {
    if (!session) return;
    update({ muted });
    if (!muted && !link.mic) {
      const active = session;
      void link.capture("mic").then((stream) => {
        if (session === active && !stream && !link.mic) update({ muted: true });
      });
    }
  },
  async setDeafened(deaf) {
    update({ deaf });
  },
  async setAudioInput(audioInputId) {
    update({ audioInputId });
    return true;
  },
  async setAudioOutput(audioOutputId) {
    update({ audioOutputId });
    return true;
  },
  async setVideoInput(videoInputId) {
    if (link.camera && !(await link.capture("camera", false, { camera: videoInputId }, true))) return false;
    update({ videoInputId });
    return true;
  },
  async updateAudioConfig(cfg) {
    update(cfg);
  },
  async setUserVolumes(volumes, outputVolumePct) {
    level = volumes;
    update({ outputVolumePct });
  },
  async setWatchTargets(id) {
    if (id === target) return;
    target = id;
    update();
  },
  async listScreenSources() {
    const source = (kind, title, handle) => ({
      id: handle,
      kind,
      title,
      handle,
      subtitle: "Local device",
      width: screen.width,
      height: screen.height,
      thumbnailDataUrl: null,
      isPrimary: kind === "monitor",
    });
    return {
      monitors: [source("monitor", "Choose display", "display")],
      windows: [source("window", "Choose window", "window")],
      supportsPerAppAudio: false,
      supportsBorderlessCapture: false,
    };
  },
  async startScreenShare(cfg, src) {
    return !!(await link.capture("screen", false, {
      ...cfg,
      source: src.sourceKind === "monitor" ? "Entire screen" : "A window",
      audioSource: src.audioMode === "system" ? "All desktop" : "App audio only",
    }));
  },
  async stopScreenShare() {
    link.drop("screen");
  },
  setCameraEnabled: camera,
  getVideoTrack: (key) => tracks.get(key) || null,
  releaseAllVideoTracks: () => tracks.clear(),
  async publishData(payload) {
    link.sendChat("native:" + session?.roomName, payload);
  },
  async playSoundboardPcm16(pcm, gain) {
    link.sendChat("native:" + session?.roomName, { pcm, gain });
  },
};
export const voiceControls = { nativeEngine, syncState: noop, subscribe: async () => () => {} };
