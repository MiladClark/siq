import assert from "node:assert/strict";
import test from "node:test";
import { reuseSnapshot } from "../packages/shared/src/lib/snapshot.ts";
import { createNativeVoiceBridge } from "../apps/desktop-native/src/lib/native-voice.ts";

test("identical polls preserve references without masking changes or reordering", () => {
  const roster = [{ id: 1, online: true, settings: null }, { id: 2 }];
  assert.equal(reuseSnapshot(roster, [{ settings: null, online: true, id: 1 }, { id: 2 }]), roster);
  for (const update of [
    [...roster].reverse(), [{ ...roster[0], online: false }, roster[1]],
    [roster[0]], [roster[0], { name: 2 }], [], {}, null,
  ]) {
    assert.equal(reuseSnapshot(roster, update), update);
  }
  assert.deepEqual(reuseSnapshot({}, []), []);
});

test("native video retains only the newest pending packet and releases it on last detach", async t => {
  const writes = [];
  const writer = {
    write(frame) { return new Promise(resolve => writes.push({ frame, resolve })); },
    async close() {},
  };
  const globals = {
    document: { visibilityState: "hidden", addEventListener() {} },
    window: { MediaStreamTrackGenerator: class {
      writable = { getWriter: () => writer };
      stop() {}
    } },
    MediaStream: class {},
    VideoFrame: class {
      constructor(bytes, init) {
        if (init.timestamp === 3 && init.transfer.length) throw Error("legacy runtime");
        this.timestamp = init.timestamp;
        this.bytes = structuredClone(bytes, { transfer: init.transfer });
      }
      close() { this.closed = true; }
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  const voice = createNativeVoiceBridge();
  const track = voice.getVideoTrack("remote:test:screen");
  const packet = timestamp => {
    const view = new Uint8Array(new ArrayBuffer(29), 23).fill(timestamp);
    track.pushI420(view, 2, 2, timestamp);
    return view;
  };
  const flush = async index => {
    writes[index].resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes[index].frame.closed, true);
  };
  packet(0);
  assert.equal(writes.length, 0);
  const first = track.attach({ async play() {} });
  const second = track.attach({ async play() {} });
  assert.equal(packet(1).byteLength, 0);
  packet(2);
  packet(3);
  track.detach(first);
  await flush(0);
  assert.deepEqual(writes.map(w => w.frame.timestamp), [1, 3]);
  assert.deepEqual([...writes[1].frame.bytes], Array(6).fill(3));
  packet(4);
  track.detach(second);
  track.attach(first);
  await flush(1);
  assert.equal(writes.length, 2);
  packet(5);
  await flush(2);
  voice.releaseAllVideoTracks();
  assert.equal(first.srcObject, null);
  assert.equal(track.hasAttachments, false);
});
