/* siqord PWA Service Worker — Installability + Persistent Voice Call Notification Controls */

const CACHE_NAME = "siqord-pwa-v2";
const VOICE_CALL_TAG = "siq-voice-call";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      ),
    ])
  );
});

// Network-first fetch handler so the app is always fresh and never serves stale API/auth responses,
// while satisfying browser PWA installability criteria and caching static icons/sounds.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/webpack")) return;

  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/sounds/") ||
    url.pathname.startsWith("/audio-worklets/")
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) cache.put(req, fresh.clone()).catch(() => {});
        return fresh;
      })
    );
  }
});

async function clearCallNotifications() {
  try {
    const list = await self.registration.getNotifications({ tag: VOICE_CALL_TAG });
    for (const n of list) n.close();
  } catch {
    // ignore
  }
}

async function updateCallNotification(payload) {
  if (!payload || !payload.inVoice) {
    await clearCallNotifications();
    return;
  }

  const channel = payload.channelName || "Voice";
  const muted = Boolean(payload.muted);
  const deafened = Boolean(payload.deafened);
  const statusText = deafened
    ? "Deafened · Tap below to control call"
    : muted
      ? "Mic muted · Tap below to control call"
      : "Voice connected · Tap below to control call";

  try {
    await self.registration.showNotification(`siqord · ${channel}`, {
      body: statusText,
      tag: VOICE_CALL_TAG,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      silent: true,
      renotify: false,
      requireInteraction: true,
      timestamp: payload.startedAt || Date.now(),
      data: { kind: "voice-call" },
      actions: [
        { action: "toggle-mute", title: muted ? "Unmute" : "Mute" },
        { action: "toggle-deafen", title: deafened ? "Undeafen" : "Deafen" },
        { action: "disconnect", title: "Disconnect" },
      ],
    });
  } catch {
    // Some browsers (e.g. desktop or restricted WebViews) disallow notification actions; fall back cleanly.
    try {
      await self.registration.showNotification(`siqord · ${channel}`, {
        body: statusText,
        tag: VOICE_CALL_TAG,
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        silent: true,
        renotify: false,
      });
    } catch {
      // ignore if permission not granted
    }
  }
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SIQ_VOICE_CALL_UPDATE") {
    event.waitUntil(updateCallNotification(data));
  }
});

self.addEventListener("notificationclick", (event) => {
  const action = event.action;

  if (action === "toggle-mute" || action === "toggle-deafen" || action === "disconnect") {
    if (action === "disconnect") {
      event.notification.close();
    }
    event.waitUntil(
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clientList) => {
          for (const client of clientList) {
            client.postMessage({ type: "SIQ_VOICE_ACTION", action });
          }
        })
    );
    return;
  }

  // Tapping the notification body focuses or opens the siqord PWA window
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow("/");
        }
        return undefined;
      })
  );
});
