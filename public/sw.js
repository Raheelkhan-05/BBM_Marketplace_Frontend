// Minimal service worker: enough to make the app installable.
// It doesn't cache anything, so it can't serve stale pages.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Chrome checks for a fetch handler when deciding installability
self.addEventListener("fetch", () => { });


self.addEventListener("push", (event) => {
    let d = {};
    try { d = event.data ? event.data.json() : {}; } catch { d = { title: "BBM", body: event.data ? event.data.text() : "" }; }
    event.waitUntil(self.registration.showNotification(d.title || "BBM", {
        body: d.body || "", tag: d.tag || undefined, data: { url: d.url || "/" },
    }));
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const url = (event.notification.data && event.notification.data.url) || "/";
    event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
        for (const c of list) { if ("focus" in c) { if ("navigate" in c) c.navigate(url); return c.focus(); } }
        return self.clients.openWindow(url);
    }));
});