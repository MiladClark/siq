// node --experimental-strip-types --test tests/channel-music.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { initialMusic, transition, position, expireMusic, musicDeadline } from "../packages/shared/src/lib/channel-music.ts";

const entry = (id) => ({ id, key: "entry-" + id, by: "DJ", title: "Track " + id, duration: 100 });
const apply = (s, action, now, extras = {}, manage = true) =>
  transition(
    s,
    { action, ...extras },
    {
      user: manage ? "host" : "guest",
      manage,
      now,
      entry: extras.track ? entry(extras.track) : undefined,
    },
  );
const first = apply(initialMusic(), "enqueue", 1000, { track: 1 });
const both = apply(first, "enqueue", 2000, { track: 2 }, false);

test("late join, pause, seek and resume use server time", () => {
  assert.equal(position(first, 16000), 15);
  const paused = apply(first, "pause", 16000);
  assert.equal(position(paused, 35000), 15);
  const seek = apply(paused, "seek", 40000, { seconds: 70 });
  assert.equal(position(seek, 52000), 70);
  assert.equal(position(apply(seek, "resume", 54000), 58000), 74);
});

test("guests can queue but cannot replace, skip, seek, clear or advance early", () => {
  assert.equal(both.owner, "host");
  assert.deepEqual(first.queue, []);
  assert.equal(both.queue[0].id, 2);
  for (const action of ["pause", "play", "stop", "next", "seek", "remove", "shuffle", "ended"])
    assert.throws(() => apply(both, action, 9000, { track: 3 }, false));
  assert.equal(apply(both, "ended", 101000, {}, false).current.id, 2);
});

test("play now keeps the interrupted track and previous restores history", () => {
  const live = apply(both, "play", 5000, { track: 3 });
  assert.deepEqual(
    live.queue.map((x) => x.id),
    [1, 2],
  );
  const next = apply(live, "next", 6000);
  assert.equal(next.current.id, 1);
  assert.equal(apply(next, "previous", 7000).current.id, 3);
  const end = apply(next, "stop", 8000);
  assert.equal(end.current, null);
  assert.equal(end.owner, "");
  assert.deepEqual(end.queue, []);
  assert.deepEqual(
    end.history.map((x) => x.id),
    [1, 3],
  );
});

test("repeat one honors manual skip; repeat all recycles with a new queue key", () => {
  const one = apply(both, "repeat", 5000, { mode: "one" });
  assert.equal(apply(one, "ended", 101000).current.id, 1);
  assert.equal(apply(one, "next", 5200).current.id, 2);
  const loop = apply(apply(both, "repeat", 5000, { mode: "all" }), "ended", 101000);
  assert.equal(loop.queue[0].id, 1);
  assert.notEqual(loop.queue[0].key, loop.history[0].key);
});

test("queue edits use entry IDs, reject stale targets and cap history", () => {
  const three = apply(both, "enqueue", 10000, { track: 3 });
  const up = apply(three, "up", 10000, { key: "entry-3" });
  assert.deepEqual(
    up.queue.map((x) => x.id),
    [3, 2],
  );
  const remove = apply(up, "remove", 10000, { key: "entry-2" });
  assert.throws(() => apply(remove, "select", 10000, { key: "entry-2" }));
  let loop = apply(three, "repeat", 10000, { mode: "all" });
  for (let i = 0; i < 50; i++) loop = apply(loop, "next", 11000 + i);
  assert.equal(loop.history.length, 30);
});

test("pause deadline survives queue edits and seek, resume cancels the deadline", () => {
  const paused = apply(first, "pause", 10000);
  const again = apply(paused, "pause", 20000);
  const queued = apply(again, "enqueue", 30000, { track: 2 }, false);
  const seeking = apply(queued, "seek", 45000, { seconds: 20 });
  assert.equal(musicDeadline(seeking), 70000);
  assert.equal(expireMusic(seeking, 69999), seeking);
  const expired = expireMusic(seeking, 70000);
  assert.equal(expired.current, null);
  assert.equal(expired.owner, "");
  assert.deepEqual(expired.queue, []);
  assert.equal(musicDeadline(expired), undefined);
  const resumed = apply(seeking, "resume", 69999);
  assert.equal(expireMusic(resumed, 71000), resumed);
  assert.equal(resumed.idleSince, undefined);
});

test("a finished channel can replay or accept a fresh song before closing", () => {
  const finished = apply(first, "ended", 101300);
  assert.equal(finished.paused, true);
  assert.equal(musicDeadline(finished), 161000);
  assert.equal(expireMusic(finished, 161000).current, null);
  assert.equal(expireMusic(first, 161000).current, null);
  const replay = apply(finished, "resume", 106000);
  assert.equal(position(replay, 107000), 1);
  const next = apply(finished, "enqueue", 105000, { track: 2 }, false);
  assert.equal(next.current.id, 2);
  assert.equal(next.owner, "guest");
  assert.equal(next.paused, false);
  assert.equal(next.history[0].id, 1);
});

test("port preserves the position without replacing an existing session", () => {
  const extras = { track: 5, seconds: 37 };
  const ported = apply(initialMusic(), "port", 10000, extras);
  assert.equal(position(ported, 12000), 39);
  assert.throws(() => apply(first, "port", 10000, extras));
  assert.throws(() => apply(first, "port", 10000, extras, false));
});
