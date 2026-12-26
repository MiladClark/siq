import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { matchesAndroidRelease } from "../src/lib/android-release.mjs";

const script = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

test("Android browsers and installed PWAs get the APK link, the APK itself does not", () => {
  const requireShared = createRequire(new URL("../../../packages/shared/package.json", import.meta.url));
  function render(userAgent, standalone = false, native = false) {
    const window = { matchMedia: () => ({ matches: standalone }), SiqAndroid: native ? {} : undefined };
    const navigator = { userAgent };
    const mobile = {};
    function load(file, exports) {
      const source = readFileSync(new URL("../../../packages/shared/src/" + file, import.meta.url), "utf8");
      const { outputText } = ts.transpileModule(source, {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      });
      runInNewContext(outputText, {
        window, navigator, exports,
        require(name) {
          if (name === "react") return { useState: value => [value], useSyncExternalStore: (_, read) => read() };
          if (name === "@siq/shared/lib/mobile") return mobile;
          return requireShared(name);
        },
      });
    }
    load("lib/mobile.ts", mobile);
    const ui = {};
    load("components/ui/MobileInstall.tsx", ui);
    return renderToStaticMarkup(ui.MobileInstall());
  }
  for (const standalone of [true, false]) {
    const html = render("Android", standalone);
    assert.match(html, /Download APK/);
    assert.match(html, /href="\/downloads\/siqord\.apk"/);
    assert.doesNotMatch(html, /github\.com/);
    assert.doesNotMatch(html, /Install siqord/);
  }
  assert.equal(render("Android", false, true), "");
  assert.match(render("iPhone"), /Install siqord/);
  assert.equal(render("iPhone", true), "");
  assert.equal(render("Windows"), "");
});

function worker(maxActions = 3) {
  const events = {};
  const calls = new Map();
  const clients = new Map();
  const posts = [];
  const deleted = [];
  const self = {
    addEventListener(name, handler) { events[name] = handler; },
    location: { origin: "https://example.test" },
    Notification: { maxActions },
    clients: { get: async (id) => clients.get(id), claim: async () => {} },
    registration: {
      async getNotifications({ tag } = {}) {
        return [...calls.values()].filter((notice) => !tag || notice.tag === tag);
      },
      async showNotification(title, options) {
        const { tag } = options;
        calls.set(tag, { ...options, title, close() { calls.delete(tag); } });
      },
    },
  };
  const caches = {
    keys: async () => ["other-app", "siqord-pwa-v2", "siqord-pwa-v3", "siqord-pwa-v4"],
    delete: async (key) => deleted.push(key),
    match: async (key) => key,
  };
  runInNewContext(script, { self, URL, caches, fetch: async () => { throw Error("Offline"); } });
  function fire(name, payload) {
    let result;
    const capture = (promise) => { result = promise; };
    events[name]({ ...payload, waitUntil: capture, respondWith: capture });
    return result;
  }
  function update(id, state = {}) {
    clients.set(id, { postMessage: (data) => posts.push([id, data.action]), focus: () => posts.push([id, "focus"]) });
    return fire("message", {
      source: { id },
      data: { type: "SIQ_VOICE_CALL_UPDATE", inVoice: true, startedAt: 100, revision: 1, ...state },
    });
  }
  const notice = (id) => calls.get("siq-voice-call:" + id);
  const click = (notification, action) => fire("notificationclick", { notification, action });
  return { notice, update, click, posts, clients, deleted, fire };
}

test("only the call's owning window receives its controls", async () => {
  const w = worker();
  await w.update("voice");
  await w.update("other");
  const call = w.notice("voice");
  assert.equal(call.actions.length, 3);
  await w.click(call, "toggle-mute");
  await w.click(call, "");
  await w.update("voice", { revision: 2, muted: true });
  assert.equal(w.notice("voice").actions[0].title, "Unmute");
  await w.click(call, "disconnect");
  assert.deepEqual(w.posts, [["voice", "toggle-mute"], ["voice", "focus"]]);
  await w.click(w.notice("voice"), "disconnect");
  assert.equal(w.notice("voice"), undefined);
  assert.ok(w.notice("other"));
  assert.deepEqual(w.posts.at(-1), ["voice", "disconnect"]);
});

