const CACHE_NAME = "g-chautari-shell-v5";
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

async function dismissNotificationsByTag(tag) {
  if (!tag) return;
  const items = await self.registration.getNotifications({ tag });
  for (const item of items) item.close();
}

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "DISMISS_CHAT_PUSH" && msg.chatId) {
    event.waitUntil(dismissNotificationsByTag("chat-" + String(msg.chatId)));
  } else if (msg.type === "DISMISS_CALL_PUSH" && msg.callId) {
    event.waitUntil(dismissNotificationsByTag("call-" + String(msg.callId)));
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
  const msgType = String(inner.type || "");
  const callId = inner.callId ? String(inner.callId) : "";
  const chatId = inner.chatId ? String(inner.chatId) : "";

  if (msgType === "call_ended" || msgType === "dismiss_call_push") {
    event.waitUntil(dismissNotificationsByTag(callId ? "call-" + callId : ""));
    return;
  }

  if (msgType === "dismiss_chat_push") {
    event.waitUntil(dismissNotificationsByTag(chatId ? "chat-" + chatId : ""));
    return;
  }

  const isIncomingCall = msgType === "incoming_call" || String(data.tag || "").startsWith("call-");
  if (isIncomingCall) {
    const sentAt = Number(inner.sentAt || 0);
    if (sentAt > 0 && Date.now() - sentAt > 45000) {
      return;
    }
  }

  const tag = data.tag || (isIncomingCall && callId ? "call-" + callId : chatId ? "chat-" + chatId : "g-chautari-notice");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      if (clients.some((client) => client.visibilityState === "visible")) return;
      const baseOptions = {
        body: data.body || (isIncomingCall ? "कल आउँदैछ…" : "तपाईंलाई नयाँ सूचना आएको छ।"),
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag,
        renotify: true,
        data: {
          url: data.url || (chatId ? "/?openChat=" + encodeURIComponent(chatId) : "/"),
          chatId,
          callId,
          actorUid: inner.actorUid || inner.callerUid ? String(inner.actorUid || inner.callerUid) : "",
          callerName: inner.fromName ? String(inner.fromName) : "साथी",
          mode: inner.mode === "video" ? "video" : "audio",
          type: msgType
        }
      };
      if (isIncomingCall) {
        baseOptions.requireInteraction = true;
        baseOptions.vibrate = [450, 200, 450, 200, 450];
        baseOptions.actions = [
          { action: "accept_call", title: "उठाउनुहोस्" },
          { action: "reject_call", title: "काट्नुहोस्" }
        ];
      }
      return self.registration.showNotification(data.title || "G CHAUTARI", baseOptions);
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  const nData = event.notification.data || {};
  const action = event.action || "";
  event.notification.close();

  const isCall = nData.type === "incoming_call" && Boolean(nData.callId);

  if (isCall && action === "reject_call") {
    event.waitUntil(
      (async () => {
        const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        const existing = clients.find((client) => client.url.startsWith(self.location.origin));
        if (existing) {
          existing.postMessage({
            type: "khelghar:native-call-action",
            detail: {
              action: "hangup_call",
              callId: nData.callId,
              chatId: nData.chatId || "",
              peerUid: nData.actorUid || "",
              rejected: true,
              at: Date.now()
            }
          });
        }
        if (nData.chatId && nData.actorUid) {
          try {
            await fetch("/api/call-hub/" + encodeURIComponent(nData.chatId) + "/signal", {
              method: "POST",
              credentials: "include",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                type: "reject",
                callId: nData.callId,
                toUid: nData.actorUid,
                reason: "rejected"
              })
            });
          } catch {}
        }
      })()
    );
    return;
  }

  const targetUrlObj = new URL(nData.url || "/", self.location.origin);
  if (isCall && action === "accept_call") {
    targetUrlObj.searchParams.set("autoAccept", "1");
  }
  const target = targetUrlObj.href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => client.url.startsWith(self.location.origin));
      if (existing) {
        return existing.focus().then(() => {
          if (isCall) {
            existing.postMessage({
              type: "khelghar:native-call-action",
              detail: {
                action: action === "accept_call" ? "accept_call" : "open_call",
                callId: nData.callId,
                chatId: nData.chatId || "",
                peerUid: nData.actorUid || "",
                callerName: nData.callerName || "साथी",
                mode: nData.mode || "audio",
                at: Date.now()
              }
            });
            return existing;
          }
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
