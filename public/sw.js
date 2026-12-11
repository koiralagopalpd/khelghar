const CACHE_NAME = "g-chautari-shell-v3";
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/offline.html",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/icon-192.svg",
  "/icons/icon-512.svg"
];

self.addEventListener("install", (event) =>
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  )
);

self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  )
);

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws/")) {
    return;
  }
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && (req.mode === "navigate" || /\.(?:js|css|svg|png|jpg|jpeg|webp|woff2?)$/.test(url.pathname))) {
          const copy = res.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (req.mode === "navigate") {
          return (await caches.match("/")) || (await caches.match("/offline.html"));
        }
        return new Response("", { status: 503 });
      })
  );
});

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "DISMISS_CHAT_PUSH" && msg.chatId) {
    const tag = "chat-" + String(msg.chatId);
    event.waitUntil(
      self.registration.getNotifications({ tag }).then((items) => {
        for (const item of items) item.close();
      })
    );
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data?.text() || "तपाईंलाई नयाँ सूचना आएको छ।" };
  }
  const inner = data.data && typeof data.data === "object" ? data.data : {};
  const chatId = inner.chatId ? String(inner.chatId) : "";
  const tag = data.tag || (chatId ? "chat-" + chatId : "g-chautari-notice");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      if (clients.some((client) => client.visibilityState === "visible")) return;
      return self.registration.showNotification(data.title || "G CHAUTARI", {
        body: data.body || "तपाईंलाई नयाँ सूचना आएको छ।",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag,
        renotify: true,
        data: {
          url: data.url || (chatId ? "/?openChat=" + encodeURIComponent(chatId) : "/"),
          chatId,
          actorUid: inner.actorUid ? String(inner.actorUid) : "",
          type: inner.type ? String(inner.type) : ""
        }
      });
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  const nData = event.notification.data || {};
  event.notification.close();
  const target = new URL(nData.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => client.url.startsWith(self.location.origin));
      if (existing) {
        return existing.focus().then(() => {
          if (nData.chatId) {
            existing.postMessage({
              type: "khelghar:open-chat",
              detail: { chatId: nData.chatId, actorUid: nData.actorUid || "" }
            });
            return existing;
          }
          return existing.navigate(target);
        });
      }
      return self.clients.openWindow(target);
    })
  );
});