test("two Android action slots still expose all three controls", async () => {
  const w = worker(2);
  await w.update("phone");
  const call = w.notice("phone");
  assert.equal(call.actions[0].action, "toggle-mute");
  await w.click(call, call.actions[1].action);
  const more = w.notice("phone");
  assert.equal(more.actions[1].action, "disconnect");
  await w.click(more, more.actions[0].action);
  assert.deepEqual(w.posts, [["phone", "toggle-deafen"]]);
});

test("no action support, a closed tab and rapid leave are safe", async () => {
  const w = worker(0);
  await w.update("old");
  const call = w.notice("old");
  assert.equal(call.actions.length, 0);
  w.clients.delete("old");
  await w.click(call, "toggle-mute");
  assert.deepEqual(w.posts, []);
  await Promise.all([w.update("new"), w.update("new", { inVoice: false })]);
  assert.equal(w.notice("new"), undefined);
});

test("only navigation gets offline HTML and unrelated caches survive", async () => {
  const w = worker();
  await w.fire("activate");
  assert.deepEqual(w.deleted, ["siqord-pwa-v2", "siqord-pwa-v3"]);
  const request = (path) => w.fire("fetch", {
    request: { url: "https://example.test" + path, method: "GET", mode: "navigate" },
  });
  assert.equal(await request("/login"), "/offline.html");
  assert.equal(request("/api/auth/me"), undefined);
  assert.equal(request("/downloads/siqord.apk"), undefined);
});

test("resume keeps mute, rejects stale actions and restores the previous audio session", () => {
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const window = Object.assign(new EventTarget(), { isSecureContext: true });
  const actions = new Map();
  const received = [];
  const sent = [];
  const context = Object.assign(new EventTarget(), { state: "running" });
  const serviceWorker = Object.assign(new EventTarget(), {
    register: async () => ({}),
    controller: { postMessage: (message) => sent.push(message) },
  });
  const audioSession = { type: "auto" };
  const mediaSession = {
    setMicrophoneActive: (active) => { mediaSession.mic = active; },
    setActionHandler: (action, handler) => {
      if (action === "hangup") throw new Error("Unsupported");
      actions.set(action, handler);
    },
  };
  const source = readFileSync(new URL("../../../packages/shared/src/lib/pwa-voice.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    window, document, exports, navigator: { audioSession, serviceWorker, mediaSession },
    Notification: { permission: "granted" },
    require: () => ({
      getPlaybackContext: () => context,
      ensurePlaybackRunning: () => { context.state = "running"; },
      isMobileWeb: () => true,
    }),
  });
  const session = exports.pwaVoiceSession;
  const detach = session.attachHandlers({
    onToggleMute: () => received.push("mic"),
    onToggleDeafen: () => received.push("deafen"),
    onResume: () => received.push("resume"),
    onDisconnect: () => received.push("leave"),
  });
  session.syncState({ inVoice: true, channelId: "a", muted: true, deafened: false });
  assert.equal(audioSession.type, "play-and-record");
  assert.equal(mediaSession.mic, false);
  assert.equal(actions.has("play"), false);
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(sent.at(-1).inVoice, true);
  context.state = "interrupted";
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(context.state, "running");
  assert.equal(mediaSession.mic, false);
  assert.deepEqual(received, ["resume"]);
  const sendClick = (source) => serviceWorker.dispatchEvent(new MessageEvent("message", {
    data: { ...source, type: "SIQ_VOICE_ACTION", action: "toggle-deafen" },
  }));
  sendClick(sent[0]);
  sendClick(sent.at(-1));
  actions.get("stop")();
  assert.deepEqual(received, ["resume", "deafen", "leave"]);
  detach();
  assert.equal(actions.get("stop"), null);
  assert.equal(sent.at(-1).inVoice, false);
  assert.equal(audioSession.type, "auto");
});

