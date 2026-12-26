/* siqord: no account, message or authenticated navigation data is cached. */
const CACHE = "siqord-pwa-v4";
const CALL = "siq-voice-call";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const assets = ["/offline.html", "/icons/icon-192.png", "/icons/badge-96.png"];
    await cache.addAll(assets.map(url => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("siqord-pwa-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (url.pathname === "/downloads/siqord.apk") return;
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(async () =>
      (await caches.match("/offline.html", { cacheName: CACHE })) || Response.error()
    ));
  } else if (url.pathname.startsWith("/icons/")) {
    event.respondWith(caches.match(req, { cacheName: CACHE }).then((hit) => hit || fetch(req)));
  }
});

function buttons(data, more) {
  const mute = { action: "toggle-mute", title: data.muted ? "Unmute" : "Mute" };
  const deafen = { action: "toggle-deafen", title: data.deafened ? "Undeafen" : "Deafen" };
  const leave = { action: "disconnect", title: "Disconnect" };
  const limit = self.Notification?.maxActions ?? 3;
  if (limit === 2) return more ? [deafen, leave] : [mute, { action: "more", title: "More" }];
  return [mute, deafen, leave].slice(0, limit);
}

async function showCall(data, more = false) {
  const title = "siqord · " + (data.channelName || "Voice");
  const status = data.deafened ? "Deafened" : data.muted ? "Mic muted" : "Voice connected";
  const options = {
    tag: CALL + ":" + data.clientId,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    silent: true,
    data,
  };
  try {
    await self.registration.showNotification(title, {
      ...options,
      requireInteraction: true,
      timestamp: data.startedAt,
      actions: buttons(data, more),
      body: status + " · Tap to return to call",
    });
  } catch {
    await self.registration.showNotification(title, { ...options, body: status });
  }
}

async function updateCall(clientId, payload) {
  const tag = CALL + ":" + clientId;
  const notices = await self.registration.getNotifications?.() ?? [];
  for (const notice of notices) {
    if (notice.tag === CALL ||
        (notice.tag === tag && !payload.inVoice) ||
        (notice.tag.startsWith(CALL + ":") && notice.tag !== tag &&
          !(await self.clients.get(notice.data.clientId)))) notice.close();
  }
  if (payload.inVoice) await showCall({ ...payload, clientId, kind: "voice-call" });
}

// A slow showNotification must finish before a later mute or leave can replace it.
let updates = Promise.resolve();
function enqueue(event, task) {
  updates = updates.then(task).catch((error) => {
    if (self.Notification?.permission === "granted") console.warn("Call notification failed", error);
  });
  event.waitUntil(updates);
}

self.addEventListener("message", (event) => {
  const clientId = event.source?.id;
  if (!clientId) return;
  if (event.data?.type === "SIQ_NOTICE") {
    const { title, body, tag, route } = event.data.notice;
    event.waitUntil(self.registration.showNotification(title, {
      body, tag, silent: true, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png",
      data: { kind: "message", clientId, route },
    }));
    return;
  }
  if (event.data?.type !== "SIQ_VOICE_CALL_UPDATE") return;
  enqueue(event, () => updateCall(clientId, event.data));
});

self.addEventListener("notificationclick", (event) => {
  const { notification, action } = event;
  const data = notification.data;
  enqueue(event, async () => {
    const client = data?.clientId && await self.clients.get(data.clientId);
    if (!client) {
      notification.close();
      if (!action) await self.clients.openWindow("/");
      return;
    }
    if (data.kind === "voice-call" && action) {
      // Never replay a notification from an earlier call or a different tab.
      const [current] = await self.registration.getNotifications?.({ tag: notification.tag }) ?? [];
      if (current && (current.data.startedAt !== data.startedAt ||
          current.data.revision !== data.revision)) return;
      if (action === "more") return showCall(data, true);
      if (action === "disconnect") notification.close();
      client.postMessage({
        type: "SIQ_VOICE_ACTION", action, startedAt: data.startedAt, revision: data.revision,
      });
      return;
    }
    if (data.kind === "message") {
      notification.close();
      client.postMessage({ type: "SIQ_NOTICE_CLICK", route: data.route });
    }
    await client.focus();
  });
});
