export const device = (id) => (id && id !== "System Default" ? { ideal: id } : undefined);
export const micOptions = (p, raw = false) => ({
  deviceId: device(p.microphone),
  noiseSuppression: !raw && p.engine !== "off",
  echoCancellation: !raw && !!p.echoCancellation,
  autoGainControl: !raw && !!p.autoGainControl,
});
export function audioChain(ctx, stream) {
  let source = ctx.createMediaStreamSource(stream);
  const gain = ctx.createGain(),
    filter = ctx.createBiquadFilter(),
    tone = ctx.createBiquadFilter(),
    limiter = ctx.createDynamicsCompressor();
  filter.type = "highpass";
  tone.type = "peaking";
  tone.Q.value = 0.7;
  source.connect(filter).connect(tone).connect(gain).connect(limiter);
  function update(p, raw = false) {
    const enabled = !raw && p.engine !== "off",
      warm = p.voiceTone === "warm";
    const set = (param, v) => param.setTargetAtTime(v, ctx.currentTime, 0.015);
    set(filter.frequency, enabled ? Number(p.highPassHz) || 0 : 0);
    set(tone.frequency, warm ? 220 : p.voiceTone === "crisp" ? 4400 : 2500);
    set(tone.gain, enabled && p.voiceTone !== "natural" ? 3 : 0);
    set(gain.gain, raw ? 1 : (p.inputGainPct ?? 100) / 100);
    set(limiter.threshold, -15);
    set(limiter.ratio, enabled && p.compressor ? 3 : 1);
  }
  function switchInput(stream) {
    const next = ctx.createMediaStreamSource(stream);
    next.connect(filter);
    source.disconnect();
    source = next;
  }
  return { node: limiter, update, switchInput };
}