test("installed Android calls use the native service and ignore stale notification actions", () => {
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const calls = [];
  const window = Object.assign(new EventTarget(), {
    isSecureContext: true,
    SiqAndroid: { syncCall: (...args) => calls.push(args) },
  });
  const serviceWorker = Object.assign(new EventTarget(), {
    register: () => assert.fail("the APK must not install a service worker"),
  });
  const source = readFileSync(new URL("../../../packages/shared/src/lib/pwa-voice.ts", import.meta.url), "utf8");
  const exports = {};
  runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    window, document, exports, navigator: { serviceWorker },
    require: () => ({ getPlaybackContext: () => new EventTarget(), ensurePlaybackRunning() {} }),
  });
  const session = exports.pwaVoiceSession;
  const actions = [];
  const detach = session.attachHandlers({
    onToggleMute: () => actions.push("mute"),
    onToggleDeafen: () => actions.push("deafen"),
    onDisconnect: () => actions.push("leave"),
    onResume: () => actions.push("resume"),
  });
  const call = { channelId: "a", inVoice: true, muted: false, deafened: false };
  session.syncState(call);
  const click = (action, revision) => window.dispatchEvent(new CustomEvent("siq:call-action", {
    detail: { action, revision },
  }));
  assert.deepEqual(calls[0], [true, false, false, 1]);
  click("toggle-mute", 1);
  session.syncState({ ...call, muted: true });
  click("disconnect", 1);
  click("toggle-deafen", 2);
  session.syncState({ ...call, channelId: "b" });
  assert.deepEqual(calls[2], [false, false, false, 3]);
  click("disconnect", 2);
  click("disconnect", 4);
  detach();
  assert.deepEqual(calls.at(-1), [false, false, false, 5]);
  click("toggle-mute", 5);
  assert.deepEqual(actions, ["mute", "deafen", "leave"]);
});

test("Android projection only publishes approved frames and releases the track on system stop", async () => {
  const events = [];
  const window = Object.assign(new EventTarget(), {
    setTimeout,
    SiqAndroid: {
      startScreen: id => events.push("start" + id),
      stopScreen: id => events.push("stop" + id),
    },
    MediaStreamTrackGenerator: class extends EventTarget {
      writable = new WritableStream({ write() { events.push("frame"); } });
    },
  });
  class LocalVideoTrack {
    constructor(track) { this.mediaStreamTrack = track; }
    stop() { events.push("released"); }
  }
  const source = readFileSync(new URL("../../../packages/shared/src/lib/android-screen.ts", import.meta.url), "utf8");
  const exports = {};
  runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    window, exports, performance, clearTimeout, DOMException, Event,
    require: () => ({ LocalVideoTrack, Track: { Source: { ScreenShare: "screen" } } }),
    fetch: async () => ({ ok: true, blob: async () => ({}) }),
    createImageBitmap: async () => ({ close() {} }),
    VideoFrame: class { close() {} },
  });
  const emit = (type, detail) => window.dispatchEvent(new CustomEvent("siq:screen-" + type, { detail }));
  const denied = exports.captureAndroidScreen();
  emit("ended", 1);
  await assert.rejects(denied, { name: "NotAllowedError" });
  const allowed = exports.captureAndroidScreen();
  emit("frame", 1);
  emit("ended", 1);
  emit("frame", 2);
  const track = await allowed;
  assert.equal(track.source, "screen");
  track.mediaStreamTrack.addEventListener("ended", () => events.push("ended"));
  emit("ended", 2);
  emit("frame", 2);
  assert.deepEqual(events, ["start1", "stop1", "start2", "frame", "stop2", "ended", "released"]);
});

test("APK download returns the verified release without redirecting", {
  skip: !process.env.SIQ_TEST_ORIGIN && "Set SIQ_TEST_ORIGIN to a running web build",
}, async () => {
  const url = new URL("/downloads/siqord.apk", process.env.SIQ_TEST_ORIGIN);
  const response = await fetch(url, { redirect: "error" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/vnd.android.package-archive");
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="siqord.apk"');
  assert.ok(matchesAndroidRelease(new Uint8Array(await response.arrayBuffer())));
});

test("compiled dynamic routes advertise the manifest in head", {
  skip: !process.env.SIQ_TEST_ORIGIN && "Set SIQ_TEST_ORIGIN to a local production build",
}, async () => {
  const url = new URL("/login", process.env.SIQ_TEST_ORIGIN);
  const response = await fetch(url);
  assert.equal(response.status, 200);
  const head = (await response.text()).split("</head>")[0];
  assert.match(head, /<link rel="manifest" href="\/manifest\.webmanifest"/);
  const manifest = await (await fetch(new URL("/manifest.webmanifest", url))).json();
  assert.equal(manifest.display, "standalone");
  for (const size of ["192x192", "512x512"]) {
    assert.ok(manifest.icons.some((icon) => icon.sizes === size && icon.purpose === "any"));
  }
});
