import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const script = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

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
    keys: async () => ["other-app", "siqord-pwa-v2", "siqord-pwa-v3"],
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
  assert.deepEqual(w.deleted, ["siqord-pwa-v2"]);
  const request = (path) => w.fire("fetch", {
    request: { url: "https://example.test" + path, method: "GET", mode: "navigate" },
  });
  assert.equal(await request("/login"), "/offline.html");
  assert.equal(request("/api/auth/me"), undefined);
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
