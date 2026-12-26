// Event ids are stable preference keys. A null default means a new, opt-in cue.
export const soundGroups = {
  Voice: [
    ["join", "Join voice", "join"], ["leave", "Leave voice", "leave"],
    ["peer-join", "Someone joins", "join"], ["peer-leave", "Someone leaves", "leave"],
    ["mute", "Mute mic", "mute"], ["unmute", "Unmute mic", "unmute"],
    ["deafen", "Deafen", "deafen"], ["undeafen", "Undeafen", "unmute"],
  ],
  Chat: [
    ["notification", "New message", "notification"], ["message-sent", "Message sent", "message-sent"],
    ["poke", "Poke", "poke"], ["copy", "Copy", "message-sent"],
  ],
  Alerts: [
    ["success", "Success", "notification"], ["info", "Info", "notification"],
    ["warning", "Warning", "notification"], ["error", "Error", "notification"],
  ],
  Calls: [
    ["incoming", "Incoming call", "call-ringtone"], ["outgoing", "Outgoing call", "call-ringtone"],
    ["declined", "Call declined", "leave"],
  ],
  Live: [
    ["stream-start", "Stream starts", "stream-start"], ["stream-stop", "Stream ends", "stream-stop"],
    ["camera-on", "Camera on", "unmute"], ["camera-off", "Camera off", "mute"],
    ["control-request", "Control request", null],
  ],
} as const;
export const events = Object.values(soundGroups).flat();
export type SoundEffectName = (typeof events)[number][0];
export const classicSounds = {
  join: "Join", leave: "Leave", mute: "Mute", unmute: "Unmute", deafen: "Deafen",
  "stream-start": "Go live", "stream-stop": "End live", notification: "Message",
  "message-sent": "Sent", poke: "Poke", "call-ringtone": "Ringtone",
} as const;

// Original short interface effects. Start/end Hz, duration in ms, attack, overtone, air.
export const studioSounds = {
  Pebble: [510, 278, 155, 5, .14, .018],
  Drift: [340, 580, 295, 28, .06, .006],
  Pearl: [890, 832, 325, 8, .1, 0],
  Bloom: [405, 520, 370, 42, .15, .012],
  Velvet: [316, 241, 250, 18, .22, .014],
  Ripple: [725, 368, 224, 7, .12, 0],
  Glass: [1180, 1135, 380, 9, .08, 0],
  Dew: [540, 910, 182, 5, .1, 0],
  Felt: [270, 158, 103, 3, .3, .07],
  Air: [590, 284, 330, 44, .07, .27],
  Halo: [615, 604, 480, 18, .19, 0],
  Lift: [226, 476, 280, 14, .2, .02],
  Tide: [485, 232, 362, 35, .1, .07],
  Snap: [855, 410, 90, 3, .12, .11],
  Drop: [950, 275, 190, 4, .18, .012],
  Hush: [248, 210, 355, 28, .1, .18],
} as const;
export type StudioSound = keyof typeof studioSounds;
export type SoundId = keyof typeof classicSounds | StudioSound | `local:${string}`;
export type SoundChoices = Partial<Record<SoundEffectName, { sound: SoundId; muted: boolean }>>;

export function validSound(id: unknown): id is SoundId {
  return typeof id === "string" && (Object.hasOwn(classicSounds, id) ||
    Object.hasOwn(studioSounds, id) || /^local:[0-9a-f-]{36}$/.test(id));
}

export function selection(name: SoundEffectName, choices: SoundChoices): { sound: SoundId; muted: boolean } {
  const def = events.find(event => event[0] === name)?.[2];
  const item = choices[name];
  return item && validSound(item.sound)
    ? { sound: item.sound, muted: item.muted === true }
    : { sound: def ?? "Pebble", muted: !def };
}

// Synthesized on demand at 16 kHz, short amplitude ramps at both ends avoid clicks.
export function renderCue(id: StudioSound) {
  const [start, end, ms, attack, overtone, air] = studioSounds[id];
  const pcm = new Float32Array(16 * ms);
  let phase = 0, noise = 0, seed = 13;
  for (let i = 0; i < pcm.length; i++) {
    const t = i / pcm.length;
    const envelope = Math.min(1, i / (attack * 16)) * (1 - t) ** 2.5;
    phase += Math.PI / 8000 * (end + (start - end) * (1 - t) ** 3);
    seed = (seed * 16807) % 2147483647;
    noise = .72 * noise + .28 * (seed / 1073741824 - 1);
    pcm[i] = envelope * .32 * (Math.sin(phase) + overtone * Math.sin(phase * 2.013) + air * noise);
  }
  return pcm;
}
