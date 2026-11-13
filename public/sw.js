// Callit service worker: network-first, with an offline page for navigations.
// Deliberately caches nothing else, so odds and ledgers are never stale.
const CACHE = "callit-offline-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});

// ---- Web Push (lib/notify-send.ts) ----
// Safari revokes permission for silent pushes, so every push shows a notification immediately.
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { body: e.data ? e.data.text() : "" };
  }
  const link = typeof d.link === "string" && d.link.startsWith("/") && !d.link.startsWith("//") ? d.link : "/inbox";
  e.waitUntil(
    self.registration.showNotification(d.title || "Callit", {
      body: d.body || "",
      tag: d.tag || undefined,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { link, ids: Array.isArray(d.ids) ? d.ids.slice(0, 50) : [] },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { link = "/inbox", ids = [] } = e.notification.data || {};
  const url = new URL(link, self.location.origin).href;
  const opened = ids.length
    ? fetch("/api/notifications/opened", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) }).catch(() => {})
    : Promise.resolve();
  e.waitUntil(
    Promise.all([
      opened,
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
        const same = wins.find((w) => w.url === url);
        if (same) return same.focus();
        const any = wins.find((w) => new URL(w.url).origin === self.location.origin);
        if (any && "navigate" in any) return any.navigate(url).then((w) => (w || any).focus());
        return self.clients.openWindow(url);
      }),
    ]),
  );
});
