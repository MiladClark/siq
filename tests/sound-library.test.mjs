import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { classicSounds, events, renderCue, selection, studioSounds } from "../packages/shared/src/lib/sound-library.ts";

test("existing defaults stay on the original recordings, additional control requests are silent", () => {
  for (const [key,,sound] of events) {
    const choice = selection(key, {});
    if (key === "control-request") assert.equal(choice.muted, true);
    else {
      assert.equal(choice.sound, sound);
      assert.ok(Object.hasOwn(classicSounds, sound));
      assert.ok(existsSync(new URL("../packages/shared/assets/sounds/" + sound + ".wav", import.meta.url)));
      assert.equal(choice.muted, false);
    }
  }
  // Independent baseline so editing the picker cannot silently change existing users' sounds.
  const original = {
    join: "join", leave: "leave", "peer-join": "join", "peer-leave": "leave",
    mute: "mute", unmute: "unmute", deafen: "deafen", undeafen: "unmute",
    "stream-start": "stream-start", "stream-stop": "stream-stop",
    "camera-on": "unmute", "camera-off": "mute",
    notification: "notification", "message-sent": "message-sent", copy: "message-sent", poke: "poke",
    incoming: "call-ringtone", outgoing: "call-ringtone", declined: "leave",
    success: "notification", info: "notification", warning: "notification", error: "notification",
  };
  for (const [event, sound] of Object.entries(original)) {
    assert.deepEqual(selection(event, {}), { sound, muted: false });
  }
});

test("event assignments and mute state are independent and recover from invalid stored values", () => {
  const choices = { join: { sound: "Pearl", muted: true }, mute: { sound: "bad-path" } };
  assert.deepEqual(selection("join", choices), choices.join);
  assert.equal(selection("peer-join", choices).muted, false);
  assert.equal(selection("mute", choices).sound, "mute");
  assert.equal(selection("leave", choices).sound, "leave");
  for (const [event] of events) for (const sound of [...Object.keys(studioSounds), ...Object.keys(classicSounds)]) {
    const prefs = { [event]: { sound, muted: false } };
    assert.deepEqual(selection(event, prefs), prefs[event]);
  }
});

test("studio one-shots are short mono buffers with smooth endpoints and headroom", () => {
  const ids = Object.keys(studioSounds);
  assert.ok(ids.length >= 16);
  for (const id of ids) {
    const pcm = renderCue(id);
    assert.ok(pcm.length <= 8000 && pcm.length > 0);
    assert.ok(Math.abs(pcm[0]) < 0.0001 && Math.abs(pcm.at(-1)) < 0.0001);
    assert.ok(pcm.every(x => Number.isFinite(x) && Math.abs(x) < .5));
    assert.ok(pcm.some(x => Math.abs(x) > .05));
  }
});
